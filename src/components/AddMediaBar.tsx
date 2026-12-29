import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  ArrowLeft,
  BookOpen,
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
import type { GuideTopicId } from './PlatformGuide';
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
  onOpenGuide: (topic?: GuideTopicId) => void;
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
  onOpenGuide,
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

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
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
    <div className="divide-y divide-white/[0.06] border border-white/[0.07] rounded-lg bg-[#0B0C0F] max-h-64 overflow-y-auto">
      {tracks.map((item) => (
        <div
          key={`${item.platform}-${item.externalId}`}
          className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-white/[0.03] transition-colors"
        >
          <img
            src={item.artworkUrl || DEFAULT_TRACK_ART}
            alt={item.title}
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded object-cover bg-[#1A1D24] shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-white truncate">{item.title}</p>
            <p className="text-xs text-[#9CA3AF] truncate">
              {item.artist} · {getPlatformLabel(item.platform)}
              {item.durationSec ? ` · ${formatDuration(item.durationSec)}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onAddTrack(item, false)}
              className="px-2.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D24] hover:bg-[#232730] rounded-md transition-colors whitespace-nowrap"
            >
              Queue
            </button>
            {canControl && (
              <button
                type="button"
                onClick={() => onAddTrack(item, true)}
                className="px-2.5 py-1.5 text-xs font-medium text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-md transition-colors whitespace-nowrap"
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
    <section className="bg-[#13151A] border border-white/[0.08] rounded-xl p-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0C0F] rounded-lg border border-white/[0.07]">
          <button
            type="button"
            onClick={() => setActiveTab('search')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'search'
                ? 'bg-[#1F232C] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search Music</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('radio')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'radio'
                ? 'bg-[#1F232C] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Radio</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'library'
                ? 'bg-[#1F232C] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>My Spotify</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('webrtc')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'webrtc'
                ? 'bg-[#1F232C] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Live WebRTC</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('link')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'link'
                ? 'bg-[#1F232C] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Paste Link</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'upload'
                ? 'bg-[#1F232C] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Audio</span>
          </button>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenMiniPlayers}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E5E7EB] hover:text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.08] rounded-md transition-colors whitespace-nowrap"
          >
            <AppWindow className="w-3.5 h-3.5 text-[#FB923C]" />
            <span>Mini Web Players</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (activeTab === 'webrtc') onOpenGuide('webrtc');
              else if (activeTab === 'library') onOpenGuide('spotify');
              else if (activeTab === 'link') onOpenGuide('youtube');
              else if (activeTab === 'search') {
                if (searchSource === 'spotify') onOpenGuide('spotify');
                else if (searchSource === 'apple') onOpenGuide('apple');
                else onOpenGuide('youtube');
              } else {
                onOpenGuide('soundcloud-local');
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs text-[#9CA3AF] hover:text-[#FB923C] transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Guide</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Search Music (YouTube, YT Music, Apple Music, Spotify) */}
      {activeTab === 'search' && (
        <div className="space-y-4">
          <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-[#0B0C0F] rounded-lg border border-white/[0.08] shrink-0 overflow-x-auto">
              {(
                [
                  { id: 'youtube', label: 'YouTube' },
                  { id: 'youtube_music', label: 'YT Music' },
                  { id: 'apple', label: 'Apple' },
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
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    searchSource === src.id
                      ? 'bg-[#1F232C] text-white'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                searchSource === 'spotify'
                  ? 'Search Spotify tracks...'
                  : searchSource === 'apple'
                    ? 'Search songs or artists on Apple Music...'
                    : searchSource === 'youtube_music'
                      ? 'Search official audio tracks on YouTube Music...'
                      : 'Search any song or video on YouTube...'
              }
              className="flex-1 min-w-0 px-3.5 py-2 text-sm text-white placeholder-[#6B7280] bg-[#0B0C0F] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
            />

            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {searching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>Search</span>
            </button>
          </form>

          {searchSource === 'spotify' && !spotifyAuth.connected && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#0B0C0F] border border-white/[0.08] rounded-lg text-xs text-[#D1D5DB]">
              <span>Connect Spotify via secret-free PKCE to search Spotify’s live catalog.</span>
              <button
                type="button"
                onClick={onOpenConnectSpotify}
                className="text-[#FB923C] hover:text-white font-medium whitespace-nowrap"
              >
                Connect Spotify
              </button>
            </div>
          )}

          {searchSource === 'apple' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3 bg-[#0B0C0F] border border-white/[0.08] rounded-lg text-xs text-[#D1D5DB]">
              <span>
                Apple Music catalog search plays 30-second synced previews. For your full Apple
                Music account & playlists, launch the compact Mini Web Player window.
              </span>
              <button
                type="button"
                onClick={onOpenMiniPlayers}
                className="inline-flex items-center gap-1.5 text-[#FB923C] hover:text-white font-medium whitespace-nowrap shrink-0"
              >
                <AppWindow className="w-3.5 h-3.5" />
                <span>Open Apple Music Window</span>
              </button>
            </div>
          )}

          {searchError && (
            <p role="alert" className="text-xs text-[#F87171]">
              {searchError}
            </p>
          )}

          {searchResults.length > 0
            ? renderTrackList(searchResults)
            : hasSearched &&
              !searching &&
              !searchError && (
                <p className="text-xs text-[#9CA3AF]">
                  No matching tracks found. Try a different song title or artist name.
                </p>
              )}
        </div>
      )}

      {/* Tab 2: Live Global Radio Stations (Country Flags + Genre Filters) */}
      {activeTab === 'radio' && (
        <RadioStationsBrowser canControl={canControl} onAddTrack={onAddTrack} />
      )}

      {/* Tab 2: My Spotify (Playlists & Liked Songs Browser) */}
      {activeTab === 'library' && (
        <div className="space-y-3.5">
          {!spotifyAuth.connected ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-[#0B0C0F] border border-white/[0.08] rounded-lg">
              <div className="space-y-1">
                <p className="text-sm font-medium text-white">Browse your Spotify Playlists & Liked Songs</p>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  Connect once via secret-free OAuth PKCE—your session stays signed in automatically
                  across restarts so you can queue songs without pasting links.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenConnectSpotify}
                className="px-4 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Connect Spotify PKCE
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {selectedPlaylist ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlaylist(null);
                        setPlaylistTracks([]);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] rounded-md transition-colors"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>All Playlists</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 p-1 bg-[#0B0C0F] rounded-lg border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => {
                          setLibrarySection('playlists');
                          void loadSpotifyLibrary('playlists');
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                          librarySection === 'playlists'
                            ? 'bg-[#1F232C] text-white'
                            : 'text-[#9CA3AF] hover:text-white'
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
                            ? 'bg-[#1F232C] text-white'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        <Heart className="w-3.5 h-3.5" />
                        <span>Liked Songs</span>
                      </button>
                    </div>
                  )}

                  {selectedPlaylist && (
                    <span className="text-xs font-semibold text-white truncate max-w-[240px]">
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
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-md transition-colors whitespace-nowrap"
                  >
                    Queue Top {Math.min(10, playlistTracks.length)}
                  </button>
                )}
              </div>

              {libraryError && (
                <p role="alert" className="text-xs text-[#F87171]">
                  {libraryError}
                </p>
              )}

              {loadingLibrary ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#F97316]" />
                  <span>Loading your Spotify library...</span>
                </div>
              ) : libraryError ? null : selectedPlaylist ? (
                playlistTracks.length > 0 ? (
                  renderTrackList(playlistTracks)
                ) : (
                  <p className="text-xs text-[#9CA3AF]">No playable tracks found in this playlist.</p>
                )
              ) : librarySection === 'liked' ? (
                likedTracks.length > 0 ? (
                  renderTrackList(likedTracks)
                ) : (
                  <p className="text-xs text-[#9CA3AF]">
                    No Liked Songs found. Reconnect Spotify if you recently granted library access.
                  </p>
                )
              ) : playlists.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-0.5">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => void handleOpenPlaylist(pl)}
                      className="text-left flex items-center gap-3 p-2.5 rounded-lg bg-[#0B0C0F] hover:bg-[#191C24] border border-white/[0.07] transition-colors"
                    >
                      <img
                        src={pl.artworkUrl || DEFAULT_TRACK_ART}
                        alt={pl.name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded object-cover bg-[#1A1D24] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{pl.name}</p>
                        <p className="text-[11px] text-[#9CA3AF] truncate">
                          {pl.owner} · {pl.trackCount} tracks
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#9CA3AF]">
                  No Spotify playlists found for this account yet.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab 3: Live WebRTC Audio Broadcast */}
      {activeTab === 'webrtc' && (
        <div className="space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 bg-[#0B0C0F] border border-white/[0.08] rounded-lg">
            <div className="space-y-1 max-w-xl">
              <p className="text-sm font-medium text-white">
                {isBroadcasting
                  ? 'Broadcasting your desktop audio live to the room'
                  : liveStream
                    ? `${liveStream.streamerName} is currently broadcasting live`
                    : 'Stream desktop, app, or tab audio live over WebRTC'}
              </p>
              <p className="text-xs text-[#9CA3AF] leading-relaxed">
                Share any desktop player, browser tab, DJ software, or virtual audio device in
                stereo with low-latency peer-to-peer WebRTC. Listeners tune in immediately without
                needing an account on your music app.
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
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap disabled:opacity-45"
                  >
                    <MonitorUp className="w-3.5 h-3.5" />
                    <span>Share Desktop / Tab Audio</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canControl}
                    onClick={() => onStartBroadcast('audio_input')}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] border border-white/[0.09] rounded-lg transition-colors whitespace-nowrap disabled:opacity-45"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Share Audio Input</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenMiniPlayers}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#14171F] hover:bg-[#1E222D] border border-white/[0.09] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <AppWindow className="w-3.5 h-3.5 text-[#FB923C]" />
                    <span>Mini Web Players</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {streamError && (
            <p role="alert" className="text-xs text-[#F87171]">
              {streamError}
            </p>
          )}
        </div>
      )}

      {/* Tab 4: Paste Link */}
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
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-white placeholder-[#6B7280] bg-[#0B0C0F] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={resolving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] border border-white/[0.09] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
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
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play Now</span>
                </button>
              )}
            </div>
          </form>

          {linkError && (
            <p role="alert" className="text-xs text-[#F87171]">
              {linkError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#9CA3AF]">
            <span>Quick add:</span>
            {SAMPLE_LINKS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                disabled={resolving}
                onClick={() => handleResolveUrl(false, sample.url)}
                className="text-[#D1D5DB] hover:text-[#FB923C] underline underline-offset-4 decoration-white/20 hover:decoration-[#FB923C] transition-colors whitespace-nowrap"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tab 5: Upload Local Audio */}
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
                ? 'border-[#F97316] bg-[#F97316]/10'
                : 'border-white/[0.14] bg-[#0B0C0F]'
            }`}
          >
            <div>
              <p className="text-sm font-medium text-white">
                Drop an audio file to stream directly to this room
              </p>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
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
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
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
            <p role="alert" className="text-xs text-[#F87171]">
              {uploadError}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
