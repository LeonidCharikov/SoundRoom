import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { isTauriOrigin } from './lib/serverConfig';
import { initTheme } from './lib/themeService';

initTheme();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (isTauriOrigin()) {
    // Desktop builds load assets directly from the bundled Tauri binary.
    // Actively purge any stale PWA service worker/caches from earlier builds so
    // WebView2 never serves an outdated UI after upgrading or reinstalling.
    void (async () => {
      try {
        const hadController = Boolean(navigator.serviceWorker.controller);
        const registrations = await navigator.serviceWorker.getRegistrations();
        let removedAny = false;
        for (const reg of registrations) {
          const ok = await reg.unregister();
          if (ok) removedAny = true;
        }
        if ('caches' in window) {
          const cacheKeys = await caches.keys();
          await Promise.all(cacheKeys.map((key) => caches.delete(key)));
        }
        if (
          (hadController || removedAny) &&
          !window.sessionStorage.getItem('soundroom_sw_cleared')
        ) {
          window.sessionStorage.setItem('soundroom_sw_cleared', '1');
          window.location.reload();
        }
      } catch {
        // Ignore service worker cleanup errors
      }
    })();
  } else if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Ignore service worker registration errors in restricted contexts
      });
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
