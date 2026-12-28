import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl, isP2pHostMode, isTauriOrigin } from '../lib/serverConfig';
import type { SpotifyAuthStatus } from '../types';

const SPOTIFY_CLIENT_ID_KEY = 'soundroom_spotify_client_id';
const SPOTIFY_SESSION_KEY = 'soundroom_spotify_session_v1';
const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const DESKTOP_SPOTIFY_REDIRECT_URI = 'http://127.0.0.1:43821/callback';
const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
].join(' ');

interface TauriRuntimeBridge {
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  __TAURI__?: {
    event?: {
      listen?: <T = unknown>(
        eventName: string,
        handler: (event: { payload: T }) => void,
      ) => Promise<() => void>;
    };
  };
}

interface SpotifyLoopbackPayload {
  code?: string | null;
  state?: string | null;
  error?: string | null;
}

function getTauriBridge(): TauriRuntimeBridge {
  return window as unknown as TauriRuntimeBridge;
}

function hasTauriLoopback(): boolean {
  return typeof getTauriBridge().__TAURI_INTERNALS__?.invoke === 'function';
}

function computeSpotifyRedirectUri(): string {
  if (isTauriOrigin() || hasTauriLoopback()) {
    return DESKTOP_SPOTIFY_REDIRECT_URI;
  }
  // Spotify RFC 8252 rejects "http://localhost:..." as insecure; rewrite to 127.0.0.1 if on local HTTP
  if (
    window.location.protocol === 'http:' &&
    window.location.hostname.toLowerCase() === 'localhost'
  ) {
    const portPart = window.location.port ? `:${window.location.port}` : '';
    return `http://127.0.0.1${portPart}/auth-callback.html`;
  }
  return `${window.location.origin}/auth-callback.html`;
}

interface PkcePendingFlow {
  state: string;
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
}

interface TokenBundle {
  accessToken: string;
  refreshToken: string | null;
  expiresAtMs: number;
  clientId: string;
  displayName?: string | null;
  product?: string | null;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomVerifier(byteLength = 48): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function computeSha256Challenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return toBase64Url(new Uint8Array(digest));
}

function readStoredClientId(): string {
  try {
    return (window.localStorage.getItem(SPOTIFY_CLIENT_ID_KEY) || '').trim();
  } catch {
    return '';
  }
}

