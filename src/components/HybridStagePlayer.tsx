import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Music,
  Play,
  Radio,
  RefreshCw,
} from 'lucide-react';
import {
  DEFAULT_TRACK_ART,
  STAGE_AMBIENT_IMAGE,
  formatDuration,
  getPlatformLabel,
  getSyncModeLabel,
} from '../lib/platformMeta';
import { isSafeAudioUrl, isSafeEmbedUrl, isSafeHttpsUrl } from '../lib/security';
import { resolveMediaAssetUrl } from '../lib/serverConfig';
import type { PlaybackState, RoomReaction, SpotifyAuthStatus, TrackItem } from '../types';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        options: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        },
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED?: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED?: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifySdkPlayer;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById: (options: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (options: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  destroy: () => void;
}

interface SpotifySdkPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (payload: Record<string, unknown>) => void) => void;
  setVolume: (volume: number) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

let spotifySdkPromise: Promise<void> | null = null;
function loadSpotifySdk(): Promise<void> {
  if (window.Spotify && window.Spotify.Player) return Promise.resolve();
  if (spotifySdkPromise) return spotifySdkPromise;

  spotifySdkPromise = new Promise((resolve) => {
    const prev = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      prev?.();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    document.head.appendChild(script);
  });
  return spotifySdkPromise;
}

interface HybridStagePlayerProps {
  track: TrackItem | null;
  playback: PlaybackState;
  clockOffsetMs: number;
  canControl: boolean;
  hostOnlyControls?: boolean;
  volume: number;
  muted: boolean;
  resyncNonce: number;
  spotifyAuth: SpotifyAuthStatus;
  getSpotifyToken: () => Promise<string | null>;
  reactions: RoomReaction[];
  onProgress: (positionSec: number, durationSec: number) => void;
  onPlaybackChange: (isPlaying: boolean, positionSec: number, trackId?: string) => void;
  onNext: (endedTrackId?: string) => void;
  onOpenConnectSpotify: () => void;
  onFocusAddTrack: () => void;
}

interface YtSample {
  trackId: string | null;
  time: number;
  atMs: number;
  wasPlaying: boolean;
}

