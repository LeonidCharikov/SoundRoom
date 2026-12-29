import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Radio, RefreshCw, Square, Volume2 } from 'lucide-react';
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
  const [expanded, setExpanded] = useState(false);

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

        const barCount = expanded ? 24 : 16;
        const gap = expanded ? 6 : 4;
        const barWidth = (w - gap * (barCount - 1)) / barCount;

        for (let i = 0; i < barCount; i += 1) {
          const val = bins[i] ?? 0;
          const barHeight = Math.max(4, (val / 255) * h);
          const x = i * (barWidth + gap);
          const y = h - barHeight;
          ctx.fillStyle = i % 3 === 0 ? '#FB923C' : '#F97316';
          ctx.globalAlpha = 0.4 + (val / 255) * 0.6;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barHeight, 2);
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
  }, [activeStream, hasActiveVideo, expanded]);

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

  const statusText = isBroadcasting
    ? `${connectedListenerCount} tuned in · Audio only`
    : peerStatus === 'connected'
      ? 'P2P Connected · Live stereo'
      : peerStatus === 'failed'
        ? 'Connection failed'
        : 'Connecting...';

  return (
    <section className="relative flex flex-col bg-[var(--sr-bg-panel)] border border-[var(--sr-border)] rounded-xl overflow-hidden shrink-0">
      <audio ref={audioRef} autoPlay playsInline className="hidden" />

      {/* Expanded Viewport */}
      {expanded && (
        <div className="relative w-full aspect-video max-h-[42vh] bg-[#090A0D] overflow-hidden border-b border-[var(--sr-border)]">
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
                <canvas
                  ref={canvasRef}
                  width={384}
                  height={88}
                  className="w-full max-w-[384px] h-22"
                />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">
                    {isBroadcasting
                      ? 'Streaming desktop stereo audio live (Audio Only)'
                      : peerStatus === 'connected'
                        ? `Listening live to ${liveStream.streamerName}`
                        : 'Establishing direct WebRTC audio link...'}
                  </p>
                  <p className="text-xs text-[#9CA3AF]">
                    {isBroadcasting
                      ? 'Screen video is dropped automatically · Local monitor muted.'
                      : 'Direct low-latency peer-to-peer stereo stream (~128 kbps).'}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Live Audio Banner (default ~84px) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 min-h-[84px]">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className="w-14 h-14 rounded-lg bg-[var(--sr-accent-soft)] border border-[var(--sr-accent)]/35 flex items-center justify-center shrink-0">
            <Radio className="w-6 h-6 text-[var(--sr-accent)]" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-sm font-semibold text-[var(--sr-text-primary)] truncate">
                {liveStream.sourceLabel}
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--sr-accent-text)] shrink-0">
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[var(--sr-accent)]"
                  aria-hidden="true"
                />
                <span>LIVE</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--sr-text-muted)] mt-0.5">
              <span className="truncate">By {liveStream.streamerName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[var(--sr-text-secondary)]">
                {statusText}
              </span>
            </div>
          </div>

          {!expanded && !hasActiveVideo && (
            <canvas
              ref={canvasRef}
              width={132}
              height={36}
              className="hidden sm:block w-[132px] h-9 shrink-0"
            />
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {autoplayBlocked && !isBroadcasting && (
            <button
              type="button"
              onClick={handleUnlockAudio}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Listen Live</span>
            </button>
          )}

          {isBroadcasting ? (
            <button
              type="button"
              onClick={onStopBroadcast}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-md transition-colors whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onReconnect}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reconnect</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Compact</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Expand</span>
              </>
            )}
          </button>
        </div>
      </div>

      {reactions.length > 0 && (
        <div className="pointer-events-none absolute right-4 bottom-2 z-30 flex flex-col items-end gap-1">
          {reactions.map((rx) => (
            <div
              key={rx.id}
              className="animate-reaction flex items-center gap-1.5 text-sm font-medium drop-shadow"
            >
              <span className="text-lg" aria-hidden="true">
                {rx.emoji}
              </span>
              <span className="text-xs text-[var(--sr-text-primary)] bg-[var(--sr-bg-panel)]/90 px-1.5 py-0.5 rounded">
                {rx.userName}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
