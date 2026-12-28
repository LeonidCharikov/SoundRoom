import type { ResolvedMediaDraft, SpotifyPlaylistSummary } from '../src/types.ts';

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const SPOTIFY_ID_RE = /^[a-zA-Z0-9]{16,32}$/;
const APPLE_COUNTRY_RE = /^[a-z]{2}$/i;
const NUMERIC_ID_RE = /^\d{4,16}$/;
const SOUNDCLOUD_PATH_RE = /^\/[a-zA-Z0-9_-]{1,80}\/[a-zA-Z0-9_-]{1,120}\/?$/;

function cleanTitle(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 160) : fallback;
}

function safeHttpsImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout<T>(url: string, headers?: Record<string, string>): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch(url, {
      headers: {
        Accept: 'application/json',
        ...headers,
      },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export class SpotifyApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
  }
}

async function fetchSpotifyApiJson<T>(url: string, accessToken: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(url, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      signal: controller.signal,
    });
    if (resp.ok) {
      return (await resp.json()) as T;
    }

    let detail = '';
    try {
      const text = await resp.text();
      if (text) {
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string } | string };
          if (typeof parsed.error === 'string') detail = parsed.error;
          else if (parsed.error && typeof parsed.error.message === 'string') {
            detail = parsed.error.message;
          } else {
            detail = text.trim().slice(0, 220);
          }
        } catch {
          detail = text.trim().slice(0, 220);
        }
      }
    } catch {
      // Ignore error body read failure
    }

    if (resp.status === 401) {
      throw new SpotifyApiError(
        401,
        'Spotify session expired or missing permissions (401). Disconnect and reconnect Spotify in the sidebar.',
      );
    }
    if (resp.status === 403) {
      const reason = detail ? ` (${detail})` : '';
      throw new SpotifyApiError(
        403,
        `Spotify API blocked this request (403)${reason}. Check Spotify Developer Dashboard: enable Web API, add your Spotify email under User Management, and note Spotify requires Premium on the Developer App owner account.`,
      );
    }
    if (resp.status === 429) {
      throw new SpotifyApiError(
        429,
        'Spotify rate limit reached (429). Wait a few seconds and try again.',
      );
    }
    throw new SpotifyApiError(
      resp.status,
      `Spotify API error (${resp.status})${detail ? `: ${detail}` : '.'}`,
    );
  } catch (err) {
    if (err instanceof SpotifyApiError) throw err;
    throw new SpotifyApiError(502, 'Network error while contacting Spotify Web API.');
  } finally {
    clearTimeout(timeout);
  }
}

