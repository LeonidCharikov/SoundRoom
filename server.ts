import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer } from 'ws';
import {
  getSpotifyLikedTracks,
  getSpotifyPlaylistTracks,
  getSpotifyPlaylists,
  resolveMediaUrl,
  searchAppleCatalog,
  searchSpotifyCatalog,
  searchYouTubeCatalog,
  SpotifyApiError,
} from './server/mediaResolver.ts';
import {
  attachRoomSocket,
  canAcceptUploadForRoom,
  createRoomViaApi,
  getUploadedAudio,
  listPublicRooms,
  normalizeRoomCode,
  storeUploadedAudio,
} from './server/roomStore.ts';
import type { ResolvedMediaDraft } from './src/types.ts';

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
  'audio/webm',
  'audio/flac',
]);

const EXTRA_ALLOWED_ORIGINS = new Set(
  (process.env['ALLOWED_ORIGINS'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

function isAllowedCorsOrigin(origin: string, reqHost: string | undefined): boolean {
  if (
    origin === 'tauri://localhost' ||
    origin === 'http://tauri.localhost' ||
    origin === 'https://tauri.localhost' ||
    EXTRA_ALLOWED_ORIGINS.has(origin)
  ) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    if (reqHost && parsed.host.toLowerCase() === reqHost.toLowerCase()) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function createIpRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { windowStart: number; count: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    if (buckets.size > 4000) {
      for (const [key, entry] of buckets.entries()) {
        if (now - entry.windowStart > windowMs) buckets.delete(key);
      }
    }
    let entry = buckets.get(ip);
    if (!entry || now - entry.windowStart > windowMs) {
      entry = { windowStart: now, count: 0 };
      buckets.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    next();
  };
}

const roomCreateLimiter = createIpRateLimiter(20, 60_000);
const mediaResolveLimiter = createIpRateLimiter(60, 60_000);
const uploadLimiter = createIpRateLimiter(15, 60_000);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Baseline security headers & restricted CORS (allows same-origin, localhost dev,
// packaged Tauri desktop WebViews, and explicitly configured ALLOWED_ORIGINS).
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=()');

  const origin = req.headers.origin;
  if (origin && isAllowedCorsOrigin(origin, req.headers.host)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Track-Title');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'soundroom' });
});

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 2048 || /[\r\n\s]/.test(token)) return null;
  return token;
}

// Public non-secret runtime configuration (optional default public Spotify Client ID for PKCE)
app.get('/api/config', (_req, res) => {
  const defaultSpotifyClientId = (process.env['SPOTIFY_CLIENT_ID'] || '').trim();
  res.json({ defaultSpotifyClientId });
});

// Ensure trailing-slash callback variant also serves the static PKCE callback page
app.get('/auth-callback.html/', (_req, res) => {
  const dir = process.env['NODE_ENV'] === 'production' ? 'dist' : 'public';
  res.sendFile(path.resolve(dir, 'auth-callback.html'));
});

// --- Rooms & Hybrid Media API Routes ---
app.get('/api/rooms', (_req, res) => {
  res.json({ rooms: listPublicRooms() });
});

app.post('/api/rooms', roomCreateLimiter, (req, res) => {
  const body = req.body as {
    name?: string;
    isPublic?: boolean;
    passcode?: string | null;
    requireApproval?: boolean;
    isLocked?: boolean;
  };
  const created = createRoomViaApi({
    name: typeof body?.name === 'string' ? body.name : undefined,
    isPublic: typeof body?.isPublic === 'boolean' ? body.isPublic : true,
    passcode: typeof body?.passcode === 'string' ? body.passcode : null,
    requireApproval: typeof body?.requireApproval === 'boolean' ? body.requireApproval : false,
    isLocked: typeof body?.isLocked === 'boolean' ? body.isLocked : false,
  });
  res.status(201).json(created);
});

app.post('/api/resolve', mediaResolveLimiter, async (req, res) => {
  const body = req.body as { url?: string };
  if (typeof body?.url !== 'string') {
    res.status(400).json({ error: 'Please enter a media URL.' });
    return;
  }

  const spotifyAccessToken = extractBearerToken(req.headers.authorization);

  try {
    const draft = await resolveMediaUrl(body.url, spotifyAccessToken);
    res.json({ track: draft });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to resolve media URL.',
    });
  }
});

app.get('/api/search', mediaResolveLimiter, async (req, res) => {
  const query = typeof req.query['q'] === 'string' ? req.query['q'] : '';
  const source = typeof req.query['source'] === 'string' ? req.query['source'] : 'youtube';

  if (!query.trim()) {
    res.json({ results: [] });
    return;
  }

  if (source === 'youtube' || source === 'youtube_music') {
    const results = await searchYouTubeCatalog(query, source === 'youtube_music');
    res.json({ results });
    return;
  }

  if (source === 'spotify') {
    const spotifyAccessToken = extractBearerToken(req.headers.authorization);
    if (!spotifyAccessToken) {
      res.status(401).json({ error: 'Connect Spotify via PKCE to search the Spotify catalog.' });
      return;
    }
    try {
      const results = await searchSpotifyCatalog(query, spotifyAccessToken);
      res.json({ results });
    } catch (err) {
      const status = err instanceof SpotifyApiError ? err.status : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Spotify search failed.',
      });
    }
    return;
  }

  const results = await searchAppleCatalog(query);
  res.json({ results });
});

