import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  ExternalLink,
  Loader2,
  MonitorUp,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  MINI_PLAYER_SERVICES,
  closeEmbeddedWebPlayer,
  hideEmbeddedWebPlayer,
  openEmbeddedWebPlayer,
  setEmbeddedWebPlayerZoom,
  supportsNativeMiniPlayer,
  updateEmbeddedWebPlayerBounds,
  type MiniPlayerServiceId,
} from '../services/miniPlayerService';

interface EmbeddedWebPlayerStageProps {
  serviceId: MiniPlayerServiceId;
  inRoom: boolean;
  canControl: boolean;
  isBroadcasting: boolean;
  obscured: boolean;
  pickerActive?: boolean;
  fullHeight?: boolean;
  onSelectService: (serviceId: MiniPlayerServiceId) => void;
  onPopOut: (serviceId: MiniPlayerServiceId) => void;
  onStartDesktopStream?: () => void;
  onStopBroadcast?: () => void;
  onClose: () => void;
}

function computeRecommendedZoom(viewportHeight: number): number {
  // Spotify Web enforces ~600px min-height before clipping its bottom playback bar.
  // On smaller displays or high Windows DPI scaling, gently scale down so controls stay visible.
  if (viewportHeight >= 640 || viewportHeight <= 0) return 1;
  const ratio = viewportHeight / 640;
  const stepped = Math.floor(ratio * 20) / 20;
  return Math.max(0.7, Math.min(1, stepped));
}

