import type { MediaPlatform, SyncCapability } from '../types';

export const LOBBY_HERO_IMAGE = '/src/assets/images/lobby_studio_vinyl_1798231797615.jpg';
export const STAGE_AMBIENT_IMAGE = '/src/assets/images/stage_ambient_cover_1798231797429.jpg';
export const DEFAULT_TRACK_ART = '/src/assets/images/default_track_art_1798231797904.jpg';

export function getPlatformLabel(platform: MediaPlatform): string {
  switch (platform) {
    case 'youtube':
      return 'YouTube';
    case 'youtube_music':
      return 'YouTube Music';
    case 'spotify':
      return 'Spotify';
    case 'apple_music':
      return 'Apple Music';
    case 'soundcloud':
      return 'SoundCloud';
    case 'local_audio':
      return 'Room Audio';
  }
}

export function getSyncModeLabel(capability: SyncCapability, spotifyPremiumReady: boolean): string {
  switch (capability) {
    case 'full_sync':
      return 'Real-time synced';
    case 'sdk_or_embed':
      return spotifyPremiumReady ? 'Spotify SDK live sync' : 'Spotify embed';
    case 'preview_and_embed':
      return 'Synced preview or embed';
    case 'embed_sync':
      return 'Shared embed player';
  }
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const rounded = Math.floor(seconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getOrCreateLocalUser(): { userId: string; userName: string } {
  const idKey = 'soundroom_user_id';
  const nameKey = 'soundroom_user_name';

  let userId = '';
  let userName = '';

  try {
    userId = window.localStorage.getItem(idKey) || '';
    userName = window.localStorage.getItem(nameKey) || '';
  } catch {
    // Ignore storage access errors in restricted contexts
  }

  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(userId)) {
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
        : Math.random().toString(36).slice(2, 14);
    userId = `usr_${randomPart}`;
    try {
      window.localStorage.setItem(idKey, userId);
    } catch {
      // Ignore
    }
  }

  if (!userName.trim()) {
    const num = Math.floor(100 + Math.random() * 899);
    userName = `Listener ${num}`;
    try {
      window.localStorage.setItem(nameKey, userName);
    } catch {
      // Ignore
    }
  }

  return { userId, userName };
}

export function saveLocalUserName(name: string): void {
  try {
    window.localStorage.setItem('soundroom_user_name', name.trim().slice(0, 32));
  } catch {
    // Ignore
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
