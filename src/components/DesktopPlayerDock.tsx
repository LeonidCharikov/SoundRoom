import { useEffect, useRef, useState } from 'react';
import {
  Lock,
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
  hostOnlyControls?: boolean;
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
  hostOnlyControls = false,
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
  const isRadio = track?.platform === 'radio';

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
    <footer className="h-[74px] shrink-0 bg-[var(--sr-bg-shell)] border-t border-[var(--sr-border)] px-4 flex items-center justify-between gap-4 select-none z-20">
      {/* Left: Now Playing Metadata */}
      <div className="flex items-center gap-3 w-[210px] lg:w-[276px] min-w-0 shrink-0">
        {liveStream ? (
          <>
            <div className="w-11 h-11 rounded-md bg-[var(--sr-accent-soft)] border border-[var(--sr-accent)]/35 flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5 text-[var(--sr-accent)]" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--sr-text-primary)] truncate">
                {liveStream.sourceLabel}
              </p>
              <p className="text-[11px] text-[var(--sr-accent-text)] truncate">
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
              className="w-11 h-11 rounded-md object-cover bg-[var(--sr-bg-control)] border border-[var(--sr-border)] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--sr-text-primary)] truncate">
                {track.title}
              </p>
              <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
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
              className="w-11 h-11 rounded-md object-cover opacity-45 border border-[var(--sr-border)] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[var(--sr-text-secondary)] truncate">
                No track loaded
              </p>
              <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                Search music or tune radio
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Center: Transport Controls + Scrubber */}
      <div className="flex-1 max-w-xl flex flex-col items-center gap-1.5 min-w-0">
        {liveStream ? (
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--sr-text-secondary)]">
              <span className="w-2 h-2 rounded-full bg-[var(--sr-accent)] animate-pulse" />
              <span>
                {isBroadcasting
                  ? 'Broadcasting live desktop audio to the room'
                  : `Listening live to ${liveStream.streamerName} via WebRTC`}
              </span>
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
                title="Previous track (Shift+P)"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] transition-colors disabled:opacity-35"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                disabled={!track || !canControl}
                aria-label={isPlaying ? 'Pause room playback' : 'Play room playback'}
                title={canControl ? (isPlaying ? 'Pause for room (Space)' : 'Play for room (Space)') : 'Host controls playback'}
                className="w-8 h-8 inline-flex items-center justify-center rounded-full bg-[var(--sr-text-primary)] hover:bg-[var(--sr-accent)] text-[var(--sr-bg-shell)] hover:text-[var(--sr-accent-fg)] transition-colors disabled:opacity-35"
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
                title="Next track (Shift+N)"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] transition-colors disabled:opacity-35"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onResync}
                disabled={!track}
                title="Resync to room clock"
                aria-label="Resync to room clock"
                className="ml-1 w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--sr-text-muted)] hover:text-[var(--sr-accent-text)] hover:bg-[var(--sr-bg-control)] transition-colors disabled:opacity-35"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="w-full flex items-center gap-2.5">
              <span className="font-mono text-[11px] tabular-nums text-[var(--sr-text-muted)] w-11 text-right shrink-0">
                {isRadio ? 'RADIO' : formatDuration(effectivePos)}
              </span>
              <input
                type="range"
                aria-label="Playback position"
                min={0}
                max={isRadio ? 100 : sliderMax}
                step={1}
                value={isRadio ? 100 : Math.min(effectivePos, sliderMax)}
                disabled={!track || !canControl || isRadio}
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
                className="flex-1 h-1 bg-[var(--sr-border-strong)] rounded-full appearance-none cursor-pointer accent-[var(--sr-accent)] disabled:opacity-45"
              />
              <span className="font-mono text-[11px] tabular-nums text-[var(--sr-text-muted)] w-11 shrink-0">
                {isRadio
                  ? 'LIVE'
                  : durationSec > 0
                    ? formatDuration(durationSec)
                    : 'LIVE'}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Right: Sync Status + Volume Control */}
      <div className="hidden sm:flex items-center justify-end gap-2 w-[210px] lg:w-[260px] shrink-0">
        {liveStream ? (
          <span className="text-[11px] font-medium text-[var(--sr-accent-text)] whitespace-nowrap mr-1">
            Live Audio
          </span>
        ) : !canControl ? (
          <span
            title="Only the room host can play, pause, or seek"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--sr-text-muted)] whitespace-nowrap mr-1"
          >
            <Lock className="w-3 h-3" />
            <span>Host lock</span>
          </span>
        ) : track ? (
          <span
            title={
              hostOnlyControls
                ? 'Host controls playback for the room'
                : 'Play, pause, and seek sync across everyone in the room'
            }
            className="hidden xl:inline-block text-[11px] font-medium text-[var(--sr-success)] whitespace-nowrap mr-1"
          >
            {isRadio ? 'Live Radio' : 'Room Synced'}
          </span>
        ) : null}

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute local audio' : 'Mute local audio'}
          title={muted ? 'Unmute (M)' : 'Mute local audio (M)'}
          className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] transition-colors"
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
          className="w-24 h-1 bg-[var(--sr-border-strong)] rounded-full appearance-none cursor-pointer accent-[var(--sr-accent)]"
        />
      </div>
    </footer>
  );
}
