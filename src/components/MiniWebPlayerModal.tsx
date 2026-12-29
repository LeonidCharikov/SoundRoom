import { useCallback, useEffect, useState } from 'react';
import { AppWindow, ExternalLink, LayoutPanelTop, MonitorUp, Pin, PinOff, X } from 'lucide-react';
import {
  MINI_PLAYER_SERVICES,
  closeMiniWebPlayer,
  listOpenMiniWebPlayers,
  openMiniWebPlayer,
  setMiniWebPlayerAlwaysOnTop,
  supportsNativeMiniPlayer,
  type MiniPlayerServiceId,
} from '../services/miniPlayerService';

interface MiniWebPlayerModalProps {
  open: boolean;
  inRoom: boolean;
  canControl: boolean;
  activeEmbeddedService: MiniPlayerServiceId | null;
  onClose: () => void;
  onOpenEmbedded: (serviceId: MiniPlayerServiceId) => void;
  onCloseEmbedded: () => void;
  onStartDesktopStream?: () => void;
}

export function MiniWebPlayerModal({
  open,
  inRoom,
  canControl,
  activeEmbeddedService,
  onClose,
  onOpenEmbedded,
  onCloseEmbedded,
  onStartDesktopStream,
}: MiniWebPlayerModalProps) {
  const isNative = supportsNativeMiniPlayer();
  const [openPlayers, setOpenPlayers] = useState<MiniPlayerServiceId[]>([]);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [busyId, setBusyId] = useState<MiniPlayerServiceId | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshOpenPlayers = useCallback(async () => {
    if (!isNative) return;
    const active = await listOpenMiniWebPlayers();
    setOpenPlayers(active);
  }, [isNative]);

  useEffect(() => {
    if (!open || !isNative) return;
    setError(null);
    void refreshOpenPlayers();
  }, [open, isNative, refreshOpenPlayers]);

  if (!open) return null;

  const handleOpenPopOut = async (serviceId: MiniPlayerServiceId) => {
    setError(null);
    setBusyId(serviceId);
    try {
      await openMiniWebPlayer(serviceId, alwaysOnTop);
      await refreshOpenPlayers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open Mini Web Player window.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClosePopOut = async (serviceId: MiniPlayerServiceId) => {
    setError(null);
    setBusyId(serviceId);
    try {
      await closeMiniWebPlayer(serviceId);
      await refreshOpenPlayers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not close Mini Web Player window.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePin = async () => {
    const nextPinned = !alwaysOnTop;
    setAlwaysOnTop(nextPinned);
    if (!isNative || openPlayers.length === 0) return;
    try {
      await Promise.all(
        openPlayers.map((id) => setMiniWebPlayerAlwaysOnTop(id, nextPinned)),
      );
    } catch {
      // Ignore if a window was closed externally
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--sr-scrim)] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mini-web-player-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--sr-bg-panel)] border border-[var(--sr-border-strong)] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[var(--sr-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <AppWindow className="w-4 h-4 text-[var(--sr-accent)] shrink-0" />
            <h2
              id="mini-web-player-title"
              className="text-base font-semibold text-[var(--sr-text-primary)] truncate"
            >
              Mini Web Players
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isNative && (
              <button
                type="button"
                onClick={() => void handleTogglePin()}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  alwaysOnTop
                    ? 'bg-[var(--sr-accent-soft)] text-[var(--sr-accent-text)] border-[var(--sr-accent)]/40'
                    : 'bg-[var(--sr-bg-inset)] text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] border-[var(--sr-border-strong)]'
                }`}
              >
                {alwaysOnTop ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                <span>{alwaysOnTop ? 'Pop-out on top: On' : 'Pop-out on top: Off'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Mini Web Players"
              className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          <p className="text-xs text-[var(--sr-text-muted)] leading-relaxed">
            Open Apple Music, Spotify, YouTube Music, SoundCloud, TIDAL, or Deezer directly inside
            Soundroom’s stage with your own saved login session—or pop any player out into a
            floating window.
            {isNative
              ? ' Each player runs isolated from Soundroom’s internal permissions.'
              : ' In the web preview, services open in a dedicated browser tab; use the desktop app for built-in embedded players.'}
          </p>

          {error && (
            <p role="alert" className="text-xs text-[var(--sr-danger)]">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {MINI_PLAYER_SERVICES.map((service) => {
              const isPopOutOpen = openPlayers.includes(service.id);
              const isEmbeddedActive = activeEmbeddedService === service.id;
              const isBusy = busyId === service.id;

              return (
                <div
                  key={service.id}
                  className={`flex flex-col justify-between gap-3 p-3.5 rounded-lg bg-[var(--sr-bg-inset)] border transition-colors ${
                    isEmbeddedActive
                      ? 'border-[var(--sr-accent)]/60'
                      : 'border-[var(--sr-border)]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: service.accent }}
                          aria-hidden="true"
                        />
                        <h3 className="text-sm font-semibold text-[var(--sr-text-primary)] truncate">
                          {service.name}
                        </h3>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--sr-text-muted)] truncate">
                        {service.domain}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--sr-text-muted)] leading-relaxed">
                      {service.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sr-border-subtle)]">
                    {isNative ? (
                      <>
                        <span className="text-[11px] text-[var(--sr-text-muted)] truncate">
                          {isEmbeddedActive
                            ? 'Active in stage'
                            : isPopOutOpen
                              ? 'Pop-out open'
                              : 'Ready'}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isPopOutOpen ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleClosePopOut(service.id)}
                              className="px-2 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              Close Pop-Out
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleOpenPopOut(service.id)}
                              title="Open in a separate floating window"
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              <AppWindow className="w-3 h-3" />
                              <span>Pop Out</span>
                            </button>
                          )}

                          {isEmbeddedActive ? (
                            <button
                              type="button"
                              onClick={() => {
                                onCloseEmbedded();
                                onClose();
                              }}
                              className="px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border-strong)] rounded-md transition-colors whitespace-nowrap"
                            >
                              Close Stage
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenEmbedded(service.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap"
                            >
                              <LayoutPanelTop className="w-3.5 h-3.5" />
                              <span>Open in App</span>
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] text-[var(--sr-text-muted)]">
                          Web browser mode
                        </span>
                        <a
                          href={service.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap"
                        >
                          <span>Open Player</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {inRoom && onStartDesktopStream && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[var(--sr-bg-inset)] border border-[var(--sr-border)]">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--sr-text-primary)]">
                  Want everyone in the room to hear your Mini Web Player?
                </p>
                <p className="text-[11px] text-[var(--sr-text-muted)]">
                  Sends pure stereo audio only (~128 kbps)—screen video is dropped immediately so
                  nobody sees your screen and it uses minimal internet data.
                </p>
              </div>
              <button
                type="button"
                disabled={!canControl}
                onClick={() => {
                  onClose();
                  onStartDesktopStream();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <MonitorUp className="w-3.5 h-3.5" />
                <span>Stream Desktop Audio</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