function readStoredSession(): TokenBundle | null {
  try {
    const raw = window.localStorage.getItem(SPOTIFY_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TokenBundle>;
    if (
      typeof parsed.accessToken !== 'string' ||
      !parsed.accessToken ||
      typeof parsed.clientId !== 'string' ||
      !parsed.clientId ||
      typeof parsed.expiresAtMs !== 'number'
    ) {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : null,
      expiresAtMs: parsed.expiresAtMs,
      clientId: parsed.clientId,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      product: typeof parsed.product === 'string' ? parsed.product : null,
    };
  } catch {
    return null;
  }
}

function saveStoredSession(bundle: TokenBundle | null): void {
  try {
    if (!bundle) {
      window.localStorage.removeItem(SPOTIFY_SESSION_KEY);
    } else {
      window.localStorage.setItem(SPOTIFY_SESSION_KEY, JSON.stringify(bundle));
    }
  } catch {
    // Ignore restricted storage environments
  }
}

export function useSpotifyAuth() {
  const initialSession = useRef<TokenBundle | null>(readStoredSession());

  const [defaultClientId, setDefaultClientId] = useState('');
  const [customClientId, setCustomClientId] = useState(
    () => readStoredClientId() || initialSession.current?.clientId || '',
  );
  const [connected, setConnected] = useState(() => Boolean(initialSession.current));
  const [displayName, setDisplayName] = useState<string | null>(
    () => initialSession.current?.displayName ?? null,
  );
  const [product, setProduct] = useState<string | null>(
    () => initialSession.current?.product ?? null,
  );
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokenRef = useRef<TokenBundle | null>(initialSession.current);
  const pendingFlowRef = useRef<PkcePendingFlow | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const effectiveClientId = (customClientId || defaultClientId).trim();
  const redirectUri = computeSpotifyRedirectUri();

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const disconnect = useCallback(() => {
    tokenRef.current = null;
    pendingFlowRef.current = null;
    saveStoredSession(null);
    setConnected(false);
    setDisplayName(null);
    setProduct(null);
    setError(null);
  }, []);

  const fetchProfile = useCallback(async (accessToken: string) => {
    try {
      const resp = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!resp.ok) {
        if (resp.status === 403) {
          let detail = '';
          try {
            detail = (await resp.text()).trim().slice(0, 180);
          } catch {
            // Ignore body parse failure
          }
          setError(
            `Signed in, but Spotify Web API returned 403${detail ? ` (${detail})` : ''}. In Spotify Developer Dashboard, ensure Web API is enabled, your email is added under User Management, and the app owner has Spotify Premium.`,
          );
        }
        return;
      }
      const profile = (await resp.json()) as {
        display_name?: string;
        product?: string;
      };
      const nextName = profile.display_name ?? null;
      const nextProduct = profile.product ?? null;
      setDisplayName(nextName);
      setProduct(nextProduct);
      setError(null);
      if (tokenRef.current) {
        tokenRef.current = {
          ...tokenRef.current,
          displayName: nextName,
          product: nextProduct,
        };
        saveStoredSession(tokenRef.current);
      }
    } catch {
      // Optional profile fetch failure should not abort connection
    }
  }, []);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    const bundle = tokenRef.current;
    if (!bundle) return null;

    if (bundle.expiresAtMs > Date.now() + 60_000) {
      return bundle.accessToken;
    }

    if (!bundle.refreshToken) {
      disconnect();
      return null;
    }

    try {
      const resp = await fetch(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: bundle.clientId,
          grant_type: 'refresh_token',
          refresh_token: bundle.refreshToken,
        }),
      });
      if (!resp.ok) {
        if (resp.status === 400 || resp.status === 401) {
          disconnect();
          return null;
        }
        return bundle.accessToken;
      }

      const data = (await resp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (data.access_token) {
        bundle.accessToken = data.access_token;
        if (data.refresh_token) bundle.refreshToken = data.refresh_token;
        bundle.expiresAtMs = Date.now() + (data.expires_in ?? 3600) * 1000;
        saveStoredSession(bundle);
      }
    } catch {
      // Keep existing session on transient network failure
    }

    return bundle.accessToken;
  }, [disconnect]);

  // Restore & silently refresh persisted Spotify PKCE session on app startup
  useEffect(() => {
    let active = true;
    const restore = async () => {
      if (!tokenRef.current) return;
      const validToken = await getAccessToken();
      if (!active) return;
      if (validToken) {
        setConnected(true);
        void fetchProfile(validToken);
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, [fetchProfile, getAccessToken]);

  useEffect(() => {
    if (isP2pHostMode()) return;
    let active = true;
    fetch(apiUrl('/api/config'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { defaultSpotifyClientId?: string } | null) => {
        if (active && data?.defaultSpotifyClientId) {
          setDefaultClientId(data.defaultSpotifyClientId.trim());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const saveClientId = useCallback((nextId: string) => {
    const cleaned = nextId.trim();
    setCustomClientId(cleaned);
    setError(null);
    try {
      if (cleaned) {
        window.localStorage.setItem(SPOTIFY_CLIENT_ID_KEY, cleaned);
      } else {
        window.localStorage.removeItem(SPOTIFY_CLIENT_ID_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const exchangePkceCode = useCallback(
    async (code: string, flow: PkcePendingFlow) => {
      try {
        const resp = await fetch(SPOTIFY_TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: flow.clientId,
            grant_type: 'authorization_code',
            code,
            redirect_uri: flow.redirectUri,
            code_verifier: flow.codeVerifier,
          }),
        });

        const data = (await resp.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          error?: string;
          error_description?: string;
        };

        if (!resp.ok || !data.access_token) {
          throw new Error(
            data.error_description || data.error || 'Spotify PKCE token exchange failed.',
          );
        }

        const bundle: TokenBundle = {
          accessToken: data.access_token,
          refreshToken: data.refresh_token ?? null,
          expiresAtMs: Date.now() + (data.expires_in ?? 3600) * 1000,
          clientId: flow.clientId,
        };
        tokenRef.current = bundle;
        saveStoredSession(bundle);
        setConnected(true);
        setError(null);
        await fetchProfile(data.access_token);
      } catch (err) {
        tokenRef.current = null;
        saveStoredSession(null);
        setConnected(false);
        setError(err instanceof Error ? err.message : 'Spotify sign-in failed.');
      } finally {
        setConnecting(false);
      }
    },
    [fetchProfile],
  );

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        pendingFlowRef.current = null;
        setConnecting(false);
        setError(
          typeof event.data.error === 'string' ? event.data.error : 'Spotify sign-in cancelled.',
        );
        return;
      }

      if (event.data?.type === 'OAUTH_PKCE_CODE') {
        stopPolling();
        popupRef.current = null;
        const pending = pendingFlowRef.current;
        pendingFlowRef.current = null;

        const code = typeof event.data.code === 'string' ? event.data.code : '';
        const incomingState = typeof event.data.state === 'string' ? event.data.state : '';

        if (!pending || !code || incomingState !== pending.state) {
          setConnecting(false);
          setError('Security state mismatch. Please try connecting again.');
          return;
        }

        void exchangePkceCode(code, pending);
      }
    };

    window.addEventListener('message', handleMessage);

    let unlistenTauri: (() => void) | null = null;
    const listen = getTauriBridge().__TAURI__?.event?.listen;
    if (typeof listen === 'function') {
      void listen<SpotifyLoopbackPayload>('soundroom://spotify-oauth-callback', (event) => {
        const payload = event.payload || {};
        const pending = pendingFlowRef.current;
        pendingFlowRef.current = null;

        if (payload.error) {
          setConnecting(false);
          setError(payload.error === 'access_denied' ? 'Spotify sign-in cancelled.' : payload.error);
          return;
        }

        const code = typeof payload.code === 'string' ? payload.code : '';
        const incomingState = typeof payload.state === 'string' ? payload.state : '';
        if (!pending || !code || incomingState !== pending.state) {
          setConnecting(false);
          setError('Security state mismatch. Please try connecting again.');
          return;
        }

        void exchangePkceCode(code, pending);
      }).then((fn) => {
        unlistenTauri = fn;
      });
    }

    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
      if (unlistenTauri) unlistenTauri();
    };
  }, [exchangePkceCode, stopPolling]);

  const connect = useCallback(
    async (overrideClientId?: string) => {
      const clientIdToUse = (overrideClientId ?? effectiveClientId).trim();
      if (!/^[a-zA-Z0-9]{16,64}$/.test(clientIdToUse)) {
        setError('Enter a valid Spotify Client ID from your Spotify Developer Dashboard.');
        return;
      }

      if (overrideClientId !== undefined) {
        saveClientId(clientIdToUse);
      }

      setError(null);
      setConnecting(true);

      try {
        const codeVerifier = generateRandomVerifier(48);
        const codeChallenge = await computeSha256Challenge(codeVerifier);
        const state = generateRandomVerifier(24);

        const flow: PkcePendingFlow = {
          state,
          codeVerifier,
          clientId: clientIdToUse,
          redirectUri,
        };
        pendingFlowRef.current = flow;

        const params = new URLSearchParams({
          client_id: clientIdToUse,
          response_type: 'code',
          redirect_uri: redirectUri,
          code_challenge_method: 'S256',
          code_challenge: codeChallenge,
          state,
          scope: SPOTIFY_SCOPES,
        });

        const authorizeUrl = `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`;

        // In Tauri desktop, launch a local RFC 8252 127.0.0.1 loopback server and open system browser
        const invoke = getTauriBridge().__TAURI_INTERNALS__?.invoke;
        if (typeof invoke === 'function') {
          await invoke('start_spotify_oauth_loopback', { authUrl: authorizeUrl });
          return;
        }

        const popup = window.open(
          authorizeUrl,
          'spotify_pkce_popup',
          'width=560,height=720',
        );

        if (!popup) {
          pendingFlowRef.current = null;
          setConnecting(false);
          setError('Please allow popups for this app to sign in with Spotify.');
          return;
        }

        popupRef.current = popup;
        stopPolling();
        pollTimerRef.current = window.setInterval(() => {
          if (!popup.closed) return;
          stopPolling();
          popupRef.current = null;
          if (pendingFlowRef.current) {
            pendingFlowRef.current = null;
            setConnecting(false);
          }
        }, 500);
      } catch (err) {
        pendingFlowRef.current = null;
        setConnecting(false);
        setError(err instanceof Error ? err.message : 'Unable to start Spotify PKCE sign-in.');
      }
    },
    [effectiveClientId, redirectUri, saveClientId, stopPolling],
  );

  const status: SpotifyAuthStatus = {
    clientId: effectiveClientId,
    defaultClientId,
    connected,
    displayName,
    product,
    redirectUri,
  };

  return {
    status,
    connecting,
    error,
    connect,
    disconnect,
    saveClientId,
    getAccessToken,
  };
}