export function EmbeddedWebPlayerStage({
  serviceId,
  inRoom,
  canControl,
  isBroadcasting,
  obscured,
  pickerActive = false,
  fullHeight = true,
  onSelectService,
  onPopOut,
  onStartDesktopStream,
  onStopBroadcast,
  onClose,
}: EmbeddedWebPlayerStageProps) {
  const isNative = supportsNativeMiniPlayer();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const openedRef = useRef(false);
  const obscuredRef = useRef(obscured);
  obscuredRef.current = obscured;
  const manualZoomRef = useRef(false);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [loading, setLoading] = useState(isNative);
  const [error, setError] = useState<string | null>(null);

  const activeService =
    MINI_PLAYER_SERVICES.find((s) => s.id === serviceId) ?? MINI_PLAYER_SERVICES[0];

  const readBounds = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.round(rect.left));
    const y = Math.max(0, Math.round(rect.top));
    const maxW = Math.max(0, Math.round(window.innerWidth - x));
    const maxH = Math.max(0, Math.round(window.innerHeight - y));
    return {
      x,
      y,
      width: Math.max(0, Math.min(Math.round(rect.width), maxW)),
      height: Math.max(0, Math.min(Math.round(rect.height), maxH)),
    };
  }, []);

  // Open or switch embedded child webview whenever serviceId changes
  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;

    const mountOrNavigate = async () => {
      setError(null);
      setLoading(true);
      const bounds = readBounds();
      if (!bounds || bounds.width < 40 || bounds.height < 40) {
        if (!cancelled) setLoading(false);
        return;
      }

      const initialZoom = manualZoomRef.current
        ? zoomRef.current
        : computeRecommendedZoom(bounds.height);
      if (!cancelled && initialZoom !== zoomRef.current) {
        setZoom(initialZoom);
      }

      try {
        await openEmbeddedWebPlayer(serviceId, bounds);
        openedRef.current = true;
        await setEmbeddedWebPlayerZoom(initialZoom);
        if (obscuredRef.current && !cancelled) {
          await hideEmbeddedWebPlayer();
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Could not open embedded web player.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const raf = window.requestAnimationFrame(() => {
      void mountOrNavigate();
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [isNative, serviceId, readBounds]);

  // Apply zoom changes to the native child webview
  useEffect(() => {
    if (!isNative || !openedRef.current) return;
    void setEmbeddedWebPlayerZoom(zoom);
  }, [isNative, zoom]);

  // Keep native child webview pinned to viewport container across resizes, scrolls & modal visibility
  useEffect(() => {
    if (!isNative) return;

    let rafId: number | null = null;
    const syncBounds = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (obscured) {
          void hideEmbeddedWebPlayer();
          return;
        }
        const bounds = readBounds();
        if (!bounds) return;
        const visible = bounds.width >= 40 && bounds.height >= 40;
        if (!manualZoomRef.current && visible) {
          const autoZoom = computeRecommendedZoom(bounds.height);
          if (autoZoom !== zoomRef.current) {
            setZoom(autoZoom);
          }
        }
        if (openedRef.current) {
          void updateEmbeddedWebPlayerBounds(bounds, visible);
        }
      });
    };

    syncBounds();

    const el = viewportRef.current;
    const observer =
      typeof ResizeObserver !== 'undefined' && el
        ? new ResizeObserver(() => syncBounds())
        : null;
    if (observer && el) observer.observe(el);

    window.addEventListener('resize', syncBounds);
    window.addEventListener('scroll', syncBounds, true);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('scroll', syncBounds, true);
    };
  }, [isNative, obscured, fullHeight, readBounds]);

  // Close the native child webview cleanly on unmount
  useEffect(() => {
    if (!isNative) return;
    return () => {
      openedRef.current = false;
      void closeEmbeddedWebPlayer();
    };
  }, [isNative]);

  const handleStepZoom = (delta: number) => {
    manualZoomRef.current = true;
    setZoom((prev) => {
      const next = Math.round((prev + delta) * 100) / 100;
      return Math.max(0.6, Math.min(1.25, next));
    });
  };

  const handleResetZoom = () => {
    manualZoomRef.current = true;
    setZoom(1);
  };

  return (
    <section
      className={`flex flex-col bg-[var(--sr-bg-panel)] border border-[var(--sr-border)] rounded-xl overflow-hidden ${
        fullHeight ? 'flex-1 min-h-0' : 'shrink-0'
      }`}
    >
      {/* Embedded Player Header & Service Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--sr-border)] bg-[var(--sr-bg-panel-header)] shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          {MINI_PLAYER_SERVICES.map((svc) => {
            const active = svc.id === serviceId;
            return (
              <button
                key={svc.id}
                type="button"
                onClick={() => onSelectService(svc.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)] border border-[var(--sr-border-strong)]'
                    : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)] border border-transparent'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-sm shrink-0"
                  style={{ backgroundColor: svc.accent }}
                  aria-hidden="true"
                />
                <span>{svc.name}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {inRoom && (onStartDesktopStream || onStopBroadcast) && (
            isBroadcasting && onStopBroadcast ? (
              <button
                type="button"
                onClick={onStopBroadcast}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-md transition-colors whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop Audio Stream</span>
              </button>
            ) : onStartDesktopStream ? (
              <button
                type="button"
                disabled={!canControl}
                onClick={onStartDesktopStream}
                title="Broadcast stereo audio from this player to everyone in the room"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap disabled:opacity-45"
              >
                <MonitorUp className="w-3.5 h-3.5" />
                <span>Stream Audio</span>
              </button>
            ) : null
          )}

          {isNative && (
            <div className="inline-flex items-center rounded-md border border-[var(--sr-border)] bg-[var(--sr-bg-control)] overflow-hidden">
              <button
                type="button"
                onClick={() => handleStepZoom(-0.1)}
                disabled={zoom <= 0.6}
                title="Zoom out player (shows full play bar on compact screens)"
                aria-label="Zoom out player"
                className="px-1.5 py-1 text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control-hover)] transition-colors disabled:opacity-40"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                title="Reset zoom to 100%"
                className="px-1.5 py-1 text-[11px] font-mono tabular-nums text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] transition-colors"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => handleStepZoom(0.1)}
                disabled={zoom >= 1.25}
                title="Zoom in player"
                aria-label="Zoom in player"
                className="px-1.5 py-1 text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control-hover)] transition-colors disabled:opacity-40"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isNative && (
            <button
              type="button"
              onClick={() => onPopOut(serviceId)}
              title="Move player to a separate floating window"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
            >
              <AppWindow className="w-3 h-3" />
              <span>Pop Out</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            title={inRoom ? 'Close web player and return to search & deck' : 'Close web player'}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] rounded-md transition-colors whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Native Embedded Webview Viewport Slot — fills entire available workspace height */}
      <div
        ref={viewportRef}
        className={`relative w-full bg-[var(--sr-bg-inset)] flex items-center justify-center ${
          fullHeight ? 'flex-1 min-h-0' : 'h-[620px]'
        }`}
      >
        {isNative ? (
          error ? (
            <div className="max-w-sm px-6 py-4 text-center space-y-2.5">
              <p className="text-xs font-medium text-[var(--sr-danger)]">{error}</p>
              <button
                type="button"
                onClick={() => onPopOut(serviceId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors"
              >
                <AppWindow className="w-3.5 h-3.5" />
                <span>Open in Floating Window</span>
              </button>
            </div>
          ) : obscured ? (
            <p className="max-w-sm px-4 text-center text-xs text-[var(--sr-text-muted)] leading-relaxed">
              {pickerActive
                ? `Select your screen with system audio enabled to stream to the room — ${activeService.name} will return automatically.`
                : `${activeService.name} hidden while dialog is open...`}
            </p>
          ) : (
            <div className="flex items-center gap-2 text-xs text-[var(--sr-text-muted)]">
              {loading && <Loader2 className="w-4 h-4 animate-spin text-[var(--sr-accent)]" />}
              <span>
                {loading ? `Loading ${activeService.name}...` : `${activeService.name} active`}
              </span>
            </div>
          )
        ) : (
          <div className="max-w-md px-6 py-5 text-center space-y-3">
            <div className="flex items-center justify-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: activeService.accent }}
                aria-hidden="true"
              />
              <h3 className="text-sm font-semibold text-[var(--sr-text-primary)]">
                {activeService.name} Web Player
              </h3>
            </div>
            <p className="text-xs text-[var(--sr-text-muted)] leading-relaxed">
              Web browsers block embedding {activeService.name} inside an iframe for login security.
              Open it in the Soundroom Desktop app to run {activeService.name} directly inside this
              stage, or open it in a browser tab below.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <a
                href={activeService.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors"
              >
                <span>Open {activeService.name}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              {inRoom && onStartDesktopStream && !isBroadcasting && (
                <button
                  type="button"
                  disabled={!canControl}
                  onClick={onStartDesktopStream}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border-strong)] rounded-lg transition-colors disabled:opacity-45"
                >
                  <MonitorUp className="w-3.5 h-3.5 text-[var(--sr-accent-text)]" />
                  <span>Stream Tab Audio</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
