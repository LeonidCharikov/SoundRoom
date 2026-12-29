import { useState } from 'react';
import {
  AppWindow,
  BookOpen,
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

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4 || cleaned.length > 10) return;
    onEnterRoom(cleaned);
    setQuickCode('');
  };

  return (
    <aside className="w-[248px] shrink-0 h-full flex flex-col bg-[#0D0E12] border-r border-white/[0.08] select-none">
      {/* Primary Desktop Navigation */}
      <div className="p-3 space-y-1 border-b border-white/[0.06]">
        <button
          type="button"
          onClick={onSelectHome}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-md transition-colors ${
            activeRoomCode === null && !guideActive
              ? 'bg-white/[0.08] text-white'
              : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <Compass className="w-4 h-4 shrink-0" />
          <span className="truncate">Rooms Directory</span>
        </button>

        <button
          type="button"
          onClick={onSelectGuide}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-md transition-colors ${
            guideActive
              ? 'bg-white/[0.08] text-white'
              : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span className="truncate">Platform Guide</span>
        </button>

        <button
          type="button"
          onClick={onOpenMiniPlayers}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-[#D1D5DB] hover:text-white hover:bg-white/[0.04] rounded-md transition-colors"
        >
          <AppWindow className="w-4 h-4 shrink-0 text-[#FB923C]" />
          <span className="truncate">Mini Web Players</span>
        </button>

        <button
          type="button"
          onClick={onOpenCreateModal}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-[#D1D5DB] hover:text-white hover:bg-white/[0.04] rounded-md transition-colors"
        >
          <Plus className="w-4 h-4 shrink-0 text-[#F97316]" />
          <span className="truncate">New Listening Room</span>
        </button>
      </div>

      {/* Quick Join Room Code Input */}
      <div className="px-3 py-3 border-b border-white/[0.06]">
        <form onSubmit={handleQuickJoin} className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Hash className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={quickCode}
              maxLength={10}
              onChange={(e) => setQuickCode(e.target.value.toUpperCase())}
              placeholder="Join code"
              aria-label="Join room by code"
              className="w-full pl-7 pr-2 py-1.5 font-mono text-xs uppercase tracking-wider text-white placeholder-[#6B7280] bg-[#14161C] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#F97316]"
            />
          </div>
          <button
            type="submit"
            disabled={quickCode.trim().length < 4}
            className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] rounded-md transition-colors whitespace-nowrap disabled:opacity-35"
          >
            Go
          </button>
        </form>
      </div>

      {/* Last Room Quick Return */}
      {lastRoom && activeRoomCode !== lastRoom.code && (
        <div className="px-3 py-2.5 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={onRejoinLastRoom}
            className="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-md bg-[#14171F] hover:bg-[#1C202B] border border-[#F97316]/30 transition-colors"
          >
            <History className="w-3.5 h-3.5 text-[#FB923C] shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-white truncate">{lastRoom.name}</span>
                <span className="font-mono text-[10px] text-[#FB923C] shrink-0">
                  {lastRoom.code}
                </span>
              </div>
              <p className="text-[11px] text-[#9CA3AF] truncate">
                {p2pHostMode && lastRoom.p2pRole === 'host'
                  ? 'Reopen last room as Host'
                  : 'Rejoin last room'}
              </p>
            </div>
          </button>
        </div>
      )}

      {/* Channels / Active Rooms List */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
        <div className="px-2 pb-1.5 flex items-center justify-between text-[11px] font-medium text-[#6B7280]">
          <span>Active Rooms</span>
          <span className="font-mono tabular-nums">{publicRooms.length}</span>
        </div>

        {publicRooms.length === 0 ? (
          <p className="px-2 py-3 text-xs text-[#6B7280]">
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
                    ? 'bg-[#1A1D24] text-white'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                {room.hasLiveStream ? (
                  <Radio className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                ) : (
                  <Disc3
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-[#FB923C]' : 'text-[#6B7280]'
                    }`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[13px] font-medium truncate">{room.name}</span>
                    <span className="inline-flex items-center gap-0.5 font-mono text-[11px] tabular-nums text-[#6B7280] shrink-0">
                      <Headphones className="w-2.5 h-2.5" />
                      {room.listenerCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#6B7280] truncate">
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

      {/* Bottom Desktop Account & Platform Dock (Discord / Spotify Style) */}
      <div className="p-3 border-t border-white/[0.08] bg-[#0B0C10] space-y-2">
        <button
          type="button"
          onClick={onOpenSpotifyModal}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs bg-[#14161C] hover:bg-[#1C1F27] border border-white/[0.07] rounded-md transition-colors"
        >
          <span className="text-[#D1D5DB] truncate">
            {spotifyAuth.connected
              ? `Spotify · ${spotifyAuth.displayName || 'Connected'}`
              : 'Spotify PKCE'}
          </span>
          <span className="text-[11px] text-[#FB923C] whitespace-nowrap shrink-0">
            {spotifyAuth.connected ? 'Manage' : 'Connect'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenServerModal}
          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs bg-[#14161C] hover:bg-[#1C1F27] border rounded-md transition-colors ${
            needsServerSetup ? 'border-[#F97316]/50' : 'border-white/[0.07]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 text-[#D1D5DB] truncate">
            <Server
              className={`w-3 h-3 shrink-0 ${
                needsServerSetup ? 'text-[#FB923C]' : 'text-[#9CA3AF]'
              }`}
            />
            <span className="truncate">Hosting</span>
          </span>
          <span
            className={`font-mono text-[11px] truncate max-w-[100px] ${
              needsServerSetup
                ? 'text-[#FB923C] font-semibold'
                : p2pHostMode
                  ? 'text-[#34D399]'
                  : 'text-[#6B7280]'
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
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs bg-[#10B981]/20 hover:bg-[#10B981]/30 border border-[#34D399]/60 rounded-md transition-colors shadow-[0_0_12px_rgba(16,185,129,0.2)]"
          >
            <span className="inline-flex items-center gap-1.5 text-[#ECFDF5] font-semibold truncate">
              <RefreshCw className="w-3 h-3 text-[#34D399] shrink-0" />
              <span className="truncate">Update Available</span>
            </span>
            <span className="font-mono text-[11px] tabular-nums font-semibold text-[#34D399] whitespace-nowrap shrink-0">
              Install
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettingsModal}
          aria-label="Open Settings"
          title="Settings (Display Name & Version)"
          className="w-full flex items-center justify-between gap-2 p-1.5 -mx-1.5 rounded-lg hover:bg-white/[0.05] transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full overflow-hidden bg-[#F97316] text-[#0B0C0F] flex items-center justify-center text-xs font-bold shrink-0">
              {userAvatar ? (
                <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
              ) : (
                getInitials(userName)
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{userName}</p>
              <p className="text-[11px] text-[#6B7280] truncate">Settings &amp; Version</p>
            </div>
          </div>
          <span className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] shrink-0">
            <Settings2 className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>
    </aside>
  );
}
