import { useCallback, useEffect, useRef, useState } from 'react';
import { isP2pHostMode, wsUrl } from '../lib/serverConfig';
import {
  createP2pHostRoom,
  joinP2pHostedRoom,
  type P2pTransportHandle,
} from '../services/p2pRoomTransport';
import type {
  ClientWsMessage,
  PendingJoinRequest,
  ResolvedMediaDraft,
  RoomReaction,
  RoomState,
  ServerWsMessage,
} from '../types';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export type JoinGateState =
  | {
      kind: 'passcode';
      reason: 'passcode' | 'invalid_passcode' | 'rate_limited';
      message: string;
    }
  | {
      kind: 'waiting';
      message: string;
    }
  | {
      kind: 'rejected';
      reason: string;
      message: string;
    };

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
  initialPasscode?: string | null;
  initialRequireApproval?: boolean;
  initialHostToken?: string;
  userId: string;
  userName: string;
  userAvatar: string | null;
  spotifyConnected: boolean;
  serverBaseUrl?: string;
  connectNonce?: number;
}

function getStoredHostToken(roomCode: string): string | undefined {
  try {
    return window.sessionStorage.getItem(`soundroom_host_token_${roomCode}`) || undefined;
  } catch {
    return undefined;
  }
}

function saveStoredHostToken(roomCode: string, token: string): void {
  try {
    window.sessionStorage.setItem(`soundroom_host_token_${roomCode}`, token);
  } catch {
    // Ignore storage errors
  }
}

