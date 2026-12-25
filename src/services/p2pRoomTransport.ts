import Peer, { type DataConnection } from 'peerjs';
import { sanitizeAvatarDataUrl } from '../lib/platformMeta';
import type {
  ChatMessage,
  ClientWsMessage,
  LiveStreamInfo,
  PlaybackState,
  ResolvedMediaDraft,
  RoomReaction,
  RoomSettings,
  RoomState,
  RoomUser,
  ServerWsMessage,
  TrackItem,
} from '../types';

const PEER_PREFIX = 'soundroom-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ACCENT_PALETTE = ['#F97316', '#38BDF8', '#34D399', '#A78BFA', '#F472B6', '#FBBF24'];

export function generateP2pRoomCode(): string {
  const bytes = new Uint8Array(6);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i += 1) {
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
}

export interface P2pTransportHandle {
  send: (payload: ClientWsMessage) => void;
  close: () => void;
}

interface PeerClientRecord {
  userId: string;
  userName: string;
  avatarUrl: string | null;
  accentColor: string;
  spotifyConnected: boolean;
  joinedAtMs: number;
  conn: DataConnection | null; // null = local host client
}

/**
 * Host-authoritative P2P room engine running directly inside the room creator's app.
 * Uses PeerJS signaling over WebRTC DataChannels so zero backend server is required.
 */
