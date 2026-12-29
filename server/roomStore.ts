import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type {
  ChatMessage,
  ClientWsMessage,
  LiveStreamInfo,
  PendingJoinRequest,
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
const ROOM_CODE_LENGTH = 8;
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
const MAX_ROOM_USERS = 50;
const MAX_PENDING_APPROVALS = 20;
const MAX_PASSCODE_ATTEMPTS = 5;
const PASSCODE_LOCKOUT_MS = 60_000;
const MAX_AUDIO_FILES = 30;
const MAX_AUDIO_TTL_MS = 2 * 60 * 60 * 1000;

interface PasscodeDigest {
  salt: string;
  hash: string;
}

interface ConnectedClient {
  socket: WebSocket;
  user: RoomUser;
  ip: string;
  isVerifiedHost: boolean;
}

interface PendingApproval {
  requestId: string;
  socket: WebSocket;
  ip: string;
  userId: string;
  userName: string;
  avatarUrl: string | null;
  spotifyConnected: boolean;
  requestedAtMs: number;
}

interface FailedAuthRecord {
  failures: number;
  lockedUntilMs: number;
}

interface InternalRoom {
  code: string;
  settings: RoomSettings;
  hostUserId: string;
  hostToken: string;
  passcodeHash: PasscodeDigest | null;
  clients: Map<WebSocket, ConnectedClient>;
  pendingApprovals: Map<string, PendingApproval>;
  bannedUserIds: Set<string>;
  bannedIps: Set<string>;
  failedAuthByIp: Map<string, FailedAuthRecord>;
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

function sanitizePasscode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 64);
}

function hashPasscode(passcode: string): PasscodeDigest {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 32).toString('hex');
  return { salt, hash: derived };
}

