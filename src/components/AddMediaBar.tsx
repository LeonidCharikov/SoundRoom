import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  ArrowLeft,
  Globe,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Mic,
  MonitorUp,
  Play,
  Plus,
  Radio,
  Search,
  Square,
  Upload,
  X,
} from 'lucide-react';
import type { BroadcastCaptureMode } from '../hooks/useWebRTCStream';
import { DEFAULT_TRACK_ART, formatDuration, getPlatformLabel } from '../lib/platformMeta';
import { apiUrl, isP2pHostMode } from '../lib/serverConfig';
import {
  fetchSpotifyLikedTracks,
  fetchSpotifyPlaylists,
  fetchSpotifyPlaylistTracks,
  resolveMedia,
  searchCatalog,
} from '../services/clientMediaApi';
import type {
  LiveStreamInfo,
  ResolvedMediaDraft,
  SpotifyAuthStatus,
  SpotifyPlaylistSummary,
} from '../types';
import { RadioStationsBrowser } from './RadioStationsBrowser';

type ComposerTab = 'search' | 'radio' | 'library' | 'webrtc' | 'link' | 'upload';
type SearchSource = 'youtube' | 'youtube_music' | 'apple' | 'spotify';
type LibrarySection = 'playlists' | 'liked';

interface AddMediaBarProps {
  roomCode: string;
  canControl: boolean;
  spotifyAuth: SpotifyAuthStatus;
  getSpotifyToken: () => Promise<string | null>;
  liveStream: LiveStreamInfo | null;
  isBroadcasting: boolean;
  streamError: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onAddTrack: (track: ResolvedMediaDraft, playImmediately: boolean) => void;
  onStartBroadcast: (mode: BroadcastCaptureMode) => void;
  onStopBroadcast: () => void;
  onOpenConnectSpotify: () => void;
  onOpenMiniPlayers: () => void;
}

const SAMPLE_LINKS = [
  {
    label: 'YouTube Lo-Fi',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
  },
  {
    label: 'YouTube Synthwave',
    url: 'https://www.youtube.com/watch?v=4xDzrJKXOOY',
  },
  {
    label: 'Spotify Track',
    url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
  },
];

const QUICK_SEARCH_PROMPTS = [
  'Lo-Fi Beats',
  'Synthwave Chill',
  'Acoustic Sessions',
  'Late Night Jazz',
];

