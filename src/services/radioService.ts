import { isPrivateOrLoopbackHost, isSafeAudioUrl, isSafeHttpsUrl } from '../lib/security';
import { apiUrl, isP2pHostMode } from '../lib/serverConfig';
import type { ResolvedMediaDraft } from '../types';

export interface RadioStation {
  id: string;
  name: string;
  streamUrl: string;
  homepageUrl: string | null;
  faviconUrl: string | null;
  countryCode: string;
  countryName: string;
  tags: string[];
  codec: string;
  bitrate: number;
  votes: number;
}

export interface RadioCountryOption {
  code: string;
  name: string;
  flag: string;
}

export interface RadioGenreOption {
  id: string;
  label: string;
}

export function countryCodeToFlag(code: string): string {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return '🌐';
  const cp1 = 0x1f1e6 + (clean.charCodeAt(0) - 65);
  const cp2 = 0x1f1e6 + (clean.charCodeAt(1) - 65);
  return String.fromCodePoint(cp1, cp2);
}

const RAW_COUNTRIES: Array<[string, string]> = [
  ['US', 'United States'],
  ['GB', 'United Kingdom'],
  ['DE', 'Germany'],
  ['FR', 'France'],
  ['JP', 'Japan'],
  ['CA', 'Canada'],
  ['NL', 'Netherlands'],
  ['ES', 'Spain'],
  ['IT', 'Italy'],
  ['BR', 'Brazil'],
  ['PL', 'Poland'],
  ['RU', 'Russia'],
  ['UA', 'Ukraine'],
  ['CZ', 'Czechia'],
  ['KZ', 'Kazakhstan'],
  ['BY', 'Belarus'],
  ['CH', 'Switzerland'],
  ['AU', 'Australia'],
  ['SE', 'Sweden'],
  ['NO', 'Norway'],
  ['FI', 'Finland'],
  ['AT', 'Austria'],
  ['BE', 'Belgium'],
  ['PT', 'Portugal'],
  ['IE', 'Ireland'],
  ['GR', 'Greece'],
  ['RO', 'Romania'],
  ['KR', 'South Korea'],
  ['MX', 'Mexico'],
  ['AR', 'Argentina'],
  ['TR', 'Türkiye'],
  ['IN', 'India'],
  ['NZ', 'New Zealand'],
  ['ZA', 'South Africa'],
  ['DK', 'Denmark'],
  ['HU', 'Hungary'],
  ['SK', 'Slovakia'],
  ['HR', 'Croatia'],
  ['IL', 'Israel'],
  ['SG', 'Singapore'],
  ['CL', 'Chile'],
];

export const RADIO_COUNTRIES: RadioCountryOption[] = RAW_COUNTRIES.map(([code, name]) => ({
  code,
  name,
  flag: countryCodeToFlag(code),
}));

export const POPULAR_COUNTRY_CODES = ['US', 'GB', 'DE', 'FR', 'RU', 'JP', 'NL', 'CZ', 'UA', 'PL', 'BR'];

export const RADIO_GENRES: RadioGenreOption[] = [
  { id: '', label: 'All Genres' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'chill', label: 'Chill' },
  { id: 'pop', label: 'Pop' },
  { id: 'electronic', label: 'Electronic' },
  { id: 'rock', label: 'Rock' },
  { id: 'jazz', label: 'Jazz' },
  { id: 'hip hop', label: 'Hip-Hop' },
  { id: 'classical', label: 'Classical' },
  { id: 'ambient', label: 'Ambient' },
  { id: 'house', label: 'House' },
  { id: 'techno', label: 'Techno' },
  { id: 'synthwave', label: 'Synthwave' },
  { id: 'indie', label: 'Indie' },
  { id: 'rnb', label: 'R&B' },
  { id: 'blues', label: 'Blues' },
  { id: 'metal', label: 'Metal' },
  { id: 'country', label: 'Country' },
  { id: 'reggae', label: 'Reggae' },
  { id: 'news', label: 'News' },
];

