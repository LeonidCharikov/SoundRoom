import { useCallback, useEffect, useRef, useState } from 'react';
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
  userId: string;
  userName: string;
  spotifyConnected: boolean;
}

export function useRoomSocket(options: UseRoomSocketOptions) {
  const { roomCode, roomName, isPublic, userId, userName, spotifyConnected } = options;

  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [reactions, setReactions] = useState<RoomReaction[]>([]);
  const [socketError, setSocketError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const latestProfileRef = useRef({ userId, userName, spotifyConnected, roomName, isPublic });
  const signalListenersRef = useRef<Set<(signal: WebRtcIncomingSignal) => void>>(new Set());

  latestProfileRef.current = { userId, userName, spotifyConnected, roomName, isPublic };

  const sendMessage = useCallback((payload: ClientWsMessage) => {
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

    const connect = () => {
      if (cancelled) return;
      cleanupTimers();
      setConnectionState(attemptRef.current === 0 ? 'connecting' : 'reconnecting');

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProtocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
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
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerWsMessage;
        } catch {
          return;
        }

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
  }, [roomCode]);

  useEffect(() => {
    if (connectionState !== 'connected') return;
    sendMessage({
      type: 'user:update',
      userName,
      spotifyConnected,
    });
  }, [connectionState, sendMessage, spotifyConnected, userName]);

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
