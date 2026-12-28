import { apiUrl, isP2pHostMode } from '../lib/serverConfig';
import type { ResolvedMediaDraft, SpotifyPlaylistSummary } from '../types';

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const SPOTIFY_ID_RE = /^[a-zA-Z0-9]{16,32}$/;
const APPLE_COUNTRY_RE = /^[a-z]{2}$/i;
const NUMERIC_ID_RE = /^\d{4,16}$/;
const SOUNDCLOUD_PATH_RE = /^\/[a-zA-Z0-9_-]{1,80}\/[a-zA-Z0-9_-]{1,120}\/?$/;

interface TauriInvokeGlobal {
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

async function tauriProxyGetText(url: string): Promise<string | null> {
  const invoke = (window as unknown as TauriInvokeGlobal).__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === 'function') {
    try {
      return await invoke<string>('proxy_http_get', { url });
    } catch {
      return null;
    }
  }
  try {
    const resp = await fetch(url);
    return resp.ok ? await resp.text() : null;
  } catch {
    return null;
  }
}

async function fetchJsonDirect<T>(
  url: string,
  headers?: Record<string, string>,
  useTauriProxy = false,
): Promise<T | null> {
  if (useTauriProxy) {
    const text = await tauriProxyGetText(url);
    if (!text) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }
  try {
    const resp = await fetch(url, { headers });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

async function readSpotifyErrorDetail(resp: Response): Promise<string> {
  try {
    const text = await resp.text();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string };
      if (typeof parsed.error === 'string') return parsed.error;
      if (parsed.error && typeof parsed.error.message === 'string') return parsed.error.message;
    } catch {
      // Plain text error body (Spotify frequently sends plain text for 403 dashboard restrictions)
    }
    return text.trim().slice(0, 220);
  } catch {
    return '';
  }
}

async function fetchSpotifyJson<T>(url: string, spotifyToken: string): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(url, {
      headers: {
        Authorization: `Bearer ${spotifyToken}`,
        Accept: 'application/json',
      },
    });
  } catch {
    throw new Error('Network error while contacting Spotify Web API.');
  }

  if (resp.ok) {
    return (await resp.json()) as T;
  }

  const detail = await readSpotifyErrorDetail(resp);
  if (resp.status === 401) {
    throw new Error(
      'Spotify session expired or missing permissions (401). Disconnect and reconnect Spotify in the sidebar.',
    );
  }
  if (resp.status === 403) {
    const reason = detail ? ` (${detail})` : '';
    throw new Error(
      `Spotify API blocked this request (403)${reason}. Check Spotify Developer Dashboard: enable Web API, add your Spotify email under User Management, and note Spotify requires Premium on the Developer App owner account.`,
    );
  }
  if (resp.status === 429) {
    throw new Error('Spotify rate limit reached (429). Wait a few seconds and try again.');
  }
  throw new Error(`Spotify API error (${resp.status})${detail ? `: ${detail}` : '.'}`);
}

