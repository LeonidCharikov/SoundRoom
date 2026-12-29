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
    case 'radio':
      return 'Live Radio';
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

export interface LastRoomRecord {
  code: string;
  name: string;
  isPublic: boolean;
  p2pRole: 'host' | 'join';
  updatedAtMs: number;
}

const LAST_ROOM_STORAGE_KEY = 'soundroom_last_room_v1';

export function getLastRoom(): LastRoomRecord | null {
  try {
    const raw = window.localStorage.getItem(LAST_ROOM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastRoomRecord>;
    if (
      typeof parsed.code !== 'string' ||
      !/^[A-Z0-9]{4,10}$/.test(parsed.code) ||
      typeof parsed.name !== 'string'
    ) {
      return null;
    }
    return {
      code: parsed.code,
      name: parsed.name.trim().slice(0, 60) || `Room ${parsed.code}`,
      isPublic: Boolean(parsed.isPublic),
      p2pRole: parsed.p2pRole === 'host' ? 'host' : 'join',
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveLastRoom(room: LastRoomRecord | null): void {
  try {
    if (!room) {
      window.localStorage.removeItem(LAST_ROOM_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LAST_ROOM_STORAGE_KEY, JSON.stringify(room));
    }
  } catch {
    // Ignore restricted storage environments
  }
}

const AVATAR_STORAGE_KEY = 'soundroom_user_avatar_v1';
const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LEN = 65_000;

export function sanitizeAvatarDataUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_DATA_URL_LEN) return null;
  return SAFE_AVATAR_DATA_URL_RE.test(trimmed) ? trimmed : null;
}

export function getLocalUserAvatar(): string | null {
  try {
    return sanitizeAvatarDataUrl(window.localStorage.getItem(AVATAR_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveLocalUserAvatar(avatarDataUrl: string | null): void {
  try {
    const clean = sanitizeAvatarDataUrl(avatarDataUrl);
    if (!clean) {
      window.localStorage.removeItem(AVATAR_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AVATAR_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore restricted storage environments
  }
}

/**
 * Center-crops and resizes any chosen image file to a compact 160x160 JPEG data URL
 * (~6–16 KB) so it syncs instantaneously over WebSockets and P2P DataChannels.
 */
export function processAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select an image file (JPG, PNG, or WebP).'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Image file must be under 10 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this environment.'));
          return;
        }

        const minSide = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - minSide) / 2);
        const sy = Math.max(0, (img.height - minSide) / 2);

        ctx.fillStyle = '#0B0C10';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        let quality = 0.82;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > MAX_AVATAR_DATA_URL_LEN && quality > 0.35) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        const safe = sanitizeAvatarDataUrl(dataUrl);
        if (!safe) {
          reject(new Error('Could not compress image to a compact profile photo.'));
          return;
        }
        resolve(safe);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