function extractYouTubeVideoId(parsed: URL): { videoId: string; isMusic: boolean } | null {
  const host = parsed.hostname.toLowerCase();
  const isMusic = host === 'music.youtube.com';

  if (host === 'youtu.be') {
    const candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    if (YOUTUBE_ID_RE.test(candidate)) {
      return { videoId: candidate, isMusic: false };
    }
    return null;
  }

  if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com'
  ) {
    const vParam = parsed.searchParams.get('v');
    if (vParam && YOUTUBE_ID_RE.test(vParam)) {
      return { videoId: vParam, isMusic };
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (
      segments.length >= 2 &&
      (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live') &&
      YOUTUBE_ID_RE.test(segments[1])
    ) {
      return { videoId: segments[1], isMusic };
    }
  }

  return null;
}

async function resolveYouTube(videoId: string, isMusic: boolean): Promise<ResolvedMediaDraft> {
  const canonicalUrl = isMusic
    ? `https://music.youtube.com/watch?v=${videoId}`
    : `https://www.youtube.com/watch?v=${videoId}`;

  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`,
  )}&format=json`;

  const data = await fetchJsonWithTimeout<{
    title?: string;
    author_name?: string;
    thumbnail_url?: string;
  }>(oembedUrl);

  return {
    platform: isMusic ? 'youtube_music' : 'youtube',
    title: cleanTitle(data?.title, isMusic ? 'YouTube Music Track' : 'YouTube Video'),
    artist: cleanTitle(data?.author_name, isMusic ? 'YouTube Music' : 'YouTube'),
    artworkUrl:
      safeHttpsImageUrl(data?.thumbnail_url) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    sourceUrl: canonicalUrl,
    externalId: videoId,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
    spotifyUri: null,
    audioUrl: null,
    durationSec: null,
    syncCapability: 'full_sync',
  };
}

function extractSpotifyResource(parsed: URL): { kind: string; id: string } | null {
  const host = parsed.hostname.toLowerCase();
  if (host !== 'open.spotify.com') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  const filtered = segments[0]?.startsWith('intl-') ? segments.slice(1) : segments;
  if (filtered.length < 2) return null;

  const kind = filtered[0];
  const id = filtered[1];
  if (!['track', 'album', 'playlist', 'episode'].includes(kind)) return null;
  if (!SPOTIFY_ID_RE.test(id)) return null;

  return { kind, id };
}

async function resolveSpotify(
  kind: string,
  id: string,
  spotifyAccessToken?: string | null,
): Promise<ResolvedMediaDraft> {
  const canonicalUrl = `https://open.spotify.com/${kind}/${id}`;
  const embedUrl = `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`;
  const spotifyUri = `spotify:${kind}:${id}`;

  let title = `Spotify ${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
  let artist = 'Spotify';
  let artworkUrl: string | null = null;
  let durationSec: number | null = null;

  if (spotifyAccessToken && kind === 'track') {
    const trackData = await fetchJsonWithTimeout<{
      name?: string;
      duration_ms?: number;
      artists?: Array<{ name?: string }>;
      album?: { images?: Array<{ url?: string }> };
    }>(`https://api.spotify.com/v1/tracks/${id}`, {
      Authorization: `Bearer ${spotifyAccessToken}`,
    });
    if (trackData?.name) {
      title = cleanTitle(trackData.name, title);
      const joinedArtists = trackData.artists
        ?.map((a) => a.name)
        .filter(Boolean)
        .join(', ');
      if (joinedArtists) artist = cleanTitle(joinedArtists, artist);
      artworkUrl = safeHttpsImageUrl(trackData.album?.images?.[0]?.url);
      if (typeof trackData.duration_ms === 'number' && trackData.duration_ms > 0) {
        durationSec = Math.round(trackData.duration_ms / 1000);
      }
    }
  }

  if (!artworkUrl || title.startsWith('Spotify ')) {
    const oembed = await fetchJsonWithTimeout<{
      title?: string;
      thumbnail_url?: string;
      provider_name?: string;
    }>(`https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`);
    if (oembed?.title) {
      title = cleanTitle(oembed.title, title);
    }
    if (!artworkUrl) {
      artworkUrl = safeHttpsImageUrl(oembed?.thumbnail_url);
    }
  }

  return {
    platform: 'spotify',
    title,
    artist,
    artworkUrl,
    sourceUrl: canonicalUrl,
    externalId: `${kind}:${id}`,
    embedUrl,
    spotifyUri,
    audioUrl: null,
    durationSec,
    syncCapability: kind === 'track' ? 'sdk_or_embed' : 'embed_sync',
  };
}

function extractAppleMusicResource(parsed: URL): {
  country: string;
  embedPath: string;
  lookupId: string | null;
} | null {
  const host = parsed.hostname.toLowerCase();
  if (host !== 'music.apple.com') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 3) return null;

  const country = segments[0];
  const kind = segments[1];
  if (!APPLE_COUNTRY_RE.test(country)) return null;
  if (!['album', 'song', 'playlist'].includes(kind)) return null;

  const trackQueryId = parsed.searchParams.get('i');
  const lastSegment = segments[segments.length - 1];
  const lookupId =
    trackQueryId && NUMERIC_ID_RE.test(trackQueryId)
      ? trackQueryId
      : NUMERIC_ID_RE.test(lastSegment)
        ? lastSegment
        : null;

  const safePath = segments
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const query = trackQueryId && NUMERIC_ID_RE.test(trackQueryId) ? `?i=${trackQueryId}` : '';

  return {
    country: country.toLowerCase(),
    embedPath: `/${safePath}${query}`,
    lookupId,
  };
}