export function useRoomSocket(options: UseRoomSocketOptions) {
  const {
    roomCode,
    roomName,
    isPublic,
    p2pRole = 'join',
    initialPasscode,
    initialRequireApproval,
    initialHostToken,
    userId,
    userName,
    userAvatar,
    spotifyConnected,
    serverBaseUrl,
    connectNonce = 0,
  } = options;

  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [connectionDetail, setConnectionDetail] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [reactions, setReactions] = useState<RoomReaction[]>([]);
  const [socketError, setSocketError] = useState<string | null>(null);
  const [pendingRequests, setPendingRequests] = useState<PendingJoinRequest[]>([]);
  const [joinGate, setJoinGate] = useState<JoinGateState | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const p2pRef = useRef<P2pTransportHandle | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const burstPingTimersRef = useRef<number[]>([]);
  const joinRetryTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const blockedRef = useRef(false);
  const passcodeRef = useRef<string | undefined>(initialPasscode ?? undefined);
  const hostTokenRef = useRef<string | undefined>(initialHostToken);
  const clockSamplesRef = useRef<Array<{ rtt: number; offset: number }>>([]);
  const hasCalibratedClockRef = useRef(false);

  const latestProfileRef = useRef({
    userId,
    userName,
    userAvatar,
    spotifyConnected,
    roomName,
    isPublic,
    initialPasscode,
    initialRequireApproval,
    initialHostToken,
  });
  const signalListenersRef = useRef<Set<(signal: WebRtcIncomingSignal) => void>>(new Set());

  latestProfileRef.current = {
    userId,
    userName,
    userAvatar,
    spotifyConnected,
    roomName,
    isPublic,
    initialPasscode,
    initialRequireApproval,
    initialHostToken,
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
      setConnectionDetail(null);
      setSocketError(null);
      setPendingRequests([]);
      setJoinGate(null);
      blockedRef.current = false;
      passcodeRef.current = undefined;
      hostTokenRef.current = undefined;
      return;
    }

    let cancelled = false;
    blockedRef.current = false;
    clockSamplesRef.current = [];
    hasCalibratedClockRef.current = false;
    setJoinGate(null);
    setPendingRequests([]);
    setRoomState(null);
    setConnectionDetail('Connecting to room...');

    passcodeRef.current = latestProfileRef.current.initialPasscode ?? undefined;
    const resolvedHostToken =
      latestProfileRef.current.initialHostToken ?? getStoredHostToken(roomCode);
    hostTokenRef.current = resolvedHostToken;
    if (resolvedHostToken) {
      saveStoredHostToken(roomCode, resolvedHostToken);
    }

    const clearJoinRetryTimer = () => {
      if (joinRetryTimerRef.current !== null) {
        window.clearInterval(joinRetryTimerRef.current);
        joinRetryTimerRef.current = null;
      }
    };

    const cleanupTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current !== null) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      for (const t of burstPingTimersRef.current) {
        window.clearTimeout(t);
      }
      burstPingTimersRef.current = [];
      clearJoinRetryTimer();
    };

    const scheduleClockCalibrationBurst = (sendPing: () => void) => {
      sendPing();
      for (const delay of [400, 1000, 2200]) {
        const timerId = window.setTimeout(() => {
          if (!cancelled) sendPing();
        }, delay);
        burstPingTimersRef.current.push(timerId);
      }
    };

    let p2pFallbackStarted = false;
    let admittedOnce = false;
    let sawExplicitGate = false;
    let lastP2pError: string | null = null;

    const startP2pTransport = (role: 'host' | 'join') => {
      if (cancelled) return;
      cleanupTimers();
      if (socketRef.current) {
        try {
          socketRef.current.close();
        } catch {
          // Ignore close errors
        }
        socketRef.current = null;
      }

      setConnectionState('connecting');
      setConnectionDetail(
        role === 'host' ? 'Opening peer-hosted room...' : `Connecting to room ${roomCode} host...`,
      );
      setSocketError(null);
      setJoinGate(null);
      const profile = latestProfileRef.current;

      const sendP2pJoinHandshake = () => {
        const currentProfile = latestProfileRef.current;
        // Keep the initial P2P room:join packet tiny and unchunked so DataChannel
        // handshakes never stall on large avatar payloads; full avatar syncs via user:update right after admission.
        const compactAvatar =
          currentProfile.userAvatar && currentProfile.userAvatar.length <= 4000
            ? currentProfile.userAvatar
            : null;
        p2pRef.current?.send({
          type: 'room:join',
          roomCode,
          roomName: currentProfile.roomName,
          isPublic: currentProfile.isPublic,
          userId: currentProfile.userId,
          userName: currentProfile.userName,
          avatarUrl: compactAvatar,
          spotifyConnected: currentProfile.spotifyConnected,
          passcode: passcodeRef.current,
        });
      };

      const callbacks = {
        onOpen: () => {
          if (cancelled) return;
          setConnectionState('connected');
          setSocketError(null);

          sendP2pJoinHandshake();
          const sendP2pPing = () => {
            p2pRef.current?.send({
              type: 'sync:ping',
              clientTimeMs: Date.now(),
            });
          };
          scheduleClockCalibrationBurst(sendP2pPing);

          // Retry room:join handshake briefly if the host DataChannel missed the initial frame
          if (role === 'join') {
            let joinRetries = 0;
            clearJoinRetryTimer();
            joinRetryTimerRef.current = window.setInterval(() => {
              if (cancelled || admittedOnce || sawExplicitGate) {
                clearJoinRetryTimer();
                return;
              }
              joinRetries += 1;
              if (joinRetries > 6) {
                clearJoinRetryTimer();
                setJoinGate({
                  kind: 'rejected',
                  reason: 'not_found',
                  message: `Connected to peer for room ${roomCode}, but the host did not respond. Ask the host to reopen the room and try again.`,
                });
                return;
              }
              sendP2pJoinHandshake();
            }, 1500);
          }

          pingTimerRef.current = window.setInterval(sendP2pPing, 10_000);
        },
        onMessage: handleServerMessage,
        onStatus: (status: string) => {
          if (cancelled) return;
          setConnectionDetail(status);
        },
        onClose: (reason?: string) => {
          cleanupTimers();
          if (cancelled) return;
          setConnectionState('disconnected');
          if (!admittedOnce && !sawExplicitGate && reason !== 'rejected') {
            setJoinGate({
              kind: 'rejected',
              reason: 'not_found',
              message:
                lastP2pError ||
                `Room ${roomCode} was not found. Make sure the host's room is open and check the room code.`,
            });
          }
        },
        onError: (message: string) => {
          if (cancelled) return;
          lastP2pError = message;
          setSocketError(message);
        },
      };

      const handle =
        role === 'host'
          ? createP2pHostRoom(
              roomCode,
              {
                name: profile.roomName,
                isPublic: profile.isPublic,
                passcode: profile.initialPasscode ?? null,
                requireApproval: profile.initialRequireApproval ?? false,
              },
              callbacks,
            )
          : joinP2pHostedRoom(roomCode, callbacks);

      p2pRef.current = handle;
    };

    const handleServerMessage = (msg: ServerWsMessage) => {
      if (cancelled) return;

      if (msg.type === 'sync:pong') {
        const now = Date.now();
        const rtt = Math.max(0, now - msg.clientTimeMs);
        // Ignore abnormally stalled packets (> 3s RTT) once we already have a good sample
        if (rtt > 3000 && hasCalibratedClockRef.current) return;
        const sampleOffset = msg.serverTimeMs + rtt / 2 - now;
        const samples = [...clockSamplesRef.current.slice(-5), { rtt, offset: sampleOffset }];
        clockSamplesRef.current = samples;
        // NTP-style lowest-RTT filter picks the least congested packet for tightest clock lock
        const best = samples.reduce((min, cur) => (cur.rtt < min.rtt ? cur : min), samples[0]);
        hasCalibratedClockRef.current = true;
        setClockOffsetMs(best.offset);
        return;
      }

      if (msg.type === 'room:host_token') {
        hostTokenRef.current = msg.hostToken;
        saveStoredHostToken(msg.roomCode, msg.hostToken);
        return;
      }

      if (msg.type === 'room:auth_required') {
        clearJoinRetryTimer();
        sawExplicitGate = true;
        setConnectionDetail(null);
        setRoomState(null);
        setJoinGate({
          kind: 'passcode',
          reason: msg.reason,
          message: msg.message,
        });
        return;
      }

      if (msg.type === 'room:waiting_approval') {
        clearJoinRetryTimer();
        sawExplicitGate = true;
        setConnectionDetail(null);
        setRoomState(null);
        setJoinGate({
          kind: 'waiting',
          message: msg.message,
        });
        return;
      }

      if (msg.type === 'room:rejected') {
        clearJoinRetryTimer();
        // If joining via web/relay server and the room doesn't exist there, automatically
        // fall back to Peer-Hosted P2P so Web users can join Desktop-hosted rooms seamlessly.
        if (
          msg.reason === 'not_found' &&
          !p2pRef.current &&
          !p2pFallbackStarted &&
          !hostTokenRef.current
        ) {
          p2pFallbackStarted = true;
          blockedRef.current = true;
          startP2pTransport('join');
          return;
        }
        sawExplicitGate = true;
        blockedRef.current = true;
        setConnectionDetail(null);
        setRoomState(null);
        setJoinGate({
          kind: 'rejected',
          reason: msg.reason,
          message: msg.message,
        });
        return;
      }

      if (msg.type === 'room:kicked') {
        clearJoinRetryTimer();
        sawExplicitGate = true;
        blockedRef.current = true;
        setConnectionDetail(null);
        setRoomState(null);
        setJoinGate({
          kind: 'rejected',
          reason: msg.banned ? 'banned' : 'kicked',
          message: msg.message,
        });
        return;
      }

      if (msg.type === 'room:pending_requests') {
        setPendingRequests(msg.requests);
        return;
      }

      if (msg.type === 'room:state') {
        clearJoinRetryTimer();
        admittedOnce = true;
        sawExplicitGate = false;
        setConnectionDetail(null);
        setJoinGate(null);
        if (!hasCalibratedClockRef.current) {
          setClockOffsetMs(msg.state.serverTimeMs - Date.now());
        }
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
        if (!hasCalibratedClockRef.current) {
          setClockOffsetMs(msg.serverTimeMs - Date.now());
        }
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
        if (!hasCalibratedClockRef.current) {
          setClockOffsetMs(msg.serverTimeMs - Date.now());
        }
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
      startP2pTransport(p2pRole);

      return () => {
        cancelled = true;
        cleanupTimers();
        if (p2pRef.current) {
          p2pRef.current.close();
          p2pRef.current = null;
        }
      };
    }

    // Relay Server / Web WebSocket mode (with automatic P2P fallback when joining desktop-hosted rooms)
    const connect = () => {
      if (cancelled || blockedRef.current) return;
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
            passcode: passcodeRef.current,
            hostToken: hostTokenRef.current,
          } satisfies ClientWsMessage),
        );

        const sendWsPing = () => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'sync:ping',
                clientTimeMs: Date.now(),
              } satisfies ClientWsMessage),
            );
          }
        };
        scheduleClockCalibrationBurst(sendWsPing);
        pingTimerRef.current = window.setInterval(sendWsPing, 10_000);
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
        if (cancelled || blockedRef.current || p2pFallbackStarted) {
          if (!p2pFallbackStarted) {
            setConnectionState('disconnected');
          }
          return;
        }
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
      if (p2pRef.current) {
        p2pRef.current.close();
        p2pRef.current = null;
      }
    };
  }, [roomCode, p2pRole, serverBaseUrl, connectNonce]);

  useEffect(() => {
    if (connectionState !== 'connected' || !roomState) return;
    sendMessage({
      type: 'user:update',
      userName,
      avatarUrl: userAvatar,
      spotifyConnected,
    });
  }, [connectionState, roomState !== null, sendMessage, spotifyConnected, userAvatar, userName]);

  const submitPasscode = useCallback(
    (passcode: string) => {
      if (!roomCode) return;
      const clean = passcode.trim().slice(0, 64);
      passcodeRef.current = clean;
      const profile = latestProfileRef.current;
      sendMessage({
        type: 'room:join',
        roomCode,
        roomName: profile.roomName,
        isPublic: profile.isPublic,
        userId: profile.userId,
        userName: profile.userName,
        avatarUrl: profile.userAvatar,
        spotifyConnected: profile.spotifyConnected,
        passcode: clean,
        hostToken: hostTokenRef.current,
      });
    },
    [roomCode, sendMessage],
  );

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
    (patch: {
      hostOnlyControls?: boolean;
      name?: string;
      isPublic?: boolean;
      isLocked?: boolean;
      requireApproval?: boolean;
      passcode?: string | null;
    }) => {
      sendMessage({ type: 'room:settings', ...patch });
    },
    [sendMessage],
  );

  const kickUser = useCallback(
    (targetUserId: string, ban = false) => {
      sendMessage({ type: 'room:kick', targetUserId, ban });
    },
    [sendMessage],
  );

  const approveJoin = useCallback(
    (requestId: string) => {
      sendMessage({ type: 'room:approve_join', requestId });
    },
    [sendMessage],
  );

  const denyJoin = useCallback(
    (requestId: string, ban = false) => {
      sendMessage({ type: 'room:deny_join', requestId, ban });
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
    connectionDetail,
    clockOffsetMs,
    reactions,
    socketError,
    pendingRequests,
    joinGate,
    sendRawSignal: sendMessage,
    subscribeWebRtcSignal,
    submitPasscode,
    addTrack,
    removeTrack,
    selectTrack,
    nextTrack,
    prevTrack,
    updatePlayback,
    updateSettings,
    kickUser,
    approveJoin,
    denyJoin,
    sendChat,
    sendReaction,
  };
}
