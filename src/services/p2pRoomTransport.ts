import Peer, { type DataConnection } from 'peerjs';
import { getRtcConfig } from '../lib/iceConfig';
import { sanitizeAvatarDataUrl } from '../lib/platformMeta';
import {
  ALLOWED_REACTIONS,
  constantTimeEqual,
  sanitizePasscode,
  sanitizeTrackDraft,
} from '../lib/security';
import type {
  ChatMessage,
  ClientWsMessage,
  LiveStreamInfo,
  PendingJoinRequest,
  PlaybackState,
  RoomReaction,
  RoomSettings,
  RoomState,
  RoomUser,
  ServerWsMessage,
  TrackItem,
} from '../types';

const PEER_PREFIX = 'soundroom-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 8;
const ACCENT_PALETTE = ['#F97316', '#38BDF8', '#34D399', '#A78BFA', '#F472B6', '#FBBF24'];
const MAX_JSON_PACKET_BYTES = 12_000; // Safely under PeerJS JSON channel 16,300-byte MTU
const INITIAL_CHUNK_CHARS = 10_000;
const MAX_REASSEMBLED_BYTES = 256_000;
const MAX_QUEUE_SIZE = 100;
const MAX_ROOM_USERS = 50;
const MAX_PENDING_APPROVALS = 20;
const MAX_PASSCODE_ATTEMPTS = 5;
const PASSCODE_LOCKOUT_MS = 60_000;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const utf8Encoder = new TextEncoder();

interface ChunkEnvelope {
  __srChunk: true;
  id: string;
  i: number;
  n: number;
  d: string;
}

function isChunkEnvelope(raw: unknown): raw is ChunkEnvelope {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<ChunkEnvelope>;
  return (
    obj.__srChunk === true &&
    typeof obj.id === 'string' &&
    obj.id.length <= 32 &&
    typeof obj.i === 'number' &&
    typeof obj.n === 'number' &&
    typeof obj.d === 'string' &&
    obj.d.length <= MAX_JSON_PACKET_BYTES &&
    obj.n > 0 &&
    obj.n <= 24 &&
    obj.i >= 0 &&
    obj.i < obj.n
  );
}

function sendChunkedJson(conn: DataConnection, payload: unknown): void {
  const encoded = JSON.stringify(payload);
  if (utf8Encoder.encode(encoded).byteLength <= MAX_JSON_PACKET_BYTES) {
    conn.send(payload);
    return;
  }

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < encoded.length) {
    let end = Math.min(encoded.length, cursor + INITIAL_CHUNK_CHARS);
    while (
      end > cursor + 1 &&
      utf8Encoder.encode(encoded.slice(cursor, end)).byteLength > MAX_JSON_PACKET_BYTES
    ) {
      end = cursor + Math.floor((end - cursor) * 0.75);
    }
    chunks.push(encoded.slice(cursor, end));
    cursor = end;
  }

  const chunkId = randomId('chk');
  for (let i = 0; i < chunks.length; i += 1) {
    const frame: ChunkEnvelope = {
      __srChunk: true,
      id: chunkId,
      i,
      n: chunks.length,
      d: chunks[i],
    };
    conn.send(frame);
  }
}

function createPacketReceiver<T>(onPacket: (packet: T) => void): (raw: unknown) => void {
  const pending = new Map<
    string,
    { parts: (string | undefined)[]; received: number; totalChars: number; createdAt: number }
  >();

  return (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    if (!isChunkEnvelope(raw)) {
      onPacket(raw as T);
      return;
    }

    const now = Date.now();
    for (const [key, entry] of pending.entries()) {
      if (now - entry.createdAt > 20_000) {
        pending.delete(key);
      }
    }
    if (pending.size >= 16 && !pending.has(raw.id)) {
      return;
    }

    let entry = pending.get(raw.id);
    if (!entry) {
      entry = {
        parts: new Array<string | undefined>(raw.n),
        received: 0,
        totalChars: 0,
        createdAt: now,
      };
      pending.set(raw.id, entry);
    }

    if (entry.parts[raw.i] === undefined) {
      entry.totalChars += raw.d.length;
      if (entry.totalChars > MAX_REASSEMBLED_BYTES) {
        pending.delete(raw.id);
        return;
      }
      entry.parts[raw.i] = raw.d;
      entry.received += 1;
    }

    if (entry.received === raw.n) {
      pending.delete(raw.id);
      try {
        const parsed = JSON.parse(entry.parts.join('')) as T;
        if (parsed && typeof parsed === 'object') {
          onPacket(parsed);
        }
      } catch {
        // Ignore malformed reassembled payload
      }
    }
  };
}

export function generateP2pRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

