const SERVER_URL_STORAGE_KEY = 'soundroom_server_url';

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

export function isTauriOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const hasTauriGlobal = Boolean(
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
  );
  const host = window.location.hostname.toLowerCase();
  const proto = window.location.protocol.toLowerCase();
  return hasTauriGlobal || host === 'tauri.localhost' || proto === 'tauri:';
}

export function getBuildDefaultServerUrl(): string {
  const envUrl =
    typeof import.meta.env?.VITE_SERVER_URL === 'string' ? import.meta.env.VITE_SERVER_URL : '';
  return normalizeServerUrl(envUrl);
}

export function getStoredServerUrl(): string {
  try {
    return normalizeServerUrl(window.localStorage.getItem(SERVER_URL_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function saveServerUrl(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  try {
    if (normalized) {
      window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage environments
  }
  return normalized;
}

/**
 * Returns the configured Soundroom relay server origin (e.g. "https://soundroom.example.com"),
 * or "" when using same-origin web hosting.
 */
export function getServerBaseUrl(): string {
  const stored = getStoredServerUrl();
  if (stored) return stored;
  const buildDefault = getBuildDefaultServerUrl();
  if (buildDefault) return buildDefault;
  return '';
}

/**
 * True when running inside a packaged Tauri desktop binary with no custom Relay Server configured.
 * In this default mode, whoever creates a room hosts it directly peer-to-peer with zero server URLs.
 */
export function isP2pHostMode(): boolean {
  if (!isTauriOrigin()) return false;
  const proto = window.location.protocol.toLowerCase();
  const host = window.location.hostname.toLowerCase();
  const isDevLocalhost =
    (proto === 'http:' || proto === 'https:') && (host === 'localhost' || host === '127.0.0.1');
  if (isDevLocalhost) return false;
  return !getServerBaseUrl();
}

/**
 * Desktop builds now work out of the box via peer-hosted rooms, so a Relay Server is strictly optional.
 */
export function needsDesktopServerSetup(): boolean {
  return false;
}

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = getServerBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}

export function wsUrl(path = '/ws'): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = getServerBaseUrl();
  if (base) {
    const parsed = new URL(base);
    const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${parsed.host}${cleanPath}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${cleanPath}`;
}

export function resolveMediaAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return apiUrl(url);
}

export function getInviteBaseUrl(): string {
  const base = getServerBaseUrl();
  if (base) return base;
  return window.location.origin;
}

export async function testServerConnection(
  candidateUrl: string,
): Promise<{ ok: boolean; normalizedUrl: string; latencyMs: number; error?: string }> {
  const normalizedUrl = normalizeServerUrl(candidateUrl);
  if (!normalizedUrl) {
    return {
      ok: false,
      normalizedUrl: '',
      latencyMs: 0,
      error: 'Enter a valid server URL (for example https://your-soundroom.onrender.com or http://localhost:3000).',
    };
  }

  const start = performance.now();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6500);
  try {
    const resp = await fetch(`${normalizedUrl}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    if (!resp.ok) {
      return {
        ok: false,
        normalizedUrl,
        latencyMs,
        error: `Server responded with HTTP ${resp.status}. Make sure the Soundroom backend is running there.`,
      };
    }
    const data = (await resp.json()) as { ok?: boolean; service?: string };
    if (!data?.ok) {
      return {
        ok: false,
        normalizedUrl,
        latencyMs,
        error: 'URL responded, but it does not look like a Soundroom relay server.',
      };
    }
    return { ok: true, normalizedUrl, latencyMs };
  } catch {
    return {
      ok: false,
      normalizedUrl,
      latencyMs: 0,
      error: `Could not reach ${normalizedUrl}. Verify the server is running and accessible.`,
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