export function createP2pHostRoom(
  roomCode: string,
  initialSettings: { name?: string; isPublic?: boolean },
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

  const settings: RoomSettings = {
    name:
      (initialSettings.name || restored?.settings?.name || '').trim().slice(0, 60) ||
      `Room ${normalizedCode}`,
    isPublic: initialSettings.isPublic ?? restored?.settings?.isPublic ?? true,
    hostOnlyControls: Boolean(restored?.settings?.hostOnlyControls),
  };

  let hostUserId = '';
  let queue: TrackItem[] = Array.isArray(restored?.queue) ? restored.queue : [];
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
        settings: { ...settings },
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
  let closed = false;

  const sendToClient = (client: PeerClientRecord, msg: ServerWsMessage) => {
    if (closed) return;
    if (client.conn === null) {
      callbacks.onMessage(msg);
      return;
    }
    if (client.conn.open) {
      try {
        client.conn.send(msg);
      } catch {
        // Ignore transient send error on closing channel
      }
    }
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
      isHost: c.userId === hostUserId,
      spotifyConnected: c.spotifyConnected,
      joinedAtMs: c.joinedAtMs,
    }));

  const buildRoomState = (): RoomState => ({
    code: normalizedCode,
    settings: { ...settings },
    hostUserId,
    users: buildUsers(),
    queue: [...queue],
    playback: { ...playback },
    liveStream: liveStream ? { ...liveStream } : null,
    messages: [...messages],
    serverTimeMs: Date.now(),
  });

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

  const canControl = (userId: string) => !settings.hostOnlyControls || userId === hostUserId;

  const findClientByUserId = (userId: string): PeerClientRecord | undefined => {
    for (const client of clientsByPeerKey.values()) {
      if (client.userId === userId) return client;
    }
    return undefined;
  };

  const handleClientMessage = (
    peerKey: string,
    conn: DataConnection | null,
    msg: ClientWsMessage,
  ) => {
    if (closed) return;

    if (msg.type === 'sync:ping') {
      const target = clientsByPeerKey.get(peerKey);
      const pong: ServerWsMessage = {
        type: 'sync:pong',
        clientTimeMs: msg.clientTimeMs,
        serverTimeMs: Date.now(),
      };
      if (target) sendToClient(target, pong);
      else if (conn === null) callbacks.onMessage(pong);
      else if (conn.open) conn.send(pong);
      return;
    }

    if (msg.type === 'room:join') {
      const cleanName = (msg.userName || 'Listener').trim().slice(0, 32) || 'Listener';
      const client: PeerClientRecord = {
        userId: msg.userId,
        userName: cleanName,
        avatarUrl: sanitizeAvatarDataUrl(msg.avatarUrl),
        accentColor: hashColor(msg.userId),
        spotifyConnected: Boolean(msg.spotifyConnected),
        joinedAtMs: Date.now(),
        conn,
      };
      if (conn === null && !hostUserId) {
        hostUserId = msg.userId;
      } else if (!hostUserId) {
        hostUserId = msg.userId;
      }
      clientsByPeerKey.set(peerKey, client);

      sendToClient(client, { type: 'room:state', state: buildRoomState() });
      broadcast({ type: 'room:users', users: buildUsers(), hostUserId }, client.userId);
      if (conn !== null) {
        pushSystemMessage(`${client.userName} joined the room.`);
      }
      return;
    }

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
      const text = msg.text.trim().slice(0, 500);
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
      const emoji = msg.emoji.trim().slice(0, 8);
      if (!emoji) return;
      const reaction: RoomReaction = {
        id: randomId('rx'),
        emoji,
        userName: sender.userName,
        createdAtMs: Date.now(),
      };
      broadcast({ type: 'reaction:burst', reaction });
      return;
    }

    if (msg.type === 'room:settings') {
      if (sender.userId !== hostUserId) {
        sendToClient(sender, { type: 'error', message: 'Only the room host can change room settings.' });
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
      broadcast({ type: 'room:settings_updated', settings: { ...settings } });
      return;
    }

    if (msg.type === 'queue:add') {
      const draft: ResolvedMediaDraft = msg.track;
      const item: TrackItem = {
        id: randomId('trk'),
        ...draft,
        addedByUserId: sender.userId,
        addedByName: sender.userName,
        addedAtMs: Date.now(),
      };
      queue = [...queue, item];

      const shouldStart =
        !playback.currentTrackId || (Boolean(msg.playImmediately) && canControl(sender.userId));
      if (shouldStart) {
        playback = {
          currentTrackId: item.id,
          isPlaying: true,
          positionSec: 0,
          updatedAtMs: Date.now(),
        };
      }

      broadcast({
        type: 'queue:updated',
        queue: [...queue],
        playback: { ...playback },
        serverTimeMs: Date.now(),
      });
      return;
    }

    if (msg.type === 'queue:remove') {
      if (!canControl(sender.userId)) {
        sendToClient(sender, { type: 'error', message: 'Host-only controls are enabled.' });
        return;
      }
      const idx = queue.findIndex((t) => t.id === msg.trackId);
      if (idx === -1) return;
      queue = queue.filter((t) => t.id !== msg.trackId);
      if (playback.currentTrackId === msg.trackId) {
        const nextItem = queue[idx] ?? queue[0] ?? null;
        playback = {
          currentTrackId: nextItem ? nextItem.id : null,
          isPlaying: Boolean(nextItem),
          positionSec: 0,
          updatedAtMs: Date.now(),
        };
      }
      broadcast({
        type: 'queue:updated',
        queue: [...queue],
        playback: { ...playback },
        serverTimeMs: Date.now(),
      });
      return;
    }

    if (msg.type === 'queue:select') {
      if (!canControl(sender.userId)) {
        sendToClient(sender, { type: 'error', message: 'Host-only controls are enabled.' });
        return;
      }
      if (!queue.some((t) => t.id === msg.trackId)) return;
      playback = {
        currentTrackId: msg.trackId,
        isPlaying: true,
        positionSec: 0,
        updatedAtMs: Date.now(),
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: Date.now(),
      });
      return;
    }

    if (msg.type === 'queue:next') {
      if (msg.endedTrackId && playback.currentTrackId !== msg.endedTrackId) return;
      if (!msg.endedTrackId && !canControl(sender.userId)) return;
      if (queue.length === 0) return;
      const curIdx = queue.findIndex((t) => t.id === playback.currentTrackId);
      const nextItem = queue[curIdx + 1] ?? queue[0] ?? null;
      playback = {
        currentTrackId: nextItem ? nextItem.id : null,
        isPlaying: Boolean(nextItem && curIdx + 1 < queue.length),
        positionSec: 0,
        updatedAtMs: Date.now(),
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: Date.now(),
      });
      return;
    }

    if (msg.type === 'queue:prev') {
      if (!canControl(sender.userId) || queue.length === 0) return;
      const curIdx = queue.findIndex((t) => t.id === playback.currentTrackId);
      const prevIdx = curIdx > 0 ? curIdx - 1 : 0;
      const prevItem = queue[prevIdx] ?? null;
      playback = {
        currentTrackId: prevItem ? prevItem.id : null,
        isPlaying: Boolean(prevItem),
        positionSec: 0,
        updatedAtMs: Date.now(),
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: Date.now(),
      });
      return;
    }

    if (msg.type === 'playback:update') {
      if (!canControl(sender.userId)) {
        sendToClient(sender, {
          type: 'playback:sync',
          playback: { ...playback },
          serverTimeMs: Date.now(),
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
        positionSec: Math.max(0, Number.isFinite(msg.positionSec) ? msg.positionSec : 0),
        updatedAtMs: Date.now(),
      };
      broadcast({
        type: 'playback:sync',
        playback: { ...playback },
        serverTimeMs: Date.now(),
      });
      return;
    }

    // WebRTC live desktop audio signaling relay (runs over PeerJS DataChannel)
    if (msg.type === 'webrtc:start') {
      if (!canControl(sender.userId)) {
        sendToClient(sender, { type: 'error', message: 'Host-only controls are enabled.' });
        return;
      }
      liveStream = {
        streamerUserId: sender.userId,
        streamerName: sender.userName,
        sourceLabel: msg.sourceLabel.trim().slice(0, 60) || 'Desktop Audio',
        hasVideo: Boolean(msg.hasVideo),
        startedAtMs: Date.now(),
      };
      broadcast({ type: 'webrtc:stream_updated', liveStream: { ...liveStream } });
      pushSystemMessage(`${sender.userName} started a live WebRTC audio broadcast.`);
      return;
    }

    if (msg.type === 'webrtc:stop') {
      if (liveStream && (liveStream.streamerUserId === sender.userId || sender.userId === hostUserId)) {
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
      const target = findClientByUserId(msg.toUserId);
      if (target) {
        sendToClient(target, {
          type: 'webrtc:offer',
          fromUserId: sender.userId,
          sdp: msg.sdp,
        });
      }
      return;
    }

    if (msg.type === 'webrtc:answer') {
      const target = findClientByUserId(msg.toUserId);
      if (target) {
        sendToClient(target, {
          type: 'webrtc:answer',
          fromUserId: sender.userId,
          sdp: msg.sdp,
        });
      }
      return;
    }

    if (msg.type === 'webrtc:ice') {
      const target = findClientByUserId(msg.toUserId);
      if (target) {
        sendToClient(target, {
          type: 'webrtc:ice',
          fromUserId: sender.userId,
          candidate: msg.candidate,
        });
      }
    }
  };

  const peerOptions = {
    debug: 0,
    secure: true,
    pingInterval: 5000,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        {
          urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
          username: 'peerjs',
          credential: 'peerjsp',
        },
      ],
    },
  };

  const peer = new Peer(`${PEER_PREFIX}${normalizedCode}`, peerOptions);

  peer.on('open', () => {
    if (closed) return;
    callbacks.onOpen();
  });

  peer.on('connection', (conn) => {
    const peerKey = conn.peer;
    conn.on('data', (raw) => {
      if (!raw || typeof raw !== 'object') return;
      handleClientMessage(peerKey, conn, raw as ClientWsMessage);
    });
    const handleDisconnect = () => {
      const departed = clientsByPeerKey.get(peerKey);
      if (!departed) return;
      clientsByPeerKey.delete(peerKey);
      if (liveStream && liveStream.streamerUserId === departed.userId) {
        liveStream = null;
        broadcast({ type: 'webrtc:stream_updated', liveStream: null });
      }
      broadcast({ type: 'room:users', users: buildUsers(), hostUserId });
      pushSystemMessage(`${departed.userName} left the room.`);
    };
    conn.on('close', handleDisconnect);
    conn.on('error', handleDisconnect);
  });

  peer.on('error', (err) => {
    if (closed) return;
    const msg = err instanceof Error ? err.message : 'Unable to host P2P room.';
    callbacks.onError(msg);
  });

  peer.on('disconnected', () => {
    if (!closed && !peer.destroyed) {
      peer.reconnect();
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
      persistSnapshot();
      closed = true;
      for (const client of clientsByPeerKey.values()) {
        client.conn?.close();
      }
      clientsByPeerKey.clear();
      peer.destroy();
    },
  };
}

