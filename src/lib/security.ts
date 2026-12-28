import type { MediaPlatform, ResolvedMediaDraft, SyncCapability } from '../types';

export const ALLOWED_PLATFORMS = new Set<MediaPlatform>([
  'youtube',
  'youtube_music',
  'spotify',
  'apple_music',
  'soundcloud',
  'local_audio',
]);

export const ALLOWED_SYNC_CAPABILITIES = new Set<SyncCapability>([
  'full_sync',
  'sdk_or_embed',
  'preview_and_embed',
  'embed_sync',
]);

export const ALLOWED_EMBED_HOSTS = new Set<string>([
  'www.youtube-nocookie.com',
  'www.youtube.com',
  'open.spotify.com',
  'embed.music.apple.com',
  'w.soundcloud.com',
]);

export const ALLOWED_REACTIONS = new Set<string>(['🔥', '🎵', '❤️', '👏', '⚡', '🎧']);

const SAFE_LOCAL_AUDIO_RE = /^\/api\/audio\/[a-f0-9]{24}$/;
const SAFE_SPOTIFY_URI_RE = /^spotify:(track|album|playlist|episode):[a-zA-Z0-9]{22}$/;
const utf8Encoder = new TextEncoder();

export function isSafeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (SAFE_LOCAL_AUDIO_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeEmbedUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!ALLOWED_EMBED_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeAudioUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (SAFE_LOCAL_AUDIO_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname.toLowerCase().endsWith('.mzstatic.com')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizePasscode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 64);
}

/**
 * Constant-time string comparison over UTF-8 bytes so passcode checks do not
 * leak length or prefix timing information.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = utf8Encoder.encode(a);
  const bytesB = utf8Encoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length, 1);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i += 1) {
    const av = i < bytesA.length ? bytesA[i] : 0;
    const bv = i < bytesB.length ? bytesB[i] : 0;
    diff |= av ^ bv;
  }
  return diff === 0;
}

export function sanitizeTrackDraft(raw: unknown): ResolvedMediaDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const draft = raw as Partial<ResolvedMediaDraft>;

  if (typeof draft.platform !== 'string' || !ALLOWED_PLATFORMS.has(draft.platform)) {
    return null;
  }
  if (typeof draft.title !== 'string' || !draft.title.trim()) {
    return null;
  }

  const syncCapability: SyncCapability =
    typeof draft.syncCapability === 'string' && ALLOWED_SYNC_CAPABILITIES.has(draft.syncCapability)
      ? draft.syncCapability
      : 'embed_sync';

  return {
    platform: draft.platform,
    title: draft.title.trim().slice(0, 160),
    artist:
      (typeof draft.artist === 'string' ? draft.artist.trim() : 'Unknown').slice(0, 120) ||
      'Unknown',
    artworkUrl: isSafeHttpsUrl(draft.artworkUrl),
    sourceUrl: isSafeHttpsUrl(draft.sourceUrl) ?? '',
    externalId:
      typeof draft.externalId === 'string' ? draft.externalId.trim().slice(0, 160) : '',
    embedUrl: isSafeEmbedUrl(draft.embedUrl),
    spotifyUri:
      typeof draft.spotifyUri === 'string' && SAFE_SPOTIFY_URI_RE.test(draft.spotifyUri)
        ? draft.spotifyUri
        : null,
    audioUrl: isSafeAudioUrl(draft.audioUrl),
    durationSec:
      typeof draft.durationSec === 'number' &&
      Number.isFinite(draft.durationSec) &&
      draft.durationSec > 0
        ? Math.min(86_400, Math.round(draft.durationSec))
        : null,
    syncCapability,
  };
}