export function AddMediaBar({
  roomCode,
  canControl,
  spotifyAuth,
  getSpotifyToken,
  liveStream,
  isBroadcasting,
  streamError,
  inputRef,
  onAddTrack,
  onStartBroadcast,
  onStopBroadcast,
  onOpenConnectSpotify,
  onOpenMiniPlayers,
}: AddMediaBarProps) {
  const [activeTab, setActiveTab] = useState<ComposerTab>('search');

  // Paste link state
  const [urlInput, setUrlInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  // Search catalog state (YouTube, YouTube Music, Apple Music, Spotify)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSource, setSearchSource] = useState<SearchSource>('youtube');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ResolvedMediaDraft[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Radio search input ref for keyboard shortcuts
  const radioSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Spotify Library (Playlists & Liked Songs) state
  const [librarySection, setLibrarySection] = useState<LibrarySection>('playlists');
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [likedTracks, setLikedTracks] = useState<ResolvedMediaDraft[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<SpotifyPlaylistSummary | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<ResolvedMediaDraft[]>([]);

  // Local audio upload state
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Global keyboard shortcuts: `/` or `Ctrl+K` / `Cmd+K` focuses search immediately
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      const isModK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
      const isSlash =
        event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !isEditable;

      if (!isModK && !isSlash) return;

      event.preventDefault();
      if (activeTab === 'radio') {
        requestAnimationFrame(() => {
          radioSearchInputRef.current?.focus();
          radioSearchInputRef.current?.select();
        });
      } else {
        if (activeTab !== 'search') {
          setActiveTab('search');
        }
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, inputRef]);

  const loadSpotifyLibrary = useCallback(
    async (section: LibrarySection) => {
      if (!spotifyAuth.connected) return;
      const token = await getSpotifyToken();
      if (!token) return;

      setLoadingLibrary(true);
      setLibraryError(null);
      try {
        if (section === 'playlists') {
          const items = await fetchSpotifyPlaylists(token);
          setPlaylists(items);
        } else {
          const tracks = await fetchSpotifyLikedTracks(token);
          setLikedTracks(tracks);
        }
      } catch (err) {
        setLibraryError(
          err instanceof Error ? err.message : 'Network error while loading your Spotify library.',
        );
      } finally {
        setLoadingLibrary(false);
      }
    },
    [getSpotifyToken, spotifyAuth.connected],
  );

  const handleOpenPlaylist = async (playlist: SpotifyPlaylistSummary) => {
    const token = await getSpotifyToken();
    if (!token) {
      onOpenConnectSpotify();
      return;
    }
    setSelectedPlaylist(playlist);
    setPlaylistTracks([]);
    setLoadingLibrary(true);
    setLibraryError(null);
    try {
      const tracks = await fetchSpotifyPlaylistTracks(playlist.id, token);
      setPlaylistTracks(tracks);
    } catch (err) {
      setLibraryError(
        err instanceof Error ? err.message : 'Network error while loading playlist tracks.',
      );
    } finally {
      setLoadingLibrary(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'library' || !spotifyAuth.connected) return;
    if (librarySection === 'playlists' && playlists.length === 0 && !selectedPlaylist) {
      void loadSpotifyLibrary('playlists');
    } else if (librarySection === 'liked' && likedTracks.length === 0) {
      void loadSpotifyLibrary('liked');
    }
  }, [
    activeTab,
    librarySection,
    spotifyAuth.connected,
    playlists.length,
    likedTracks.length,
    selectedPlaylist,
    loadSpotifyLibrary,
  ]);

  const handleResolveUrl = async (playImmediately: boolean, overrideUrl?: string) => {
    const targetUrl = (overrideUrl ?? urlInput).trim();
    if (!targetUrl) {
      setLinkError('Paste a YouTube, Spotify, Apple Music, or SoundCloud link.');
      return;
    }

    setLinkError(null);
    setResolving(true);
    try {
      const token = await getSpotifyToken();
      const track = await resolveMedia(targetUrl, token);
      onAddTrack(track, playImmediately);
      setUrlInput('');
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : 'Network error while resolving link.',
      );
    } finally {
      setResolving(false);
    }
  };

  const runSearch = async (queryOverride?: string) => {
    const q = (queryOverride ?? searchQuery).trim();
    if (!q) return;

    if (searchSource === 'spotify' && !spotifyAuth.connected) {
      onOpenConnectSpotify();
      return;
    }

    setSearchError(null);
    setSearching(true);
    setHasSearched(true);
    try {
      let token: string | null = null;
      if (searchSource === 'spotify') {
        token = await getSpotifyToken();
        if (!token) {
          onOpenConnectSpotify();
          setSearching(false);
          return;
        }
      }

      const results = await searchCatalog(q, searchSource, token);
      setSearchResults(results);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Network error while searching catalog.');
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSearch();
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);

    if (isP2pHostMode()) {
      setUploadError(
        'In Peer-Hosted desktop mode, play local audio files via the Live WebRTC tab (Share Desktop Audio) so everyone hears them instantly in stereo, or connect an optional Relay Server for file uploads.',
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setUploadError('Audio file must be 15 MB or smaller.');
      return;
    }

    const mime = file.type || 'audio/mpeg';
    setUploading(true);
    try {
      const resp = await fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomCode)}/upload`), {
        method: 'POST',
        headers: {
          'Content-Type': mime,
          'X-Track-Title': encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = (await resp.json()) as { track?: ResolvedMediaDraft; error?: string };
      if (!resp.ok || !data.track) {
        setUploadError(data.error || 'Upload failed.');
        return;
      }
      onAddTrack(data.track, false);
    } catch {
      setUploadError('Network error while uploading audio file.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const renderTrackList = (tracks: ResolvedMediaDraft[]) => (
    <div className="flex-1 min-h-[200px] overflow-y-auto divide-y divide-[var(--sr-border-subtle)] border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
      {tracks.map((item) => (
        <div
          key={`${item.platform}-${item.externalId}`}
          className="flex items-center gap-3 px-3 py-2 hover:bg-[var(--sr-bg-subtle-hover)] transition-colors"
        >
          <img
            src={item.artworkUrl || DEFAULT_TRACK_ART}
            alt={item.title}
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded object-cover bg-[var(--sr-bg-control)] shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-[var(--sr-text-primary)] truncate">
              {item.title}
            </p>
            <p className="text-xs text-[var(--sr-text-muted)] truncate">
              {item.artist} · {getPlatformLabel(item.platform)}
            </p>
          </div>
          {item.durationSec ? (
            <span className="hidden sm:inline-block text-xs font-mono tabular-nums text-[var(--sr-text-muted)] shrink-0 pr-1">
              {formatDuration(item.durationSec)}
            </span>
          ) : null}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onAddTrack(item, false)}
              className="px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border-subtle)] rounded-md transition-colors whitespace-nowrap"
            >
              Queue
            </button>
            {canControl && (
              <button
                type="button"
                onClick={() => onAddTrack(item, true)}
                className="px-2.5 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap"
              >
                Play
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <section className="flex-1 min-h-0 flex flex-col bg-[var(--sr-bg-panel)] border border-[var(--sr-border)] rounded-xl p-4">
      {/* Source Mode Switcher (Deduplicated — Mini Players & Guide live in Left Sidebar) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3 shrink-0">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--sr-bg-inset)] rounded-lg border border-[var(--sr-border)]">
          {(
            [
              { id: 'search', label: 'Search Music', icon: Search },
              { id: 'radio', label: 'Radio', icon: Globe },
              { id: 'library', label: 'My Spotify', icon: ListMusic },
              { id: 'webrtc', label: 'Live WebRTC', icon: Radio },
              { id: 'link', label: 'Paste Link', icon: Link2 },
              { id: 'upload', label: 'Upload Audio', icon: Upload },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)] shadow-xs'
                    : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-[var(--sr-text-muted)] shrink-0">
          <span>Quick search</span>
          <kbd className="px-1.5 py-0.5 font-mono text-[10px] bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] rounded text-[var(--sr-text-secondary)]">
            /
          </kbd>
          <span>or</span>
          <kbd className="px-1.5 py-0.5 font-mono text-[10px] bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] rounded text-[var(--sr-text-secondary)]">
            Ctrl K
          </kbd>
        </span>
      </div>

      {/* Tab 1: Search Music (Search-First, Full-Height Results) */}
      {activeTab === 'search' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          {/* Prominent Search Form */}
          <form onSubmit={handleSearch} className="flex items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[var(--sr-text-subtle)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  searchSource === 'spotify'
                    ? 'Search Spotify tracks, artists, or albums...'
                    : searchSource === 'apple'
                      ? 'Search songs or artists on Apple Music...'
                      : searchSource === 'youtube_music'
                        ? 'Search official audio tracks on YouTube Music...'
                        : 'Search any song, artist, or live mix on YouTube...'
                }
                className="w-full pl-10 pr-14 py-2.5 text-sm text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-lg focus:outline-none focus:border-[var(--sr-accent)]"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-[var(--sr-text-subtle)] bg-[var(--sr-bg-panel)] border border-[var(--sr-border)] rounded absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                  /
                </kbd>
              )}
            </div>

            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {searching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>Search</span>
            </button>
          </form>

          {/* Source Switcher + Result Summary Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 p-0.5 bg-[var(--sr-bg-inset)] rounded-lg border border-[var(--sr-border)] overflow-x-auto">
              {(
                [
                  { id: 'youtube', label: 'YouTube' },
                  { id: 'youtube_music', label: 'YT Music' },
                  { id: 'apple', label: 'Apple Music' },
                  { id: 'spotify', label: 'Spotify' },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => {
                    setSearchSource(src.id);
                    setSearchError(null);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    searchSource === src.id
                      ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                      : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            {searchResults.length > 0 && (
              <span className="text-xs text-[var(--sr-text-muted)] tabular-nums">
                {searchResults.length} {searchResults.length === 1 ? 'result' : 'results'}
              </span>
            )}
          </div>

          {searchSource === 'spotify' && !spotifyAuth.connected && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] rounded-lg text-xs text-[var(--sr-text-secondary)] shrink-0">
              <span>Connect Spotify via secret-free PKCE to search Spotify’s live catalog.</span>
              <button
                type="button"
                onClick={onOpenConnectSpotify}
                className="text-[var(--sr-accent-text)] hover:underline font-medium whitespace-nowrap"
              >
                Connect Spotify
              </button>
            </div>
          )}

          {searchSource === 'apple' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] rounded-lg text-xs text-[var(--sr-text-secondary)] shrink-0">
              <span>
                Apple Music search plays 30-second synced previews. For your full Apple Music
                account, launch the Mini Web Player window.
              </span>
              <button
                type="button"
                onClick={onOpenMiniPlayers}
                className="inline-flex items-center gap-1.5 text-[var(--sr-accent-text)] hover:underline font-medium whitespace-nowrap shrink-0"
              >
                <AppWindow className="w-3.5 h-3.5" />
                <span>Open Apple Music Window</span>
              </button>
            </div>
          )}

          {searchError && (
            <p role="alert" className="text-xs text-[var(--sr-danger)] shrink-0">
              {searchError}
            </p>
          )}

          {searching ? (
            <div className="flex-1 min-h-[200px] flex items-center justify-center gap-2 text-xs text-[var(--sr-text-muted)] border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--sr-accent)]" />
              <span>Searching {getPlatformLabel(searchSource === 'apple' ? 'apple_music' : searchSource)}...</span>
            </div>
          ) : searchResults.length > 0 ? (
            renderTrackList(searchResults)
          ) : hasSearched && !searchError ? (
            <div className="flex-1 min-h-[200px] flex items-center justify-center px-4 text-center border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
              <p className="text-xs text-[var(--sr-text-muted)]">
                No matching tracks found. Try a different song title or artist name.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-[200px] flex flex-col items-center justify-center gap-3 px-6 text-center border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
              <p className="text-sm font-medium text-[var(--sr-text-primary)]">
                Search songs, artists, or live mixes
              </p>
              <p className="text-xs text-[var(--sr-text-muted)] max-w-md">
                Press <span className="font-mono text-[var(--sr-text-secondary)]">/</span> or{' '}
                <span className="font-mono text-[var(--sr-text-secondary)]">Ctrl+K</span> anytime to
                jump here, or try a quick search:
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                {QUICK_SEARCH_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setSearchQuery(prompt);
                      void runSearch(prompt);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] rounded-md transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Live Global Radio Stations (Compact Collapsible Filters + Full-Height List) */}
      {activeTab === 'radio' && (
        <RadioStationsBrowser
          canControl={canControl}
          searchInputRef={radioSearchInputRef}
          onAddTrack={onAddTrack}
        />
      )}

      {/* Tab 3: My Spotify (Playlists & Liked Songs Browser) */}
      {activeTab === 'library' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          {!spotifyAuth.connected ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] rounded-lg">
              <div className="space-y-1">
                <p className="text-sm font-medium text-[var(--sr-text-primary)]">
                  Browse your Spotify Playlists & Liked Songs
                </p>
                <p className="text-xs text-[var(--sr-text-muted)] leading-relaxed">
                  Connect once via secret-free OAuth PKCE—your session stays signed in automatically
                  across restarts so you can queue songs without pasting links.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenConnectSpotify}
                className="px-4 py-2 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Connect Spotify PKCE
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  {selectedPlaylist ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlaylist(null);
                        setPlaylistTracks([]);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>All Playlists</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 p-0.5 bg-[var(--sr-bg-inset)] rounded-lg border border-[var(--sr-border)]">
                      <button
                        type="button"
                        onClick={() => {
                          setLibrarySection('playlists');
                          void loadSpotifyLibrary('playlists');
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                          librarySection === 'playlists'
                            ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                            : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                        }`}
                      >
                        <ListMusic className="w-3.5 h-3.5" />
                        <span>Playlists</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLibrarySection('liked');
                          void loadSpotifyLibrary('liked');
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                          librarySection === 'liked'
                            ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                            : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                        }`}
                      >
                        <Heart className="w-3.5 h-3.5" />
                        <span>Liked Songs</span>
                      </button>
                    </div>
                  )}

                  {selectedPlaylist && (
                    <span className="text-xs font-semibold text-[var(--sr-text-primary)] truncate max-w-[240px]">
                      {selectedPlaylist.name}
                    </span>
                  )}
                </div>

                {selectedPlaylist && playlistTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playlistTracks.slice(0, 10).forEach((t, idx) => {
                        onAddTrack(t, idx === 0 && canControl);
                      });
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap"
                  >
                    Queue Top {Math.min(10, playlistTracks.length)}
                  </button>
                )}
              </div>

              {libraryError && (
                <p role="alert" className="text-xs text-[var(--sr-danger)] shrink-0">
                  {libraryError}
                </p>
              )}

              {loadingLibrary ? (
                <div className="flex-1 min-h-[180px] flex items-center justify-center gap-2 text-xs text-[var(--sr-text-muted)] border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--sr-accent)]" />
                  <span>Loading your Spotify library...</span>
                </div>
              ) : libraryError ? null : selectedPlaylist ? (
                playlistTracks.length > 0 ? (
                  renderTrackList(playlistTracks)
                ) : (
                  <p className="text-xs text-[var(--sr-text-muted)]">
                    No playable tracks found in this playlist.
                  </p>
                )
              ) : librarySection === 'liked' ? (
                likedTracks.length > 0 ? (
                  renderTrackList(likedTracks)
                ) : (
                  <p className="text-xs text-[var(--sr-text-muted)]">
                    No Liked Songs found. Reconnect Spotify if you recently granted library access.
                  </p>
                )
              ) : playlists.length > 0 ? (
                <div className="flex-1 min-h-[200px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 content-start pr-0.5">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => void handleOpenPlaylist(pl)}
                      className="text-left flex items-center gap-3 p-2.5 rounded-lg bg-[var(--sr-bg-inset)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] transition-colors"
                    >
                      <img
                        src={pl.artworkUrl || DEFAULT_TRACK_ART}
                        alt={pl.name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded object-cover bg-[var(--sr-bg-control)] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[var(--sr-text-primary)] truncate">
                          {pl.name}
                        </p>
                        <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                          {pl.owner} · {pl.trackCount} tracks
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--sr-text-muted)]">
                  No Spotify playlists found for this account yet.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab 4: Live WebRTC Audio Broadcast */}
      {activeTab === 'webrtc' && (
        <div className="space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] rounded-lg">
            <div className="space-y-1 max-w-xl">
              <p className="text-sm font-medium text-[var(--sr-text-primary)]">
                {isBroadcasting
                  ? 'Broadcasting your desktop audio live to the room'
                  : liveStream
                    ? `${liveStream.streamerName} is currently broadcasting live`
                    : 'Stream desktop, app, or tab audio live over WebRTC'}
              </p>
              <p className="text-xs text-[var(--sr-text-muted)] leading-relaxed">
                Share any desktop player, Mini Web Player (Apple Music, TIDAL, Spotify), or tab in
                pure stereo audio (~128 kbps). Screen video is dropped immediately after you pick a
                source—nobody sees your screen and zero video bandwidth is used.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isBroadcasting ? (
                <button
                  type="button"
                  onClick={onStopBroadcast}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Broadcast</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!canControl}
                    onClick={() => onStartBroadcast('display_audio')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors whitespace-nowrap disabled:opacity-45"
                  >
                    <MonitorUp className="w-3.5 h-3.5" />
                    <span>Share Desktop / Tab Audio</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canControl}
                    onClick={() => onStartBroadcast('audio_input')}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border-strong)] rounded-lg transition-colors whitespace-nowrap disabled:opacity-45"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Share Audio Input</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenMiniPlayers}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border-strong)] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <AppWindow className="w-3.5 h-3.5 text-[var(--sr-accent-text)]" />
                    <span>Open Mini Player</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {streamError && (
            <p role="alert" className="text-xs text-[var(--sr-danger)]">
              {streamError}
            </p>
          )}
        </div>
      )}

      {/* Tab 5: Paste Link */}
      {activeTab === 'link' && (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleResolveUrl(false);
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="url"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (linkError) setLinkError(null);
              }}
              placeholder="Paste a YouTube, Spotify, Apple Music, or SoundCloud link..."
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-lg focus:outline-none focus:border-[var(--sr-accent)]"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={resolving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border-strong)] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {resolving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Add to Queue</span>
              </button>
              {canControl && (
                <button
                  type="button"
                  disabled={resolving}
                  onClick={() => handleResolveUrl(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play Now</span>
                </button>
              )}
            </div>
          </form>

          {linkError && (
            <p role="alert" className="text-xs text-[var(--sr-danger)]">
              {linkError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--sr-text-muted)]">
            <span>Quick add:</span>
            {SAMPLE_LINKS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                disabled={resolving}
                onClick={() => handleResolveUrl(false, sample.url)}
                className="text-[var(--sr-text-secondary)] hover:text-[var(--sr-accent-text)] underline underline-offset-4 decoration-[var(--sr-border-strong)] hover:decoration-[var(--sr-accent)] transition-colors whitespace-nowrap"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tab 6: Upload Local Audio */}
      {activeTab === 'upload' && (
        <div className="space-y-2.5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              handleUploadFile(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-col sm:flex-row items-center justify-between gap-4 px-5 py-5 rounded-lg border border-dashed transition-colors ${
              isDragOver
                ? 'border-[var(--sr-accent)] bg-[var(--sr-accent-soft)]'
                : 'border-[var(--sr-border-strong)] bg-[var(--sr-bg-inset)]'
            }`}
          >
            <div>
              <p className="text-sm font-medium text-[var(--sr-text-primary)]">
                Drop an audio file to stream directly to this room
              </p>
              <p className="text-xs text-[var(--sr-text-muted)] mt-0.5">
                Supports MP3, WAV, M4A, OGG, and FLAC up to 15 MB. Plays in full real-time sync for
                all listeners.
              </p>
            </div>
            <div className="shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac,audio/webm,audio/flac,.mp3,.wav,.m4a,.ogg,.flac"
                onChange={(e) => handleUploadFile(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>{uploading ? 'Uploading...' : 'Choose Audio File'}</span>
              </button>
            </div>
          </div>

          {uploadError && (
            <p role="alert" className="text-xs text-[var(--sr-danger)]">
              {uploadError}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