async function resolveAppleMusic(resource: {
  country: string;
  embedPath: string;
  lookupId: string | null;
}): Promise<ResolvedMediaDraft> {
  const canonicalUrl = `https://music.apple.com${resource.embedPath}`;
  const embedUrl = `https://embed.music.apple.com${resource.embedPath}`;

  let title = 'Apple Music Track';
  let artist = 'Apple Music';
  let artworkUrl: string | null = null;
  let audioUrl: string | null = null;
  let durationSec: number | null = null;

  if (resource.lookupId) {
    const data = await fetchJsonWithTimeout<{
      results?: Array<{
        trackName?: string;
        collectionName?: string;
        artistName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
        trackTimeMillis?: number;
      }>;
    }>(
      `https://itunes.apple.com/lookup?id=${encodeURIComponent(resource.lookupId)}&country=${encodeURIComponent(resource.country)}`,
    );

    const item = data?.results?.[0];
    if (item) {
      title = cleanTitle(item.trackName || item.collectionName, title);
      artist = cleanTitle(item.artistName, artist);
      if (item.artworkUrl100) {
        artworkUrl = safeHttpsImageUrl(item.artworkUrl100.replace('100x100bb', '600x600bb'));
      }
      audioUrl = safeHttpsImageUrl(item.previewUrl);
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
    sourceUrl: canonicalUrl,
    externalId: resource.lookupId ?? resource.embedPath,
    embedUrl,
    spotifyUri: null,
    audioUrl,
    durationSec,
    syncCapability: audioUrl ? 'preview_and_embed' : 'embed_sync',
  };
}

async function resolveSoundCloud(parsed: URL): Promise<ResolvedMediaDraft | null> {
  const host = parsed.hostname.toLowerCase();
  if (host !== 'soundcloud.com' && host !== 'm.soundcloud.com') return null;
  if (!SOUNDCLOUD_PATH_RE.test(parsed.pathname)) return null;

  const canonicalUrl = `https://soundcloud.com${parsed.pathname.replace(/\/+$/, '')}`;
  const oembed = await fetchJsonWithTimeout<{
    title?: string;
    author_name?: string;
    thumbnail_url?: string;
  }>(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(canonicalUrl)}`);

  return {
    platform: 'soundcloud',
    title: cleanTitle(oembed?.title, 'SoundCloud Track'),
    artist: cleanTitle(oembed?.author_name, 'SoundCloud'),
    artworkUrl: safeHttpsImageUrl(oembed?.thumbnail_url),
    sourceUrl: canonicalUrl,
    externalId: parsed.pathname.replace(/^\/+|\/+$/g, ''),
    embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(
      canonicalUrl,
    )}&color=%23F97316&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=true`,
    spotifyUri: null,
    audioUrl: null,
    durationSec: null,
    syncCapability: 'embed_sync',
  };
}

export async function resolveMediaUrl(
  rawUrl: string,
  spotifyAccessToken?: string | null,
): Promise<ResolvedMediaDraft> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) {
    throw new Error('Please paste a valid media link.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('That does not look like a valid URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http and https links are supported.');
  }

  const yt = extractYouTubeVideoId(parsed);
  if (yt) {
    return resolveYouTube(yt.videoId, yt.isMusic);
  }

  const sp = extractSpotifyResource(parsed);
  if (sp) {
    return resolveSpotify(sp.kind, sp.id, spotifyAccessToken);
  }

  const apple = extractAppleMusicResource(parsed);
  if (apple) {
    return resolveAppleMusic(apple);
  }

  const sc = await resolveSoundCloud(parsed);
  if (sc) {
    return sc;
  }

  throw new Error(
    'Unsupported link. Paste a YouTube, YouTube Music, Spotify, Apple Music, or SoundCloud URL.',
  );
}

