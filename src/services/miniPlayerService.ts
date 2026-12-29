export type MiniPlayerServiceId =
  | 'apple_music'
  | 'spotify'
  | 'youtube_music'
  | 'soundcloud'
  | 'tidal'
  | 'deezer';

export interface MiniPlayerService {
  id: MiniPlayerServiceId;
  name: string;
  domain: string;
  url: string;
  accent: string;
  description: string;
}

export const MINI_PLAYER_SERVICES: MiniPlayerService[] = [
  {
    id: 'apple_music',
    name: 'Apple Music',
    domain: 'music.apple.com',
    url: 'https://music.apple.com/',
    accent: '#FA233B',
    description: 'Sign into your Apple Music library, browse playlists, and stream full tracks via Live WebRTC.',
  },
  {
    id: 'spotify',
    name: 'Spotify Web',
    domain: 'open.spotify.com',
    url: 'https://open.spotify.com/',
    accent: '#1DB954',
    description: 'Open the full Spotify web player alongside your room with saved login cookies.',
  },
  {
    id: 'youtube_music',
    name: 'YouTube Music',
    domain: 'music.youtube.com',
    url: 'https://music.youtube.com/',
    accent: '#FF0033',
    description: 'Browse your personal YouTube Music mixes, uploads, and saved albums in a compact window.',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    domain: 'soundcloud.com',
    url: 'https://soundcloud.com/',
    accent: '#FF5500',
    description: 'Access your SoundCloud likes, DJ sets, and repost feed without leaving Soundroom.',
  },
  {
    id: 'tidal',
    name: 'TIDAL',
    domain: 'listen.tidal.com',
    url: 'https://listen.tidal.com/',
    accent: '#38BDF8',
    description: 'Stream lossless hi-fi tracks from your TIDAL library into the room via desktop audio capture.',
  },
  {
    id: 'deezer',
    name: 'Deezer',
    domain: 'www.deezer.com',
    url: 'https://www.deezer.com/',
    accent: '#A855F7',
    description: 'Play Deezer Flow and personal playlists in an isolated side-by-side player window.',
  },
];

interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternals['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
    .__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

export function supportsNativeMiniPlayer(): boolean {
  return getTauriInvoke() !== null;
}

export async function openMiniWebPlayer(
  serviceId: MiniPlayerServiceId,
  alwaysOnTop = false,
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Native Mini Web Player windows require the Soundroom desktop app.');
  }
  await invoke('open_mini_web_player', {
    serviceId,
    alwaysOnTop,
  });
}

export async function setMiniWebPlayerAlwaysOnTop(
  serviceId: MiniPlayerServiceId,
  alwaysOnTop: boolean,
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('set_mini_web_player_always_on_top', {
    serviceId,
    alwaysOnTop,
  });
}

export async function closeMiniWebPlayer(serviceId: MiniPlayerServiceId): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('close_mini_web_player', { serviceId });
}

export async function listOpenMiniWebPlayers(): Promise<MiniPlayerServiceId[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  try {
    const ids = await invoke<string[]>('list_open_mini_web_players');
    const valid = new Set<string>(MINI_PLAYER_SERVICES.map((s) => s.id));
    return (Array.isArray(ids) ? ids : []).filter((id): id is MiniPlayerServiceId =>
      valid.has(id),
    );
  } catch {
    return [];
  }
}

export interface EmbeddedWebPlayerBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function openEmbeddedWebPlayer(
  serviceId: MiniPlayerServiceId,
  bounds: EmbeddedWebPlayerBounds,
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Embedded in-app web players require the Soundroom desktop app.');
  }
  await invoke('open_embedded_web_player', {
    serviceId,
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  });
}

export async function updateEmbeddedWebPlayerBounds(
  bounds: EmbeddedWebPlayerBounds,
  visible: boolean,
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('update_embedded_web_player_bounds', {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    visible,
  });
}

export async function hideEmbeddedWebPlayer(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('hide_embedded_web_player');
}

export async function setEmbeddedWebPlayerZoom(zoom: number): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('set_embedded_web_player_zoom', { zoom });
}

export async function closeEmbeddedWebPlayer(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('close_embedded_web_player');
}