const CURATED_FALLBACK_STATIONS: RadioStation[] = [
  {
    id: 'curated-somafm-groovesalad',
    name: 'SomaFM — Groove Salad',
    streamUrl: 'https://ice2.somafm.com/groovesalad-128-mp3',
    homepageUrl: 'https://somafm.com/groovesalad/',
    faviconUrl: 'https://somafm.com/img3/groovesalad-400.jpg',
    countryCode: 'US',
    countryName: 'United States',
    tags: ['ambient', 'chill', 'downtempo', 'electronic'],
    codec: 'MP3',
    bitrate: 128,
    votes: 9800,
  },
  {
    id: 'curated-somafm-dronezone',
    name: 'SomaFM — Drone Zone',
    streamUrl: 'https://ice2.somafm.com/dronezone-128-mp3',
    homepageUrl: 'https://somafm.com/dronezone/',
    faviconUrl: 'https://somafm.com/img3/dronezone-400.jpg',
    countryCode: 'US',
    countryName: 'United States',
    tags: ['ambient', 'chill', 'space'],
    codec: 'MP3',
    bitrate: 128,
    votes: 7600,
  },
  {
    id: 'curated-somafm-defcon',
    name: 'SomaFM — DEF CON Radio',
    streamUrl: 'https://ice2.somafm.com/defcon-128-mp3',
    homepageUrl: 'https://somafm.com/defcon/',
    faviconUrl: 'https://somafm.com/img3/defcon-400.png',
    countryCode: 'US',
    countryName: 'United States',
    tags: ['electronic', 'techno', 'synthwave'],
    codec: 'MP3',
    bitrate: 128,
    votes: 6200,
  },
  {
    id: 'curated-nightride',
    name: 'Nightride FM',
    streamUrl: 'https://stream.nightride.fm/nightride.m4a',
    homepageUrl: 'https://nightride.fm/',
    faviconUrl: null,
    countryCode: 'US',
    countryName: 'United States',
    tags: ['synthwave', 'electronic', 'retrowave'],
    codec: 'AAC',
    bitrate: 192,
    votes: 8400,
  },
  {
    id: 'curated-radioparadise',
    name: 'Radio Paradise — Main Mix',
    streamUrl: 'https://stream.radioparadise.com/aac-128',
    homepageUrl: 'https://radioparadise.com/',
    faviconUrl: null,
    countryCode: 'US',
    countryName: 'United States',
    tags: ['rock', 'indie', 'eclectic', 'pop'],
    codec: 'AAC',
    bitrate: 128,
    votes: 9400,
  },
  {
    id: 'curated-fip-fr',
    name: 'FIP Radio France',
    streamUrl: 'https://icecast.radiofrance.fr/fip-midfi.mp3',
    homepageUrl: 'https://www.radiofrance.fr/fip',
    faviconUrl: null,
    countryCode: 'FR',
    countryName: 'France',
    tags: ['jazz', 'chill', 'indie', 'eclectic'],
    codec: 'MP3',
    bitrate: 128,
    votes: 9100,
  },
  {
    id: 'curated-fip-electro',
    name: 'FIP Electro',
    streamUrl: 'https://icecast.radiofrance.fr/fipelectro-midfi.mp3',
    homepageUrl: 'https://www.radiofrance.fr/fip',
    faviconUrl: null,
    countryCode: 'FR',
    countryName: 'France',
    tags: ['electronic', 'house', 'techno'],
    codec: 'MP3',
    bitrate: 128,
    votes: 5400,
  },
  {
    id: 'curated-swissjazz',
    name: 'Radio Swiss Jazz',
    streamUrl: 'https://stream.srg-ssr.ch/m/rsj/mp3_128',
    homepageUrl: 'https://www.radioswissjazz.ch/',
    faviconUrl: null,
    countryCode: 'CH',
    countryName: 'Switzerland',
    tags: ['jazz', 'blues', 'chill'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8800,
  },
  {
    id: 'curated-swissclassic',
    name: 'Radio Swiss Classic',
    streamUrl: 'https://stream.srg-ssr.ch/m/rsc_de/mp3_128',
    homepageUrl: 'https://www.radioswissclassic.ch/',
    faviconUrl: null,
    countryCode: 'CH',
    countryName: 'Switzerland',
    tags: ['classical', 'ambient'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8200,
  },
  {
    id: 'curated-fluxfm',
    name: 'FluxFM Berlin',
    streamUrl: 'https://streams.fluxfm.de/live/mp3-320/streams.fluxfm.de/',
    homepageUrl: 'https://www.fluxfm.de/',
    faviconUrl: null,
    countryCode: 'DE',
    countryName: 'Germany',
    tags: ['indie', 'rock', 'electronic', 'pop'],
    codec: 'MP3',
    bitrate: 320,
    votes: 6900,
  },
  {
    id: 'curated-kexp',
    name: 'KEXP 90.3 FM Seattle',
    streamUrl: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3',
    homepageUrl: 'https://www.kexp.org/',
    faviconUrl: null,
    countryCode: 'US',
    countryName: 'United States',
    tags: ['indie', 'rock', 'hip hop', 'electronic'],
    codec: 'MP3',
    bitrate: 128,
    votes: 9200,
  },
  {
    id: 'curated-classicfm-uk',
    name: 'Classic FM UK',
    streamUrl: 'https://media-ice.musicradio.com/ClassicFMMP3',
    homepageUrl: 'https://www.classicfm.com/',
    faviconUrl: null,
    countryCode: 'GB',
    countryName: 'United Kingdom',
    tags: ['classical'],
    codec: 'MP3',
    bitrate: 128,
    votes: 8500,
  },
  {
    id: 'curated-capital-uk',
    name: 'Capital FM London',
    streamUrl: 'https://media-ice.musicradio.com/CapitalMP3',
    homepageUrl: 'https://www.capitalfm.com/',
    faviconUrl: null,
    countryCode: 'GB',
    countryName: 'United Kingdom',
    tags: ['pop', 'hip hop', 'rnb'],
    codec: 'MP3',
    bitrate: 128,
    votes: 7400,
  },
  {
    id: 'curated-jpop-sakura',
    name: 'LISTEN.moe — J-Pop',
    streamUrl: 'https://listen.moe/stream',
    homepageUrl: 'https://listen.moe/',
    faviconUrl: null,
    countryCode: 'JP',
    countryName: 'Japan',
    tags: ['pop', 'electronic', 'lofi'],
    codec: 'OGG',
    bitrate: 192,
    votes: 7100,
  },
  {
    id: 'curated-record-ru',
    name: 'Radio Record',
    streamUrl: 'https://radiorecord.hostingradio.ru/rr_main96.aacp',
    homepageUrl: 'https://www.radiorecord.ru/',
    faviconUrl: null,
    countryCode: 'RU',
    countryName: 'Russia',
    tags: ['electronic', 'house', 'pop', 'techno'],
    codec: 'AAC',
    bitrate: 96,
    votes: 9300,
  },
  {
    id: 'curated-record-chill-ru',
    name: 'Radio Record — Chill-Out',
    streamUrl: 'https://radiorecord.hostingradio.ru/chil96.aacp',
    homepageUrl: 'https://www.radiorecord.ru/',
    faviconUrl: null,
    countryCode: 'RU',
    countryName: 'Russia',
    tags: ['chill', 'lofi', 'ambient', 'electronic'],
    codec: 'AAC',
    bitrate: 96,
    votes: 7200,
  },
  {
    id: 'curated-europaplus-ru',
    name: 'Europa Plus',
    streamUrl: 'https://ep256.hostingradio.ru:8052/europaplus256.mp3',
    homepageUrl: 'https://europaplus.ru/',
    faviconUrl: null,
    countryCode: 'RU',
    countryName: 'Russia',
    tags: ['pop', 'electronic'],
    codec: 'MP3',
    bitrate: 256,
    votes: 8900,
  },
  {
    id: 'curated-retrofm-ru',
    name: 'Retro FM',
    streamUrl: 'https://retroserver.streamr.ru:8043/retro256.mp3',
    homepageUrl: 'https://retrofm.ru/',
    faviconUrl: null,
    countryCode: 'RU',
    countryName: 'Russia',
    tags: ['pop', 'rock', 'chill'],
    codec: 'MP3',
    bitrate: 256,
    votes: 8100,
  },
  {
    id: 'curated-nashe-ru',
    name: 'Nashe Radio',
    streamUrl: 'https://nashe1.hostingradio.ru/nashe-128.mp3',
    homepageUrl: 'https://www.nashe.ru/',
    faviconUrl: null,
    countryCode: 'RU',
    countryName: 'Russia',
    tags: ['rock', 'indie'],
    codec: 'MP3',
    bitrate: 128,
    votes: 7600,
  },
];

const RADIO_BROWSER_MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
];

interface RawRadioBrowserStation {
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
}

interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternals['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
    .__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

function isDirectPlayableRadioUrl(rawUrl: string): string | null {
  const safe = isSafeAudioUrl(rawUrl, 'radio');
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (isPrivateOrLoopbackHost(parsed.hostname)) return null;
    const pathLower = parsed.pathname.toLowerCase();
    // Skip HLS/playlist manifests that native HTML5 <audio> does not reliably decode on Chromium/WebView2
    if (
      pathLower.endsWith('.m3u8') ||
      pathLower.endsWith('.m3u') ||
      pathLower.endsWith('.pls') ||
      pathLower.endsWith('.asx')
    ) {
      return null;
    }
    return safe;
  } catch {
    return null;
  }
}

export function mapRawRadioStations(rawList: RawRadioBrowserStation[]): RadioStation[] {
  const out: RadioStation[] = [];
  const seenUrls = new Set<string>();
  const seenNames = new Set<string>();

  for (const item of rawList) {
    if (item.hls === 1) continue;
    if (item.lastcheckok === 0) continue;
    const streamCandidate = (item.url_resolved || item.url || '').trim();
    const streamUrl = isDirectPlayableRadioUrl(streamCandidate);
    if (!streamUrl || seenUrls.has(streamUrl)) continue;

    const name = (item.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) continue;
    const dedupeKey = name.toLowerCase();
    if (seenNames.has(dedupeKey)) continue;

    const codec = (item.codec || 'MP3').toUpperCase().slice(0, 12);
    if (codec === 'UNKNOWN' && !streamUrl.includes('stream')) {
      // Still allow valid streams; normalize label
    }

    const countryCode = (item.countrycode || '').trim().toUpperCase();
    const countryName =
      (item.country || '').trim().slice(0, 48) ||
      RADIO_COUNTRIES.find((c) => c.code === countryCode)?.name ||
      'Global';

    const tags = (item.tags || '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2 && t.length <= 24)
      .slice(0, 4);

    seenUrls.add(streamUrl);
    seenNames.add(dedupeKey);

    out.push({
      id: (item.stationuuid || `rb-${out.length}`).slice(0, 64),
      name,
      streamUrl,
      homepageUrl: isSafeHttpsUrl(item.homepage),
      faviconUrl: isSafeHttpsUrl(item.favicon),
      countryCode: /^[A-Z]{2}$/.test(countryCode) ? countryCode : '',
      countryName,
      tags,
      codec: codec === 'UNKNOWN' ? 'STREAM' : codec,
      bitrate: typeof item.bitrate === 'number' && item.bitrate > 0 ? Math.round(item.bitrate) : 0,
      votes: typeof item.votes === 'number' && item.votes > 0 ? Math.round(item.votes) : 0,
    });

    if (out.length >= 30) break;
  }

  return out;
}

function filterFallbackStations(params: {
  countryCode: string;
  genre: string;
  query: string;
}): RadioStation[] {
  const cc = params.countryCode.trim().toUpperCase();
  const genre = params.genre.trim().toLowerCase();
  const q = params.query.trim().toLowerCase();

  return CURATED_FALLBACK_STATIONS.filter((st) => {
    if (cc && st.countryCode !== cc) return false;
    if (genre && !st.tags.some((t) => t.includes(genre))) return false;
    if (
      q &&
      !st.name.toLowerCase().includes(q) &&
      !st.countryName.toLowerCase().includes(q) &&
      !st.tags.some((t) => t.includes(q))
    ) {
      return false;
    }
    return true;
  });
}

async function fetchRadioBrowserMirror(queryString: string): Promise<RadioStation[]> {
  const invoke = getTauriInvoke();

  const fetchDirect = async (url: string): Promise<string | null> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return null;
      return await resp.text();
    } finally {
      window.clearTimeout(timer);
    }
  };

  for (const mirror of RADIO_BROWSER_MIRRORS) {
    const url = `${mirror}/json/stations/search?${queryString}`;
    try {
      let text: string | null = null;
      if (invoke) {
        try {
          text = await invoke<string>('proxy_http_get', { url });
        } catch {
          text = await fetchDirect(url);
        }
      } else {
        text = await fetchDirect(url);
      }
      if (!text) continue;
      const parsed = JSON.parse(text) as RawRadioBrowserStation[];
      if (Array.isArray(parsed)) {
        return mapRawRadioStations(parsed);
      }
    } catch {
      // Try next mirror
    }
  }

  throw new Error('Could not reach global radio directory mirrors.');
}

