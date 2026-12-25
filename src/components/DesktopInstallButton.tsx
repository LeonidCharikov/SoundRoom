import { useState } from 'react';
import { Download, Monitor, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function DesktopInstallButton({ variant = 'subtle' }: { variant?: 'subtle' | 'solid' }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === 'solid'
            ? 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap shrink-0'
            : 'inline-flex items-center gap-1.5 text-sm font-medium text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install Desktop App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-desktop-title"
        >
          <div className="w-full max-w-md bg-[#13151A] border border-white/[0.1] rounded-xl overflow-hidden">
            <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/[0.08]">
              <div className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-[#FB923C]" />
                <h2 id="install-desktop-title" className="text-base font-semibold text-white">
                  Install Soundroom Desktop App
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm text-[#D1D5DB] leading-relaxed">
              {isIOS ? (
                <ol className="list-decimal list-inside space-y-2 text-xs text-[#D1D5DB]">
                  <li>Tap the Share button in Safari’s toolbar.</li>
                  <li>Scroll down and choose Add to Home Screen.</li>
                  <li>Launch Soundroom as a standalone app from your home screen.</li>
                </ol>
              ) : (
                <div className="space-y-3 text-xs text-[#D1D5DB]">
                  <p>
                    Soundroom is configured as a standalone Desktop App (PWA) with its own window,
                    dock/taskbar icon, and media shortcuts.
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-[#9CA3AF]">
                    <li>
                      Open the direct app URL in Chrome, Edge, or Brave (outside embedded preview
                      frames).
                    </li>
                    <li>
                      Click the <strong className="text-white">Install Soundroom</strong> icon in
                      the right side of the browser address bar.
                    </li>
                    <li>
                      Launch Soundroom from your desktop Applications folder or taskbar.
                    </li>
                  </ol>
                </div>
              )}
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors"
                >
                  Got It
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#FEF3C7] bg-[#1F1A12] border border-[#F59E0B]/40 rounded-lg shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#FBBF24]" />
      <span>Offline — Reconnecting when network returns</span>
    </div>
  );
}