const RADIO_BROWSER_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
];

function isPrivateOrLoopbackStreamHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (/^(fc|fd|fe[89ab])[0-9a-f]{0,2}:/i.test(host)) return true;
  return false;
}

function sanitizeHttpsPublicUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    if (isPrivateOrLoopbackStreamHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

app.get('/api/radio/stations', mediaResolveLimiter, async (req, res) => {
  const rawCountry = typeof req.query['country'] === 'string' ? req.query['country'].trim().toUpperCase() : '';
  const rawGenre = typeof req.query['genre'] === 'string' ? req.query['genre'].trim().toLowerCase() : '';
  const rawQuery = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 64) : '';

  const qs = new URLSearchParams({
    limit: '60',
    order: 'clickcount',
    reverse: 'true',
    hidebroken: 'true',
    is_https: 'true',
  });
  if (/^[A-Z]{2}$/.test(rawCountry)) qs.set('countrycode', rawCountry);
  if (/^[a-z0-9 -]{1,32}$/.test(rawGenre)) qs.set('tag', rawGenre);
  if (rawQuery) qs.set('name', rawQuery);

  for (const mirror of RADIO_BROWSER_MIRRORS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const upstream = await fetch(`${mirror}/json/stations/search?${qs.toString()}`, {
        headers: {
          'User-Agent': 'Soundroom/1.0 (+https://github.com/LeonidCharikov/Soundroom)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!upstream.ok) continue;

      const rawStations = (await upstream.json()) as Array<{
        stationuuid?: string;
        name?: string;
        url?: string;
        url_resolved?: string;
        homepage?: string;
        favicon?: string;
        country?: string;
        countrycode?: string;
        tags?: string;
        codec?: string;
        bitrate?: number;
        votes?: number;
        hls?: number;
        lastcheckok?: number;
      }>;

      const seenUrls = new Set<string>();
      const seenNames = new Set<string>();
      const stations = [];

      for (const item of Array.isArray(rawStations) ? rawStations : []) {
        if (item.hls === 1 || item.lastcheckok === 0) continue;
        const streamUrl = sanitizeHttpsPublicUrl(item.url_resolved || item.url);
        if (!streamUrl || seenUrls.has(streamUrl)) continue;
        const pathLower = new URL(streamUrl).pathname.toLowerCase();
        if (
          pathLower.endsWith('.m3u8') ||
          pathLower.endsWith('.m3u') ||
          pathLower.endsWith('.pls') ||
          pathLower.endsWith('.asx')
        ) {
          continue;
        }
        const name = (item.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!name || seenNames.has(name.toLowerCase())) continue;

        seenUrls.add(streamUrl);
        seenNames.add(name.toLowerCase());

        const cc = (item.countrycode || '').trim().toUpperCase();
        stations.push({
          id: (item.stationuuid || `rb-${stations.length}`).slice(0, 64),
          name,
          streamUrl,
          homepageUrl: sanitizeHttpsPublicUrl(item.homepage),
          faviconUrl: sanitizeHttpsPublicUrl(item.favicon),
          countryCode: /^[A-Z]{2}$/.test(cc) ? cc : '',
          countryName: (item.country || '').trim().slice(0, 48) || 'Global',
          tags: (item.tags || '')
            .split(',')
            .map((t) => t.trim().toLowerCase())
            .filter((t) => t.length >= 2 && t.length <= 24)
            .slice(0, 4),
          codec: ((item.codec || 'MP3').toUpperCase().slice(0, 12) === 'UNKNOWN'
            ? 'STREAM'
            : (item.codec || 'MP3').toUpperCase().slice(0, 12)),
          bitrate: typeof item.bitrate === 'number' && item.bitrate > 0 ? Math.round(item.bitrate) : 0,
          votes: typeof item.votes === 'number' && item.votes > 0 ? Math.round(item.votes) : 0,
        });

        if (stations.length >= 30) break;
      }

      res.json({ stations });
      return;
    } catch {
      // Try next mirror
    } finally {
      clearTimeout(timeout);
    }
  }

  res.status(502).json({ error: 'Global radio directory is temporarily unavailable.', stations: [] });
});

app.get('/api/spotify/liked', async (req, res) => {
  const spotifyAccessToken = extractBearerToken(req.headers.authorization);
  if (!spotifyAccessToken) {
    res.status(401).json({ error: 'Connect Spotify via PKCE to browse Liked Songs.' });
    return;
  }
  try {
    const tracks = await getSpotifyLikedTracks(spotifyAccessToken);
    res.json({ tracks });
  } catch (err) {
    const status = err instanceof SpotifyApiError ? err.status : 502;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Could not load Liked Songs.',
    });
  }
});

