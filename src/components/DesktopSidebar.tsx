import { useEffect, useState } from 'react';
import {
  AppWindow,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Compass,
  Disc3,
  Hash,
  Headphones,
  History,
  Plus,
  Radio,
  RefreshCw,
  Server,
  Settings2,
} from 'lucide-react';
import { getInitials, type LastRoomRecord } from '../lib/platformMeta';
import type { PublicRoomSummary, SpotifyAuthStatus } from '../types';

interface DesktopSidebarProps {
  activeRoomCode: string | null;
  activeRoomName?: string | null;
  activeListenerCount?: number;
  activeIsHost?: boolean;
  lastRoom: LastRoomRecord | null;
  guideActive: boolean;
  publicRooms: PublicRoomSummary[];
  userName: string;
  userAvatar: string | null;
  spotifyAuth: SpotifyAuthStatus;
  updateAvailable: boolean;
  serverBaseUrl: string;
  p2pHostMode: boolean;
  needsServerSetup: boolean;
  onSelectHome: () => void;
  onSelectGuide: () => void;
  onEnterRoom: (roomCode: string) => void;
  onRejoinLastRoom: () => void;
  onOpenCreateModal: () => void;
  onOpenMiniPlayers: () => void;
  onOpenSpotifyModal: () => void;
  onOpenUpdatesModal: () => void;
  onOpenServerModal: () => void;
  onOpenSettingsModal: () => void;
}

