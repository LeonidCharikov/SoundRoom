import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import type { SpotifyAuthStatus } from '../types';

interface SpotifyConnectModalProps {
  open: boolean;
  status: SpotifyAuthStatus;
  connecting: boolean;
  error: string | null;
  onClose: () => void;
  onConnect: (clientId?: string) => void;
  onDisconnect: () => void;
  onSaveClientId: (clientId: string) => void;
}

export function SpotifyConnectModal({
  open,
  status,
  connecting,
  error,
  onClose,
  onConnect,
  onDisconnect,
  onSaveClientId,
}: SpotifyConnectModalProps) {
  const [clientIdInput, setClientIdInput] = useState(status.clientId);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setClientIdInput(status.clientId);
  }, [status.clientId, open]);

  if (!open) return null;

  const callbackUrl = status.redirectUri || `${window.location.origin}/auth-callback.html`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveClientId(clientIdInput);
    onConnect(clientIdInput);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spotify-modal-title"
    >
      <div className="w-full max-w-lg bg-[#13151A] border border-white/[0.1] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
          <h2 id="spotify-modal-title" className="text-lg font-semibold text-white">
            Spotify PKCE Sign-In
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {status.connected ? (
            <div className="space-y-4">
              <div className="p-4 bg-[#0B0C0F] border border-white/[0.08] rounded-lg space-y-1">
                <p className="text-sm font-medium text-white">
                  Connected as {status.displayName || 'Spotify User'}
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Plan: {status.product || 'Unknown'} · Authenticated with secret-free OAuth 2.0
                  PKCE.
                </p>
              </div>
              {error && (
                <p
                  role="alert"
                  className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#F87171]/30 text-xs text-[#FCA5A5] leading-relaxed"
                >
                  {error}
                </p>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="px-4 py-2 text-sm font-medium text-[#F87171] hover:text-white bg-[#1A1D24] hover:bg-[#DC2626] rounded-lg transition-colors"
                >
                  Disconnect Spotify
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-2.5 text-xs text-[#D1D5DB] leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                <p>
                  Uses <strong className="text-white">OAuth 2.0 PKCE</strong> — no Client Secret is
                  needed, making this safe for open-source GitHub repositories and standalone
                  desktop builds.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="spotify-client-id" className="block text-xs text-[#9CA3AF]">
                    Public Spotify Client ID
                  </label>
                  <input
                    id="spotify-client-id"
                    type="text"
                    value={clientIdInput}
                    onChange={(e) => setClientIdInput(e.target.value)}
                    placeholder="e.g. 9f3c7d1a4b2e4c80a1d9b3f6c2e5a7b8"
                    className="w-full px-3.5 py-2.5 font-mono text-xs text-white placeholder-[#6B7280] bg-[#0B0C0F] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
                  />
                  <p className="text-[11px] text-[#9CA3AF]">
                    Create a free app at the{' '}
                    <a
                      href="https://developer.spotify.com/dashboard"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#FB923C] hover:underline inline-flex items-center gap-0.5"
                    >
                      <span>Spotify Developer Dashboard</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    and paste its public Client ID above (no Client Secret required).
                  </p>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs text-[#9CA3AF]">
                    Redirect URI to add in Spotify Dashboard
                  </span>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 min-w-0 truncate px-3 py-2 bg-[#0B0C0F] border border-white/[0.08] rounded-lg font-mono text-[11px] text-[#E5E7EB]">
                      {callbackUrl}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Uses Spotify’s official secure loopback/HTTPS format (
                    <code className="font-mono text-[#D1D5DB]">127.0.0.1</code> on desktop), so
                    Spotify accepts it without any “not secure” error.
                  </p>
                </div>

                {error && (
                  <p role="alert" className="text-xs text-[#F87171]">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={connecting || !clientIdInput.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors disabled:opacity-45"
                >
                  {connecting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {connecting ? 'Waiting for Spotify...' : 'Continue with Spotify (PKCE)'}
                  </span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