/**
 * Joins an existing P2P host-hosted room using its short room code.
 */
export function joinP2pHostedRoom(
  roomCode: string,
  callbacks: P2pTransportCallbacks,
): P2pTransportHandle {
  const normalizedCode = roomCode.trim().toUpperCase();
  const peer = new Peer({
    debug: 0,
    secure: true,
    pingInterval: 5000,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        {
          urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
          username: 'peerjs',
          credential: 'peerjsp',
        },
      ],
    },
  });
  let conn: DataConnection | null = null;
  let closed = false;
  let openedOnce = false;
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

  const dialHost = () => {
    if (closed || peer.destroyed) return;
    clearTimers();
    attempt += 1;

    connectTimeout = window.setTimeout(() => {
      if (!openedOnce && !closed) {
        if (attempt < 3) {
          conn?.close();
          dialHost();
          return;
        }
        callbacks.onError(
          `Could not connect to room ${normalizedCode}. Make sure both users are on v0.1.3+ and the host's room is open.`,
        );
        callbacks.onClose('timeout');
      }
    }, 8_000);

    conn = peer.connect(`${PEER_PREFIX}${normalizedCode}`, {
      reliable: true,
      serialization: 'json',
    });

    conn.on('open', () => {
      if (closed) return;
      openedOnce = true;
      clearTimers();
      callbacks.onOpen();
    });

    conn.on('data', (raw) => {
      if (closed || !raw || typeof raw !== 'object') return;
      callbacks.onMessage(raw as ServerWsMessage);
    });

    conn.on('close', () => {
      clearTimers();
      if (!closed && openedOnce) {
        callbacks.onError(`Host closed room ${normalizedCode}.`);
        callbacks.onClose('host-closed');
      }
    });

    conn.on('error', () => {
      clearTimers();
      if (!closed) {
        callbacks.onError(`Lost connection to room ${normalizedCode} host.`);
        callbacks.onClose('error');
      }
    });
  };

  peer.on('open', () => {
    if (closed) return;
    dialHost();
  });

  peer.on('error', (err) => {
    if (closed) return;
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (!openedOnce && attempt < 3 && rawMsg.includes('Could not connect to peer')) {
      clearTimers();
      retryTimer = window.setTimeout(dialHost, 1800);
      return;
    }
    clearTimers();
    const friendly = rawMsg.includes('Could not connect to peer')
      ? `Room ${normalizedCode} was not found. Make sure both users are on the latest Soundroom version (v0.1.3+) and the host's room is open.`
      : rawMsg;
    callbacks.onError(friendly);
    callbacks.onClose('peer-error');
  });

  return {
    send: (payload: ClientWsMessage) => {
      if (conn && conn.open) {
        try {
          conn.send(payload);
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