app.get('/api/spotify/playlists', async (req, res) => {
  const spotifyAccessToken = extractBearerToken(req.headers.authorization);
  if (!spotifyAccessToken) {
    res.status(401).json({ error: 'Connect Spotify via PKCE to browse playlists.' });
    return;
  }
  try {
    const playlists = await getSpotifyPlaylists(spotifyAccessToken);
    res.json({ playlists });
  } catch (err) {
    const status = err instanceof SpotifyApiError ? err.status : 502;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Could not load Spotify playlists.',
    });
  }
});

app.get('/api/spotify/playlists/:playlistId/tracks', async (req, res) => {
  const spotifyAccessToken = extractBearerToken(req.headers.authorization);
  if (!spotifyAccessToken) {
    res.status(401).json({ error: 'Connect Spotify via PKCE to load playlist tracks.' });
    return;
  }
  const playlistId = String(req.params['playlistId'] ?? '').trim();
  if (!/^[a-zA-Z0-9]{16,32}$/.test(playlistId)) {
    res.status(400).json({ error: 'Invalid Spotify playlist ID.' });
    return;
  }
  try {
    const tracks = await getSpotifyPlaylistTracks(playlistId, spotifyAccessToken);
    res.json({ tracks });
  } catch (err) {
    const status = err instanceof SpotifyApiError ? err.status : 502;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Unable to load playlist tracks.',
    });
  }
});

app.post(
  '/api/rooms/:code/upload',
  uploadLimiter,
  express.raw({ type: '*/*', limit: '15mb' }),
  (req, res) => {
    const roomCode = normalizeRoomCode(String(req.params['code'] ?? ''));
    if (!roomCode) {
      res.status(400).json({ error: 'Invalid room code.' });
      return;
    }

    if (!canAcceptUploadForRoom(roomCode)) {
      res.status(403).json({ error: 'Uploads are only accepted for active, unlocked rooms.' });
      return;
    }

    const rawMime = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_MIMES.has(rawMime)) {
      res
        .status(415)
        .json({ error: 'Unsupported audio file format. Use MP3, WAV, M4A, OGG, or FLAC.' });
      return;
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'Empty audio upload.' });
      return;
    }

    const rawTitleHeader = req.headers['x-track-title'];
    let rawFileName = 'Local Audio Track';
    if (typeof rawTitleHeader === 'string' && rawTitleHeader.trim()) {
      try {
        rawFileName =
          decodeURIComponent(rawTitleHeader).replace(/\.[^.]+$/, '').trim() || 'Local Audio Track';
      } catch {
        rawFileName = rawTitleHeader.replace(/\.[^.]+$/, '').trim() || 'Local Audio Track';
      }
    }

    const stored = storeUploadedAudio({
      roomCode,
      mimeType: rawMime,
      fileName: rawFileName,
      buffer: req.body,
    });

    const draft: ResolvedMediaDraft = {
      platform: 'local_audio',
      title: stored.fileName,
      artist: 'Room Audio Stream',
      artworkUrl: null,
      sourceUrl: `/api/audio/${stored.id}`,
      externalId: stored.id,
      embedUrl: null,
      spotifyUri: null,
      audioUrl: `/api/audio/${stored.id}`,
      durationSec: null,
      syncCapability: 'full_sync',
    };

    res.status(201).json({ track: draft });
  },
);

app.get('/api/audio/:fileId', (req, res) => {
  const file = getUploadedAudio(String(req.params['fileId'] ?? ''));
  if (!file) {
    res.status(404).json({ error: 'Audio stream not found or expired.' });
    return;
  }

  const total = file.buffer.length;
  const range = req.headers.range;

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', file.mimeType);

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1;
      if (start >= 0 && start <= end && end < total) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        res.end(file.buffer.subarray(start, end + 1));
        return;
      }
    }
  }

  res.setHeader('Content-Length', String(total));
  res.end(file.buffer);
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  const server = http.createServer(app);

  // Real-time WebSocket endpoint for room sync, chat, and WebRTC peer-to-peer signaling.
  // Use noServer so non-/ws upgrade requests (such as Vite dev client) are never destroyed.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  wss.on('connection', (socket, request) => {
    const forwarded = request.headers['x-forwarded-for'];
    const rawIp =
      typeof forwarded === 'string' && forwarded.trim()
        ? forwarded.split(',')[0].trim()
        : request.socket.remoteAddress || 'unknown';
    attachRoomSocket(socket, rawIp);
  });

  server.on('upgrade', (request, socket, head) => {
    try {
      const pathname = new URL(request.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const disableHmr = process.env['DISABLE_HMR'] === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: disableHmr ? false : true,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`Soundroom server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
