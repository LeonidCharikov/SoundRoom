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
} from './server/mediaResolver.ts';
import {
  attachRoomSocket,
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

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Allow packaged Tauri desktop apps (tauri://localhost, http://tauri.localhost)
// and remote Soundroom clients to connect to this relay server cleanly.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Track-Title');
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

app.post('/api/rooms', (req, res) => {
  const body = req.body as { name?: string; isPublic?: boolean };
  const created = createRoomViaApi({
    name: typeof body?.name === 'string' ? body.name : undefined,
    isPublic: typeof body?.isPublic === 'boolean' ? body.isPublic : true,
  });
  res.status(201).json(created);
});

app.post('/api/resolve', async (req, res) => {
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

app.get('/api/search', async (req, res) => {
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
    const results = await searchSpotifyCatalog(query, spotifyAccessToken);
    res.json({ results });
    return;
  }

  const results = await searchAppleCatalog(query);
  res.json({ results });
});

app.get('/api/spotify/liked', async (req, res) => {
  const spotifyAccessToken = extractBearerToken(req.headers.authorization);
  if (!spotifyAccessToken) {
    res.status(401).json({ error: 'Connect Spotify via PKCE to browse Liked Songs.' });
    return;
  }
  const tracks = await getSpotifyLikedTracks(spotifyAccessToken);
  res.json({ tracks });
});

app.get('/api/spotify/playlists', async (req, res) => {
  const spotifyAccessToken = extractBearerToken(req.headers.authorization);
  if (!spotifyAccessToken) {
    res.status(401).json({ error: 'Connect Spotify via PKCE to browse playlists.' });
    return;
  }
  const playlists = await getSpotifyPlaylists(spotifyAccessToken);
  res.json({ playlists });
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
  const tracks = await getSpotifyPlaylistTracks(playlistId, spotifyAccessToken);
  res.json({ tracks });
});

app.post(
  '/api/rooms/:code/upload',
  express.raw({ type: '*/*', limit: '15mb' }),
  (req, res) => {
    const roomCode = normalizeRoomCode(String(req.params['code'] ?? ''));
    if (!roomCode) {
      res.status(400).json({ error: 'Invalid room code.' });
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
  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', (socket) => {
    attachRoomSocket(socket);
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