function verifyPasscode(passcode: string, digest: PasscodeDigest): boolean {
  const derived = crypto.scryptSync(passcode, digest.salt, 32);
  const expected = Buffer.from(digest.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyTokenTimingSafe(provided: unknown, expected: string): boolean {
  if (typeof provided !== 'string' || !provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateHostToken(): string {
  return crypto.randomBytes(24).toString('base64url');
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
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, ROOM_CODE_LENGTH);
}

export function canAcceptUploadForRoom(code: string): boolean {
  const room = rooms.get(code);
  if (!room) return false;
  if (room.settings.isLocked) return false;
  return true;
}

function getEffectivePositionSec(playback: PlaybackState, nowMs: number): number {
  if (!playback.isPlaying) return Math.max(0, playback.positionSec);
  const elapsedSec = Math.max(0, (nowMs - playback.updatedAtMs) / 1000);
  return Math.max(0, playback.positionSec + elapsedSec);
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (/^(fc|fd|fe[89ab])[0-9a-f]{0,2}:/i.test(host)) {
    return true;
  }
  return false;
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
    'radio',
  ]);
  if (!allowedPlatforms.has(draft.platform)) return null;
  if (typeof draft.title !== 'string' || !draft.title.trim()) return null;

  const ALLOWED_EMBED_HOSTS = new Set([
    'www.youtube-nocookie.com',
    'www.youtube.com',
    'open.spotify.com',
    'embed.music.apple.com',
    'w.soundcloud.com',
  ]);

  const isSafeUrl = (value: string | null): string | null => {
    if (!value) return null;
    if (/^\/api\/audio\/[a-f0-9]{24}$/.test(value)) return value;
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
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
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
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
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
      const host = parsed.hostname.toLowerCase();
      if (isPrivateOrLoopbackHost(host)) return null;
      if (draft.platform === 'radio') {
        return parsed.toString();
      }
      if (!host.endsWith('.mzstatic.com')) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  };

  const audioUrl = isSafeAudioUrl(draft.audioUrl);
  if (draft.platform === 'radio' && !audioUrl) return null;

  return {
    platform: draft.platform,
    title: draft.title.trim().slice(0, 160),
    artist:
      (typeof draft.artist === 'string' ? draft.artist.trim() : 'Unknown').slice(0, 120) ||
      'Unknown',
    artworkUrl: isSafeUrl(draft.artworkUrl),
    sourceUrl: isSafeUrl(draft.sourceUrl) ?? '',
    externalId: String(draft.externalId ?? '').slice(0, 160),
    embedUrl: isSafeEmbedUrl(draft.embedUrl),
    spotifyUri:
      typeof draft.spotifyUri === 'string' &&
      /^spotify:(track|album|playlist|episode):[a-zA-Z0-9]{22}$/.test(draft.spotifyUri)
        ? draft.spotifyUri
        : null,
    audioUrl,
    durationSec:
      draft.platform === 'radio'
        ? null
        : typeof draft.durationSec === 'number' &&
            Number.isFinite(draft.durationSec) &&
            draft.durationSec > 0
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
  options?: {
    name?: string;
    isPublic?: boolean;
    hostUserId?: string;
    seedDefault?: boolean;
    passcode?: string | null;
    requireApproval?: boolean;
    isLocked?: boolean;
  },
): { room: InternalRoom; created: boolean } {
  const existing = rooms.get(code);
  if (existing) {
    existing.lastActivityMs = Date.now();
    return { room: existing, created: false };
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
  const cleanPasscode = sanitizePasscode(options?.passcode);

  const room: InternalRoom = {
    code,
    settings: {
      name: options?.name?.trim().slice(0, 60) || `Room ${code}`,
      isPublic: options?.isPublic ?? true,
      hostOnlyControls: false,
      isLocked: Boolean(options?.isLocked),
      hasPasscode: Boolean(cleanPasscode),
      requireApproval: Boolean(options?.requireApproval),
    },
    hostUserId: options?.hostUserId ?? '',
    hostToken: generateHostToken(),
    passcodeHash: cleanPasscode ? hashPasscode(cleanPasscode) : null,
    clients: new Map(),
    pendingApprovals: new Map(),
    bannedUserIds: new Set(),
    bannedIps: new Set(),
    failedAuthByIp: new Map(),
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
  return { room, created: true };
}

export function createRoomViaApi(input: {
  name?: string;
  isPublic?: boolean;
  seedDefault?: boolean;
  passcode?: string | null;
  requireApproval?: boolean;
  isLocked?: boolean;
}): { code: string; name: string; hostToken: string } {
  const code = generateRoomCode();
  const { room } = getOrCreateRoom(code, {
    name: input.name,
    isPublic: input.isPublic ?? true,
    seedDefault: input.seedDefault ?? false,
    passcode: input.passcode ?? null,
    requireApproval: input.requireApproval ?? false,
    isLocked: input.isLocked ?? false,
  });
  return { code: room.code, name: room.settings.name, hostToken: room.hostToken };
}

export function listPublicRooms(): PublicRoomSummary[] {
  const now = Date.now();
  const summaries: PublicRoomSummary[] = [];

  for (const room of rooms.values()) {
    if (!room.settings.isPublic || room.settings.isLocked) continue;
    if (room.clients.size === 0 && now - room.lastActivityMs > 30 * 60 * 1000) continue;

    const currentTrack =
      room.queue.find((t) => t.id === room.playback.currentTrackId) ?? room.queue[0] ?? null;

    const isProtected = room.settings.hasPasscode || room.settings.requireApproval;

    summaries.push({
      code: room.code,
      name: room.settings.name,
      listenerCount: room.clients.size,
      currentTrackTitle: isProtected ? null : currentTrack?.title ?? null,
      currentTrackArtist: isProtected ? null : currentTrack?.artist ?? null,
      currentTrackPlatform: isProtected ? null : currentTrack?.platform ?? null,
      artworkUrl: isProtected ? null : currentTrack?.artworkUrl ?? null,
      hasLiveStream: Boolean(room.liveStream),
      liveStreamerName: isProtected ? null : room.liveStream?.streamerName ?? null,
      hasPasscode: room.settings.hasPasscode,
      isLocked: room.settings.isLocked,
      requireApproval: room.settings.requireApproval,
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

function sendToVerifiedHosts(room: InternalRoom, payload: ServerWsMessage): void {
  const serialized = JSON.stringify(payload);
  for (const client of room.clients.values()) {
    if (client.isVerifiedHost && client.user.id === room.hostUserId && client.socket.readyState === 1) {
      client.socket.send(serialized);
    }
  }
}

function buildPendingRequests(room: InternalRoom): PendingJoinRequest[] {
  return Array.from(room.pendingApprovals.values()).map((entry) => ({
    requestId: entry.requestId,
    userId: entry.userId,
    userName: entry.userName,
    avatarUrl: entry.avatarUrl,
    requestedAtMs: entry.requestedAtMs,
  }));
}

function getUniqueUsers(room: InternalRoom): RoomUser[] {
  const byId = new Map<string, RoomUser>();
  for (const client of room.clients.values()) {
    byId.set(client.user.id, {
      ...client.user,
      isHost: client.isVerifiedHost && client.user.id === room.hostUserId,
    });
  }
  return Array.from(byId.values()).sort((a, b) => a.joinedAtMs - b.joinedAtMs);
}

function serializeRoomState(room: InternalRoom): RoomState {
  const now = Date.now();
  return {
    code: room.code,
    settings: { ...room.settings, hasPasscode: Boolean(room.passcodeHash) },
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

function canControlPlayback(room: InternalRoom, client: ConnectedClient): boolean {
  if (!room.settings.hostOnlyControls) return true;
  return client.isVerifiedHost && client.user.id === room.hostUserId;
}

function resolveSafeUserId(
  room: InternalRoom,
  requestedId: unknown,
  isVerifiedHost: boolean,
  socket: WebSocket,
): string {
  const candidate =
    typeof requestedId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(requestedId)
      ? requestedId
      : `u-${crypto.randomBytes(6).toString('hex')}`;

  if (isVerifiedHost) {
    return candidate;
  }

  // Non-host joiners can NEVER claim the room's hostUserId or an active member's ID
  if (room.hostUserId && candidate === room.hostUserId) {
    return `u-${crypto.randomBytes(6).toString('hex')}`;
  }
  for (const [existingSocket, existingClient] of room.clients.entries()) {
    if (existingSocket !== socket && existingClient.user.id === candidate) {
      return `u-${crypto.randomBytes(6).toString('hex')}`;
    }
  }
  return candidate;
}

export function attachRoomSocket(socket: WebSocket, clientIp = 'unknown'): void {
  let currentRoom: InternalRoom | null = null;
  let currentClient: ConnectedClient | null = null;
  let pendingRoom: InternalRoom | null = null;

  // Per-socket sliding-window rate limiter
  let windowStart = Date.now();
  let msgCount = 0;
  let iceWindowStart = Date.now();
  let iceCount = 0;

  const checkRateLimit = (msgType: string): boolean => {
    const now = Date.now();
    if (msgType === 'webrtc:ice') {
      if (now - iceWindowStart > 10_000) {
        iceWindowStart = now;
        iceCount = 0;
      }
      iceCount += 1;
      return iceCount <= 160;
    }
    if (now - windowStart > 10_000) {
      windowStart = now;
      msgCount = 0;
    }
    msgCount += 1;
    return msgCount <= 45;
  };

  const clearPendingForSocket = () => {
    if (!pendingRoom) return;
    let changed = false;
    for (const [reqId, entry] of pendingRoom.pendingApprovals.entries()) {
      if (entry.socket === socket) {
        pendingRoom.pendingApprovals.delete(reqId);
        changed = true;
      }
    }
    if (changed) {
      sendToVerifiedHosts(pendingRoom, {
        type: 'room:pending_requests',
        requests: buildPendingRequests(pendingRoom),
      });
    }
    pendingRoom = null;
  };

  const admitSocket = (
    room: InternalRoom,
    client: ConnectedClient,
    announceJoin: boolean,
    issueHostToken: boolean,
  ) => {
    room.clients.set(socket, client);
    room.lastActivityMs = Date.now();
    currentRoom = room;
    currentClient = client;

    if (issueHostToken && client.isVerifiedHost) {
      sendJson(socket, {
        type: 'room:host_token',
        roomCode: room.code,
        hostToken: room.hostToken,
      });
    }

    sendJson(socket, { type: 'room:state', state: serializeRoomState(room) });
    if (client.isVerifiedHost) {
      sendJson(socket, {
        type: 'room:pending_requests',
        requests: buildPendingRequests(room),
      });
    }
    broadcast(room, {
      type: 'room:users',
      users: getUniqueUsers(room),
      hostUserId: room.hostUserId,
    });

    if (announceJoin) {
      appendSystemMessage(room, `${client.user.name} joined the room`);
    }
  };

  const leaveCurrentRoom = () => {
    clearPendingForSocket();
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
          const remainingClients = Array.from(room.clients.values()).sort(
            (a, b) => a.user.joinedAtMs - b.user.joinedAtMs,
          );
          if (remainingClients.length > 0) {
            const nextHost = remainingClients[0];
            room.hostUserId = nextHost.user.id;
            room.hostToken = generateHostToken();
            nextHost.isVerifiedHost = true;
            nextHost.user.isHost = true;
            sendJson(nextHost.socket, {
              type: 'room:host_token',
              roomCode: room.code,
              hostToken: room.hostToken,
            });
            sendJson(nextHost.socket, {
              type: 'room:pending_requests',
              requests: buildPendingRequests(room),
            });
          }
          // If room is now empty, preserve room.hostToken & room.hostUserId so the host can
          // seamlessly reconnect to their own locked/passcode room.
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
    currentClient = null;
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
    if (!checkRateLimit(msg.type)) {
      return;
    }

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

      const safeName =
        (typeof msg.userName === 'string' ? msg.userName.trim().slice(0, 32) : '') || 'Listener';
      const safeAvatar = sanitizeAvatarUrl(msg.avatarUrl);
      const requestedUserId =
        typeof msg.userId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(msg.userId)
          ? msg.userId
          : '';

      const room = rooms.get(code);
      if (!room) {
        sendJson(socket, {
          type: 'room:rejected',
          roomCode: code,
          reason: 'not_found',
          message: `Room ${code} was not found on this server.`,
        });
        return;
      }
      room.lastActivityMs = Date.now();

      const hasValidHostToken = verifyTokenTimingSafe(msg.hostToken, room.hostToken);
      const isFirstUnclaimedHost =
        !room.hostUserId &&
        room.clients.size === 0 &&
        !room.settings.isLocked &&
        !room.passcodeHash &&
        !room.settings.requireApproval;
      const isVerifiedHost = hasValidHostToken || isFirstUnclaimedHost;

      if (!isVerifiedHost) {
        if (room.bannedIps.has(clientIp) || (requestedUserId && room.bannedUserIds.has(requestedUserId))) {
          sendJson(socket, {
            type: 'room:rejected',
            roomCode: room.code,
            reason: 'banned',
            message: 'You have been banned from this room by the host.',
          });
          return;
        }

        if (room.settings.isLocked) {
          sendJson(socket, {
            type: 'room:rejected',
            roomCode: room.code,
            reason: 'locked',
            message: 'This room is locked by the host and not accepting new listeners.',
          });
          return;
        }

        if (room.clients.size >= MAX_ROOM_USERS) {
          sendJson(socket, {
            type: 'room:rejected',
            roomCode: room.code,
            reason: 'full',
            message: 'This room has reached its listener limit.',
          });
          return;
        }

        if (room.passcodeHash) {
          const now = Date.now();
          const failRecord = room.failedAuthByIp.get(clientIp);
          if (failRecord && failRecord.lockedUntilMs > now) {
            sendJson(socket, {
              type: 'room:auth_required',
              roomCode: room.code,
              reason: 'rate_limited',
              message: 'Too many incorrect passcode attempts. Please wait a minute and try again.',
            });
            return;
          }

          const provided = sanitizePasscode(msg.passcode);
          if (!provided) {
            sendJson(socket, {
              type: 'room:auth_required',
              roomCode: room.code,
              reason: 'passcode',
              message: 'Enter the room passcode to join.',
            });
            return;
          }

          if (!verifyPasscode(provided, room.passcodeHash)) {
            const nextFailures = (failRecord?.failures ?? 0) + 1;
            const lockedUntilMs =
              nextFailures >= MAX_PASSCODE_ATTEMPTS ? now + PASSCODE_LOCKOUT_MS : 0;
            room.failedAuthByIp.set(clientIp, {
              failures: nextFailures >= MAX_PASSCODE_ATTEMPTS ? 0 : nextFailures,
              lockedUntilMs,
            });
            sendJson(socket, {
              type: 'room:auth_required',
              roomCode: room.code,
              reason: lockedUntilMs > 0 ? 'rate_limited' : 'invalid_passcode',
              message:
                lockedUntilMs > 0
                  ? 'Too many incorrect passcode attempts. Please wait a minute and try again.'
                  : 'Incorrect room passcode. Try again.',
            });
            return;
          }

          room.failedAuthByIp.delete(clientIp);
        }

        if (room.settings.requireApproval) {
          for (const [reqId, existingReq] of room.pendingApprovals.entries()) {
            if (existingReq.socket === socket) {
              room.pendingApprovals.delete(reqId);
            }
          }
          if (room.pendingApprovals.size >= MAX_PENDING_APPROVALS) {
            sendJson(socket, {
              type: 'room:rejected',
              roomCode: room.code,
              reason: 'full',
              message: 'Too many pending join requests right now. Try again shortly.',
            });
            return;
          }
          const safeGuestId = resolveSafeUserId(room, msg.userId, false, socket);
          const requestId = `req-${crypto.randomBytes(6).toString('hex')}`;
          room.pendingApprovals.set(requestId, {
            requestId,
            socket,
            ip: clientIp,
            userId: safeGuestId,
            userName: safeName,
            avatarUrl: safeAvatar,
            spotifyConnected: Boolean(msg.spotifyConnected),
            requestedAtMs: Date.now(),
          });
          pendingRoom = room;
          sendJson(socket, {
            type: 'room:waiting_approval',
            roomCode: room.code,
            message: 'Waiting for the room host to approve your join request...',
          });
          sendToVerifiedHosts(room, {
            type: 'room:pending_requests',
            requests: buildPendingRequests(room),
          });
          return;
        }
      }

      const safeUserId = resolveSafeUserId(room, msg.userId, isVerifiedHost, socket);
      if (isVerifiedHost) {
        room.hostUserId = safeUserId;
      }

      const alreadyPresent = Array.from(room.clients.values()).some(
        (c) => c.user.id === safeUserId,
      );

      const user: RoomUser = {
        id: safeUserId,
        name: safeName,
        avatarUrl: safeAvatar,
        accentColor: pickAccentColor(safeUserId),
        isHost: isVerifiedHost,
        spotifyConnected: Boolean(msg.spotifyConnected),
        joinedAtMs: Date.now(),
      };

      const clientRecord: ConnectedClient = {
        socket,
        user,
        ip: clientIp,
        isVerifiedHost,
      };

      admitSocket(room, clientRecord, !alreadyPresent, isVerifiedHost);
      return;
    }

    if (!currentRoom || !currentClient) {
      sendJson(socket, { type: 'error', message: 'Join a room first.' });
      return;
    }

    const room = currentRoom;
    const client = currentClient;
    const user = client.user;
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

    if (msg.type === 'room:approve_join') {
      if (!client.isVerifiedHost || user.id !== room.hostUserId) return;
      const req = room.pendingApprovals.get(msg.requestId);
      if (!req) return;
      room.pendingApprovals.delete(msg.requestId);
      sendToVerifiedHosts(room, {
        type: 'room:pending_requests',
        requests: buildPendingRequests(room),
      });

      if (
        req.socket.readyState !== 1 ||
        room.bannedIps.has(req.ip) ||
        room.bannedUserIds.has(req.userId)
      ) {
        return;
      }

      const safeGuestId = resolveSafeUserId(room, req.userId, false, req.socket);
      const guestUser: RoomUser = {
        id: safeGuestId,
        name: req.userName,
        avatarUrl: req.avatarUrl,
        accentColor: pickAccentColor(safeGuestId),
        isHost: false,
        spotifyConnected: req.spotifyConnected,
        joinedAtMs: Date.now(),
      };
      const guestClient: ConnectedClient = {
        socket: req.socket,
        user: guestUser,
        ip: req.ip,
        isVerifiedHost: false,
      };
      room.clients.set(req.socket, guestClient);
      // Notify guest via direct state push; guest's own socket closure picks up membership
      // via room.clients check on subsequent messages
      sendJson(req.socket, { type: 'room:state', state: serializeRoomState(room) });
      broadcast(room, {
        type: 'room:users',
        users: getUniqueUsers(room),
        hostUserId: room.hostUserId,
      });
      appendSystemMessage(room, `${guestUser.name} joined the room`);
      return;
    }

    if (msg.type === 'room:deny_join') {
      if (!client.isVerifiedHost || user.id !== room.hostUserId) return;
      const req = room.pendingApprovals.get(msg.requestId);
      if (!req) return;
      room.pendingApprovals.delete(msg.requestId);
      sendToVerifiedHosts(room, {
        type: 'room:pending_requests',
        requests: buildPendingRequests(room),
      });
      if (msg.ban) {
        room.bannedUserIds.add(req.userId);
        if (req.ip && req.ip !== 'unknown') room.bannedIps.add(req.ip);
      }
      sendJson(req.socket, {
        type: 'room:rejected',
        roomCode: room.code,
        reason: msg.ban ? 'banned' : 'denied',
        message: msg.ban
          ? 'Your request was declined and you were banned from this room.'
          : 'The room host declined your join request.',
      });
      return;
    }

    if (msg.type === 'room:kick') {
      if (!client.isVerifiedHost || user.id !== room.hostUserId) {
        sendJson(socket, { type: 'error', message: 'Only the room host can remove listeners.' });
        return;
      }
      if (msg.targetUserId === room.hostUserId) return;

      const targetClients: ConnectedClient[] = [];
      for (const c of room.clients.values()) {
        if (c.user.id === msg.targetUserId) {
          targetClients.push(c);
        }
      }
      if (targetClients.length === 0) return;

      const targetName = targetClients[0].user.name;
      for (const target of targetClients) {
        room.clients.delete(target.socket);
        if (msg.ban) {
          room.bannedUserIds.add(target.user.id);
          if (target.ip && target.ip !== 'unknown') room.bannedIps.add(target.ip);
        }
        sendJson(target.socket, {
          type: 'room:kicked',
          roomCode: room.code,
          banned: Boolean(msg.ban),
          message: msg.ban
            ? 'You were banned from this room by the host.'
            : 'You were removed from this room by the host.',
        });
        target.socket.close(4003, msg.ban ? 'Banned by host' : 'Removed by host');
      }

      if (room.liveStream?.streamerUserId === msg.targetUserId) {
        room.liveStream = null;
        broadcast(room, { type: 'webrtc:stream_updated', liveStream: null });
      }
      broadcast(room, {
        type: 'room:users',
        users: getUniqueUsers(room),
        hostUserId: room.hostUserId,
      });
      appendSystemMessage(
        room,
        msg.ban
          ? `${targetName} was banned by the host`
          : `${targetName} was removed by the host`,
      );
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
        Boolean(msg.playImmediately && canControlPlayback(room, client)) ||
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
      if (!canControlPlayback(room, client) && target.addedByUserId !== user.id) {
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
      if (!canControlPlayback(room, client)) {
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
      if (msg.endedTrackId && room.playback.currentTrackId !== msg.endedTrackId) {
        return;
      }
      if (!msg.endedTrackId && !canControlPlayback(room, client)) {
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
      if (!canControlPlayback(room, client)) {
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
      if (!canControlPlayback(room, client)) {
        const now = Date.now();
        sendJson(socket, { type: 'error', message: 'Host-only playback control is enabled.' });
        sendJson(socket, {
          type: 'playback:sync',
          playback: {
            ...room.playback,
            positionSec: getEffectivePositionSec(room.playback, now),
            updatedAtMs: now,
          },
          serverTimeMs: now,
        });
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
      if (!client.isVerifiedHost || user.id !== room.hostUserId) {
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
      if (typeof msg.isLocked === 'boolean') {
        room.settings.isLocked = msg.isLocked;
      }
      if (typeof msg.requireApproval === 'boolean') {
        room.settings.requireApproval = msg.requireApproval;
      }
      if ('passcode' in msg) {
        const cleanPasscode = sanitizePasscode(msg.passcode);
        room.passcodeHash = cleanPasscode ? hashPasscode(cleanPasscode) : null;
        room.settings.hasPasscode = Boolean(room.passcodeHash);
      }
      broadcast(room, {
        type: 'room:settings_updated',
        settings: { ...room.settings, hasPasscode: Boolean(room.passcodeHash) },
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
      if (!canControlPlayback(room, client)) {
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
      if (
        room.liveStream &&
        (room.liveStream.streamerUserId === user.id ||
          (client.isVerifiedHost && user.id === room.hostUserId))
      ) {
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
      if (
        typeof msg.toUserId !== 'string' ||
        !msg.candidate ||
        typeof msg.candidate.candidate !== 'string'
      ) {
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

  // Note: when a knocking guest is approved by the host in room:approve_join, their
  // socket is added to room.clients directly; synchronize closure refs lazily if needed.
  const originalOnMessage = socket.listeners('message').at(-1) as
    | ((rawData: unknown) => void)
    | undefined;
  if (originalOnMessage) {
    socket.off('message', originalOnMessage);
    socket.on('message', (rawData) => {
      if (!currentRoom && pendingRoom) {
        const promoted = pendingRoom.clients.get(socket);
        if (promoted) {
          currentRoom = pendingRoom;
          currentClient = promoted;
          pendingRoom = null;
        }
      }
      originalOnMessage(rawData);
    });
  }

  socket.on('close', leaveCurrentRoom);
  socket.on('error', leaveCurrentRoom);
}

// Seed one open showcase room on boot so new visitors can immediately see or join a live room
getOrCreateRoom('LOUNGE', {
  name: 'Late Night Vinyl & Lo-Fi',
  isPublic: true,
  seedDefault: true,
});