function cleanText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 160) : fallback;
}

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function parseDurationText(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

interface RawSpotifyTrack {
  id?: string;
  name?: string;
  uri?: string;
  duration_ms?: number;
  artists?: Array<{ name?: string }>;
  album?: { images?: Array<{ url?: string }> };
}

function mapSpotifyTrack(item: RawSpotifyTrack | null | undefined): ResolvedMediaDraft | null {
  if (!item?.id || !SPOTIFY_ID_RE.test(item.id) || !item.name) return null;
  const artists =
    item.artists
      ?.map((a) => a.name)
      .filter(Boolean)
      .join(', ') || 'Spotify';
  return {
    platform: 'spotify',
    title: cleanText(item.name, 'Spotify Track'),
    artist: cleanText(artists, 'Spotify'),
    artworkUrl: safeHttpsUrl(item.album?.images?.[0]?.url),
    sourceUrl: `https://open.spotify.com/track/${item.id}`,
    externalId: `track:${item.id}`,
    embedUrl: `https://open.spotify.com/embed/track/${item.id}?utm_source=generator&theme=0`,
    spotifyUri: item.uri ?? `spotify:track:${item.id}`,
    audioUrl: null,
    durationSec:
      typeof item.duration_ms === 'number' && item.duration_ms > 0
        ? Math.round(item.duration_ms / 1000)
        : null,
    syncCapability: 'sdk_or_embed',
  };
}

async function resolveMediaDirect(
  rawUrl: string,
  spotifyToken: string | null,
): Promise<ResolvedMediaDraft> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('That does not look like a valid URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http and https links are supported.');
  }

  const host = parsed.hostname.toLowerCase();

  // 1. YouTube / YouTube Music
  let ytId: string | null = null;
  let isYtMusic = host === 'music.youtube.com';
  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    if (YOUTUBE_ID_RE.test(seg)) ytId = seg;
  } else if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com'
  ) {
    const v = parsed.searchParams.get('v');
    if (v && YOUTUBE_ID_RE.test(v)) ytId = v;
    else {
      const segs = parsed.pathname.split('/').filter(Boolean);
      if (
        segs.length >= 2 &&
        ['shorts', 'embed', 'live'].includes(segs[0]) &&
        YOUTUBE_ID_RE.test(segs[1])
      ) {
        ytId = segs[1];
      }
    }
  }

  if (ytId) {
    const oembed = await fetchJsonDirect<{
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    }>(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`,
      undefined,
      true,
    );
    return {
      platform: isYtMusic ? 'youtube_music' : 'youtube',
      title: cleanText(oembed?.title, isYtMusic ? 'YouTube Music Track' : 'YouTube Video'),
      artist: cleanText(oembed?.author_name, isYtMusic ? 'YouTube Music' : 'YouTube'),
      artworkUrl:
        safeHttpsUrl(oembed?.thumbnail_url) ?? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      sourceUrl: isYtMusic
        ? `https://music.youtube.com/watch?v=${ytId}`
        : `https://www.youtube.com/watch?v=${ytId}`,
      externalId: ytId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}`,
      spotifyUri: null,
      audioUrl: null,
      durationSec: null,
      syncCapability: 'full_sync',
    };
  }

  // 2. Spotify
  if (host === 'open.spotify.com') {
    const segs = parsed.pathname.split('/').filter(Boolean);
    const filtered = segs[0]?.startsWith('intl-') ? segs.slice(1) : segs;
    const kind = filtered[0];
    const id = filtered[1];
    if (kind && id && ['track', 'album', 'playlist', 'episode'].includes(kind) && SPOTIFY_ID_RE.test(id)) {
      const canonicalUrl = `https://open.spotify.com/${kind}/${id}`;
      let title = `Spotify ${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
      let artist = 'Spotify';
      let artworkUrl: string | null = null;
      let durationSec: number | null = null;

      if (spotifyToken && kind === 'track') {
        const trackData = await fetchJsonDirect<RawSpotifyTrack>(
          `https://api.spotify.com/v1/tracks/${id}`,
          { Authorization: `Bearer ${spotifyToken}` },
        );
        const mapped = mapSpotifyTrack(trackData);
        if (mapped) return mapped;
      }

      const oembed = await fetchJsonDirect<{ title?: string; thumbnail_url?: string }>(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
        undefined,
        true,
      );
      if (oembed?.title) title = cleanText(oembed.title, title);
      artworkUrl = safeHttpsUrl(oembed?.thumbnail_url);

      return {
        platform: 'spotify',
        title,
        artist,
        artworkUrl,
        sourceUrl: canonicalUrl,
        externalId: `${kind}:${id}`,
        embedUrl: `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`,
        spotifyUri: `spotify:${kind}:${id}`,
        audioUrl: null,
        durationSec,
        syncCapability: kind === 'track' ? 'sdk_or_embed' : 'embed_sync',
      };
    }
  }

  // 3. Apple Music
  if (host === 'music.apple.com') {
    const segs = parsed.pathname.split('/').filter(Boolean);
    if (segs.length >= 3 && APPLE_COUNTRY_RE.test(segs[0]) && ['album', 'song', 'playlist'].includes(segs[1])) {
      const country = segs[0].toLowerCase();
      const trackParam = parsed.searchParams.get('i');
      const lastSeg = segs[segs.length - 1];
      const lookupId =
        trackParam && NUMERIC_ID_RE.test(trackParam)
          ? trackParam
          : NUMERIC_ID_RE.test(lastSeg)
            ? lastSeg
            : null;
      const safePath = `/${segs.map((s) => encodeURIComponent(s)).join('/')}${
        trackParam && NUMERIC_ID_RE.test(trackParam) ? `?i=${trackParam}` : ''
      }`;

      let title = 'Apple Music Track';
      let artist = 'Apple Music';
      let artworkUrl: string | null = null;
      let audioUrl: string | null = null;
      let durationSec: number | null = null;

      if (lookupId) {
        const data = await fetchJsonDirect<{
          results?: Array<{
            trackName?: string;
            collectionName?: string;
            artistName?: string;
            artworkUrl100?: string;
            previewUrl?: string;
            trackTimeMillis?: number;
          }>;
        }>(`https://itunes.apple.com/lookup?id=${encodeURIComponent(lookupId)}&country=${encodeURIComponent(country)}`);
        const item = data?.results?.[0];
        if (item) {
          title = cleanText(item.trackName || item.collectionName, title);
          artist = cleanText(item.artistName, artist);
          if (item.artworkUrl100) {
            artworkUrl = safeHttpsUrl(item.artworkUrl100.replace('100x100bb', '600x600bb'));
          }
          audioUrl = safeHttpsUrl(item.previewUrl);
          if (typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 0) {
            durationSec = Math.round(item.trackTimeMillis / 1000);
          }
        }
      }

      return {
        platform: 'apple_music',
        title,
        artist,
        artworkUrl,
        sourceUrl: `https://music.apple.com${safePath}`,
        externalId: lookupId ?? safePath,
        embedUrl: `https://embed.music.apple.com${safePath}`,
        spotifyUri: null,
        audioUrl,
        durationSec,
        syncCapability: audioUrl ? 'preview_and_embed' : 'embed_sync',
      };
    }
  }

  // 4. SoundCloud
  if ((host === 'soundcloud.com' || host === 'm.soundcloud.com') && SOUNDCLOUD_PATH_RE.test(parsed.pathname)) {
    const canonicalUrl = `https://soundcloud.com${parsed.pathname.replace(/\/+$/, '')}`;
    const oembed = await fetchJsonDirect<{
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    }>(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(canonicalUrl)}`, undefined, true);
    return {
      platform: 'soundcloud',
      title: cleanText(oembed?.title, 'SoundCloud Track'),
      artist: cleanText(oembed?.author_name, 'SoundCloud'),
      artworkUrl: safeHttpsUrl(oembed?.thumbnail_url),
      sourceUrl: canonicalUrl,
      externalId: parsed.pathname.replace(/^\/+|\/+$/g, ''),
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(canonicalUrl)}&color=%23F97316&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=true`,
      spotifyUri: null,
      audioUrl: null,
      durationSec: null,
      syncCapability: 'embed_sync',
    };
  }

  throw new Error(
    'Unsupported link. Paste a YouTube, YouTube Music, Spotify, Apple Music, or SoundCloud URL.',
  );
}

