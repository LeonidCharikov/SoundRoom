import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type {
  ChatMessage,
  ClientWsMessage,
  LiveStreamInfo,
  PlaybackState,
  PublicRoomSummary,
  ResolvedMediaDraft,
  RoomSettings,
  RoomState,
  RoomUser,
  ServerWsMessage,
  TrackItem,
} from '../src/types.ts';

const ROOM_CODE_RE = /^[A-Z0-9]{4,10}$/;
const ALLOWED_REACTIONS = new Set(['🔥', '🎵', '❤️', '👏', '⚡', '🎧']);
const USER_ACCENTS = [
  '#F97316',
  '#38BDF8',
  '#34D399',
  '#FBBF24',
  '#F472B6',
  '#A78BFA',
  '#2DD4BF',
];

const MAX_QUEUE_SIZE = 100;
const MAX_CHAT_HISTORY = 120;
const MAX_ROOMS = 200;
const MAX_AUDIO_FILES = 30;
const MAX_AUDIO_TTL_MS = 2 * 60 * 60 * 1000;

interface ConnectedClient {
  socket: WebSocket;
  user: RoomUser;
}

interface InternalRoom {
  code: string;
  settings: RoomSettings;
  hostUserId: string;
  clients: Map<WebSocket, ConnectedClient>;
  queue: TrackItem[];
  playback: PlaybackState;
  liveStream: LiveStreamInfo | null;
  messages: ChatMessage[];
  lastActivityMs: number;
}

export interface StoredAudioFile {
  id: string;
  roomCode: string;
  mimeType: string;
  fileName: string;
  buffer: Buffer;
  createdAtMs: number;
}

const rooms = new Map<string, InternalRoom>();
const uploadedAudioFiles = new Map<string, StoredAudioFile>();

const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LEN = 65_000;

function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_DATA_URL_LEN) return null;
  return SAFE_AVATAR_DATA_URL_RE.test(trimmed) ? trimmed : null;
}

function pickAccentColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return USER_ACCENTS[hash % USER_ACCENTS.length];
}

export function normalizeRoomCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!ROOM_CODE_RE.test(cleaned)) return null;
  return cleaned;
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i += 1) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8);
}

function getEffectivePositionSec(playback: PlaybackState, nowMs: number): number {
  if (!playback.isPlaying) return Math.max(0, playback.positionSec);
  const elapsedSec = Math.max(0, (nowMs - playback.updatedAtMs) / 1000);
  return Math.max(0, playback.positionSec + elapsedSec);
}

function sanitizeTrackDraft(draft: ResolvedMediaDraft): ResolvedMediaDraft | null {
  if (!draft || typeof draft !== 'object') return null;
  const allowedPlatforms = new Set([
    'youtube',
    'youtube_music',
    'spotify',
    'apple_music',
    'soundcloud',
    'local_audio',
  ]);
  if (!allowedPlatforms.has(draft.platform)) return null;
  if (typeof draft.title !== 'string' || !draft.title.trim()) return null;

  const ALLOWED_EMBED_HOSTS = new Set([
    'www.youtube-nocookie.com',
    'open.spotify.com',
    'embed.music.apple.com',
    'w.soundcloud.com',
  ]);

  const isSafeUrl = (value: string | null): string | null => {
    if (!value) return null;
    if (value.startsWith('/api/audio/')) return value;
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  };

  const isSafeEmbedUrl = (value: string | null): string | null => {
    if (!value) return null;
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:') return null;
      if (!ALLOWED_EMBED_HOSTS.has(parsed.hostname.toLowerCase())) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  };

  const isSafeAudioUrl = (value: string | null): string | null => {
    if (!value) return null;
    if (/^\/api\/audio\/[a-f0-9]{24}$/.test(value)) return value;
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:') return null;
      if (!parsed.hostname.toLowerCase().endsWith('.mzstatic.com')) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  };

  return {
    platform: draft.platform,
    title: draft.title.trim().slice(0, 160),
    artist: (typeof draft.artist === 'string' ? draft.artist.trim() : 'Unknown').slice(0, 120) || 'Unknown',
    artworkUrl: isSafeUrl(draft.artworkUrl),
    sourceUrl: isSafeUrl(draft.sourceUrl) ?? '',
    externalId: String(draft.externalId ?? '').slice(0, 160),
    embedUrl: isSafeEmbedUrl(draft.embedUrl),
    spotifyUri:
      typeof draft.spotifyUri === 'string' && /^spotify:(track|album|playlist|episode):[a-zA-Z0-9]{22}$/.test(draft.spotifyUri)
        ? draft.spotifyUri
        : null,
    audioUrl: isSafeAudioUrl(draft.audioUrl),
    durationSec:
      typeof draft.durationSec === 'number' && Number.isFinite(draft.durationSec) && draft.durationSec > 0
        ? Math.min(86400, Math.round(draft.durationSec))
        : null,
    syncCapability: draft.syncCapability,
  };
}

