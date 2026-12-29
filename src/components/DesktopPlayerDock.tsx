import { useEffect, useRef, useState } from 'react';
import {
  Pause,
  Play,
  Radio,
  RefreshCw,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DEFAULT_TRACK_ART, formatDuration, getPlatformLabel } from '../lib/platformMeta';
import type { LiveStreamInfo, TrackItem } from '../types';

interface DesktopPlayerDockProps {
  track: TrackItem | null;
  liveStream: LiveStreamInfo | null;
  isBroadcasting: boolean;
  isPlaying: boolean;
  displayPos: number;
  durationSec: number;
  canControl: boolean;
  volume: number;
  muted: boolean;
  onTogglePlay: () => void;
  onSeek: (nextSec: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onResync: () => void;
  onVolumeChange: (nextVolume: number) => void;
  onToggleMute: () => void;
  onStopBroadcast: () => void;
}

export function DesktopPlayerDock({
  track,
  liveStream,
  isBroadcasting,
  isPlaying,
  displayPos,
  durationSec,
  canControl,
  volume,
  muted,
  onTogglePlay,
  onSeek,
  onPrev,
  onNext,
  onResync,
  onVolumeChange,
  onToggleMute,
  onStopBroadcast,
}: DesktopPlayerDockProps) {
  const [scrubPos, setScrubPos] = useState<number | null>(null);
  const isDraggingRef = useRef(false);
  const scrubPosRef = useRef<number | null>(null);

  useEffect(() => {
    isDraggingRef.current = false;
    scrubPosRef.current = null;
    setScrubPos(null);
  }, [track?.id]);

  const effectivePos = scrubPos !== null ? scrubPos : displayPos;
  const sliderMax = durationSec > 0 ? durationSec : Math.max(effectivePos + 10, 180);

  const commitScrub = () => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    const target = scrubPosRef.current;
    scrubPosRef.current = null;
    setScrubPos(null);
    if (target !== null) {
      onSeek(target);
    }
  };

  return (
    <footer className="h-[74px] shrink-0 bg-[#0B0C10] border-t border-white/[0.08] px-4 flex items-center justify-between gap-4 select-none z-20">
      {/* Left: Now Playing Metadata */}
      <div className="flex items-center gap-3 w-[220px] lg:w-[280px] min-w-0 shrink-0">
        {liveStream ? (
          <>
            <div className="w-11 h-11 rounded-md bg-[#1C1612] border border-[#F97316]/30 flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5 text-[#F97316]" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-white truncate">
                {liveStream.sourceLabel}
              </p>
              <p className="text-[11px] text-[#FB923C] truncate">
                WebRTC Live · {liveStream.streamerName}
              </p>
            </div>
          </>
        ) : track ? (
          <>
            <img
              src={track.artworkUrl || DEFAULT_TRACK_ART}
              alt={track.title}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-md object-cover bg-[#181B22] border border-white/[0.07] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-white truncate">{track.title}</p>
              <p className="text-[11px] text-[#9CA3AF] truncate">
                {track.artist} · {getPlatformLabel(track.platform)}
              </p>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={DEFAULT_TRACK_ART}
              alt=""
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-md object-cover opacity-40 border border-white/[0.06] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[#9CA3AF] truncate">No track loaded</p>
              <p className="text-[11px] text-[#6B7280] truncate">Queue media or start WebRTC</p>
            </div>
          </div>
        )}
      </div>

      {/* Center: Transport Controls + Scrubber */}
      <div className="flex-1 max-w-xl flex flex-col items-center gap-1.5 min-w-0">
        {liveStream ? (
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#D1D5DB]">
              {isBroadcasting
                ? 'Broadcasting live desktop audio to the room'
                : `Listening live to ${liveStream.streamerName} via WebRTC`}
            </span>
            {isBroadcasting && (
              <button
                type="button"
                onClick={onStopBroadcast}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-md transition-colors whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onPrev}
                disabled={!track || !canControl}
                aria-label="Previous track"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors disabled:opacity-30"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                disabled={!track || !canControl}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-8 h-8 inline-flex items-center justify-center rounded-full bg-white hover:bg-[#F97316] text-[#0B0C0F] transition-colors disabled:opacity-30"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current translate-x-[1px]" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={!track || !canControl}
                aria-label="Next track"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors disabled:opacity-30"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onResync}
                disabled={!track}
                title="Snap to room timestamp"
                aria-label="Sync now"
                className="ml-1 w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-[#FB923C] hover:bg-white/[0.06] transition-colors disabled:opacity-30"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="w-full flex items-center gap-2.5">
              <span className="font-mono text-[11px] tabular-nums text-[#6B7280] w-10 text-right shrink-0">
                {track?.platform === 'radio' ? 'RADIO' : formatDuration(effectivePos)}
              </span>
              <input
                type="range"
                aria-label="Playback position"
                min={0}
                max={track?.platform === 'radio' ? 100 : sliderMax}
                step={1}
                value={track?.platform === 'radio' ? 100 : Math.min(effectivePos, sliderMax)}
                disabled={!track || !canControl || track.platform === 'radio'}
                onPointerDown={() => {
                  isDraggingRef.current = true;
                }}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (isDraggingRef.current) {
                    scrubPosRef.current = next;
                    setScrubPos(next);
                  } else {
                    onSeek(next);
                  }
                }}
                onPointerUp={commitScrub}
                onPointerCancel={commitScrub}
                onBlur={commitScrub}
                className="flex-1 h-1 bg-white/15 rounded-full appearance-none cursor-pointer accent-[#F97316] disabled:opacity-40"
              />
              <span className="font-mono text-[11px] tabular-nums text-[#6B7280] w-10 shrink-0">
                {track?.platform === 'radio'
                  ? 'LIVE'
                  : durationSec > 0
                    ? formatDuration(durationSec)
                    : 'LIVE'}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Right: Volume Control */}
      <div className="hidden sm:flex items-center justify-end gap-2 w-[180px] lg:w-[220px] shrink-0">
        {!canControl && !liveStream && (
          <span className="text-[11px] text-[#6B7280] mr-1 whitespace-nowrap">Host lock</span>
        )}
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute' : 'Mute'}
          className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          {muted || volume === 0 ? (
            <VolumeX className="w-4 h-4" />
          ) : (
            <Volume2 className="w-4 h-4" />
          )}
        </button>
        <input
          type="range"
          aria-label="Master volume"
          min={0}
          max={100}
          value={muted ? 0 : volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
          className="w-24 h-1 bg-white/15 rounded-full appearance-none cursor-pointer accent-[#F97316]"
        />
      </div>
    </footer>
  );
}
