import { useCallback, useEffect, useRef, useState } from 'react';
import { getRtcConfig } from '../lib/iceConfig';
import type { ClientWsMessage, LiveStreamInfo } from '../types';
import type { WebRtcIncomingSignal } from './useRoomSocket';

const RTC_CONFIG: RTCConfiguration = getRtcConfig();

export type BroadcastCaptureMode = 'display_audio' | 'audio_input';

/**
 * Enable stereo music mode (~128 kbps) on the Opus audio payload in WebRTC SDP
 * so desktop audio (Apple Music, Spotify, TIDAL) sounds clear at minimal bandwidth.
 */
function enhanceOpusStereoSdp(sdp: string | undefined): string | undefined {
  if (!sdp) return sdp;
  const opusMatch = /a=rtpmap:(\d+)\s+opus\/48000\/2/i.exec(sdp);
  if (!opusMatch) return sdp;
  const pt = opusMatch[1];
  const fmtpRe = new RegExp(`(a=fmtp:${pt}\\s+[^\\r\\n]+)`, 'i');
  if (fmtpRe.test(sdp)) {
    return sdp.replace(fmtpRe, (line) => {
      let updated = line;
      if (!updated.includes('stereo=')) updated += ';stereo=1';
      if (!updated.includes('sprop-stereo=')) updated += ';sprop-stereo=1';
      if (!updated.includes('maxaveragebitrate=')) updated += ';maxaveragebitrate=128000';
      return updated;
    });
  }
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt}\\s+opus\\/48000\\/2[^\\r\\n]*)`, 'i'),
    `$1\r\na=fmtp:${pt} minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000`,
  );
}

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
          // Chromium/WebView2 requires video:true in the picker to unlock system/tab audio capture.
          // We request minimal 1fps video during the picker and immediately drop & stop the video
          // track so ZERO screen video is ever encoded or sent over the network.
          const captured = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: 1 },
              height: { ideal: 1 },
              frameRate: { max: 1 },
            },
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
              channelCount: 2,
            },
          });
          const audioTracks = captured.getAudioTracks();
          const videoTracks = captured.getVideoTracks();
          const rawLabel = videoTracks[0]?.label || audioTracks[0]?.label || '';

          if (audioTracks.length === 0) {
            for (const t of captured.getTracks()) t.stop();
            setStreamError(
              'No audio track was shared. Enable "Share tab audio" or "Share system audio" in the picker.',
            );
            return;
          }

          // Stop video capture right away so nobody sees your screen and zero video bandwidth is used
          for (const vt of videoTracks) {
            vt.stop();
          }

          stream = new MediaStream(audioTracks);
          sourceLabel = rawLabel ? `Audio Only: ${rawLabel}` : 'Live Desktop Audio (Audio Only)';
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
              channelCount: 2,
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

        const primaryTrack = stream.getAudioTracks()[0] ?? stream.getVideoTracks()[0];
        if (primaryTrack) {
          primaryTrack.addEventListener('ended', () => {
            stopBroadcast();
          });
        }

        sendSignal({
          type: 'webrtc:start',
          sourceLabel,
          hasVideo: false,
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

        for (const track of stream.getAudioTracks()) {
          const sender = pc.addTrack(track, stream);
          try {
            const params = sender.getParameters();
            if (params.encodings && params.encodings.length > 0) {
              params.encodings[0].maxBitrate = 128_000;
              void sender.setParameters(params).catch(() => {});
            }
          } catch {
            // Ignore browsers without sender bitrate tuning
          }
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
          const stereoOffer: RTCSessionDescriptionInit = {
            type: offer.type,
            sdp: enhanceOpusStereoSdp(offer.sdp),
          };
          await pc.setLocalDescription(stereoOffer);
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