function createDefaultTracks(): TrackItem[] {
  const now = Date.now();
  return [
    {
      id: `seed-${crypto.randomBytes(4).toString('hex')}`,
      platform: 'youtube',
      title: 'lofi hip hop radio — beats to relax/study to',
      artist: 'Lofi Girl',
      artworkUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
      sourceUrl: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
      externalId: 'jfKfPfyJRdk',
      embedUrl: 'https://www.youtube-nocookie.com/embed/jfKfPfyJRdk',
      spotifyUri: null,
      audioUrl: null,
      durationSec: null,
      syncCapability: 'full_sync',
      addedByUserId: 'system',
      addedByName: 'Soundroom',
      addedAtMs: now,
    },
  ];
}

function getOrCreateRoom(
  code: string,
  options?: { name?: string; isPublic?: boolean; hostUserId?: string; seedDefault?: boolean },
): InternalRoom {
  const existing = rooms.get(code);
  if (existing) {
    existing.lastActivityMs = Date.now();
    return existing;
  }

  if (rooms.size >= MAX_ROOMS) {
    let oldestCode: string | null = null;
    let oldestTime = Infinity;
    for (const [k, r] of rooms.entries()) {
      if (r.clients.size === 0 && r.lastActivityMs < oldestTime) {
        oldestTime = r.lastActivityMs;
        oldestCode = k;
      }
    }
    if (oldestCode) rooms.delete(oldestCode);
  }

  const now = Date.now();
  const initialQueue = options?.seedDefault ? createDefaultTracks() : [];
  const room: InternalRoom = {
    code,
    settings: {
      name: options?.name?.trim().slice(0, 60) || `Room ${code}`,
      isPublic: options?.isPublic ?? true,
      hostOnlyControls: false,
    },
    hostUserId: options?.hostUserId ?? '',
    clients: new Map(),
    queue: initialQueue,
    playback: {
      currentTrackId: initialQueue[0]?.id ?? null,
      isPlaying: false,
      positionSec: 0,
      updatedAtMs: now,
    },
    liveStream: null,
    messages: [],
    lastActivityMs: now,
  };

  rooms.set(code, room);
  return room;
}

export function createRoomViaApi(input: {
  name?: string;
  isPublic?: boolean;
  seedDefault?: boolean;
}): { code: string; name: string } {
  const code = generateRoomCode();
  const room = getOrCreateRoom(code, {
    name: input.name,
    isPublic: input.isPublic ?? true,
    seedDefault: input.seedDefault ?? false,
  });
  return { code: room.code, name: room.settings.name };
}

