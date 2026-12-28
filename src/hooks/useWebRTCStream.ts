import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientWsMessage, LiveStreamInfo } from '../types';
import type { WebRtcIncomingSignal } from './useRoomSocket';

const RTC_CONFIG: RTCConfiguration = {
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
};

export type BroadcastCaptureMode = 'display_audio' | 'audio_input';

interface UseWebRTCStreamOptions {
  userId: string;
  liveStream: LiveStreamInfo | null;
  connected: boolean;
  sendSignal: (msg: ClientWsMessage) => void;
  subscribeSignal: (listener: (signal: WebRtcIncomingSignal) => void) => () => void;
}

export function useWebRTCStream({
  userId,
  liveStream,
  connected,
  sendSignal,
  subscribeSignal,
}: UseWebRTCStreamOptions) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [connectedListenerCount, setConnectedListenerCount] = useState(0);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [peerStatus, setPeerStatus] = useState<'idle' | 'connecting' | 'connected' | 'failed'>('idle');

  const localStreamRef = useRef<MediaStream | null>(null);
  const broadcasterPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const listenerPeerRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<WeakMap<RTCPeerConnection, RTCIceCandidateInit[]>>(new WeakMap());
  const isBroadcastingRef = useRef(false);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(pc);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(pc);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  const updateListenerCount = useCallback(() => {
    let activeCount = 0;
    for (const pc of broadcasterPeersRef.current.values()) {
      if (pc.connectionState === 'connected' || pc.connectionState === 'connecting') {
        activeCount += 1;
      }
    }
    setConnectedListenerCount(activeCount);
  }, []);

  const closeBroadcasterPeers = useCallback(() => {
    for (const pc of broadcasterPeersRef.current.values()) {
      pc.close();
    }
    broadcasterPeersRef.current.clear();
    setConnectedListenerCount(0);
  }, []);

  const closeListenerPeer = useCallback(() => {
    if (listenerPeerRef.current) {
      listenerPeerRef.current.close();
      listenerPeerRef.current = null;
    }
    setRemoteStream(null);
    setPeerStatus('idle');
  }, []);

  const stopBroadcast = useCallback(() => {
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    closeBroadcasterPeers();
    setLocalStream(null);
    if (isBroadcastingRef.current) {
      isBroadcastingRef.current = false;
      setIsBroadcasting(false);
      sendSignal({ type: 'webrtc:stop' });
    }
  }, [closeBroadcasterPeers, sendSignal]);

  const startBroadcast = useCallback(
    async (mode: BroadcastCaptureMode) => {
      setStreamError(null);

      if (!navigator.mediaDevices) {
        setStreamError('Live media capture requires HTTPS or a desktop browser context.');
        return;
      }

      try {
        let stream: MediaStream;
        let sourceLabel = 'Desktop Audio';

        if (mode === 'display_audio') {
          if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
            setStreamError('Screen & tab audio sharing is not supported in this browser.');
            return;
          }
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
          const audioTracks = stream.getAudioTracks();
          if (audioTracks.length === 0) {
            for (const t of stream.getTracks()) t.stop();
            setStreamError(
              'No audio track was shared. Enable "Share tab audio" or "Share system audio" in the picker.',
            );
            return;
          }
          sourceLabel = stream.getVideoTracks()[0]?.label
            ? `Live: ${stream.getVideoTracks()[0].label}`
            : 'Live System / Tab Audio';
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
            video: false,
          });
          sourceLabel = stream.getAudioTracks()[0]?.label || 'Live Audio Input';
        }

        // Stop any existing stream first
        if (localStreamRef.current) {
          for (const t of localStreamRef.current.getTracks()) t.stop();
        }
        closeBroadcasterPeers();
        closeListenerPeer();

        localStreamRef.current = stream;
        isBroadcastingRef.current = true;
        setLocalStream(stream);
        setIsBroadcasting(true);

        const primaryTrack = stream.getVideoTracks()[0] ?? stream.getAudioTracks()[0];
        if (primaryTrack) {
          primaryTrack.addEventListener('ended', () => {
            stopBroadcast();
          });
        }

        sendSignal({
          type: 'webrtc:start',
          sourceLabel,
          hasVideo: stream.getVideoTracks().length > 0,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setStreamError('Broadcast cancelled — permission was not granted.');
        } else {
          setStreamError(
            err instanceof Error ? err.message : 'Unable to capture live audio stream.',
          );
        }
      }
    },
    [closeBroadcasterPeers, closeListenerPeer, sendSignal, stopBroadcast],
  );

  // Handle incoming WebRTC signaling over WebSocket
  useEffect(() => {
    return subscribeSignal(async (signal) => {
      // Broadcaster creates an offer when a listener joins
      if (signal.type === 'webrtc:peer_join') {
        const stream = localStreamRef.current;
        if (!isBroadcastingRef.current || !stream) return;

        const existing = broadcasterPeersRef.current.get(signal.fromUserId);
        if (existing) existing.close();

        const pc = new RTCPeerConnection(RTC_CONFIG);
        broadcasterPeersRef.current.set(signal.fromUserId, pc);

        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            sendSignal({
              type: 'webrtc:ice',
              toUserId: signal.fromUserId,
              candidate: event.candidate.toJSON(),
            });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            broadcasterPeersRef.current.delete(signal.fromUserId);
          }
          updateListenerCount();
        };

        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            sendSignal({
              type: 'webrtc:offer',
              toUserId: signal.fromUserId,
              sdp: pc.localDescription.toJSON(),
            });
          }
        } catch {
          pc.close();
          broadcasterPeersRef.current.delete(signal.fromUserId);
        }
        updateListenerCount();
        return;
      }

      // Broadcaster receives answer from listener
      if (signal.type === 'webrtc:answer') {
        const pc = broadcasterPeersRef.current.get(signal.fromUserId);
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushPendingIce(pc);
        } catch {
          // Ignore stale SDP answers
        }
        return;
      }

      // Listener receives offer from broadcaster
      if (signal.type === 'webrtc:offer') {
        if (isBroadcastingRef.current) return;

        closeListenerPeer();
        setPeerStatus('connecting');

        const pc = new RTCPeerConnection(RTC_CONFIG);
        listenerPeerRef.current = pc;

        pc.ontrack = (event) => {
          const incoming = event.streams[0];
          if (incoming) {
            setRemoteStream(incoming);
            setPeerStatus('connected');
          }
        };

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            sendSignal({
              type: 'webrtc:ice',
              toUserId: signal.fromUserId,
              candidate: event.candidate.toJSON(),
            });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') setPeerStatus('connected');
          else if (pc.connectionState === 'failed') setPeerStatus('failed');
          else if (pc.connectionState === 'disconnected') setPeerStatus('connecting');
        };

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            sendSignal({
              type: 'webrtc:answer',
              toUserId: signal.fromUserId,
              sdp: pc.localDescription.toJSON(),
            });
          }
        } catch {
          setPeerStatus('failed');
        }
        return;
      }

      // Both sides exchange ICE candidates
      if (signal.type === 'webrtc:ice') {
        const targetPc = isBroadcastingRef.current
          ? broadcasterPeersRef.current.get(signal.fromUserId)
          : listenerPeerRef.current;
        if (!targetPc) return;
        if (!targetPc.remoteDescription) {
          const queued = pendingIceRef.current.get(targetPc) ?? [];
          queued.push(signal.candidate);
          pendingIceRef.current.set(targetPc, queued);
          return;
        }
        try {
          await targetPc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } catch {
          // Ignore stale ICE candidates
        }
      }
    });
  }, [closeListenerPeer, flushPendingIce, sendSignal, subscribeSignal, updateListenerCount]);

  // Automatically request WebRTC offer when someone else in the room is broadcasting
  useEffect(() => {
    if (!connected || !liveStream) {
      closeListenerPeer();
      return;
    }
    if (liveStream.streamerUserId === userId) {
      return;
    }

    setPeerStatus('connecting');
    sendSignal({ type: 'webrtc:request_offer' });

    return () => {
      closeListenerPeer();
    };
  }, [connected, liveStream?.streamerUserId, liveStream?.startedAtMs, userId, closeListenerPeer, sendSignal]);

  // Clean up media tracks & peers on unmount
  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) t.stop();
        localStreamRef.current = null;
      }
      for (const pc of broadcasterPeersRef.current.values()) pc.close();
      broadcasterPeersRef.current.clear();
      if (listenerPeerRef.current) {
        listenerPeerRef.current.close();
        listenerPeerRef.current = null;
      }
    };
  }, []);

  const reconnectStream = useCallback(() => {
    if (!liveStream || liveStream.streamerUserId === userId) return;
    closeListenerPeer();
    setPeerStatus('connecting');
    sendSignal({ type: 'webrtc:request_offer' });
  }, [closeListenerPeer, liveStream, sendSignal, userId]);

  const disconnectPeer = useCallback(
    (targetUserId: string) => {
      const pc = broadcasterPeersRef.current.get(targetUserId);
      if (pc) {
        pc.close();
        broadcasterPeersRef.current.delete(targetUserId);
        updateListenerCount();
      }
    },
    [updateListenerCount],
  );

  return {
    localStream,
    remoteStream,
    isBroadcasting,
    connectedListenerCount,
    peerStatus,
    streamError,
    startBroadcast,
    stopBroadcast,
    reconnectStream,
    disconnectPeer,
    clearStreamError: () => setStreamError(null),
  };
}
