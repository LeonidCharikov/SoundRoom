import { useEffect, useRef, useState } from 'react';
import { Radio, RefreshCw, Square, Volume2 } from 'lucide-react';
import { STAGE_AMBIENT_IMAGE } from '../lib/platformMeta';
import type { LiveStreamInfo, RoomReaction } from '../types';

interface WebRtcLiveStageProps {
  liveStream: LiveStreamInfo;
  isBroadcasting: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  connectedListenerCount: number;
  peerStatus: 'idle' | 'connecting' | 'connected' | 'failed';
  volume: number;
  muted: boolean;
  reactions: RoomReaction[];
  onStopBroadcast: () => void;
  onReconnect: () => void;
}

export function WebRtcLiveStage({
  liveStream,
  isBroadcasting,
  localStream,
  remoteStream,
  connectedListenerCount,
  peerStatus,
  volume,
  muted,
  reactions,
  onStopBroadcast,
  onReconnect,
}: WebRtcLiveStageProps) {
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeStream = isBroadcasting ? localStream : remoteStream;
  const hasActiveVideo = Boolean(
    activeStream && activeStream.getVideoTracks().some((t) => t.readyState === 'live'),
  );

  useEffect(() => {
    setAutoplayBlocked(false);

    if (videoRef.current) {
      videoRef.current.srcObject = hasActiveVideo ? activeStream : null;
      if (hasActiveVideo && activeStream) {
        videoRef.current.muted = isBroadcasting || muted;
        videoRef.current.volume = isBroadcasting || muted ? 0 : volume / 100;
        videoRef.current.play().catch(() => {
          if (!isBroadcasting) setAutoplayBlocked(true);
        });
      }
    }

    if (audioRef.current) {
      audioRef.current.srcObject = !hasActiveVideo && !isBroadcasting ? activeStream : null;
      if (!hasActiveVideo && !isBroadcasting && activeStream) {
        audioRef.current.muted = muted;
        audioRef.current.volume = muted ? 0 : volume / 100;
        audioRef.current.play().catch(() => setAutoplayBlocked(true));
      }
    }
  }, [activeStream, hasActiveVideo, isBroadcasting, muted, volume]);

  useEffect(() => {
    if (!activeStream || hasActiveVideo || !canvasRef.current) return;
    if (activeStream.getAudioTracks().length === 0) return;

    let rafId = 0;
    let audioCtx: AudioContext | null = null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(activeStream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.82;
      source.connect(analyser);

      const bins = new Uint8Array(analyser.frequencyBinCount);
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');

      const draw = () => {
        if (!ctx) return;
        analyser.getByteFrequencyData(bins);
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const barCount = 24;
        const gap = 6;
        const barWidth = (w - gap * (barCount - 1)) / barCount;

        for (let i = 0; i < barCount; i += 1) {
          const val = bins[i] ?? 0;
          const barHeight = Math.max(6, (val / 255) * h);
          const x = i * (barWidth + gap);
          const y = h - barHeight;
          ctx.fillStyle = i % 3 === 0 ? '#FB923C' : '#F97316';
          ctx.globalAlpha = 0.35 + (val / 255) * 0.65;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barHeight, 3);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        rafId = window.requestAnimationFrame(draw);
      };

      draw();
    } catch {
      // Ignore AudioContext restriction prior to interaction
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (audioCtx) audioCtx.close().catch(() => {});
    };
  }, [activeStream, hasActiveVideo]);

  const handleUnlockAudio = () => {
    setAutoplayBlocked(false);
    if (videoRef.current && hasActiveVideo) {
      videoRef.current.muted = false;
      videoRef.current.volume = volume / 100;
      videoRef.current.play().catch(() => {});
    }
    if (audioRef.current && !hasActiveVideo) {
      audioRef.current.muted = false;
      audioRef.current.volume = volume / 100;
      audioRef.current.play().catch(() => {});
    }
  };

  return (
    <section className="flex flex-col bg-[#14171F] border border-white/[0.08] rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-b border-white/[0.07] bg-[#111319]">
        <div className="flex items-center gap-2 text-xs text-[#9CA3AF] min-w-0">
          <Radio className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
          <span className="font-semibold text-white truncate">{liveStream.sourceLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">By {liveStream.streamerName}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap text-[#FB923C]">
            {isBroadcasting
              ? `${connectedListenerCount} tuned in`
              : peerStatus === 'connected'
                ? 'P2P Connected'
                : peerStatus === 'failed'
                  ? 'Connection failed'
                  : 'Connecting...'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isBroadcasting ? (
            <button
              type="button"
              onClick={onStopBroadcast}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-md transition-colors whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onReconnect}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.08] rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reconnect</span>
            </button>
          )}
        </div>
      </div>

      <div className="relative w-full aspect-video max-h-[52vh] bg-[#090A0D] overflow-hidden">
        {hasActiveVideo ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={isBroadcasting || muted}
            className="w-full h-full object-contain bg-black"
          />
        ) : (
          <div className="relative w-full h-full flex flex-col items-center justify-center p-6">
            <img
              src={STAGE_AMBIENT_IMAGE}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-30"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090A0D] via-[#090A0D]/75 to-[#090A0D]/55" />
            <div className="relative z-10 flex flex-col items-center text-center max-w-md w-full gap-4">
              <canvas ref={canvasRef} width={384} height={88} className="w-full max-w-[384px] h-22" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">
                  {isBroadcasting
                    ? 'Streaming desktop stereo audio live'
                    : peerStatus === 'connected'
                      ? `Listening live to ${liveStream.streamerName}`
                      : 'Establishing direct WebRTC audio link...'}
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  {isBroadcasting
                    ? 'Local monitor is muted automatically to prevent echo.'
                    : 'Direct low-latency peer-to-peer stereo stream.'}
                </p>
              </div>
            </div>
          </div>
        )}

        <audio ref={audioRef} autoPlay playsInline className="hidden" />

        {autoplayBlocked && !isBroadcasting && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#090A0D]/80 backdrop-blur-sm">
            <button
              type="button"
              onClick={handleUnlockAudio}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors"
            >
              <Volume2 className="w-4 h-4" />
              <span>Listen to Live WebRTC Audio</span>
            </button>
          </div>
        )}

        <div className="pointer-events-none absolute right-4 bottom-3 z-30 flex flex-col items-end gap-1.5">
          {reactions.map((rx) => (
            <div
              key={rx.id}
              className="animate-reaction flex items-center gap-1.5 text-sm font-medium text-white drop-shadow"
            >
              <span className="text-xl" aria-hidden="true">
                {rx.emoji}
              </span>
              <span className="text-xs text-white/80">{rx.userName}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