export async function searchAppleCatalog(query: string): Promise<ResolvedMediaDraft[]> {
  const trimmed = query.trim().slice(0, 120);
  if (!trimmed) return [];

  const data = await fetchJsonWithTimeout<{
    results?: Array<{
      trackId?: number;
      collectionId?: number;
      trackName?: string;
      artistName?: string;
      artworkUrl100?: string;
      trackViewUrl?: string;
      previewUrl?: string;
      trackTimeMillis?: number;
    }>;
  }>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=10`,
  );

  const results = data?.results ?? [];
  const drafts: ResolvedMediaDraft[] = [];

  for (const item of results) {
    if (!item.trackId || !item.trackName) continue;
    const sourceUrl = safeHttpsImageUrl(item.trackViewUrl) ?? `https://music.apple.com/us/song/${item.trackId}`;
    let embedUrl: string | null = null;
    try {
      const parsedView = new URL(sourceUrl);
      if (parsedView.hostname === 'music.apple.com') {
        embedUrl = `https://embed.music.apple.com${parsedView.pathname}${parsedView.search}`;
      }
    } catch {
      embedUrl = null;
    }

    const audioUrl = safeHttpsImageUrl(item.previewUrl);
    drafts.push({
      platform: 'apple_music',
      title: cleanTitle(item.trackName, 'Untitled Track'),
      artist: cleanTitle(item.artistName, 'Unknown Artist'),
      artworkUrl: item.artworkUrl100
        ? safeHttpsImageUrl(item.artworkUrl100.replace('100x100bb', '600x600bb'))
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

export async function searchSpotifyCatalog(
  query: string,
  accessToken: string,
): Promise<ResolvedMediaDraft[]> {
  const trimmed = query.trim().slice(0, 120);
  if (!trimmed) return [];

  const data = await fetchSpotifyApiJson<{
    tracks?: {
      items?: Array<{
        id?: string;
        name?: string;
        uri?: string;
        duration_ms?: number;
        artists?: Array<{ name?: string }>;
        album?: { images?: Array<{ url?: string }> };
      }>;
    };
  }>(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(trimmed)}&type=track&limit=10`,
    accessToken,
  );

  const items = data?.tracks?.items ?? [];
  const drafts: ResolvedMediaDraft[] = [];

  for (const item of items) {
    if (!item.id || !SPOTIFY_ID_RE.test(item.id) || !item.name) continue;
    const artists =
      item.artists
        ?.map((a) => a.name)
        .filter(Boolean)
        .join(', ') || 'Spotify';

    drafts.push({
      platform: 'spotify',
      title: cleanTitle(item.name, 'Spotify Track'),
      artist: cleanTitle(artists, 'Spotify'),
      artworkUrl: safeHttpsImageUrl(item.album?.images?.[0]?.url),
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
    });
  }

  return drafts;
}

function parseYouTubeDurationText(text: unknown): number | null {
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

export async function searchYouTubeCatalog(
  query: string,
  musicOnly = false,
): Promise<ResolvedMediaDraft[]> {
  const trimmed = query.trim().slice(0, 120);
  if (!trimmed) return [];

  const searchTerm = musicOnly ? `${trimmed} official audio` : trimmed;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const resp = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerm)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: controller.signal,
      },
    );
    if (!resp.ok) return [];
    const html = await resp.text();
    const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/);
    if (!match) return [];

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

        const title = cleanTitle(
          video.title?.runs?.map((r) => r.text ?? '').join(''),
          musicOnly ? 'YouTube Music Track' : 'YouTube Video',
        );
        const artist = cleanTitle(
          video.ownerText?.runs?.[0]?.text,
          musicOnly ? 'YouTube Music' : 'YouTube',
        );
        const thumbs = video.thumbnail?.thumbnails ?? [];
        const rawThumb = thumbs[thumbs.length - 1]?.url;
        const artworkUrl =
          safeHttpsImageUrl(rawThumb) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        seen.add(videoId);
        drafts.push({
          platform: musicOnly ? 'youtube_music' : 'youtube',
          title,
          artist,
          artworkUrl,
          sourceUrl: musicOnly
            ? `https://music.youtube.com/watch?v=${videoId}`
            : `https://www.youtube.com/watch?v=${videoId}`,
          externalId: videoId,
          embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
          spotifyUri: null,
          audioUrl: null,
          durationSec: parseYouTubeDurationText(video.lengthText?.simpleText),
          syncCapability: 'full_sync',
        });

        if (drafts.length >= 12) return drafts;
      }
    }

    return drafts;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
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
    title: cleanTitle(item.name, 'Spotify Track'),
    artist: cleanTitle(artists, 'Spotify'),
    artworkUrl: safeHttpsImageUrl(item.album?.images?.[0]?.url),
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

