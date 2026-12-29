import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  MonitorUp,
  Square,
  X,
} from 'lucide-react';
import {
  MINI_PLAYER_SERVICES,
  closeEmbeddedWebPlayer,
  hideEmbeddedWebPlayer,
  openEmbeddedWebPlayer,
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
  fullHeight?: boolean;
  onSelectService: (serviceId: MiniPlayerServiceId) => void;
  onPopOut: (serviceId: MiniPlayerServiceId) => void;
  onStartDesktopStream?: () => void;
  onStopBroadcast?: () => void;
  onClose: () => void;
}

export function EmbeddedWebPlayerStage({
  serviceId,
  inRoom,
  canControl,
  isBroadcasting,
  obscured,
  fullHeight = false,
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
  const [tallStage, setTallStage] = useState(false);
  const [loading, setLoading] = useState(isNative);
  const [error, setError] = useState<string | null>(null);

  const activeService =
    MINI_PLAYER_SERVICES.find((s) => s.id === serviceId) ?? MINI_PLAYER_SERVICES[0];

  const readBounds = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.round(rect.left)),
      y: Math.max(0, Math.round(rect.top)),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height)),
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

      try {
        await openEmbeddedWebPlayer(serviceId, bounds);
        openedRef.current = true;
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
  }, [isNative, obscured, tallStage, fullHeight, readBounds]);

  // Close the native child webview cleanly on unmount
  useEffect(() => {
    if (!isNative) return;
    return () => {
      openedRef.current = false;
      void closeEmbeddedWebPlayer();
    };
  }, [isNative]);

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

          {!fullHeight && (
            <button
              type="button"
              onClick={() => setTallStage((prev) => !prev)}
              title={tallStage ? 'Use compact height' : 'Expand player height'}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
            >
              {tallStage ? (
                <>
                  <Minimize2 className="w-3 h-3" />
                  <span>Compact</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" />
                  <span>Expand</span>
                </>
              )}
            </button>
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
            title={inRoom ? 'Close web player and return to deck' : 'Close web player'}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] rounded-md transition-colors whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Native Embedded Webview Viewport Slot */}
      <div
        ref={viewportRef}
        className={`relative w-full bg-[var(--sr-bg-inset)] flex items-center justify-center ${
          fullHeight
            ? 'flex-1 min-h-[420px]'
            : tallStage
              ? 'h-[520px]'
              : 'h-[360px]'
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
            <p className="text-xs text-[var(--sr-text-muted)]">
              {activeService.name} paused while dialog is open...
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