export function listPublicRooms(): PublicRoomSummary[] {
  const now = Date.now();
  const summaries: PublicRoomSummary[] = [];

  for (const room of rooms.values()) {
    if (!room.settings.isPublic) continue;
    if (room.clients.size === 0 && now - room.lastActivityMs > 30 * 60 * 1000) continue;

    const currentTrack =
      room.queue.find((t) => t.id === room.playback.currentTrackId) ?? room.queue[0] ?? null;

    summaries.push({
      code: room.code,
      name: room.settings.name,
      listenerCount: room.clients.size,
      currentTrackTitle: currentTrack?.title ?? null,
      currentTrackArtist: currentTrack?.artist ?? null,
      currentTrackPlatform: currentTrack?.platform ?? null,
      artworkUrl: currentTrack?.artworkUrl ?? null,
      hasLiveStream: Boolean(room.liveStream),
      liveStreamerName: room.liveStream?.streamerName ?? null,
    });
  }

  return summaries.sort((a, b) => b.listenerCount - a.listenerCount).slice(0, 24);
}

export function storeUploadedAudio(input: {
  roomCode: string;
  mimeType: string;
  fileName: string;
  buffer: Buffer;
}): StoredAudioFile {
  const now = Date.now();
  for (const [id, file] of uploadedAudioFiles.entries()) {
    if (now - file.createdAtMs > MAX_AUDIO_TTL_MS) {
      uploadedAudioFiles.delete(id);
    }
  }
  while (uploadedAudioFiles.size >= MAX_AUDIO_FILES) {
    const oldestId = uploadedAudioFiles.keys().next().value;
    if (!oldestId) break;
    uploadedAudioFiles.delete(oldestId);
  }

  const id = crypto.randomBytes(12).toString('hex');
  const file: StoredAudioFile = {
    id,
    roomCode: input.roomCode,
    mimeType: input.mimeType,
    fileName: input.fileName.slice(0, 120),
    buffer: input.buffer,
    createdAtMs: now,
  };
  uploadedAudioFiles.set(id, file);
  return file;
}

export function getUploadedAudio(fileId: string): StoredAudioFile | null {
  if (!/^[a-f0-9]{24}$/.test(fileId)) return null;
  const file = uploadedAudioFiles.get(fileId);
  if (!file) return null;
  if (Date.now() - file.createdAtMs > MAX_AUDIO_TTL_MS) {
    uploadedAudioFiles.delete(fileId);
    return null;
  }
  return file;
}