export function DesktopSidebar({
  activeRoomCode,
  activeRoomName,
  activeListenerCount,
  activeIsHost,
  lastRoom,
  guideActive,
  publicRooms,
  userName,
  userAvatar,
  spotifyAuth,
  updateAvailable,
  serverBaseUrl,
  p2pHostMode,
  needsServerSetup,
  onSelectHome,
  onSelectGuide,
  onEnterRoom,
  onRejoinLastRoom,
  onOpenCreateModal,
  onOpenMiniPlayers,
  onOpenSpotifyModal,
  onOpenUpdatesModal,
  onOpenServerModal,
  onOpenSettingsModal,
}: DesktopSidebarProps) {
  const [quickCode, setQuickCode] = useState('');
  const [activeRoomsOpen, setActiveRoomsOpen] = useState(activeRoomCode === null);

  // Collapse Active Rooms automatically when entering a room to keep the left rail focused
  useEffect(() => {
    setActiveRoomsOpen(activeRoomCode === null);
  }, [activeRoomCode]);

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4 || cleaned.length > 10) return;
    onEnterRoom(cleaned);
    setQuickCode('');
  };

  return (
    <aside className="w-[244px] shrink-0 h-full flex flex-col bg-[var(--sr-bg-rail)] border-r border-[var(--sr-border)] select-none">
      {/* Primary Navigation (Single canonical home for Mini Web Players & Platform Guide) */}
      <div className="p-3 space-y-1 border-b border-[var(--sr-border)]">
        <button
          type="button"
          onClick={onSelectHome}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-md transition-colors ${
            activeRoomCode === null && !guideActive
              ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
              : 'text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)]'
          }`}
        >
          <Compass className="w-4 h-4 shrink-0" />
          <span className="truncate">Rooms Directory</span>
        </button>

        <button
          type="button"
          onClick={onOpenMiniPlayers}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)] rounded-md transition-colors"
        >
          <AppWindow className="w-4 h-4 shrink-0 text-[var(--sr-accent-text)]" />
          <span className="truncate">Mini Web Players</span>
        </button>

        <button
          type="button"
          onClick={onSelectGuide}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-md transition-colors ${
            guideActive
              ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
              : 'text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)]'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span className="truncate">Platform Guide</span>
        </button>

        <button
          type="button"
          onClick={onOpenCreateModal}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)] rounded-md transition-colors"
        >
          <Plus className="w-4 h-4 shrink-0 text-[var(--sr-accent)]" />
          <span className="truncate">New Listening Room</span>
        </button>
      </div>

      {/* Quick Join Room Code Input */}
      <div className="px-3 py-3 border-b border-[var(--sr-border)]">
        <form onSubmit={handleQuickJoin} className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Hash className="w-3.5 h-3.5 text-[var(--sr-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={quickCode}
              maxLength={10}
              onChange={(e) => setQuickCode(e.target.value.toUpperCase())}
              placeholder="Join code"
              aria-label="Join room by code"
              className="w-full pl-7 pr-2 py-1.5 font-mono text-xs uppercase tracking-wider text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-md focus:outline-none focus:border-[var(--sr-accent)]"
            />
          </div>
          <button
            type="submit"
            disabled={quickCode.trim().length < 4}
            className="px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap disabled:opacity-40"
          >
            Go
          </button>
        </form>
      </div>

      {/* Compact Current Room Session Status */}
      {activeRoomCode && (
        <div className="px-3 py-2.5 border-b border-[var(--sr-border)]">
          <div className="px-2.5 py-2 rounded-md bg-[var(--sr-bg-panel)] border border-[var(--sr-border)]">
            <div className="flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--sr-success)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--sr-success)]" />
                <span>In Session</span>
              </span>
              <span className="font-mono text-[10px] text-[var(--sr-text-muted)]">
                {activeRoomCode}
              </span>
            </div>
            <p className="text-xs font-semibold text-[var(--sr-text-primary)] truncate mt-1">
              {activeRoomName || activeRoomCode}
            </p>
            <p className="text-[11px] text-[var(--sr-text-muted)] mt-0.5 tabular-nums">
              {activeIsHost ? 'Host' : 'Listener'}
              {typeof activeListenerCount === 'number'
                ? ` · ${activeListenerCount} ${activeListenerCount === 1 ? 'person' : 'people'}`
                : ''}
            </p>
          </div>
        </div>
      )}

      {/* Last Room Quick Return */}
      {lastRoom && activeRoomCode !== lastRoom.code && (
        <div className="px-3 py-2.5 border-b border-[var(--sr-border)]">
          <button
            type="button"
            onClick={onRejoinLastRoom}
            className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-md bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-accent)]/35 transition-colors"
          >
            <History className="w-3.5 h-3.5 text-[var(--sr-accent-text)] shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-[var(--sr-text-primary)] truncate">
                  {lastRoom.name}
                </span>
                <span className="font-mono text-[10px] text-[var(--sr-accent-text)] shrink-0">
                  {lastRoom.code}
                </span>
              </div>
              <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                {p2pHostMode && lastRoom.p2pRole === 'host'
                  ? 'Reopen last room as Host'
                  : 'Rejoin last room'}
              </p>
            </div>
          </button>
        </div>
      )}

      {/* Collapsible Active Rooms List */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-1">
        <button
          type="button"
          onClick={() => setActiveRoomsOpen((prev) => !prev)}
          aria-expanded={activeRoomsOpen}
          className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] rounded-md hover:bg-[var(--sr-bg-subtle-hover)] transition-colors"
        >
          <span className="inline-flex items-center gap-1.5">
            {activeRoomsOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            <span>Active Rooms</span>
          </span>
          <span className="font-mono tabular-nums text-[var(--sr-text-secondary)]">
            {publicRooms.length}
          </span>
        </button>

        {activeRoomsOpen && (
          <div className="space-y-1 pt-0.5">
            {publicRooms.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[var(--sr-text-muted)] leading-relaxed">
                {p2pHostMode
                  ? 'Host a room or enter a friend’s code above.'
                  : 'No open rooms yet.'}
              </p>
            ) : (
              publicRooms.map((room) => {
                const isActive = activeRoomCode === room.code;
                return (
                  <button
                    key={room.code}
                    type="button"
                    onClick={() => onEnterRoom(room.code)}
                    className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-md transition-colors ${
                      isActive
                        ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                        : 'text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)]'
                    }`}
                  >
                    {room.hasLiveStream ? (
                      <Radio className="w-3.5 h-3.5 text-[var(--sr-accent)] shrink-0" />
                    ) : (
                      <Disc3
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive
                            ? 'text-[var(--sr-accent-text)]'
                            : 'text-[var(--sr-text-muted)]'
                        }`}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[13px] font-medium truncate">{room.name}</span>
                        <span className="inline-flex items-center gap-0.5 font-mono text-[11px] tabular-nums text-[var(--sr-text-muted)] shrink-0">
                          <Headphones className="w-2.5 h-2.5" />
                          {room.listenerCount}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                        {room.hasLiveStream
                          ? `Live · ${room.liveStreamerName}`
                          : room.currentTrackTitle || room.code}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Bottom Desktop Account & Platform Dock */}
      <div className="p-3 border-t border-[var(--sr-border)] bg-[var(--sr-bg-shell)] space-y-2">
        <button
          type="button"
          onClick={onOpenSpotifyModal}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] rounded-md transition-colors"
        >
          <span className="text-[var(--sr-text-secondary)] truncate">
            {spotifyAuth.connected
              ? `Spotify · ${spotifyAuth.displayName || 'Connected'}`
              : 'Spotify PKCE'}
          </span>
          <span className="text-[11px] font-medium text-[var(--sr-accent-text)] whitespace-nowrap shrink-0">
            {spotifyAuth.connected ? 'Manage' : 'Connect'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenServerModal}
          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border rounded-md transition-colors ${
            needsServerSetup ? 'border-[var(--sr-accent)]/60' : 'border-[var(--sr-border)]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 text-[var(--sr-text-secondary)] truncate">
            <Server
              className={`w-3 h-3 shrink-0 ${
                needsServerSetup
                  ? 'text-[var(--sr-accent-text)]'
                  : 'text-[var(--sr-text-muted)]'
              }`}
            />
            <span className="truncate">Hosting</span>
          </span>
          <span
            className={`font-mono text-[11px] truncate max-w-[100px] ${
              needsServerSetup
                ? 'text-[var(--sr-accent-text)] font-semibold'
                : p2pHostMode
                  ? 'text-[var(--sr-success)]'
                  : 'text-[var(--sr-text-muted)]'
            }`}
          >
            {needsServerSetup
              ? 'Setup'
              : p2pHostMode
                ? 'Peer Hosted'
                : serverBaseUrl
                  ? serverBaseUrl.replace(/^https?:\/\//, '')
                  : 'Built-in'}
          </span>
        </button>

        {updateAvailable && (
          <button
            type="button"
            onClick={onOpenUpdatesModal}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[var(--sr-success)]/50 rounded-md transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 text-[var(--sr-text-primary)] font-semibold truncate">
              <RefreshCw className="w-3 h-3 text-[var(--sr-success)] shrink-0" />
              <span className="truncate">Update Available</span>
            </span>
            <span className="font-mono text-[11px] tabular-nums font-semibold text-[var(--sr-success)] whitespace-nowrap shrink-0">
              Install
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettingsModal}
          aria-label="Open Settings"
          title="Settings, Theme & Version"
          className="w-full flex items-center justify-between gap-2 p-1.5 -mx-1.5 rounded-lg hover:bg-[var(--sr-bg-subtle-hover)] transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full overflow-hidden bg-[var(--sr-accent)] text-[var(--sr-accent-fg)] flex items-center justify-center text-xs font-bold shrink-0">
              {userAvatar ? (
                <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
              ) : (
                getInitials(userName)
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--sr-text-primary)] truncate">
                {userName}
              </p>
              <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                Settings &amp; Theme
              </p>
            </div>
          </div>
          <span className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--sr-text-muted)] shrink-0">
            <Settings2 className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>
    </aside>
  );
}