export async function getSpotifyLikedTracks(accessToken: string): Promise<ResolvedMediaDraft[]> {
  const data = await fetchSpotifyApiJson<{
    items?: Array<{ track?: RawSpotifyTrack | null; item?: RawSpotifyTrack | null }>;
  }>('https://api.spotify.com/v1/me/tracks?limit=30', accessToken);

  const drafts: ResolvedMediaDraft[] = [];
  for (const entry of data?.items ?? []) {
    const mapped = mapSpotifyTrack(entry.track ?? entry.item);
    if (mapped) drafts.push(mapped);
  }
  return drafts;
}

export async function getSpotifyPlaylists(accessToken: string): Promise<SpotifyPlaylistSummary[]> {
  const data = await fetchSpotifyApiJson<{
    items?: Array<{
      id?: string;
      name?: string;
      owner?: { display_name?: string };
      tracks?: { total?: number };
      items?: { total?: number };
      images?: Array<{ url?: string }>;
    }>;
  }>('https://api.spotify.com/v1/me/playlists?limit=30', accessToken);

  const playlists: SpotifyPlaylistSummary[] = [];
  for (const item of data?.items ?? []) {
    if (!item.id || !SPOTIFY_ID_RE.test(item.id) || !item.name) continue;
    const total =
      typeof item.items?.total === 'number'
        ? item.items.total
        : typeof item.tracks?.total === 'number'
          ? item.tracks.total
          : 0;
    playlists.push({
      id: item.id,
      name: cleanTitle(item.name, 'Untitled Playlist'),
      owner: cleanTitle(item.owner?.display_name, 'Spotify'),
      trackCount: total,
      artworkUrl: safeHttpsImageUrl(item.images?.[0]?.url),
    });
  }
  return playlists;
}

export async function getSpotifyPlaylistTracks(
  playlistId: string,
  accessToken: string,
): Promise<ResolvedMediaDraft[]> {
  if (!SPOTIFY_ID_RE.test(playlistId)) return [];

  type PlaylistItemsResp = {
    items?: Array<{ item?: RawSpotifyTrack | null; track?: RawSpotifyTrack | null }>;
  };
  let data: PlaylistItemsResp;
  try {
    data = await fetchSpotifyApiJson<PlaylistItemsResp>(
      `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/items?limit=40`,
      accessToken,
    );
  } catch (err) {
    if (err instanceof SpotifyApiError && err.status === 404) {
      data = await fetchSpotifyApiJson<PlaylistItemsResp>(
        `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/tracks?limit=40`,
        accessToken,
      );
    } else {
      throw err;
    }
  }

  const drafts: ResolvedMediaDraft[] = [];
  for (const entry of data?.items ?? []) {
    const mapped = mapSpotifyTrack(entry.item ?? entry.track);
    if (mapped) drafts.push(mapped);
  }
  return drafts;
}