function randomId(prefix: string): string {
  const part =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${part}`;
}

function hashColor(seed: string): string {
  let sum = 0;
  for (let i = 0; i < seed.length; i += 1) {
    sum = (sum * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ACCENT_PALETTE[sum % ACCENT_PALETTE.length];
}

export interface P2pTransportCallbacks {
  onOpen: () => void;
  onMessage: (message: ServerWsMessage) => void;
  onClose: (reason?: string) => void;
  onError: (message: string) => void;
  onStatus?: (status: string) => void;
}

export interface P2pTransportHandle {
  send: (payload: ClientWsMessage) => void;
  close: () => void;
}

interface PeerClientRecord {
  peerKey: string;
  userId: string;
  userName: string;
  avatarUrl: string | null;
  accentColor: string;
  spotifyConnected: boolean;
  joinedAtMs: number;
  conn: DataConnection | null; // null = local host client
}

interface PendingApprovalRecord {
  requestId: string;
  peerKey: string;
  userId: string;
  userName: string;
  avatarUrl: string | null;
  spotifyConnected: boolean;
  conn: DataConnection;
  requestedAtMs: number;
}

interface PeerRateState {
  windowStart: number;
  count: number;
  iceWindowStart: number;
  iceCount: number;
}

interface FailedAuthState {
  failures: number;
  lockedUntilMs: number;
}

export interface P2pInitialRoomSettings {
  name?: string;
  isPublic?: boolean;
  passcode?: string | null;
  requireApproval?: boolean;
  isLocked?: boolean;
}

/**
 * Host-authoritative P2P room engine running directly inside the room creator's app.
 * Enforces strict host identity, passcode/lock/approval access control, kick/ban,
 * input sanitization, and per-peer rate limiting before any room data or stream is shared.
 */
export function createP2pHostRoom(
  roomCode: string,
  initialSettings: P2pInitialRoomSettings,
  callbacks: P2pTransportCallbacks,
): P2pTransportHandle {
  const normalizedCode = roomCode.trim().toUpperCase();
  const snapshotKey = `soundroom_p2p_host_state_${normalizedCode}`;

  interface HostSnapshot {
    settings?: Partial<RoomSettings>;
    queue?: TrackItem[];
    playback?: Partial<PlaybackState>;
    messages?: ChatMessage[];
  }

  let restored: HostSnapshot | null = null;
  try {
    const raw = window.sessionStorage.getItem(snapshotKey);
    if (raw) {
      restored = JSON.parse(raw) as HostSnapshot;
    }
  } catch {
    restored = null;
  }

  let roomPasscode: string | null = sanitizePasscode(initialSettings.passcode);

  const settings: RoomSettings = {
    name:
      (initialSettings.name || restored?.settings?.name || '').trim().slice(0, 60) ||
      `Room ${normalizedCode}`,
    isPublic: initialSettings.isPublic ?? restored?.settings?.isPublic ?? false,
    hostOnlyControls: Boolean(restored?.settings?.hostOnlyControls),
    isLocked: initialSettings.isLocked ?? Boolean(restored?.settings?.isLocked),
    hasPasscode: Boolean(roomPasscode),
    requireApproval: initialSettings.requireApproval ?? Boolean(restored?.settings?.requireApproval),
  };

  let hostUserId = '';
  let queue: TrackItem[] = Array.isArray(restored?.queue) ? restored.queue.slice(0, MAX_QUEUE_SIZE) : [];
  let playback: PlaybackState = {
    currentTrackId:
      typeof restored?.playback?.currentTrackId === 'string' &&
      queue.some((t) => t.id === restored?.playback?.currentTrackId)
        ? restored.playback.currentTrackId
        : null,
    isPlaying: false,
    positionSec:
      typeof restored?.playback?.positionSec === 'number' &&
      Number.isFinite(restored.playback.positionSec)
        ? Math.max(0, restored.playback.positionSec)
        : 0,
    updatedAtMs: Date.now(),
  };
  let liveStream: LiveStreamInfo | null = null;
  let messages: ChatMessage[] = Array.isArray(restored?.messages)
    ? restored.messages.slice(-120)
    : [];

  const persistSnapshot = () => {
    try {
      const payload: HostSnapshot = {
        settings: { ...settings, hasPasscode: Boolean(roomPasscode) },
        queue: [...queue],
        playback: { ...playback },
        messages: messages.slice(-120),
      };
      window.sessionStorage.setItem(snapshotKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or restricted context errors
    }
  };

  const clientsByPeerKey = new Map<string, PeerClientRecord>();
  const pendingApprovals = new Map<string, PendingApprovalRecord>();
  const bannedPeerKeys = new Set<string>();
  const bannedUserIds = new Set<string>();
  const rateByPeerKey = new Map<string, PeerRateState>();
  const failedAuthByPeerKey = new Map<string, FailedAuthState>();
  const pendingOutboundByConn = new WeakMap<DataConnection, ServerWsMessage[]>();
  let closed = false;

  const deliverOnConn = (conn: DataConnection, msg: ServerWsMessage) => {
    if (closed) return;
    if (!conn.open) {
      const queued = pendingOutboundByConn.get(conn) ?? [];
      if (queued.length < 32) {
        queued.push(msg);
        pendingOutboundByConn.set(conn, queued);
      }
      return;
    }
    try {
      sendChunkedJson(conn, msg);
    } catch {
      // Ignore transient send error on closing channel
    }
  };

  const sendToClient = (client: PeerClientRecord, msg: ServerWsMessage) => {
    if (closed) return;
    if (client.conn === null) {
      callbacks.onMessage(msg);
      return;
    }
    deliverOnConn(client.conn, msg);
  };

  const sendToHost = (msg: ServerWsMessage) => {
    if (closed) return;
    callbacks.onMessage(msg);
  };

  const broadcast = (msg: ServerWsMessage, excludeUserId?: string) => {
    for (const client of clientsByPeerKey.values()) {
      if (excludeUserId && client.userId === excludeUserId) continue;
      sendToClient(client, msg);
    }
  };

  const buildUsers = (): RoomUser[] =>
    Array.from(clientsByPeerKey.values()).map((c) => ({
      id: c.userId,
      name: c.userName,
      avatarUrl: c.avatarUrl,
      accentColor: c.accentColor,
      isHost: c.conn === null && c.userId === hostUserId,
      spotifyConnected: c.spotifyConnected,
      joinedAtMs: c.joinedAtMs,
    }));

  const buildPendingRequests = (): PendingJoinRequest[] =>
    Array.from(pendingApprovals.values()).map((entry) => ({
      requestId: entry.requestId,
      userId: entry.userId,
      userName: entry.userName,
      avatarUrl: entry.avatarUrl,
      requestedAtMs: entry.requestedAtMs,
    }));

  const notifyHostPendingRequests = () => {
    sendToHost({
      type: 'room:pending_requests',
      requests: buildPendingRequests(),
    });
  };

  const getEffectivePlayback = (now = Date.now()): PlaybackState => {
    if (!playback.isPlaying) {
      return { ...playback, positionSec: Math.max(0, playback.positionSec), updatedAtMs: now };
    }
    const elapsed = Math.max(0, (now - playback.updatedAtMs) / 1000);
    return {
      ...playback,
      positionSec: Math.max(0, playback.positionSec + elapsed),
      updatedAtMs: now,
    };
  };

  const buildRoomState = (): RoomState => {
    const now = Date.now();
    return {
      code: normalizedCode,
      settings: { ...settings, hasPasscode: Boolean(roomPasscode) },
      hostUserId,
      users: buildUsers(),
      queue: [...queue],
      playback: getEffectivePlayback(now),
      liveStream: liveStream ? { ...liveStream } : null,
      messages: [...messages],
      serverTimeMs: now,
    };
  };

  const pushSystemMessage = (text: string) => {
    const sysMsg: ChatMessage = {
      id: randomId('msg'),
      userId: 'system',
      userName: 'Soundroom',
      accentColor: '#9CA3AF',
      text,
      kind: 'system',
      createdAtMs: Date.now(),
    };
    messages = [...messages.slice(-119), sysMsg];
    broadcast({ type: 'chat:message', message: sysMsg });
  };

  const isLocalHost = (sender: PeerClientRecord) =>
    sender.conn === null && sender.userId === hostUserId;

  const canControl = (sender: PeerClientRecord) =>
    !settings.hostOnlyControls || isLocalHost(sender);

  const findClientByUserId = (userId: string): PeerClientRecord | undefined => {
    for (const client of clientsByPeerKey.values()) {
      if (client.userId === userId) return client;
    }
    return undefined;
  };

  const resolveSafeRemoteUserId = (requestedId: unknown, peerKey: string): string => {
    const candidate =
      typeof requestedId === 'string' && SAFE_USER_ID_RE.test(requestedId)
        ? requestedId
        : randomId('guest');

    // Never allow a remote peer to impersonate the host or hijack an active user's ID
    if (candidate === hostUserId) {
      return randomId('guest');
    }
    for (const existing of clientsByPeerKey.values()) {
      if (existing.userId === candidate && existing.peerKey !== peerKey) {
        return randomId('guest');
      }
    }
    return candidate;
  };

  const checkRateLimit = (peerKey: string, msgType: ClientWsMessage['type']): boolean => {
    const now = Date.now();
    let state = rateByPeerKey.get(peerKey);
    if (!state) {
      state = { windowStart: now, count: 0, iceWindowStart: now, iceCount: 0 };
      rateByPeerKey.set(peerKey, state);
    }

    if (msgType === 'webrtc:ice') {
      if (now - state.iceWindowStart > 10_000) {
        state.iceWindowStart = now;
        state.iceCount = 0;
      }
      state.iceCount += 1;
      return state.iceCount <= 160;
    }

    if (now - state.windowStart > 10_000) {
      state.windowStart = now;
      state.count = 0;
    }
    state.count += 1;
    return state.count <= 45;
  };

  const closeConnSoon = (conn: DataConnection) => {
    window.setTimeout(() => {
      try {
        conn.close();
      } catch {
        // Ignore close errors
      }
    }, 180);
  };

  const admitClient = (record: PeerClientRecord, announceJoin: boolean) => {
    clientsByPeerKey.set(record.peerKey, record);
    sendToClient(record, { type: 'room:state', state: buildRoomState() });
    broadcast({ type: 'room:users', users: buildUsers(), hostUserId }, record.userId);
    if (announceJoin) {
      pushSystemMessage(`${record.userName} joined the room.`);
    }
  };

  const handleClientMessage = (
    peerKey: string,
    conn: DataConnection | null,
    msg: ClientWsMessage,
  ) => {
    if (closed || !msg || typeof msg.type !== 'string') return;

    // Rate-limit remote peers before parsing or dispatching
    if (conn !== null && !checkRateLimit(peerKey, msg.type)) {
      return;
    }

    if (msg.type === 'sync:ping') {
      const target = clientsByPeerKey.get(peerKey);
      const pong: ServerWsMessage = {
        type: 'sync:pong',
        clientTimeMs: typeof msg.clientTimeMs === 'number' ? msg.clientTimeMs : Date.now(),
        serverTimeMs: Date.now(),
      };
      if (target) sendToClient(target, pong);
      else if (conn === null) callbacks.onMessage(pong);
      else deliverOnConn(conn, pong);
      return;
    }

    if (msg.type === 'room:join') {
      const cleanName =
        (typeof msg.userName === 'string' ? msg.userName.trim().slice(0, 32) : '') || 'Listener';

      // Local host process joining its own room
      if (conn === null) {
        const localId =
          typeof msg.userId === 'string' && SAFE_USER_ID_RE.test(msg.userId)
            ? msg.userId
            : randomId('host');
        hostUserId = localId;
        const hostRecord: PeerClientRecord = {
          peerKey,
          userId: localId,
          userName: cleanName,
          avatarUrl: sanitizeAvatarDataUrl(msg.avatarUrl),
          accentColor: hashColor(localId),
          spotifyConnected: Boolean(msg.spotifyConnected),
          joinedAtMs: Date.now(),
          conn: null,
        };
        admitClient(hostRecord, false);
        notifyHostPendingRequests();
        return;
      }

      // Remote peer admission checks — ZERO room state is revealed until all gates pass
      const requestedUserId =
        typeof msg.userId === 'string' && SAFE_USER_ID_RE.test(msg.userId) ? msg.userId : '';

      if (bannedPeerKeys.has(peerKey) || (requestedUserId && bannedUserIds.has(requestedUserId))) {
        deliverOnConn(conn, {
          type: 'room:rejected',
          roomCode: normalizedCode,
          reason: 'banned',
          message: 'You have been banned from this room by the host.',
        });
        closeConnSoon(conn);
        return;
      }

      if (settings.isLocked && !clientsByPeerKey.has(peerKey)) {
        deliverOnConn(conn, {
          type: 'room:rejected',
          roomCode: normalizedCode,
          reason: 'locked',
          message: 'This room is locked by the host and not accepting new listeners.',
        });
        closeConnSoon(conn);
        return;
      }

      if (clientsByPeerKey.size >= MAX_ROOM_USERS && !clientsByPeerKey.has(peerKey)) {
        deliverOnConn(conn, {
          type: 'room:rejected',
          roomCode: normalizedCode,
          reason: 'full',
          message: 'This room has reached its listener limit.',
        });
        closeConnSoon(conn);
        return;
      }

      // Passcode check with brute-force lockout
      if (roomPasscode && !clientsByPeerKey.has(peerKey)) {
        const now = Date.now();
        const failState = failedAuthByPeerKey.get(peerKey);
        if (failState && failState.lockedUntilMs > now) {
          deliverOnConn(conn, {
            type: 'room:auth_required',
            roomCode: normalizedCode,
            reason: 'rate_limited',
            message: 'Too many incorrect passcode attempts. Please wait a minute and try again.',
          });
          return;
        }

        const provided = sanitizePasscode(msg.passcode);
        if (!provided) {
          deliverOnConn(conn, {
            type: 'room:auth_required',
            roomCode: normalizedCode,
            reason: 'passcode',
            message: 'Enter the room passcode to join.',
          });
          return;
        }

        if (!constantTimeEqual(provided, roomPasscode)) {
          const nextFailures = (failState?.failures ?? 0) + 1;
          const lockedUntilMs =
            nextFailures >= MAX_PASSCODE_ATTEMPTS ? now + PASSCODE_LOCKOUT_MS : 0;
          failedAuthByPeerKey.set(peerKey, {
            failures: nextFailures >= MAX_PASSCODE_ATTEMPTS ? 0 : nextFailures,
            lockedUntilMs,
          });
          deliverOnConn(conn, {
            type: 'room:auth_required',
            roomCode: normalizedCode,
            reason: lockedUntilMs > 0 ? 'rate_limited' : 'invalid_passcode',
            message:
              lockedUntilMs > 0
                ? 'Too many incorrect passcode attempts. Please wait a minute and try again.'
                : 'Incorrect room passcode. Try again.',
          });
          return;
        }

        failedAuthByPeerKey.delete(peerKey);
      }

      const safeUserId = resolveSafeRemoteUserId(msg.userId, peerKey);
      const safeAvatar = sanitizeAvatarDataUrl(msg.avatarUrl);

      // Host approval / knock-to-join waiting lobby
      if (settings.requireApproval && !clientsByPeerKey.has(peerKey)) {
        // Deduplicate if this peer already has a pending request
        for (const [reqId, existingReq] of pendingApprovals.entries()) {
          if (existingReq.peerKey === peerKey) {
            pendingApprovals.delete(reqId);
          }
        }
        if (pendingApprovals.size >= MAX_PENDING_APPROVALS) {
          deliverOnConn(conn, {
            type: 'room:rejected',
            roomCode: normalizedCode,
            reason: 'full',
            message: 'Too many pending join requests right now. Try again shortly.',
          });
          closeConnSoon(conn);
          return;
        }
        const requestId = randomId('req');
        pendingApprovals.set(requestId, {
          requestId,
          peerKey,
          userId: safeUserId,
          userName: cleanName,
          avatarUrl: safeAvatar,
          spotifyConnected: Boolean(msg.spotifyConnected),
          conn,
          requestedAtMs: Date.now(),
        });
        deliverOnConn(conn, {
          type: 'room:waiting_approval',
          roomCode: normalizedCode,
          message: 'Waiting for the room host to approve your join request...',
        });
        notifyHostPendingRequests();
        return;
      }

      const existingClient = clientsByPeerKey.get(peerKey);
      if (existingClient) {
        existingClient.userName = cleanName;
        if (safeAvatar) existingClient.avatarUrl = safeAvatar;
        existingClient.spotifyConnected = Boolean(msg.spotifyConnected);
        existingClient.conn = conn;
        sendToClient(existingClient, { type: 'room:state', state: buildRoomState() });
        return;
      }

      const client: PeerClientRecord = {
        peerKey,
        userId: safeUserId,
        userName: cleanName,
        avatarUrl: safeAvatar,
        accentColor: hashColor(safeUserId),
        spotifyConnected: Boolean(msg.spotifyConnected),
        joinedAtMs: Date.now(),
        conn,
      };
      admitClient(client, true);
      return;
    }

    // All remaining actions require an admitted room member
    const sender = clientsByPeerKey.get(peerKey);
    if (!sender) return;

    if (msg.type === 'user:update') {
      if (typeof msg.userName === 'string' && msg.userName.trim()) {
        sender.userName = msg.userName.trim().slice(0, 32);
      }
      if ('avatarUrl' in msg) {
        sender.avatarUrl = sanitizeAvatarDataUrl(msg.avatarUrl);
      }
      if (typeof msg.spotifyConnected === 'boolean') {
        sender.spotifyConnected = msg.spotifyConnected;
      }
      broadcast({ type: 'room:users', users: buildUsers(), hostUserId });
      return;
    }

    if (msg.type === 'chat:send') {
      const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 400) : '';
      if (!text) return;
      const chat: ChatMessage = {
        id: randomId('msg'),
        userId: sender.userId,
        userName: sender.userName,
        avatarUrl: sender.avatarUrl,
        accentColor: sender.accentColor,
        text,
        kind: 'user',
        createdAtMs: Date.now(),
      };
      messages = [...messages.slice(-119), chat];
      broadcast({ type: 'chat:message', message: chat });
      return;
    }

    if (msg.type === 'reaction:send') {
      if (typeof msg.emoji !== 'string' || !ALLOWED_REACTIONS.has(msg.emoji)) return;
      const reaction: RoomReaction = {
        id: randomId('rx'),
        emoji: msg.emoji,
        userName: sender.userName,
        createdAtMs: Date.now(),
      };
      broadcast({ type: 'reaction:burst', reaction });
      return;
    }

    if (msg.type === 'room:settings') {
      if (!isLocalHost(sender)) {
        sendToClient(sender, {
          type: 'error',
          message: 'Only the room host can change room settings.',
        });
        return;
      }
      if (typeof msg.hostOnlyControls === 'boolean') {
        settings.hostOnlyControls = msg.hostOnlyControls;
      }
      if (typeof msg.name === 'string' && msg.name.trim()) {
        settings.name = msg.name.trim().slice(0, 60);
      }
      if (typeof msg.isPublic === 'boolean') {
        settings.isPublic = msg.isPublic;
      }
      if (typeof msg.isLocked === 'boolean') {
        settings.isLocked = msg.isLocked;
      }
      if (typeof msg.requireApproval === 'boolean') {
        settings.requireApproval = msg.requireApproval;
      }
      if ('passcode' in msg) {
        roomPasscode = sanitizePasscode(msg.passcode);
        settings.hasPasscode = Boolean(roomPasscode);
      }
      broadcast({
        type: 'room:settings_updated',
        settings: { ...settings, hasPasscode: Boolean(roomPasscode) },
      });
      return;
    }

    if (msg.type === 'room:approve_join') {
      if (!isLocalHost(sender)) return;
      const req = pendingApprovals.get(msg.requestId);
      if (!req) return;
      pendingApprovals.delete(msg.requestId);
      notifyHostPendingRequests();

      if (!req.conn.open || bannedPeerKeys.has(req.peerKey) || bannedUserIds.has(req.userId)) {
        return;
      }

      const safeUserId = resolveSafeRemoteUserId(req.userId, req.peerKey);
      const client: PeerClientRecord = {
        peerKey: req.peerKey,
        userId: safeUserId,
        userName: req.userName,
        avatarUrl: req.avatarUrl,
        accentColor: hashColor(safeUserId),
        spotifyConnected: req.spotifyConnected,
        joinedAtMs: Date.now(),
        conn: req.conn,
      };
      admitClient(client, true);
      return;
    }

    if (msg.type === 'room:deny_join') {
      if (!isLocalHost(sender)) return;
      const req = pendingApprovals.get(msg.requestId);
      if (!req) return;
      pendingApprovals.delete(msg.requestId);
      notifyHostPendingRequests();

      if (msg.ban) {
        bannedPeerKeys.add(req.peerKey);
        bannedUserIds.add(req.userId);
      }
      deliverOnConn(req.conn, {
        type: 'room:rejected',
        roomCode: normalizedCode,
        reason: msg.ban ? 'banned' : 'denied',
        message: msg.ban
          ? 'Your request was declined and you were banned from this room.'
          : 'The room host declined your join request.',
      });
      closeConnSoon(req.conn);
      return;
    }

    if (msg.type === 'room:kick') {
      if (!isLocalHost(sender)) {
        sendToClient(sender, { type: 'error', message: 'Only the room host can remove listeners.' });
        return;
      }
      const target = findClientByUserId(msg.targetUserId);
      if (!target || target.conn === null || target.userId === hostUserId) return;

      clientsByPeerKey.delete(target.peerKey);
      if (msg.ban) {
        bannedPeerKeys.add(target.peerKey);
        bannedUserIds.add(target.userId);
      }
      if (liveStream && liveStream.streamerUserId === target.userId) {
        liveStream = null;
        broadcast({ type: 'webrtc:stream_updated', liveStream: null });
      }
      deliverOnConn(target.conn, {
        type: 'room:kicked',
        roomCode: normalizedCode,
        banned: Boolean(msg.ban),
        message: msg.ban
          ? 'You were banned from this room by the host.'
          : 'You were removed from this room by the host.',
      });
      closeConnSoon(target.conn);
      broadcast({ type: 'room:users', users: buildUsers(), hostUserId });
      pushSystemMessage(
        msg.ban
          ? `${target.userName} was banned by the host.`
          : `${target.userName} was removed by the host.`,
      );
      return;
    }

    if (msg.type === 'queue:add') {
      if (queue.length >= MAX_QUEUE_SIZE) {
        sendToClient(sender, { type: 'error', message: 'Queue limit reached (100 tracks).' });
        return;
      }
      const cleanDraft = sanitizeTrackDraft(msg.track);
      if (!cleanDraft) {
        sendToClient(sender, { type: 'error', message: 'Blocked invalid or untrusted media track.' });
        return;
      }
      const item: TrackItem = {
        id: randomId('trk'),
        ...cleanDraft,
        addedByUserId: sender.userId,
        addedByName: sender.userName,
        addedAtMs: Date.now(),
      };
      queue = [...queue, item];

      const shouldStart =
        !playback.currentTrackId || (Boolean(msg.playImmediately) && canControl(sender));
      if (shouldStart) {
        playback = {
          currentTrackId: item.id,
          isPlaying: true,
          positionSec: 0,
          updatedAtMs: Date.now(),
        };
      }

      const now = Date.now();
      broadcast({
        type: 'queue:updated',
        queue: [...queue],
        playback: getEffectivePlayback(now),
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'queue:remove') {
      const idx = queue.findIndex((t) => t.id === msg.trackId);
      if (idx === -1) return;
      const targetTrack = queue[idx];
      if (!canControl(sender) && targetTrack.addedByUserId !== sender.userId) {
        sendToClient(sender, { type: 'error', message: 'Host-only controls are enabled.' });
        return;
      }
      queue = queue.filter((t) => t.id !== msg.trackId);
      const now = Date.now();
      if (playback.currentTrackId === msg.trackId) {
        const nextItem = queue[idx] ?? queue[0] ?? null;
        playback = {
          currentTrackId: nextItem ? nextItem.id : null,
          isPlaying: Boolean(nextItem),
          positionSec: 0,
          updatedAtMs: now,
        };
      }
      broadcast({
        type: 'queue:updated',
        queue: [...queue],
        playback: getEffectivePlayback(now),
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'queue:select') {
      if (!canControl(sender)) {
        sendToClient(sender, { type: 'error', message: 'Host-only controls are enabled.' });
        return;
      }
      if (!queue.some((t) => t.id === msg.trackId)) return;
      const now = Date.now();
      playback = {
        currentTrackId: msg.trackId,
        isPlaying: true,
        positionSec: 0,
        updatedAtMs: now,
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'queue:next') {
      if (msg.endedTrackId && playback.currentTrackId !== msg.endedTrackId) return;
      if (!msg.endedTrackId && !canControl(sender)) return;
      if (queue.length === 0) return;
      const curIdx = queue.findIndex((t) => t.id === playback.currentTrackId);
      const nextItem = queue[curIdx + 1] ?? queue[0] ?? null;
      const now = Date.now();
      playback = {
        currentTrackId: nextItem ? nextItem.id : null,
        isPlaying: Boolean(nextItem && curIdx + 1 < queue.length),
        positionSec: 0,
        updatedAtMs: now,
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'queue:prev') {
      if (!canControl(sender) || queue.length === 0) return;
      const curIdx = queue.findIndex((t) => t.id === playback.currentTrackId);
      const prevIdx = curIdx > 0 ? curIdx - 1 : 0;
      const prevItem = queue[prevIdx] ?? null;
      const now = Date.now();
      playback = {
        currentTrackId: prevItem ? prevItem.id : null,
        isPlaying: Boolean(prevItem),
        positionSec: 0,
        updatedAtMs: now,
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: now,
      });
      return;
    }

    if (msg.type === 'playback:update') {
      const now = Date.now();
      if (!canControl(sender)) {
        sendToClient(sender, {
          type: 'playback:sync',
          playback: getEffectivePlayback(now),
          serverTimeMs: now,
        });
        return;
      }
      const nextTrackId =
        msg.trackId && queue.some((t) => t.id === msg.trackId)
          ? msg.trackId
          : playback.currentTrackId;
      playback = {
        currentTrackId: nextTrackId,
        isPlaying: Boolean(msg.isPlaying),
        positionSec: Math.max(0, Math.min(86_400, Number.isFinite(msg.positionSec) ? msg.positionSec : 0)),
        updatedAtMs: now,
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: now,
      });
      return;
    }

    // WebRTC live desktop audio signaling relay (admitted members only)
    if (msg.type === 'webrtc:start') {
      if (!canControl(sender)) {
        sendToClient(sender, { type: 'error', message: 'Host-only controls are enabled.' });
        return;
      }
      const sourceLabel =
        (typeof msg.sourceLabel === 'string' ? msg.sourceLabel.trim().slice(0, 60) : '') ||
        'Desktop Audio';
      liveStream = {
        streamerUserId: sender.userId,
        streamerName: sender.userName,
        sourceLabel,
        hasVideo: Boolean(msg.hasVideo),
        startedAtMs: Date.now(),
      };
      broadcast({ type: 'webrtc:stream_updated', liveStream: { ...liveStream } });
      pushSystemMessage(`${sender.userName} started a live WebRTC audio broadcast.`);
      return;
    }

    if (msg.type === 'webrtc:stop') {
      if (liveStream && (liveStream.streamerUserId === sender.userId || isLocalHost(sender))) {
        liveStream = null;
        broadcast({ type: 'webrtc:stream_updated', liveStream: null });
        pushSystemMessage(`${sender.userName} ended the live WebRTC broadcast.`);
      }
      return;
    }

    if (msg.type === 'webrtc:request_offer') {
      if (!liveStream || liveStream.streamerUserId === sender.userId) return;
      const streamer = findClientByUserId(liveStream.streamerUserId);
      if (streamer) {
        sendToClient(streamer, {
          type: 'webrtc:peer_join',
          fromUserId: sender.userId,
          fromUserName: sender.userName,
        });
      }
      return;
    }

    if (msg.type === 'webrtc:offer') {
      if (typeof msg.toUserId !== 'string' || !msg.sdp || typeof msg.sdp.sdp !== 'string') return;
      if (msg.sdp.sdp.length > 24_000) return;
      const target = findClientByUserId(msg.toUserId);
      if (target) {
        sendToClient(target, {
          type: 'webrtc:offer',
          fromUserId: sender.userId,
          sdp: { type: msg.sdp.type, sdp: msg.sdp.sdp },
        });
      }
      return;
    }

    if (msg.type === 'webrtc:answer') {
      if (typeof msg.toUserId !== 'string' || !msg.sdp || typeof msg.sdp.sdp !== 'string') return;
      if (msg.sdp.sdp.length > 24_000) return;
      const target = findClientByUserId(msg.toUserId);
      if (target) {
        sendToClient(target, {
          type: 'webrtc:answer',
          fromUserId: sender.userId,
          sdp: { type: msg.sdp.type, sdp: msg.sdp.sdp },
        });
      }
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
      const target = findClientByUserId(msg.toUserId);
      if (target) {
        sendToClient(target, {
          type: 'webrtc:ice',
          fromUserId: sender.userId,
          candidate: {
            candidate: msg.candidate.candidate,
            sdpMid: msg.candidate.sdpMid ?? null,
            sdpMLineIndex: msg.candidate.sdpMLineIndex ?? null,
          },
        });
      }
    }
  };

  const peerOptions = {
    debug: 0,
    secure: true,
    pingInterval: 5000,
    config: getRtcConfig(),
  };

  callbacks.onStatus?.('Opening peer-hosted room...');
  const peer = new Peer(`${PEER_PREFIX}${normalizedCode}`, peerOptions);
  let hostReconnectTimer: number | null = null;

  const clearHostReconnectTimer = () => {
    if (hostReconnectTimer !== null) {
      window.clearTimeout(hostReconnectTimer);
      hostReconnectTimer = null;
    }
  };

  const scheduleHostReconnect = () => {
    if (closed || peer.destroyed || hostReconnectTimer !== null) return;
    hostReconnectTimer = window.setTimeout(() => {
      hostReconnectTimer = null;
      if (closed || peer.destroyed || !peer.disconnected) return;
      try {
        peer.reconnect();
      } catch {
        // Retry again if signaling is momentarily offline
      }
      if (peer.disconnected) {
        scheduleHostReconnect();
      }
    }, 3000);
  };

  peer.on('open', () => {
    if (closed) return;
    clearHostReconnectTimer();
    callbacks.onOpen();
  });

  peer.on('connection', (conn) => {
    const peerKey = conn.peer;
    if (bannedPeerKeys.has(peerKey)) {
      const rejectBanned = () => {
        deliverOnConn(conn, {
          type: 'room:rejected',
          roomCode: normalizedCode,
          reason: 'banned',
          message: 'You have been banned from this room by the host.',
        });
        closeConnSoon(conn);
      };
      if (conn.open) rejectBanned();
      else conn.on('open', rejectBanned);
      return;
    }

    const receivePacket = createPacketReceiver<ClientWsMessage>((msg) => {
      handleClientMessage(peerKey, conn, msg);
    });

    const flushPendingOutbound = () => {
      const queued = pendingOutboundByConn.get(conn);
      if (!queued || queued.length === 0) return;
      pendingOutboundByConn.delete(conn);
      for (const msg of queued) {
        deliverOnConn(conn, msg);
      }
    };

    conn.on('open', flushPendingOutbound);
    if (conn.open) {
      flushPendingOutbound();
    }

    conn.on('data', (raw) => {
      receivePacket(raw);
    });

    const handleDisconnect = () => {
      let removedPending = false;
      for (const [reqId, req] of pendingApprovals.entries()) {
        if (req.peerKey === peerKey) {
          pendingApprovals.delete(reqId);
          removedPending = true;
        }
      }
      if (removedPending) {
        notifyHostPendingRequests();
      }

      const departed = clientsByPeerKey.get(peerKey);
      if (!departed) return;
      clientsByPeerKey.delete(peerKey);
      rateByPeerKey.delete(peerKey);
      if (liveStream && liveStream.streamerUserId === departed.userId) {
        liveStream = null;
        broadcast({ type: 'webrtc:stream_updated', liveStream: null });
      }
      broadcast({ type: 'room:users', users: buildUsers(), hostUserId });
      pushSystemMessage(`${departed.userName} left the room.`);
    };

    conn.on('close', handleDisconnect);
    conn.on('error', () => {
      if (!conn.open) {
        handleDisconnect();
      }
    });
  });

  peer.on('error', (err) => {
    if (closed) return;
    const msg = err instanceof Error ? err.message : 'Unable to host P2P room.';
    callbacks.onError(msg);
  });

  peer.on('disconnected', () => {
    if (!closed && !peer.destroyed) {
      try {
        peer.reconnect();
      } catch {
        // Ignore immediate reconnect errors
      }
      scheduleHostReconnect();
    }
  });

  return {
    send: (payload: ClientWsMessage) => {
      handleClientMessage('__host__', null, payload);
      if (
        payload.type === 'queue:add' ||
        payload.type === 'queue:remove' ||
        payload.type === 'queue:select' ||
        payload.type === 'queue:next' ||
        payload.type === 'queue:prev' ||
        payload.type === 'playback:update' ||
        payload.type === 'room:settings' ||
        payload.type === 'chat:send'
      ) {
        persistSnapshot();
      }
    },
    close: () => {
      if (closed) return;
      clearHostReconnectTimer();
      persistSnapshot();
      closed = true;
      for (const client of clientsByPeerKey.values()) {
        client.conn?.close();
      }
      for (const req of pendingApprovals.values()) {
        req.conn.close();
      }
      clientsByPeerKey.clear();
      pendingApprovals.clear();
      peer.destroy();
    },
  };
}

/**
 * Joins an existing P2P host-hosted room using its room code.
 */
export function joinP2pHostedRoom(
  roomCode: string,
  callbacks: P2pTransportCallbacks,
): P2pTransportHandle {
  const normalizedCode = roomCode.trim().toUpperCase();
  callbacks.onStatus?.('Connecting to peer signaling service...');

  const peer = new Peer({
    debug: 0,
    secure: true,
    pingInterval: 5000,
    config: getRtcConfig(),
  });
  let conn: DataConnection | null = null;
  let closed = false;
  let openedOnce = false;
  let rejectedOrKicked = false;
  let attempt = 0;
  let retryTimer: number | null = null;
  let connectTimeout: number | null = null;

  const clearTimers = () => {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (connectTimeout !== null) {
      window.clearTimeout(connectTimeout);
      connectTimeout = null;
    }
  };

  const failAndClose = (message: string, reason: string) => {
    if (closed) return;
    clearTimers();
    callbacks.onError(message);
    callbacks.onClose(reason);
  };

  const scheduleNextAttempt = (delayMs: number, fallbackMessage: string, fallbackReason: string) => {
    if (closed || openedOnce) return;
    clearTimers();
    if (attempt < 3) {
      callbacks.onStatus?.(`Retrying peer connection (${attempt + 1}/3)...`);
      retryTimer = window.setTimeout(dialHost, delayMs);
      return;
    }
    failAndClose(fallbackMessage, fallbackReason);
  };

  const dialHost = () => {
    if (closed || peer.destroyed) return;
    clearTimers();

    if (peer.disconnected) {
      try {
        peer.reconnect();
      } catch {
        // Ignore transient reconnect errors
      }
    }

    attempt += 1;
    callbacks.onStatus?.(
      attempt === 1
        ? `Connecting to room ${normalizedCode} host...`
        : `Negotiating peer connection (${attempt}/3)...`,
    );

    connectTimeout = window.setTimeout(() => {
      if (!openedOnce && !closed) {
        try {
          conn?.close();
        } catch {
          // Ignore close errors
        }
        scheduleNextAttempt(
          600,
          `Could not connect to room ${normalizedCode}. Make sure both users are on the latest Soundroom version, both use Peer Hosted mode, and the host's room is open.`,
          'timeout',
        );
      }
    }, 14_000);

    const nextConn = peer.connect(`${PEER_PREFIX}${normalizedCode}`, {
      reliable: true,
      serialization: 'json',
    });
    conn = nextConn;

    // Monitor underlying WebRTC ICE state so failed NAT traversal retries immediately
    const pc = nextConn.peerConnection;
    if (pc) {
      const handleIceFailure = () => {
        if (closed || openedOnce || conn !== nextConn) return;
        if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
          try {
            nextConn.close();
          } catch {
            // Ignore close errors
          }
          scheduleNextAttempt(
            1000,
            `Direct peer connection to room ${normalizedCode} was blocked by a network firewall/NAT. Try clicking Retry or use a shared Relay Server in Hosting settings.`,
            'ice-failed',
          );
        }
      };
      pc.addEventListener('iceconnectionstatechange', handleIceFailure);
      pc.addEventListener('connectionstatechange', handleIceFailure);
    }

    const receivePacket = createPacketReceiver<ServerWsMessage>((msg) => {
      if (closed) return;
      if (msg.type === 'room:rejected' || msg.type === 'room:kicked') {
        rejectedOrKicked = true;
      }
      callbacks.onMessage(msg);
    });

    nextConn.on('open', () => {
      if (closed || conn !== nextConn) return;
      openedOnce = true;
      clearTimers();
      callbacks.onStatus?.('Joining room...');
      callbacks.onOpen();
    });

    nextConn.on('data', (raw) => {
      if (closed || conn !== nextConn) return;
      receivePacket(raw);
    });

    nextConn.on('close', () => {
      if (conn !== nextConn) return;
      clearTimers();
      if (!closed && openedOnce) {
        if (!rejectedOrKicked) {
          callbacks.onError(`Host closed room ${normalizedCode}.`);
        }
        callbacks.onClose(rejectedOrKicked ? 'rejected' : 'host-closed');
      }
    });

    nextConn.on('error', () => {
      if (closed || conn !== nextConn || nextConn.open) return;
      clearTimers();
      if (!openedOnce) {
        scheduleNextAttempt(
          1000,
          `Could not connect to room ${normalizedCode} host.`,
          'error',
        );
        return;
      }
      if (!rejectedOrKicked) {
        callbacks.onError(`Lost connection to room ${normalizedCode} host.`);
      }
      callbacks.onClose('error');
    });
  };

  peer.on('open', () => {
    if (closed) return;
    dialHost();
  });

  peer.on('disconnected', () => {
    if (!closed && !openedOnce && !peer.destroyed) {
      try {
        peer.reconnect();
      } catch {
        // Ignore transient reconnect errors
      }
    }
  });

  peer.on('error', (err) => {
    if (closed) return;
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (!openedOnce && attempt < 3 && rawMsg.includes('Could not connect to peer')) {
      scheduleNextAttempt(
        1800,
        `Room ${normalizedCode} was not found. Make sure both users are on the latest Soundroom version and the host's room is open.`,
        'peer-error',
      );
      return;
    }
    const friendly = rawMsg.includes('Could not connect to peer')
      ? `Room ${normalizedCode} was not found. Make sure both users are on the latest Soundroom version and the host's room is open.`
      : rawMsg;
    failAndClose(friendly, 'peer-error');
  });

  return {
    send: (payload: ClientWsMessage) => {
      if (conn && conn.open) {
        try {
          sendChunkedJson(conn, payload);
        } catch {
          // Ignore send errors on closing channel
        }
      }
    },
    close: () => {
      if (closed) return;
      closed = true;
      clearTimers();
      conn?.close();
      peer.destroy();
    },
  };
}