function sendJson(socket: WebSocket, payload: ServerWsMessage): void {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcast(room: InternalRoom, payload: ServerWsMessage): void {
  const serialized = JSON.stringify(payload);
  for (const client of room.clients.values()) {
    if (client.socket.readyState === 1) {
      client.socket.send(serialized);
    }
  }
}

function getUniqueUsers(room: InternalRoom): RoomUser[] {
  const byId = new Map<string, RoomUser>();
  for (const client of room.clients.values()) {
    byId.set(client.user.id, {
      ...client.user,
      isHost: client.user.id === room.hostUserId,
    });
  }
  return Array.from(byId.values()).sort((a, b) => a.joinedAtMs - b.joinedAtMs);
}

function serializeRoomState(room: InternalRoom): RoomState {
  const now = Date.now();
  return {
    code: room.code,
    settings: { ...room.settings },
    hostUserId: room.hostUserId,
    users: getUniqueUsers(room),
    queue: room.queue,
    playback: {
      ...room.playback,
      positionSec: getEffectivePositionSec(room.playback, now),
      updatedAtMs: now,
    },
    liveStream: room.liveStream ? { ...room.liveStream } : null,
    messages: room.messages,
    serverTimeMs: now,
  };
}

function sendToUser(room: InternalRoom, targetUserId: string, payload: ServerWsMessage): void {
  const serialized = JSON.stringify(payload);
  for (const client of room.clients.values()) {
    if (client.user.id === targetUserId && client.socket.readyState === 1) {
      client.socket.send(serialized);
    }
  }
}

function appendSystemMessage(room: InternalRoom, text: string): void {
  const message: ChatMessage = {
    id: `sys-${crypto.randomBytes(6).toString('hex')}`,
    userId: 'system',
    userName: 'Room',
    accentColor: '#9CA3AF',
    text,
    kind: 'system',
    createdAtMs: Date.now(),
  };
  room.messages.push(message);
  if (room.messages.length > MAX_CHAT_HISTORY) {
    room.messages.splice(0, room.messages.length - MAX_CHAT_HISTORY);
  }
  broadcast(room, { type: 'chat:message', message });
}

function canControlPlayback(room: InternalRoom, user: RoomUser): boolean {
  if (!room.settings.hostOnlyControls) return true;
  return user.id === room.hostUserId;
}

export function attachRoomSocket(socket: WebSocket): void {
  let currentRoom: InternalRoom | null = null;
  let currentUser: RoomUser | null = null;

  const leaveCurrentRoom = () => {
    if (!currentRoom) return;
    const room = currentRoom;
    const leaving = room.clients.get(socket);
    room.clients.delete(socket);
    room.lastActivityMs = Date.now();

    if (leaving) {
      const stillConnected = Array.from(room.clients.values()).some(
        (c) => c.user.id === leaving.user.id,
      );
      if (!stillConnected) {
        if (room.hostUserId === leaving.user.id) {
          const remaining = getUniqueUsers(room);
          room.hostUserId = remaining[0]?.id ?? '';
        }
        if (room.liveStream?.streamerUserId === leaving.user.id) {
          room.liveStream = null;
          broadcast(room, { type: 'webrtc:stream_updated', liveStream: null });
          appendSystemMessage(room, `${leaving.user.name} ended the live WebRTC stream`);
        }
        broadcast(room, {
          type: 'room:users',
          users: getUniqueUsers(room),
          hostUserId: room.hostUserId,
        });
        appendSystemMessage(room, `${leaving.user.name} left the room`);
      }
    }

    currentRoom = null;
    currentUser = null;
  };

  socket.on('message', (rawData) => {
    let msg: ClientWsMessage;
    try {
      const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
      if (text.length > 96_000) return;
      msg = JSON.parse(text) as ClientWsMessage;
    } catch {
      sendJson(socket, { type: 'error', message: 'Invalid WebSocket message format.' });
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'sync:ping') {
      sendJson(socket, {
        type: 'sync:pong',
        clientTimeMs: typeof msg.clientTimeMs === 'number' ? msg.clientTimeMs : Date.now(),
        serverTimeMs: Date.now(),
      });
      return;
    }

    if (msg.type === 'room:join') {
      const code = normalizeRoomCode(msg.roomCode ?? '');
      if (!code) {
        sendJson(socket, { type: 'error', message: 'Invalid room code.' });
        return;
      }

      leaveCurrentRoom();

      const safeUserId =
        typeof msg.userId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(msg.userId)
          ? msg.userId
          : `u-${crypto.randomBytes(6).toString('hex')}`;
      const safeName =
        (typeof msg.userName === 'string' ? msg.userName.trim().slice(0, 32) : '') || 'Listener';

      const room = getOrCreateRoom(code, {
        name: msg.roomName,
        isPublic: msg.isPublic,
        hostUserId: safeUserId,
      });

      const alreadyPresent = Array.from(room.clients.values()).some(
        (c) => c.user.id === safeUserId,
      );

      if (!room.hostUserId || room.clients.size === 0) {
        room.hostUserId = safeUserId;
      }

      const user: RoomUser = {
        id: safeUserId,
        name: safeName,
        avatarUrl: sanitizeAvatarUrl(msg.avatarUrl),
        accentColor: pickAccentColor(safeUserId),
        isHost: room.hostUserId === safeUserId,
        spotifyConnected: Boolean(msg.spotifyConnected),
        joinedAtMs: Date.now(),
      };

      room.clients.set(socket, { socket, user });
      room.lastActivityMs = Date.now();
      currentRoom = room;
      currentUser = user;

      sendJson(socket, { type: 'room:state', state: serializeRoomState(room) });
      broadcast(room, {
        type: 'room:users',
        users: getUniqueUsers(room),
        hostUserId: room.hostUserId,
      });

      if (!alreadyPresent) {
        appendSystemMessage(room, `${user.name} joined the room`);
      }
      return;
    }

    if (!currentRoom || !currentUser) {
      sendJson(socket, { type: 'error', message: 'Join a room first.' });
      return;
    }

    const room = currentRoom;
    const user = currentUser;
    room.lastActivityMs = Date.now();

    if (msg.type === 'user:update') {
      if (typeof msg.userName === 'string' && msg.userName.trim()) {
        user.name = msg.userName.trim().slice(0, 32);
      }
      if ('avatarUrl' in msg) {
        user.avatarUrl = sanitizeAvatarUrl(msg.avatarUrl);
      }
      if (typeof msg.spotifyConnected === 'boolean') {
        user.spotifyConnected = msg.spotifyConnected;
      }
      broadcast(room, {
        type: 'room:users',
        users: getUniqueUsers(room),
        hostUserId: room.hostUserId,
      });
      return;
    }

    if (msg.type === 'queue:add') {
      if (room.queue.length >= MAX_QUEUE_SIZE) {
        sendJson(socket, { type: 'error', message: 'Queue limit reached (100 tracks).' });
        return;
      }
      const clean = sanitizeTrackDraft(msg.track);
      if (!clean) {
        sendJson(socket, { type: 'error', message: 'Invalid track payload.' });
        return;
      }

      const now = Date.now();
      const track: TrackItem = {
        ...clean,
        id: `trk-${crypto.randomBytes(6).toString('hex')}`,
        addedByUserId: user.id,
        addedByName: user.name,
        addedAtMs: now,
      };

      room.queue.push(track);

      const shouldStartNow =
        Boolean(msg.playImmediately && canControlPlayback(room, user)) ||
        room.playback.currentTrackId === null;

      if (shouldStartNow) {
        room.playback = {
          currentTrackId: track.id,
          isPlaying: true,
          positionSec: 0,
          updatedAtMs: now,
        };
      }

      broadcast(room, {
        type: 'queue:updated',
        queue: room.queue,
        playback: {
          ...room.playback,
          positionSec: getEffectivePositionSec(room.playback, now),
          updatedAtMs: now,
        },
        serverTimeMs: now,
      });
      appendSystemMessage(room, `${user.name} queued "${track.title}"`);
      return;
    }

    if (msg.type === 'queue:remove') {
      const idx = room.queue.findIndex((t) => t.id === msg.trackId);
      if (idx === -1) return;

      const target = room.queue[idx];
      if (!canControlPlayback(room, user) && target.addedByUserId !== user.id) {
        sendJson(socket, { type: 'error', message: 'Only the host can remove others’ tracks.' });
        return;
      }

      room.queue.splice(idx, 1);
      const now = Date.now();

      if (room.playback.currentTrackId === msg.trackId) {
        const nextTrack = room.queue[idx] ?? room.queue[idx - 1] ?? null;
        room.playback = {
          currentTrackId: nextTrack?.id ?? null,
          isPlaying: Boolean(nextTrack),
          positionSec: 0,
          updatedAtMs: now,
        };
      }

      broadcast(room, {
        type: 'queue:updated',
        queue: room.queue,
        playback: {
          ...room.playback,
          positionSec: getEffectivePositionSec(room.playback, now),
          updatedAtMs: now,
        },
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'queue:select') {
      if (!canControlPlayback(room, user)) {
        sendJson(socket, { type: 'error', message: 'Host-only playback control is enabled.' });
        return;
      }
      const exists = room.queue.some((t) => t.id === msg.trackId);
      if (!exists) return;

      const now = Date.now();
      room.playback = {
        currentTrackId: msg.trackId,
        isPlaying: true,
        positionSec: 0,
        updatedAtMs: now,
      };
      broadcast(room, {
        type: 'playback:sync',
        playback: room.playback,
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'queue:next') {
      // Idempotency guard: if multiple clients signal track-end simultaneously, advance only once
      if (msg.endedTrackId && room.playback.currentTrackId !== msg.endedTrackId) {
        return;
      }
      if (!msg.endedTrackId && !canControlPlayback(room, user)) {
        sendJson(socket, { type: 'error', message: 'Host-only playback control is enabled.' });
        return;
      }

      if (room.queue.length === 0) return;
      const currentIdx = room.queue.findIndex((t) => t.id === room.playback.currentTrackId);
      const nextIdx = currentIdx >= 0 ? currentIdx + 1 : 0;
      const now = Date.now();

      if (nextIdx < room.queue.length) {
        room.playback = {
          currentTrackId: room.queue[nextIdx].id,
          isPlaying: true,
          positionSec: 0,
          updatedAtMs: now,
        };
      } else {
        room.playback = {
          currentTrackId: room.queue[0].id,
          isPlaying: false,
          positionSec: 0,
          updatedAtMs: now,
        };
      }

      broadcast(room, {
        type: 'playback:sync',
        playback: room.playback,
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'queue:prev') {
      if (!canControlPlayback(room, user)) {
        sendJson(socket, { type: 'error', message: 'Host-only playback control is enabled.' });
        return;
      }
      if (room.queue.length === 0) return;
      const currentIdx = room.queue.findIndex((t) => t.id === room.playback.currentTrackId);
      const prevIdx = currentIdx > 0 ? currentIdx - 1 : 0;
      const now = Date.now();

      room.playback = {
        currentTrackId: room.queue[prevIdx].id,
        isPlaying: true,
        positionSec: 0,
        updatedAtMs: now,
      };
      broadcast(room, {
        type: 'playback:sync',
        playback: room.playback,
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'playback:update') {
      if (!canControlPlayback(room, user)) {
        sendJson(socket, { type: 'error', message: 'Host-only playback control is enabled.' });
        return;
      }
      if (msg.trackId && msg.trackId !== room.playback.currentTrackId) {
        return;
      }

      const now = Date.now();
      const safePos =
        typeof msg.positionSec === 'number' && Number.isFinite(msg.positionSec)
          ? Math.max(0, Math.min(86400, msg.positionSec))
          : getEffectivePositionSec(room.playback, now);

      room.playback = {
        currentTrackId: room.playback.currentTrackId,
        isPlaying: Boolean(msg.isPlaying),
        positionSec: safePos,
        updatedAtMs: now,
      };

      broadcast(room, {
        type: 'playback:sync',
        playback: room.playback,
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'room:settings') {
      if (user.id !== room.hostUserId) {
        sendJson(socket, { type: 'error', message: 'Only the room host can change settings.' });
        return;
      }
      if (typeof msg.hostOnlyControls === 'boolean') {
        room.settings.hostOnlyControls = msg.hostOnlyControls;
      }
      if (typeof msg.name === 'string' && msg.name.trim()) {
        room.settings.name = msg.name.trim().slice(0, 60);
      }
      if (typeof msg.isPublic === 'boolean') {
        room.settings.isPublic = msg.isPublic;
      }
      broadcast(room, {
        type: 'room:settings_updated',
        settings: { ...room.settings },
      });
      return;
    }

    if (msg.type === 'chat:send') {
      const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 400) : '';
      if (!text) return;

      const message: ChatMessage = {
        id: `msg-${crypto.randomBytes(6).toString('hex')}`,
        userId: user.id,
        userName: user.name,
        avatarUrl: user.avatarUrl ?? null,
        accentColor: user.accentColor,
        text,
        kind: 'user',
        createdAtMs: Date.now(),
      };
      room.messages.push(message);
      if (room.messages.length > MAX_CHAT_HISTORY) {
        room.messages.splice(0, room.messages.length - MAX_CHAT_HISTORY);
      }
      broadcast(room, { type: 'chat:message', message });
      return;
    }

    if (msg.type === 'reaction:send') {
      if (!ALLOWED_REACTIONS.has(msg.emoji)) return;
      broadcast(room, {
        type: 'reaction:burst',
        reaction: {
          id: `rx-${crypto.randomBytes(5).toString('hex')}`,
          emoji: msg.emoji,
          userName: user.name,
          createdAtMs: Date.now(),
        },
      });
      return;
    }

    if (msg.type === 'webrtc:start') {
      if (!canControlPlayback(room, user)) {
        sendJson(socket, { type: 'error', message: 'Host-only playback control is enabled.' });
        return;
      }
      const sourceLabel =
        (typeof msg.sourceLabel === 'string' ? msg.sourceLabel.trim().slice(0, 80) : '') ||
        'Live Desktop Audio';

      room.liveStream = {
        streamerUserId: user.id,
        streamerName: user.name,
        sourceLabel,
        hasVideo: Boolean(msg.hasVideo),
        startedAtMs: Date.now(),
      };
      broadcast(room, { type: 'webrtc:stream_updated', liveStream: room.liveStream });
      appendSystemMessage(room, `${user.name} started a live WebRTC broadcast (${sourceLabel})`);
      return;
    }

    if (msg.type === 'webrtc:stop') {
      if (room.liveStream && (room.liveStream.streamerUserId === user.id || user.id === room.hostUserId)) {
        const endedBy = room.liveStream.streamerName;
        room.liveStream = null;
        broadcast(room, { type: 'webrtc:stream_updated', liveStream: null });
        appendSystemMessage(room, `${endedBy} stopped the live WebRTC broadcast`);
      }
      return;
    }

    if (msg.type === 'webrtc:request_offer') {
      if (!room.liveStream || room.liveStream.streamerUserId === user.id) return;
      sendToUser(room, room.liveStream.streamerUserId, {
        type: 'webrtc:peer_join',
        fromUserId: user.id,
        fromUserName: user.name,
      });
      return;
    }

    if (msg.type === 'webrtc:offer') {
      if (typeof msg.toUserId !== 'string' || !msg.sdp || typeof msg.sdp.sdp !== 'string') return;
      if (msg.sdp.sdp.length > 24_000) return;
      sendToUser(room, msg.toUserId, {
        type: 'webrtc:offer',
        fromUserId: user.id,
        sdp: { type: msg.sdp.type, sdp: msg.sdp.sdp },
      });
      return;
    }

    if (msg.type === 'webrtc:answer') {
      if (typeof msg.toUserId !== 'string' || !msg.sdp || typeof msg.sdp.sdp !== 'string') return;
      if (msg.sdp.sdp.length > 24_000) return;
      sendToUser(room, msg.toUserId, {
        type: 'webrtc:answer',
        fromUserId: user.id,
        sdp: { type: msg.sdp.type, sdp: msg.sdp.sdp },
      });
      return;
    }

    if (msg.type === 'webrtc:ice') {
      if (typeof msg.toUserId !== 'string' || !msg.candidate || typeof msg.candidate.candidate !== 'string') {
        return;
      }
      if (msg.candidate.candidate.length > 4000) return;
      sendToUser(room, msg.toUserId, {
        type: 'webrtc:ice',
        fromUserId: user.id,
        candidate: {
          candidate: msg.candidate.candidate,
          sdpMid: msg.candidate.sdpMid ?? null,
          sdpMLineIndex: msg.candidate.sdpMLineIndex ?? null,
        },
      });
    }
  });

  socket.on('close', leaveCurrentRoom);
  socket.on('error', leaveCurrentRoom);
}

// Seed one open showcase room on boot so new visitors can immediately see or join a live room
getOrCreateRoom('LOUNGE', {
  name: 'Late Night Vinyl & Lo-Fi',
  isPublic: true,
  seedDefault: true,
});
