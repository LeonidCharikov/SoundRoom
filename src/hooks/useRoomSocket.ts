import { useCallback, useEffect, useRef, useState } from 'react';
import { isP2pHostMode, wsUrl } from '../lib/serverConfig';
import {
  createP2pHostRoom,
  joinP2pHostedRoom,
  type P2pTransportHandle,
} from '../services/p2pRoomTransport';
import type {
  ClientWsMessage,
  ResolvedMediaDraft,
  RoomReaction,
  RoomState,
  ServerWsMessage,
} from '../types';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export type WebRtcIncomingSignal =
  | { type: 'webrtc:peer_join'; fromUserId: string; fromUserName: string }
  | { type: 'webrtc:offer'; fromUserId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'webrtc:answer'; fromUserId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'webrtc:ice'; fromUserId: string; candidate: RTCIceCandidateInit };

interface UseRoomSocketOptions {
  roomCode: string | null;
  roomName?: string;
  isPublic?: boolean;
  p2pRole?: 'host' | 'join';
  userId: string;
  userName: string;
  userAvatar: string | null;
  spotifyConnected: boolean;
  serverBaseUrl?: string;
}

export function useRoomSocket(options: UseRoomSocketOptions) {
  const {
    roomCode,
    roomName,
    isPublic,
    p2pRole = 'join',
    userId,
    userName,
    userAvatar,
    spotifyConnected,
    serverBaseUrl,
  } = options;

  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [reactions, setReactions] = useState<RoomReaction[]>([]);
  const [socketError, setSocketError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const p2pRef = useRef<P2pTransportHandle | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const latestProfileRef = useRef({
    userId,
    userName,
    userAvatar,
    spotifyConnected,
    roomName,
    isPublic,
  });
  const signalListenersRef = useRef<Set<(signal: WebRtcIncomingSignal) => void>>(new Set());

  latestProfileRef.current = {
    userId,
    userName,
    userAvatar,
    spotifyConnected,
    roomName,
    isPublic,
  };

  const sendMessage = useCallback((payload: ClientWsMessage) => {
    if (p2pRef.current) {
      p2pRef.current.send(payload);
      return;
    }
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const subscribeWebRtcSignal = useCallback(
    (listener: (signal: WebRtcIncomingSignal) => void) => {
      signalListenersRef.current.add(listener);
      return () => {
        signalListenersRef.current.delete(listener);
      };
    },
    [],
  );

  useEffect(() => {
    if (!roomCode) {
      setRoomState(null);
      setConnectionState('disconnected');
      setSocketError(null);
      return;
    }

    let cancelled = false;

    const cleanupTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current !== null) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };

    const handleServerMessage = (msg: ServerWsMessage) => {
      if (cancelled) return;

      if (msg.type === 'sync:pong') {
        const now = Date.now();
        const rtt = Math.max(0, now - msg.clientTimeMs);
        const estimatedServerNow = msg.serverTimeMs + rtt / 2;
        setClockOffsetMs(estimatedServerNow - now);
        return;
      }

      if (msg.type === 'room:state') {
        setClockOffsetMs(msg.state.serverTimeMs - Date.now());
        setRoomState(msg.state);
        return;
      }

      if (msg.type === 'room:users') {
        setRoomState((prev) =>
          prev
            ? {
                ...prev,
                users: msg.users,
                hostUserId: msg.hostUserId,
              }
            : prev,
        );
        return;
      }

      if (msg.type === 'queue:updated') {
        setClockOffsetMs(msg.serverTimeMs - Date.now());
        setRoomState((prev) =>
          prev
            ? {
                ...prev,
                queue: msg.queue,
                playback: msg.playback,
                serverTimeMs: msg.serverTimeMs,
              }
            : prev,
        );
        return;
      }

      if (msg.type === 'playback:sync') {
        setClockOffsetMs(msg.serverTimeMs - Date.now());
        setRoomState((prev) =>
          prev
            ? {
                ...prev,
                playback: msg.playback,
                serverTimeMs: msg.serverTimeMs,
              }
            : prev,
        );
        return;
      }

      if (msg.type === 'room:settings_updated') {
        setRoomState((prev) =>
          prev
            ? {
                ...prev,
                settings: msg.settings,
              }
            : prev,
        );
        return;
      }

      if (msg.type === 'webrtc:stream_updated') {
        setRoomState((prev) =>
          prev
            ? {
                ...prev,
                liveStream: msg.liveStream,
              }
            : prev,
        );
        return;
      }

      if (
        msg.type === 'webrtc:peer_join' ||
        msg.type === 'webrtc:offer' ||
        msg.type === 'webrtc:answer' ||
        msg.type === 'webrtc:ice'
      ) {
        for (const listener of signalListenersRef.current) {
          listener(msg);
        }
        return;
      }

      if (msg.type === 'chat:message') {
        setRoomState((prev) => {
          if (!prev) return prev;
          if (prev.messages.some((m) => m.id === msg.message.id)) {
            return prev;
          }
          return {
            ...prev,
            messages: [...prev.messages.slice(-119), msg.message],
          };
        });
        return;
      }

      if (msg.type === 'reaction:burst') {
        setReactions((prev) => {
          if (prev.some((r) => r.id === msg.reaction.id)) return prev;
          return [...prev.slice(-14), msg.reaction];
        });
        window.setTimeout(() => {
          setReactions((prev) => prev.filter((r) => r.id !== msg.reaction.id));
        }, 2500);
        return;
      }

      if (msg.type === 'error') {
        setSocketError(msg.message);
        window.setTimeout(() => {
          setSocketError((cur) => (cur === msg.message ? null : cur));
        }, 4500);
      }
    };

    // Zero-setup Peer-Hosted mode for standalone desktop builds
    if (isP2pHostMode()) {
      setConnectionState('connecting');
      setSocketError(null);
      const profile = latestProfileRef.current;

      const callbacks = {
        onOpen: () => {
          if (cancelled) return;
          setConnectionState('connected');
          setSocketError(null);

          const currentProfile = latestProfileRef.current;
          p2pRef.current?.send({
            type: 'room:join',
            roomCode,
            roomName: currentProfile.roomName,
            isPublic: currentProfile.isPublic,
            userId: currentProfile.userId,
            userName: currentProfile.userName,
            avatarUrl: currentProfile.userAvatar,
            spotifyConnected: currentProfile.spotifyConnected,
          });
          p2pRef.current?.send({
            type: 'sync:ping',
            clientTimeMs: Date.now(),
          });

          pingTimerRef.current = window.setInterval(() => {
            p2pRef.current?.send({
              type: 'sync:ping',
              clientTimeMs: Date.now(),
            });
          }, 15_000);
        },
        onMessage: handleServerMessage,
        onClose: () => {
          cleanupTimers();
          if (cancelled) return;
          setConnectionState('disconnected');
        },
        onError: (message: string) => {
          if (cancelled) return;
          setSocketError(message);
        },
      };

      const handle =
        p2pRole === 'host'
          ? createP2pHostRoom(
              roomCode,
              { name: profile.roomName, isPublic: profile.isPublic },
              callbacks,
            )
          : joinP2pHostedRoom(roomCode, callbacks);

      p2pRef.current = handle;

      return () => {
        cancelled = true;
        cleanupTimers();
        handle.close();
        if (p2pRef.current === handle) {
          p2pRef.current = null;
        }
      };
    }

    // Relay Server / Web WebSocket mode
    const connect = () => {
      if (cancelled) return;
      cleanupTimers();
      setConnectionState(attemptRef.current === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(wsUrl('/ws'));
      socketRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        setConnectionState('connected');
        setSocketError(null);

        const profile = latestProfileRef.current;
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomCode,
            roomName: profile.roomName,
            isPublic: profile.isPublic,
            userId: profile.userId,
            userName: profile.userName,
            avatarUrl: profile.userAvatar,
            spotifyConnected: profile.spotifyConnected,
          } satisfies ClientWsMessage),
        );

        ws.send(
          JSON.stringify({
            type: 'sync:ping',
            clientTimeMs: Date.now(),
          } satisfies ClientWsMessage),
        );

        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'sync:ping',
                clientTimeMs: Date.now(),
              } satisfies ClientWsMessage),
            );
          }
        }, 15_000);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(String(event.data)) as ServerWsMessage;
          handleServerMessage(msg);
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = () => {
        cleanupTimers();
        if (cancelled) return;
        attemptRef.current += 1;
        setConnectionState('reconnecting');
        const delayMs = Math.min(8000, 1000 * Math.pow(1.6, attemptRef.current - 1));
        reconnectTimerRef.current = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      cleanupTimers();
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    };
  }, [roomCode, p2pRole, serverBaseUrl]);

  useEffect(() => {
    if (connectionState !== 'connected') return;
    sendMessage({
      type: 'user:update',
      userName,
      avatarUrl: userAvatar,
      spotifyConnected,
    });
  }, [connectionState, sendMessage, spotifyConnected, userAvatar, userName]);

  const addTrack = useCallback(
    (track: ResolvedMediaDraft, playImmediately = false) => {
      sendMessage({ type: 'queue:add', track, playImmediately });
    },
    [sendMessage],
  );

  const removeTrack = useCallback(
    (trackId: string) => {
      sendMessage({ type: 'queue:remove', trackId });
    },
    [sendMessage],
  );

  const selectTrack = useCallback(
    (trackId: string) => {
      sendMessage({ type: 'queue:select', trackId });
    },
    [sendMessage],
  );

  const nextTrack = useCallback(
    (endedTrackId?: string) => {
      sendMessage({ type: 'queue:next', endedTrackId });
    },
    [sendMessage],
  );

  const prevTrack = useCallback(() => {
    sendMessage({ type: 'queue:prev' });
  }, [sendMessage]);

  const updatePlayback = useCallback(
    (isPlaying: boolean, positionSec: number, trackId?: string) => {
      sendMessage({ type: 'playback:update', isPlaying, positionSec, trackId });
    },
    [sendMessage],
  );

  const updateSettings = useCallback(
    (patch: { hostOnlyControls?: boolean; name?: string; isPublic?: boolean }) => {
      sendMessage({ type: 'room:settings', ...patch });
    },
    [sendMessage],
  );

  const sendChat = useCallback(
    (text: string) => {
      sendMessage({ type: 'chat:send', text });
    },
    [sendMessage],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      sendMessage({ type: 'reaction:send', emoji });
    },
    [sendMessage],
  );

  return {
    roomState,
    connectionState,
    clockOffsetMs,
    reactions,
    socketError,
    sendRawSignal: sendMessage,
    subscribeWebRtcSignal,
    addTrack,
    removeTrack,
    selectTrack,
    nextTrack,
    prevTrack,
    updatePlayback,
    updateSettings,
    sendChat,
    sendReaction,
  };
}
