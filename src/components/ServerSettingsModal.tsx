import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Server, X } from 'lucide-react';
import {
  getBuildDefaultServerUrl,
  getServerBaseUrl,
  isTauriOrigin,
  saveServerUrl,
  testServerConnection,
} from '../lib/serverConfig';

interface ServerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (nextServerUrl: string) => void;
}

export function ServerSettingsModal({ open, onClose, onSaved }: ServerSettingsModalProps) {
  const [urlInput, setUrlInput] = useState('');
  const [testing, setTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrlInput(getServerBaseUrl());
    setStatusMessage(null);
    setError(null);
  }, [open]);

  if (!open) return null;

  const isDesktop = isTauriOrigin();
  const buildDefault = getBuildDefaultServerUrl();

  const handleTestAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (!urlInput.trim()) {
      saveServerUrl('');
      onSaved(buildDefault);
      onClose();
      return;
    }

    setTesting(true);
    const result = await testServerConnection(urlInput);
    setTesting(false);

    if (!result.ok) {
      setError(result.error || 'Could not reach server.');
      return;
    }

    const saved = saveServerUrl(result.normalizedUrl);
    setStatusMessage(`Connected to ${saved} (${result.latencyMs} ms)`);
    onSaved(saved);
    window.setTimeout(() => {
      onClose();
    }, 650);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="server-modal-title"
    >
      <div className="w-full max-w-lg bg-[#13151A] border border-white/[0.1] rounded-xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[#F97316]" />
            <h2 id="server-modal-title" className="text-sm font-semibold text-white">
              Room Hosting &amp; Relay Server
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close server settings"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleTestAndSave} className="p-5 space-y-4">
          <p className="text-xs text-[#D1D5DB] leading-relaxed">
            {isDesktop ? (
              <>
                By default, Soundroom desktop hosts rooms <strong className="text-white">peer-to-peer directly from the room creator’s app</strong> — no server URL required. Optionally enter a custom Relay Server below if you want a shared public Rooms Directory or server-hosted MP3 uploads.
              </>
            ) : (
              <>
                Leave blank to use this web app’s built-in server, or enter a custom Soundroom relay
                server URL (such as{' '}
                <code className="font-mono text-[#FB923C]">http://localhost:3000</code>).
              </>
            )}
          </p>

          <div className="space-y-1.5">
            <label htmlFor="relay-server-url" className="block text-xs text-[#9CA3AF]">
              Optional Custom Relay Server URL
            </label>
            <input
              id="relay-server-url"
              type="text"
              autoFocus
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Leave blank for zero-setup Peer Hosting"
              className="w-full px-3.5 py-2.5 font-mono text-xs text-white placeholder-[#6B7280] bg-[#0B0C10] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
            />
          </div>

          {statusMessage && (
            <div className="flex items-center gap-2 text-xs text-[#34D399]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-[#F87171]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            {urlInput.trim() ? (
              <button
                type="button"
                onClick={() => {
                  saveServerUrl('');
                  setUrlInput('');
                  onSaved(buildDefault);
                  onClose();
                }}
                className="px-3 py-2 text-xs font-medium text-[#FB923C] hover:text-white transition-colors"
              >
                Use Peer Hosting
              </button>
            ) : (
              <span className="text-[11px] text-[#34D399]">Peer-Hosted mode active</span>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D24] rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={testing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors disabled:opacity-50"
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {testing ? 'Testing...' : urlInput.trim() ? 'Test & Save Server' : 'Save'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