async function searchYouTubeDirect(query: string, musicOnly: boolean): Promise<ResolvedMediaDraft[]> {
  const searchTerm = musicOnly ? `${query.trim()} official audio` : query.trim();
  const html = await tauriProxyGetText(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerm)}`,
  );
  if (!html) return [];
  const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/);
  if (!match) return [];

  try {
    const data = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      ownerText?: { runs?: Array<{ text?: string }> };
                      lengthText?: { simpleText?: string };
                      thumbnail?: { thumbnails?: Array<{ url?: string }> };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections =
      data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents ?? [];
    const drafts: ResolvedMediaDraft[] = [];
    const seen = new Set<string>();

    for (const section of sections) {
      for (const item of section.itemSectionRenderer?.contents ?? []) {
        const video = item.videoRenderer;
        const videoId = video?.videoId;
        if (!videoId || !YOUTUBE_ID_RE.test(videoId) || seen.has(videoId)) continue;
        seen.add(videoId);
        const thumbs = video.thumbnail?.thumbnails ?? [];
        const rawThumb = thumbs[thumbs.length - 1]?.url;
        drafts.push({
          platform: musicOnly ? 'youtube_music' : 'youtube',
          title: cleanText(
            video.title?.runs?.map((r) => r.text ?? '').join(''),
            musicOnly ? 'YouTube Music Track' : 'YouTube Video',
          ),
          artist: cleanText(
            video.ownerText?.runs?.[0]?.text,
            musicOnly ? 'YouTube Music' : 'YouTube',
          ),
          artworkUrl: safeHttpsUrl(rawThumb) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          sourceUrl: musicOnly
            ? `https://music.youtube.com/watch?v=${videoId}`
            : `https://www.youtube.com/watch?v=${videoId}`,
          externalId: videoId,
          embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
          spotifyUri: null,
          audioUrl: null,
          durationSec: parseDurationText(video.lengthText?.simpleText),
          syncCapability: 'full_sync',
        });
        if (drafts.length >= 12) return drafts;
      }
    }
    return drafts;
  } catch {
    return [];
  }
}

