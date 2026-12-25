import { CheckCircle2, Download, Loader2, RefreshCw, X } from 'lucide-react';
import { updaterService, type UpdaterState } from '../services/updaterService';

interface UpdatesModalProps {
  open: boolean;
  state: UpdaterState;
  onClose: () => void;
}

export function UpdatesModal({ open, state, onClose }: UpdatesModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="updates-modal-title"
    >
      <div className="w-full max-w-md bg-[#13151A] border border-white/[0.1] rounded-xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-white/[0.08]">
          <h2 id="updates-modal-title" className="text-sm font-semibold text-white">
            Soundroom Updates
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close updates dialog"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#0B0C10] border border-white/[0.07]">
            <div>
              <p className="text-xs font-semibold text-white">Installed Version</p>
              <p className="text-[11px] text-[#9CA3AF]">
                {state.isDesktop
                  ? 'Tauri Desktop · Signed GitHub Releases'
                  : 'Web Preview · Desktop auto-updater runs inside Tauri builds'}
              </p>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#FB923C]">
              v{state.currentVersion}
            </span>
          </div>

          {state.status === 'available' && state.availableUpdate && (
            <div className="p-3.5 rounded-lg bg-[#1A1410] border border-[#F97316]/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white">
                  Update available: v{state.availableUpdate.version}
                </p>
              </div>
              {state.availableUpdate.notes && (
                <p className="text-xs text-[#D1D5DB] whitespace-pre-wrap leading-relaxed">
                  {state.availableUpdate.notes}
                </p>
              )}
              <button
                type="button"
                onClick={() => void updaterService.installUpdate()}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download & Install Update</span>
              </button>
            </div>
          )}

          {state.status === 'downloading' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#D1D5DB]">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F97316]" />
                  <span>Downloading signed update...</span>
                </span>
                <span className="font-mono tabular-nums">
                  {state.progressPercent !== null ? `${state.progressPercent}%` : '...'}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#F97316] transition-all"
                  style={{ width: `${state.progressPercent ?? 25}%` }}
                />
              </div>
            </div>
          )}

          {state.status === 'up-to-date' && (
            <div className="flex items-center gap-2 text-xs text-[#34D399]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Soundroom is up to date.</span>
            </div>
          )}

          {state.status === 'web-only' && (
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              In-app binary auto-updates are active automatically in the packaged Windows, macOS,
              and Linux desktop builds published via GitHub Actions Releases.
            </p>
          )}

          {state.error && (
            <p role="alert" className="text-xs text-[#F87171]">
              {state.error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {state.isDesktop && (
              <button
                type="button"
                disabled={state.status === 'checking' || state.status === 'downloading'}
                onClick={() => void updaterService.checkForUpdate(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] rounded-lg transition-colors disabled:opacity-45"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${state.status === 'checking' ? 'animate-spin' : ''}`}
                />
                <span>{state.status === 'checking' ? 'Checking...' : 'Check for Updates'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D24] rounded-lg transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