export async function searchRadioStations(options: {
  countryCode?: string;
  genre?: string;
  query?: string;
}): Promise<{ stations: RadioStation[]; fromFallback: boolean }> {
  const countryCode = (options.countryCode || '').trim().toUpperCase();
  const genre = (options.genre || '').trim().toLowerCase();
  const query = (options.query || '').trim();

  if (isP2pHostMode()) {
    const qs = new URLSearchParams({
      limit: '60',
      order: 'clickcount',
      reverse: 'true',
      hidebroken: 'true',
      is_https: 'true',
    });
    if (/^[A-Z]{2}$/.test(countryCode)) qs.set('countrycode', countryCode);
    if (genre) qs.set('tag', genre);
    if (query) qs.set('name', query);

    try {
      const stations = await fetchRadioBrowserMirror(qs.toString());
      if (stations.length > 0) {
        return { stations, fromFallback: false };
      }
      const fallback = filterFallbackStations({ countryCode, genre, query });
      return { stations: fallback, fromFallback: fallback.length > 0 };
    } catch {
      const fallback = filterFallbackStations({ countryCode, genre, query });
      return { stations: fallback, fromFallback: true };
    }
  }

  const params = new URLSearchParams();
  if (/^[A-Z]{2}$/.test(countryCode)) params.set('country', countryCode);
  if (genre) params.set('genre', genre);
  if (query) params.set('q', query);

  try {
    const resp = await fetch(apiUrl(`/api/radio/stations?${params.toString()}`));
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as { stations?: RadioStation[] };
    const stations = Array.isArray(data.stations) ? data.stations : [];
    if (stations.length > 0) {
      return { stations, fromFallback: false };
    }
    const fallback = filterFallbackStations({ countryCode, genre, query });
    return { stations: fallback, fromFallback: fallback.length > 0 };
  } catch {
    const fallback = filterFallbackStations({ countryCode, genre, query });
    return { stations: fallback, fromFallback: true };
  }
}

export function radioStationToDraft(station: RadioStation): ResolvedMediaDraft {
  const genreLabel = station.tags[0]
    ? station.tags[0].charAt(0).toUpperCase() + station.tags[0].slice(1)
    : 'Live Radio';
  const subtitleParts = [station.countryName.trim(), genreLabel].filter(Boolean);
  if (station.bitrate > 0) {
    subtitleParts.push(`${station.bitrate} kbps`);
  }

  return {
    platform: 'radio',
    title: station.name,
    artist: subtitleParts.join(' · '),
    artworkUrl: station.faviconUrl,
    sourceUrl: station.homepageUrl || station.streamUrl,
    externalId: station.id,
    embedUrl: null,
    spotifyUri: null,
    audioUrl: station.streamUrl,
    durationSec: null,
    syncCapability: 'full_sync',
  };
}