async function searchAppleDirect(query: string): Promise<ResolvedMediaDraft[]> {
  const data = await fetchJsonDirect<{
    results?: Array<{
      trackId?: number;
      trackName?: string;
      artistName?: string;
      artworkUrl100?: string;
      trackViewUrl?: string;
      previewUrl?: string;
      trackTimeMillis?: number;
    }>;
  }>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query.trim())}&media=music&entity=song&limit=10`,
  );

  const drafts: ResolvedMediaDraft[] = [];
  for (const item of data?.results ?? []) {
    if (!item.trackId || !item.trackName) continue;
    const sourceUrl = safeHttpsUrl(item.trackViewUrl) ?? `https://music.apple.com/us/song/${item.trackId}`;
    let embedUrl: string | null = null;
    try {
      const parsed = new URL(sourceUrl);
      if (parsed.hostname === 'music.apple.com') {
        embedUrl = `https://embed.music.apple.com${parsed.pathname}${parsed.search}`;
      }
    } catch {
      embedUrl = null;
    }
    const audioUrl = safeHttpsUrl(item.previewUrl);
    drafts.push({
      platform: 'apple_music',
      title: cleanText(item.trackName, 'Untitled Track'),
      artist: cleanText(item.artistName, 'Unknown Artist'),
      artworkUrl: item.artworkUrl100
        ? safeHttpsUrl(item.artworkUrl100.replace('100x100bb', '600x600bb'))
        : null,
      sourceUrl,
      externalId: String(item.trackId),
      embedUrl,
      spotifyUri: null,
      audioUrl,
      durationSec:
        typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 0
          ? Math.round(item.trackTimeMillis / 1000)
          : null,
      syncCapability: audioUrl ? 'preview_and_embed' : 'embed_sync',
    });
  }
  return drafts;
}

export async function resolveMedia(
  url: string,
  spotifyToken: string | null,
): Promise<ResolvedMediaDraft> {
  if (isP2pHostMode()) {
    return resolveMediaDirect(url, spotifyToken);
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (spotifyToken) headers['Authorization'] = `Bearer ${spotifyToken}`;
  const resp = await fetch(apiUrl('/api/resolve'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ url }),
  });
  const data = (await resp.json()) as { track?: ResolvedMediaDraft; error?: string };
  if (!resp.ok || !data.track) {
    throw new Error(data.error || 'Could not resolve that media link.');
  }
  return data.track;
}