export function HybridStagePlayer({
  track,
  playback,
  clockOffsetMs,
  canControl,
  hostOnlyControls = false,
  volume,
  muted,
  resyncNonce,
  spotifyAuth,
  getSpotifyToken,
  reactions,
  onProgress,
  onPlaybackChange,
  onNext,
  onOpenConnectSpotify,
  onFocusAddTrack,
}: HybridStagePlayerProps) {
  const [displayPos, setDisplayPos] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [stageExpanded, setStageExpanded] = useState(false);
  const [appleMode, setAppleMode] = useState<'preview' | 'embed'>('preview');
  const [spotifyMode, setSpotifyMode] = useState<'sdk' | 'embed'>('sdk');
  const [spotifyDeviceId, setSpotifyDeviceId] = useState<string | null>(null);
  const [spotifySdkError, setSpotifySdkError] = useState<string | null>(null);
  const [artworkFailed, setArtworkFailed] = useState(false);
  const [radioStreamStatus, setRadioStreamStatus] = useState<'connecting' | 'playing' | 'error'>(
    'connecting',
  );

  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const ytLoadedVideoIdRef = useRef<string | null>(null);
  const ytLoadedTrackIdRef = useRef<string | null>(null);
  const ytWantedVideoRef = useRef<{ trackId: string; videoId: string } | null>(null);
  const ytInstanceIdRef = useRef(0);
  const ytPauseEnforceTimerRef = useRef<number | null>(null);
  const lastYtSampleRef = useRef<YtSample | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const spotifyPlayerRef = useRef<SpotifySdkPlayer | null>(null);
  const remoteSyncUntilRef = useRef(0);
  const playbackRef = useRef(playback);
  const trackRef = useRef(track);
  const canControlRef = useRef(canControl);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const onProgressRef = useRef(onProgress);
  const onPlaybackChangeRef = useRef(onPlaybackChange);
  const onNextRef = useRef(onNext);

  playbackRef.current = playback;
  trackRef.current = track;
  canControlRef.current = canControl;
  volumeRef.current = volume;
  mutedRef.current = muted;
  onProgressRef.current = onProgress;
  onPlaybackChangeRef.current = onPlaybackChange;
  onNextRef.current = onNext;

  const spotifyPremiumReady =
    spotifyAuth.connected && spotifyAuth.product?.toLowerCase() === 'premium';

  const computeTargetPosition = useCallback(
    (pb: PlaybackState) => {
      if (!pb.isPlaying) return Math.max(0, pb.positionSec);
      const serverNow = Date.now() + clockOffsetMs;
      const elapsed = Math.max(0, (serverNow - pb.updatedAtMs) / 1000);
      return Math.max(0, pb.positionSec + elapsed);
    },
    [clockOffsetMs],
  );

  const computeTargetPositionRef = useRef(computeTargetPosition);
  computeTargetPositionRef.current = computeTargetPosition;

  const clearYtPauseEnforceTimer = useCallback(() => {
    if (ytPauseEnforceTimerRef.current !== null) {
      window.clearTimeout(ytPauseEnforceTimerRef.current);
      ytPauseEnforceTimerRef.current = null;
    }
  }, []);

  const applyRemoteYouTubeSync = useCallback(
    (player: YTPlayerInstance, pb: PlaybackState, options?: { forceLoad?: boolean; videoId?: string; trackId?: string }) => {
      if (!window.YT) return;
      clearYtPauseEnforceTimer();

      const targetPos = computeTargetPositionRef.current(pb);
      const wantedVideoId = options?.videoId ?? ytWantedVideoRef.current?.videoId ?? ytLoadedVideoIdRef.current;
      const wantedTrackId = options?.trackId ?? ytWantedVideoRef.current?.trackId ?? trackRef.current?.id ?? null;

      if (
        wantedVideoId &&
        (options?.forceLoad ||
          ytLoadedVideoIdRef.current !== wantedVideoId ||
          (wantedTrackId !== null && ytLoadedTrackIdRef.current !== wantedTrackId))
      ) {
        ytLoadedVideoIdRef.current = wantedVideoId;
        ytLoadedTrackIdRef.current = wantedTrackId;
        remoteSyncUntilRef.current = Date.now() + 1500;
        lastYtSampleRef.current = {
          trackId: wantedTrackId,
          time: targetPos,
          atMs: Date.now(),
          wasPlaying: pb.isPlaying,
        };
        if (pb.isPlaying) {
          player.loadVideoById({ videoId: wantedVideoId, startSeconds: targetPos });
        } else {
          player.cueVideoById({ videoId: wantedVideoId, startSeconds: targetPos });
        }
        return;
      }

      const current = player.getCurrentTime();
      const state = player.getPlayerState();
      const seekTolerance = pb.isPlaying ? 0.85 : 0.35;
      const needsSeek = Number.isFinite(current) ? Math.abs(current - targetPos) > seekTolerance : true;
      const needsPlay =
        pb.isPlaying &&
        state !== window.YT.PlayerState.PLAYING &&
        state !== window.YT.PlayerState.BUFFERING;
      const needsPause =
        !pb.isPlaying &&
        state !== window.YT.PlayerState.PAUSED &&
        state !== window.YT.PlayerState.ENDED &&
        state !== (window.YT.PlayerState.CUED ?? 5);

      if (!needsSeek && !needsPlay && !needsPause) {
        lastYtSampleRef.current = {
          trackId: wantedTrackId,
          time: Number.isFinite(current) ? current : targetPos,
          atMs: Date.now(),
          wasPlaying: pb.isPlaying,
        };
        return;
      }

      remoteSyncUntilRef.current = Date.now() + 1200;
      lastYtSampleRef.current = {
        trackId: wantedTrackId,
        time: targetPos,
        atMs: Date.now(),
        wasPlaying: pb.isPlaying,
      };

      if (needsSeek) {
        player.seekTo(targetPos, true);
      }

      if (pb.isPlaying) {
        if (needsPlay) {
          player.playVideo();
          window.setTimeout(() => {
            if (
              ytPlayerRef.current &&
              playbackRef.current.isPlaying &&
              ytPlayerRef.current.getPlayerState() !== window.YT?.PlayerState.PLAYING &&
              ytPlayerRef.current.getPlayerState() !== window.YT?.PlayerState.BUFFERING
            ) {
              setAutoplayBlocked(true);
            }
          }, 900);
        }
      } else {
        // Seeking a paused/cued YouTube video can cause YouTube to auto-resume,
        // so pause immediately and verify again shortly after.
        player.pauseVideo();
        ytPauseEnforceTimerRef.current = window.setTimeout(() => {
          ytPauseEnforceTimerRef.current = null;
          if (!ytPlayerRef.current || playbackRef.current.isPlaying || !window.YT) return;
          const st = ytPlayerRef.current.getPlayerState();
          if (st === window.YT.PlayerState.PLAYING || st === window.YT.PlayerState.BUFFERING) {
            remoteSyncUntilRef.current = Math.max(remoteSyncUntilRef.current, Date.now() + 800);
            ytPlayerRef.current.pauseVideo();
          }
        }, 300);
      }
    },
    [clearYtPauseEnforceTimer],
  );

  useEffect(() => {
    setArtworkFailed(false);
    setAutoplayBlocked(false);
    setRadioStreamStatus('connecting');
    if (track?.platform === 'apple_music') {
      setAppleMode(track.audioUrl ? 'preview' : 'embed');
    }
    if (track?.platform === 'spotify') {
      setSpotifyMode(
        spotifyPremiumReady && track.spotifyUri?.startsWith('spotify:track:') ? 'sdk' : 'embed',
      );
    }
  }, [
    track?.id,
    track?.platform,
    track?.audioUrl,
    track?.spotifyUri,
    spotifyPremiumReady,
  ]);

  // Publish live progress to the pinned DesktopPlayerDock + detect in-player YouTube seeks
  useEffect(() => {
    const tick = () => {
      const target = computeTargetPositionRef.current(playbackRef.current);
      const curTrack = trackRef.current;

      if (curTrack?.platform === 'youtube' || curTrack?.platform === 'youtube_music') {
        if (ytReadyRef.current && ytPlayerRef.current && window.YT) {
          const player = ytPlayerRef.current;
          const ytDur = player.getDuration();
          const ytCur = player.getCurrentTime();
          const ytState = player.getPlayerState();
          const now = Date.now();

          if (Number.isFinite(ytCur) && ytCur >= 0) {
            const isYtPlaying = ytState === window.YT.PlayerState.PLAYING;
            const isYtPausedOrCued =
              ytState === window.YT.PlayerState.PAUSED ||
              ytState === (window.YT.PlayerState.CUED ?? 5);
            const prev = lastYtSampleRef.current;

            if (now >= remoteSyncUntilRef.current && prev && prev.trackId === curTrack.id) {
              const dtSec = Math.max(0, (now - prev.atMs) / 1000);
              const expected = prev.wasPlaying ? prev.time + dtSec : prev.time;
              const jumpThreshold = prev.wasPlaying ? 1.5 : 0.8;

              if (
                ytState !== window.YT.PlayerState.ENDED &&
                ytState !== (window.YT.PlayerState.UNSTARTED ?? -1) &&
                Math.abs(ytCur - expected) > jumpThreshold
              ) {
                const nextIsPlaying = isYtPlaying
                  ? true
                  : isYtPausedOrCued
                    ? false
                    : playbackRef.current.isPlaying;
                lastYtSampleRef.current = {
                  trackId: curTrack.id,
                  time: ytCur,
                  atMs: now,
                  wasPlaying: isYtPlaying,
                };
                if (canControlRef.current) {
                  onPlaybackChangeRef.current(nextIsPlaying, ytCur, curTrack.id);
                } else {
                  applyRemoteYouTubeSync(player, playbackRef.current);
                }
              } else {
                lastYtSampleRef.current = {
                  trackId: curTrack.id,
                  time: ytCur,
                  atMs: now,
                  wasPlaying: isYtPlaying,
                };
              }
            } else {
              lastYtSampleRef.current = {
                trackId: curTrack.id,
                time: ytCur,
                atMs: now,
                wasPlaying: isYtPlaying,
              };
            }

            setDisplayPos(ytCur);
            onProgressRef.current(ytCur, ytDur > 0 ? ytDur : curTrack.durationSec ?? 0);
            return;
          }
        }
      } else if (audioRef.current && !Number.isNaN(audioRef.current.currentTime)) {
        const dur =
          Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0
            ? audioRef.current.duration
            : curTrack?.durationSec ?? 0;
        setDisplayPos(audioRef.current.currentTime);
        onProgressRef.current(audioRef.current.currentTime, dur);
        return;
      }

      setDisplayPos(target);
      onProgressRef.current(target, curTrack?.durationSec ?? 0);
    };

    tick();
    const interval = window.setInterval(tick, 350);
    return () => window.clearInterval(interval);
  }, [applyRemoteYouTubeSync, track?.id]);

  // Destroy YouTube player cleanly on component unmount
  useEffect(() => {
    return () => {
      clearYtPauseEnforceTimer();
      ytInstanceIdRef.current += 1;
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }
      ytReadyRef.current = false;
      ytLoadedVideoIdRef.current = null;
      ytLoadedTrackIdRef.current = null;
      ytWantedVideoRef.current = null;
      lastYtSampleRef.current = null;
    };
  }, [clearYtPauseEnforceTimer]);

  // --- 1. YouTube & YouTube Music IFrame Player Lifecycle ---
  const isYouTube = track?.platform === 'youtube' || track?.platform === 'youtube_music';

  useEffect(() => {
    if (!isYouTube || !track) {
      clearYtPauseEnforceTimer();
      ytInstanceIdRef.current += 1;
      ytWantedVideoRef.current = null;
      lastYtSampleRef.current = null;
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
        ytReadyRef.current = false;
        ytLoadedVideoIdRef.current = null;
        ytLoadedTrackIdRef.current = null;
      }
      return;
    }

    const videoId = /^[a-zA-Z0-9_-]{6,20}$/.test(track.externalId) ? track.externalId : '';
    if (!videoId) return;

    ytWantedVideoRef.current = { trackId: track.id, videoId };

    // Reuse the existing player instance without invalidating its event listeners
    if (ytPlayerRef.current) {
      if (ytReadyRef.current) {
        applyRemoteYouTubeSync(ytPlayerRef.current, playbackRef.current, {
          forceLoad:
            ytLoadedVideoIdRef.current !== videoId || ytLoadedTrackIdRef.current !== track.id,
          videoId,
          trackId: track.id,
        });
      }
      return;
    }

    let loadAborted = false;
    const instanceId = ++ytInstanceIdRef.current;

    loadYouTubeApi().then(() => {
      if (loadAborted || ytInstanceIdRef.current !== instanceId || !ytContainerRef.current || !window.YT) {
        return;
      }
      if (ytPlayerRef.current) return;

      const wanted = ytWantedVideoRef.current ?? { trackId: track.id, videoId };
      ytContainerRef.current.replaceChildren();
      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      ytContainerRef.current.appendChild(mountEl);

      const initialPos = Math.floor(computeTargetPositionRef.current(playbackRef.current));
      ytLoadedVideoIdRef.current = wanted.videoId;
      ytLoadedTrackIdRef.current = wanted.trackId;
      remoteSyncUntilRef.current = Date.now() + 1500;

      const player = new window.YT.Player(mountEl, {
        videoId: wanted.videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: playbackRef.current.isPlaying ? 1 : 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          start: initialPos,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (ytInstanceIdRef.current !== instanceId) return;
            ytReadyRef.current = true;
            event.target.setVolume(mutedRef.current ? 0 : volumeRef.current);
            if (mutedRef.current) event.target.mute();
            else event.target.unMute();

            const latestWanted = ytWantedVideoRef.current;
            applyRemoteYouTubeSync(event.target, playbackRef.current, {
              forceLoad: Boolean(
                latestWanted &&
                  (latestWanted.videoId !== ytLoadedVideoIdRef.current ||
                    latestWanted.trackId !== ytLoadedTrackIdRef.current),
              ),
              videoId: latestWanted?.videoId,
              trackId: latestWanted?.trackId,
            });
          },
          onStateChange: (event) => {
            if (ytInstanceIdRef.current !== instanceId || !window.YT) return;
            const state = event.data;
            const curTrack = trackRef.current;

            if (state === window.YT.PlayerState.ENDED) {
              if (curTrack) onNextRef.current(curTrack.id);
              return;
            }

            if (state === window.YT.PlayerState.PLAYING) {
              setAutoplayBlocked(false);
            }

            const cur = event.target.getCurrentTime();
            const safeCur = Number.isFinite(cur) && cur >= 0 ? cur : 0;

            if (Date.now() < remoteSyncUntilRef.current) {
              if (
                state === window.YT.PlayerState.PLAYING ||
                state === window.YT.PlayerState.PAUSED
              ) {
                lastYtSampleRef.current = {
                  trackId: curTrack?.id ?? null,
                  time: safeCur,
                  atMs: Date.now(),
                  wasPlaying: state === window.YT.PlayerState.PLAYING,
                };
              }
              return;
            }

            if (!canControlRef.current) {
              applyRemoteYouTubeSync(event.target, playbackRef.current);
              return;
            }

            if (state === window.YT.PlayerState.PLAYING) {
              lastYtSampleRef.current = {
                trackId: curTrack?.id ?? null,
                time: safeCur,
                atMs: Date.now(),
                wasPlaying: true,
              };
              onPlaybackChangeRef.current(true, safeCur, curTrack?.id);
            } else if (state === window.YT.PlayerState.PAUSED) {
              lastYtSampleRef.current = {
                trackId: curTrack?.id ?? null,
                time: safeCur,
                atMs: Date.now(),
                wasPlaying: false,
              };
              onPlaybackChangeRef.current(false, safeCur, curTrack?.id);
            }
          },
        },
      });

      ytPlayerRef.current = player;
    });

    return () => {
      loadAborted = true;
    };
  }, [isYouTube, track?.id, track?.externalId, applyRemoteYouTubeSync, clearYtPauseEnforceTimer]);

  // Apply remote playback updates (play/pause/seek) to the active YouTube player
  useEffect(() => {
    if (!isYouTube || !ytReadyRef.current || !ytPlayerRef.current || !window.YT) return;
    applyRemoteYouTubeSync(ytPlayerRef.current, playback);
  }, [isYouTube, playback, applyRemoteYouTubeSync]);

  // --- 2. HTML5 Audio, Live Radio & Apple Music Synced Preview ---
  const safeAudioUrl = isSafeAudioUrl(track?.audioUrl, track?.platform);
  const safeEmbedUrl = isSafeEmbedUrl(track?.embedUrl);
  const safeSourceUrl = isSafeHttpsUrl(track?.sourceUrl);
  const isRadio = track?.platform === 'radio';

  const usesHtmlAudio =
    Boolean(safeAudioUrl) &&
    (track?.platform === 'local_audio' ||
      track?.platform === 'radio' ||
      (track?.platform === 'apple_music' && appleMode === 'preview'));

  useEffect(() => {
    const audio = audioRef.current;
    if (!usesHtmlAudio || !audio || !safeAudioUrl) return;

    remoteSyncUntilRef.current = Date.now() + 800;

    if (!isRadio) {
      const targetPos = computeTargetPositionRef.current(playback);
      const seekTolerance = playback.isPlaying ? 0.85 : 0.4;

      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const clamped = Math.min(targetPos, Math.max(0, audio.duration - 0.5));
        if (Math.abs(audio.currentTime - clamped) > seekTolerance) {
          audio.currentTime = clamped;
        }
      } else if (
        targetPos > seekTolerance &&
        Math.abs(audio.currentTime - targetPos) > seekTolerance
      ) {
        try {
          audio.currentTime = targetPos;
        } catch {
          // Seek applies on metadata load
        }
      }
    }

    if (playback.isPlaying) {
      if (isRadio && audio.readyState === 0) {
        audio.load();
      }
      const promise = audio.play();
      if (promise) {
        promise
          .then(() => {
            setAutoplayBlocked(false);
            if (isRadio) setRadioStreamStatus('playing');
          })
          .catch((err: unknown) => {
            const name =
              err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
            if (name === 'AbortError') return;
            setAutoplayBlocked(true);
          });
      }
    } else {
      audio.pause();
    }
  }, [usesHtmlAudio, isRadio, track?.id, track?.audioUrl, playback]);

  // --- 3. Spotify Web Playback SDK ---
  const usesSpotifySdk =
    track?.platform === 'spotify' &&
    spotifyMode === 'sdk' &&
    spotifyPremiumReady &&
    Boolean(track.spotifyUri?.startsWith('spotify:track:'));

  useEffect(() => {
    if (!spotifyPremiumReady) {
      if (spotifyPlayerRef.current) {
        spotifyPlayerRef.current.disconnect();
        spotifyPlayerRef.current = null;
      }
      setSpotifyDeviceId(null);
      return;
    }

    let cancelled = false;
    loadSpotifySdk().then(() => {
      if (cancelled || !window.Spotify || spotifyPlayerRef.current) return;

      const player = new window.Spotify.Player({
        name: 'Soundroom Desktop',
        volume: muted ? 0 : volume / 100,
        getOAuthToken: (cb) => {
          getSpotifyToken().then((token) => {
            if (token) cb(token);
          });
        },
      });

      player.addListener('ready', (payload) => {
        const deviceId = typeof payload['device_id'] === 'string' ? payload['device_id'] : null;
        setSpotifyDeviceId(deviceId);
        setSpotifySdkError(null);
      });

      player.addListener('not_ready', () => setSpotifyDeviceId(null));
      player.addListener('initialization_error', (payload) =>
        setSpotifySdkError(String(payload['message'] || 'Spotify SDK initialization failed.')),
      );
      player.addListener('authentication_error', (payload) =>
        setSpotifySdkError(String(payload['message'] || 'Spotify authentication expired.')),
      );
      player.addListener('account_error', () =>
        setSpotifySdkError('Spotify Premium is required for full synced SDK playback.'),
      );

      player.connect();
      spotifyPlayerRef.current = player;
    });

    return () => {
      cancelled = true;
    };
  }, [spotifyPremiumReady, getSpotifyToken, muted, volume]);

  useEffect(() => {
    if (!usesSpotifySdk || !spotifyDeviceId || !track?.spotifyUri) return;

    let cancelled = false;
    const syncSpotify = async () => {
      const token = await getSpotifyToken();
      if (!token || cancelled) return;

      const positionMs = Math.max(0, Math.floor(computeTargetPositionRef.current(playback) * 1000));
      try {
        if (playback.isPlaying) {
          const resp = await fetch(
            `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(spotifyDeviceId)}`,
            {
              method: 'PUT',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ uris: [track.spotifyUri], position_ms: positionMs }),
            },
          );
          if (!resp.ok) {
            setSpotifySdkError('Switch to Spotify Embed if browser playback is blocked.');
          } else {
            setSpotifySdkError(null);
          }
        } else {
          await fetch(
            `https://api.spotify.com/v1/me/player/pause?device_id=${encodeURIComponent(spotifyDeviceId)}`,
            { method: 'PUT', headers: { Authorization: `Bearer ${token}` } },
          );
        }
      } catch {
        setSpotifySdkError('Network error while syncing Spotify player.');
      }
    };

    syncSpotify();
    return () => {
      cancelled = true;
    };
  }, [usesSpotifySdk, spotifyDeviceId, track?.id, track?.spotifyUri, playback, getSpotifyToken]);

  // Apply master dock volume & mute
  useEffect(() => {
    if (ytReadyRef.current && ytPlayerRef.current) {
      ytPlayerRef.current.setVolume(muted ? 0 : volume);
      if (muted) ytPlayerRef.current.mute();
      else ytPlayerRef.current.unMute();
    }
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume / 100;
      audioRef.current.muted = muted;
    }
    if (spotifyPlayerRef.current) {
      spotifyPlayerRef.current.setVolume(muted ? 0 : volume / 100).catch(() => {});
    }
  }, [volume, muted, usesHtmlAudio, track?.id]);

  const handleForceResync = useCallback(() => {
    if (!trackRef.current) return;
    const pb = playbackRef.current;
    const targetPos = computeTargetPositionRef.current(pb);
    setAutoplayBlocked(false);

    if (isYouTube && ytReadyRef.current && ytPlayerRef.current) {
      clearYtPauseEnforceTimer();
      remoteSyncUntilRef.current = Date.now() + 1200;
      lastYtSampleRef.current = {
        trackId: trackRef.current.id,
        time: targetPos,
        atMs: Date.now(),
        wasPlaying: pb.isPlaying,
      };
      ytPlayerRef.current.seekTo(targetPos, true);
      if (pb.isPlaying) ytPlayerRef.current.playVideo();
      else ytPlayerRef.current.pauseVideo();
      return;
    }

    if (usesHtmlAudio && audioRef.current) {
      if (trackRef.current.platform === 'radio') {
        setRadioStreamStatus('connecting');
        audioRef.current.load();
        if (pb.isPlaying) {
          audioRef.current
            .play()
            .then(() => setRadioStreamStatus('playing'))
            .catch(() => setAutoplayBlocked(true));
        } else {
          audioRef.current.pause();
        }
        return;
      }
      audioRef.current.currentTime = targetPos;
      if (pb.isPlaying) {
        audioRef.current.play().catch(() => setAutoplayBlocked(true));
      } else {
        audioRef.current.pause();
      }
    }
  }, [clearYtPauseEnforceTimer, isYouTube, usesHtmlAudio]);

  // Respond to Resync trigger from bottom DesktopPlayerDock
  useEffect(() => {
    if (resyncNonce > 0) {
      handleForceResync();
    }
  }, [resyncNonce, handleForceResync]);

  const artworkSrc =
    !artworkFailed && track?.artworkUrl
      ? isSafeHttpsUrl(track.artworkUrl) ?? DEFAULT_TRACK_ART
      : DEFAULT_TRACK_ART;

  const isEmbedOnlyTrack = Boolean(
    track &&
      ((track.platform === 'spotify' && !usesSpotifySdk) ||
        (track.platform === 'apple_music' && appleMode === 'embed') ||
        track.platform === 'soundcloud'),
  );

  const syncStatusLabel = !track
    ? 'Ready'
    : track.platform === 'radio'
      ? radioStreamStatus === 'error'
        ? 'Stream unavailable'
        : !playback.isPlaying
          ? 'Paused for room'
          : radioStreamStatus === 'playing'
            ? 'On Air · Live Radio'
            : 'Tuning live stream...'
      : isEmbedOnlyTrack
        ? 'Local embed player'
        : playback.isPlaying
          ? hostOnlyControls
            ? 'Room synced · Host controls'
            : 'Room synced · Shared controls'
          : hostOnlyControls
            ? 'Paused · Host controls'
            : 'Paused for room';

  const isLiveIndicatorActive = Boolean(
    track &&
      playback.isPlaying &&
      (track.platform === 'radio' ? radioStreamStatus === 'playing' : !isEmbedOnlyTrack),
  );

  return (
    <section className="relative flex flex-col bg-[var(--sr-bg-panel)] border border-[var(--sr-border)] rounded-xl overflow-hidden shrink-0">
      {/* Persistent audio element mounted across Compact <-> Expand toggles */}
      {usesHtmlAudio && safeAudioUrl && track && (
        <audio
          ref={audioRef}
          key={`${track.id}-${safeAudioUrl}`}
          src={resolveMediaAssetUrl(safeAudioUrl) ?? undefined}
          preload="auto"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (track.platform !== 'radio') {
              const target = computeTargetPosition(playbackRef.current);
              if (target > 0.5 && target < (el.duration || Infinity)) {
                el.currentTime = target;
              }
            }
            if (playbackRef.current.isPlaying) {
              el.play()
                .then(() => {
                  setAutoplayBlocked(false);
                  if (track.platform === 'radio') setRadioStreamStatus('playing');
                })
                .catch((err: unknown) => {
                  const name =
                    err && typeof err === 'object' && 'name' in err
                      ? String((err as { name: unknown }).name)
                      : '';
                  if (name !== 'AbortError') setAutoplayBlocked(true);
                });
            }
          }}
          onCanPlay={(e) => {
            const el = e.currentTarget;
            if (playbackRef.current.isPlaying && el.paused) {
              el.play()
                .then(() => {
                  setAutoplayBlocked(false);
                  if (track.platform === 'radio') setRadioStreamStatus('playing');
                })
                .catch((err: unknown) => {
                  const name =
                    err && typeof err === 'object' && 'name' in err
                      ? String((err as { name: unknown }).name)
                      : '';
                  if (name !== 'AbortError') setAutoplayBlocked(true);
                });
            }
          }}
          onPlaying={() => {
            setAutoplayBlocked(false);
            if (track.platform === 'radio') setRadioStreamStatus('playing');
          }}
          onWaiting={() => {
            if (track.platform === 'radio') setRadioStreamStatus('connecting');
          }}
          onError={() => {
            if (track.platform === 'radio') setRadioStreamStatus('error');
          }}
          onEnded={() => {
            if (track.platform !== 'radio') onNext(track.id);
          }}
        />
      )}

      {/* Compact Now Playing Banner (80–100px tall) OR Expanded Stage Layout */}
      <div className={stageExpanded ? 'flex flex-col' : 'flex items-center gap-3.5 px-4 py-3 min-h-[84px]'}>
        {/* Stable YouTube container slot: toggling Compact <-> Expand resizes in place with zero iframe reload */}
        {isYouTube && (
          <div
            className={
              stageExpanded
                ? 'relative w-full aspect-video max-h-[44vh] bg-[#090A0D] overflow-hidden border-b border-[var(--sr-border)]'
                : 'relative w-28 h-16 rounded-md overflow-hidden bg-black border border-[var(--sr-border)] shrink-0'
            }
          >
            <div ref={ytContainerRef} className="w-full h-full" />
          </div>
        )}

        {/* Expanded Visual Stage for Non-YouTube Tracks */}
        {stageExpanded && !isYouTube && (
          <div className="relative w-full aspect-video max-h-[42vh] bg-[#090A0D] overflow-hidden border-b border-[var(--sr-border)]">
            {!track ? (
              <div className="relative w-full h-full flex flex-col justify-end p-6">
                <img
                  src={STAGE_AMBIENT_IMAGE}
                  alt="Acoustic studio backdrop"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-55"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090A0D] via-[#090A0D]/60 to-transparent" />
                <div className="relative z-10 max-w-md space-y-2">
                  <h3 className="text-lg font-semibold text-white">Deck idle</h3>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Search YouTube, tune live global radio, or start an audio-only desktop stream
                    below.
                  </p>
                  <button
                    type="button"
                    onClick={onFocusAddTrack}
                    className="px-3.5 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap"
                  >
                    Search Music or Radio
                  </button>
                </div>
              </div>
            ) : usesHtmlAudio ? (
              <div className="relative w-full h-full flex items-center justify-center p-6">
                <img
                  src={STAGE_AMBIENT_IMAGE}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-30"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090A0D] via-[#090A0D]/75 to-[#090A0D]/55" />
                <div className="relative z-10 flex items-center gap-6 max-w-xl w-full">
                  <div className="w-28 h-28 rounded-lg overflow-hidden border border-white/10 shrink-0 bg-[#1A1D24] flex items-center justify-center">
                    {track.platform === 'radio' && (!track.artworkUrl || artworkFailed) ? (
                      <Radio className="w-10 h-10 text-[#F97316]" />
                    ) : (
                      <img
                        src={artworkSrc}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        onError={() => setArtworkFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#FB923C] font-medium mb-1">{syncStatusLabel}</p>
                    <h3 className="text-lg font-semibold text-white truncate">{track.title}</h3>
                    <p className="text-sm text-[#D1D5DB] truncate">{track.artist}</p>
                  </div>
                </div>
              </div>
            ) : track.platform === 'spotify' && usesSpotifySdk ? (
              <div className="relative w-full h-full flex items-center justify-center p-6">
                <img
                  src={STAGE_AMBIENT_IMAGE}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-30"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090A0D] via-[#090A0D]/80 to-[#090A0D]/55" />
                <div className="relative z-10 flex items-center gap-6 max-w-xl w-full">
                  <div className="w-28 h-28 rounded-lg overflow-hidden border border-white/10 shrink-0 bg-[#1A1D24]">
                    <img
                      src={artworkSrc}
                      alt={track.title}
                      referrerPolicy="no-referrer"
                      onError={() => setArtworkFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#34D399] font-medium mb-1">
                      Spotify PKCE SDK · {spotifyDeviceId ? 'Device Ready' : 'Connecting...'}
                    </p>
                    <h3 className="text-lg font-semibold text-white truncate">{track.title}</h3>
                    <p className="text-sm text-[#D1D5DB] truncate">{track.artist}</p>
                    {spotifySdkError && (
                      <p className="text-xs text-[#FBBF24] mt-2">{spotifySdkError}</p>
                    )}
                  </div>
                </div>
              </div>
            ) : safeEmbedUrl ? (
              <div className="w-full h-full flex flex-col justify-between p-4 bg-[#0B0C10]">
                <div className="flex-1 flex items-center justify-center">
                  <iframe
                    key={safeEmbedUrl}
                    src={safeEmbedUrl}
                    title={track.title}
                    className="w-full max-w-2xl h-full rounded-lg border-0 bg-transparent"
                    allow="autoplay *; clipboard-write; encrypted-media *; fullscreen *; picture-in-picture"
                    referrerPolicy="no-referrer"
                    sandbox={
                      track.platform === 'apple_music'
                        ? 'allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation'
                        : undefined
                    }
                  />
                </div>
                {track.platform === 'spotify' && !spotifyPremiumReady && (
                  <div className="mt-2 flex items-center justify-between gap-3 pt-2 border-t border-white/[0.08] text-xs text-[#9CA3AF]">
                    <span>Connect Spotify Premium via PKCE for automatic room-wide sync.</span>
                    <button
                      type="button"
                      onClick={onOpenConnectSpotify}
                      className="text-[#FB923C] hover:text-white font-medium whitespace-nowrap"
                    >
                      Spotify PKCE
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-[#9CA3AF]">
                <Music className="w-4 h-4 mr-2" />
                <span>Media source ready</span>
              </div>
            )}
          </div>
        )}

        {/* Compact Now Playing Metadata & Controls Row (also acts as footer bar when expanded) */}
        <div
          className={
            stageExpanded
              ? 'flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[var(--sr-bg-panel-header)]'
              : 'flex-1 min-w-0 flex items-center justify-between gap-3'
          }
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {/* Compact artwork tile (shown when not expanded and not YouTube which already shows live mini video) */}
            {!stageExpanded && !isYouTube && (
              <div className="w-14 h-14 rounded-lg overflow-hidden border border-[var(--sr-border)] bg-[var(--sr-bg-control)] flex items-center justify-center shrink-0">
                {!track ? (
                  <Music className="w-5 h-5 text-[var(--sr-text-muted)]" />
                ) : track.platform === 'radio' && (!track.artworkUrl || artworkFailed) ? (
                  <Radio className="w-6 h-6 text-[var(--sr-accent)]" />
                ) : (
                  <img
                    src={artworkSrc}
                    alt={track.title}
                    referrerPolicy="no-referrer"
                    onError={() => setArtworkFailed(true)}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            )}

            <div className="min-w-0 flex-1">
              {track ? (
                <>
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-sm font-semibold text-[var(--sr-text-primary)] truncate">
                      {track.title}
                    </h3>
                    {isLiveIndicatorActive && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--sr-success)] shrink-0">
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[var(--sr-success)]"
                          aria-hidden="true"
                        />
                        <span>{track.platform === 'radio' ? 'LIVE' : 'SYNC'}</span>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--sr-text-muted)] mt-0.5">
                    <span className="truncate max-w-[220px]">{track.artist}</span>
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">{getPlatformLabel(track.platform)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap text-[var(--sr-accent-text)] font-medium">
                      {syncStatusLabel}
                    </span>
                    {!isYouTube && !usesHtmlAudio && !usesSpotifySdk && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap text-[var(--sr-text-secondary)]">
                          {getSyncModeLabel(track.syncCapability, spotifyPremiumReady)}
                        </span>
                      </>
                    )}
                  </div>
                  {spotifySdkError && usesSpotifySdk && (
                    <p className="text-[11px] text-[var(--sr-warning)] mt-0.5 truncate">
                      {spotifySdkError}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <h3 className="text-sm font-semibold text-[var(--sr-text-primary)]">
                    Now Playing — Deck idle
                  </h3>
                  <p className="text-xs text-[var(--sr-text-muted)] truncate mt-0.5">
                    Search music, tune live global radio, or press{' '}
                    <kbd className="font-mono text-[11px] text-[var(--sr-text-secondary)]">/</kbd>{' '}
                    to jump straight to search.
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Right Controls: Autoplay unblock, Radio reconnect, Mode toggles, Source, Compact/Expand */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {autoplayBlocked && track && (
              <button
                type="button"
                onClick={handleForceResync}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {track.platform === 'radio'
                    ? 'Join Live Radio'
                    : `Join Audio (${formatDuration(displayPos)})`}
                </span>
              </button>
            )}

            {track?.platform === 'radio' && radioStreamStatus === 'error' && (
              <button
                type="button"
                onClick={handleForceResync}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reconnect</span>
              </button>
            )}

            {track?.platform === 'apple_music' && track.audioUrl && track.embedUrl && (
              <div className="flex items-center gap-0.5 p-0.5 bg-[var(--sr-bg-inset)] rounded-md border border-[var(--sr-border)]">
                <button
                  type="button"
                  onClick={() => setAppleMode('preview')}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    appleMode === 'preview'
                      ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                      : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                  }`}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAppleMode('embed');
                    setStageExpanded(true);
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    appleMode === 'embed'
                      ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                      : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                  }`}
                >
                  Embed
                </button>
              </div>
            )}

            {track?.platform === 'spotify' &&
              spotifyPremiumReady &&
              track.spotifyUri?.startsWith('spotify:track:') && (
                <div className="flex items-center gap-0.5 p-0.5 bg-[var(--sr-bg-inset)] rounded-md border border-[var(--sr-border)]">
                  <button
                    type="button"
                    onClick={() => setSpotifyMode('sdk')}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      spotifyMode === 'sdk'
                        ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                        : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                    }`}
                  >
                    SDK Sync
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSpotifyMode('embed');
                      setStageExpanded(true);
                    }}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      spotifyMode === 'embed'
                        ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                        : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                    }`}
                  >
                    Embed
                  </button>
                </div>
              )}

            {safeSourceUrl && safeSourceUrl.startsWith('https://') && (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
              >
                <span>Source</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            <button
              type="button"
              onClick={() => setStageExpanded((v) => !v)}
              aria-expanded={stageExpanded}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
            >
              {stageExpanded ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Compact</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>{isEmbedOnlyTrack ? 'Open Player' : 'Expand'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Inline compact iframe strip for embed-only tracks (Spotify non-SDK, SoundCloud, Apple Embed) when collapsed */}
      {!stageExpanded && isEmbedOnlyTrack && safeEmbedUrl && track && (
        <div className="px-4 pb-3">
          <iframe
            key={safeEmbedUrl}
            src={safeEmbedUrl}
            title={track.title}
            className="w-full h-[80px] rounded-lg border-0 bg-transparent"
            allow="autoplay *; clipboard-write; encrypted-media *; fullscreen *; picture-in-picture"
            referrerPolicy="no-referrer"
            sandbox={
              track.platform === 'apple_music'
                ? 'allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation'
                : undefined
            }
          />
        </div>
      )}

      {/* Floating Live Reactions */}
      {reactions.length > 0 && (
        <div className="pointer-events-none absolute right-4 bottom-2 z-30 flex flex-col items-end gap-1">
          {reactions.map((rx) => (
            <div
              key={rx.id}
              className="animate-reaction flex items-center gap-1.5 text-sm font-medium text-white drop-shadow"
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