export async function searchCatalog(
  query: string,
  source: 'youtube' | 'youtube_music' | 'apple' | 'spotify',
  spotifyToken: string | null,
): Promise<ResolvedMediaDraft[]> {
  if (isP2pHostMode()) {
    if (source === 'youtube' || source === 'youtube_music') {
      return searchYouTubeDirect(query, source === 'youtube_music');
    }
    if (source === 'apple') {
      return searchAppleDirect(query);
    }
    if (!spotifyToken) throw new Error('Connect Spotify via PKCE to search Spotify.');
    const data = await fetchSpotifyJson<{ tracks?: { items?: RawSpotifyTrack[] } }>(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query.trim())}&type=track&limit=10`,
      spotifyToken,
    );
    return (data?.tracks?.items ?? [])
      .map((item) => mapSpotifyTrack(item))
      .filter((t): t is ResolvedMediaDraft => t !== null);
  }

  const headers: Record<string, string> = {};
  if (source === 'spotify' && spotifyToken) {
    headers['Authorization'] = `Bearer ${spotifyToken}`;
  }
  const resp = await fetch(
    apiUrl(`/api/search?q=${encodeURIComponent(query)}&source=${encodeURIComponent(source)}`),
    { headers },
  );
  const data = (await resp.json()) as { results?: ResolvedMediaDraft[]; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Search failed.');
  }
  return data.results ?? [];
}

export async function fetchSpotifyPlaylists(
  spotifyToken: string,
): Promise<SpotifyPlaylistSummary[]> {
  if (isP2pHostMode()) {
    const data = await fetchSpotifyJson<{
      items?: Array<{
        id?: string;
        name?: string;
        owner?: { display_name?: string };
        tracks?: { total?: number };
        items?: { total?: number };
        images?: Array<{ url?: string }>;
      }>;
    }>('https://api.spotify.com/v1/me/playlists?limit=30', spotifyToken);
    const out: SpotifyPlaylistSummary[] = [];
    for (const item of data?.items ?? []) {
      if (!item.id || !SPOTIFY_ID_RE.test(item.id) || !item.name) continue;
      const total =
        typeof item.items?.total === 'number'
          ? item.items.total
          : typeof item.tracks?.total === 'number'
            ? item.tracks.total
            : 0;
      out.push({
        id: item.id,
        name: cleanText(item.name, 'Untitled Playlist'),
        owner: cleanText(item.owner?.display_name, 'Spotify'),
        trackCount: total,
        artworkUrl: safeHttpsUrl(item.images?.[0]?.url),
      });
    }
    return out;
  }

  const resp = await fetch(apiUrl('/api/spotify/playlists'), {
    headers: { Authorization: `Bearer ${spotifyToken}` },
  });
  const data = (await resp.json()) as { playlists?: SpotifyPlaylistSummary[]; error?: string };
  if (!resp.ok) throw new Error(data.error || 'Could not load Spotify playlists.');
  return data.playlists ?? [];
}

export async function fetchSpotifyLikedTracks(
  spotifyToken: string,
): Promise<ResolvedMediaDraft[]> {
  if (isP2pHostMode()) {
    const data = await fetchSpotifyJson<{
      items?: Array<{ track?: RawSpotifyTrack | null; item?: RawSpotifyTrack | null }>;
    }>('https://api.spotify.com/v1/me/tracks?limit=30', spotifyToken);
    return (data?.items ?? [])
      .map((entry) => mapSpotifyTrack(entry.track ?? entry.item))
      .filter((t): t is ResolvedMediaDraft => t !== null);
  }

  const resp = await fetch(apiUrl('/api/spotify/liked'), {
    headers: { Authorization: `Bearer ${spotifyToken}` },
  });
  const data = (await resp.json()) as { tracks?: ResolvedMediaDraft[]; error?: string };
  if (!resp.ok) throw new Error(data.error || 'Could not load Liked Songs.');
  return data.tracks ?? [];
}

export async function fetchSpotifyPlaylistTracks(
  playlistId: string,
  spotifyToken: string,
): Promise<ResolvedMediaDraft[]> {
  if (isP2pHostMode()) {
    type PlaylistItemsResp = {
      items?: Array<{ item?: RawSpotifyTrack | null; track?: RawSpotifyTrack | null }>;
    };
    let data: PlaylistItemsResp;
    try {
      // Spotify 2026 Web API replaced /playlists/{id}/tracks with /playlists/{id}/items
      data = await fetchSpotifyJson<PlaylistItemsResp>(
        `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/items?limit=40`,
        spotifyToken,
      );
    } catch (err) {
      if (err instanceof Error && err.message.includes('(404)')) {
        data = await fetchSpotifyJson<PlaylistItemsResp>(
          `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/tracks?limit=40`,
          spotifyToken,
        );
      } else {
        throw err;
      }
    }
    return (data?.items ?? [])
      .map((entry) => mapSpotifyTrack(entry.item ?? entry.track))
      .filter((t): t is ResolvedMediaDraft => t !== null);
  }

  const resp = await fetch(
    apiUrl(`/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks`),
    { headers: { Authorization: `Bearer ${spotifyToken}` } },
  );
  const data = (await resp.json()) as { tracks?: ResolvedMediaDraft[]; error?: string };
  if (!resp.ok) throw new Error(data.error || 'Unable to load playlist tracks.');
  return data.tracks ?? [];
}
