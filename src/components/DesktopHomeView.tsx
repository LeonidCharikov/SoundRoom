import { useState } from 'react';
import { AppWindow, ArrowRight, BookOpen, Headphones, History, Plus, Radio, X } from 'lucide-react';
import {
  DEFAULT_TRACK_ART,
  LOBBY_HERO_IMAGE,
  getPlatformLabel,
  type LastRoomRecord,
} from '../lib/platformMeta';
import type { PublicRoomSummary, SpotifyAuthStatus } from '../types';
import type { GuideTopicId } from './PlatformGuide';

interface DesktopHomeViewProps {
  publicRooms: PublicRoomSummary[];
  loadingRooms: boolean;
  p2pHostMode: boolean;
  lastRoom: LastRoomRecord | null;
  spotifyAuth: SpotifyAuthStatus;
  onEnterRoom: (roomCode: string) => void;
  onRejoinLastRoom: () => void;
  onClearLastRoom: () => void;
  onOpenCreateModal: () => void;
  onOpenMiniPlayers: () => void;
  onOpenSpotifyModal: () => void;
  onOpenGuide: (topic?: GuideTopicId) => void;
}

export function DesktopHomeView({
  publicRooms,
  loadingRooms,
  p2pHostMode,
  lastRoom,
  spotifyAuth,
  onEnterRoom,
  onRejoinLastRoom,
  onClearLastRoom,
  onOpenCreateModal,
  onOpenMiniPlayers,
  onOpenSpotifyModal,
  onOpenGuide,
}: DesktopHomeViewProps) {
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4 || cleaned.length > 10) {
      setJoinError('Enter a 4–10 character room code.');
      return;
    }
    setJoinError(null);
    onEnterRoom(cleaned);
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#0F1116]">
      <div className="max-w-5xl mx-auto p-6 space-y-6">
        {/* Compact Studio Banner Header (App-native, not a marketing hero) */}
        <section className="relative rounded-xl overflow-hidden border border-white/[0.08] bg-[#14171F] min-h-[188px] flex items-end">
          <img
            src={LOBBY_HERO_IMAGE}
            alt="Hi-fi listening studio console"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-45"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0B0C10]/95 via-[#0B0C10]/75 to-transparent" />
          <div className="relative z-10 w-full p-6 flex flex-col md:flex-row md:items-end justify-between gap-5">
            <div className="space-y-1.5 max-w-lg">
              <p className="text-xs font-medium text-[#FB923C]">Soundroom Studio</p>
              <h1 className="font-display text-2xl font-bold text-white tracking-tight">
                Select a listening room or start a broadcast
              </h1>
              <p className="text-xs text-[#D1D5DB] leading-relaxed">
                Stream desktop audio over WebRTC, tune global live radio stations, or sync YouTube,
                Spotify PKCE, SoundCloud, and Mini Web Players in real time.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onOpenCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Room</span>
              </button>
              <button
                type="button"
                onClick={onOpenMiniPlayers}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap"
              >
                <AppWindow className="w-3.5 h-3.5 text-[#FB923C]" />
                <span>Mini Web Players</span>
              </button>
              <button
                type="button"
                onClick={onOpenSpotifyModal}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap"
              >
                {spotifyAuth.connected ? 'Spotify Connected' : 'Connect Spotify PKCE'}
              </button>
              <button
                type="button"
                onClick={() => onOpenGuide('cross-platform')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#FB923C]" />
                <span>Platform Guide</span>
              </button>
            </div>
          </div>
        </section>

        {/* Resume / Rejoin Last Room Strip */}
        {lastRoom && (
          <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#161922] border border-[#F97316]/35">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#F97316]/15 border border-[#F97316]/30 flex items-center justify-center shrink-0">
                <History className="w-4 h-4 text-[#FB923C]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white truncate">{lastRoom.name}</h2>
                  <span className="font-mono text-xs text-[#FB923C] tabular-nums shrink-0">
                    {lastRoom.code}
                  </span>
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  {p2pHostMode && lastRoom.p2pRole === 'host'
                    ? 'Your last hosted room — reopen with the same code and saved queue.'
                    : 'Your last listening room — reconnect in one click.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onRejoinLastRoom}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap"
              >
                <span>
                  {p2pHostMode && lastRoom.p2pRole === 'host' ? 'Reopen Room' : 'Rejoin Room'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClearLastRoom}
                aria-label="Dismiss last room"
                title="Dismiss"
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#6B7280] hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        )}

        {/* Quick Join Strip */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#14171F] border border-white/[0.08]">
          <div>
            <h2 className="text-sm font-semibold text-white">Join by room code</h2>
            <p className="text-xs text-[#9CA3AF]">
              Jump directly into a friend’s private or public room session.
            </p>
          </div>
          <form onSubmit={handleJoin} className="flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={joinCode}
              maxLength={10}
              onChange={(e) => {
                setJoinCode(e.target.value.toUpperCase());
                if (joinError) setJoinError(null);
              }}
              placeholder="LOUNGE"
              className="w-36 px-3 py-2 font-mono text-xs uppercase tracking-widest text-white placeholder-[#6B7280] bg-[#0B0C10] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] border border-white/[0.08] rounded-lg transition-colors whitespace-nowrap"
            >
              <span>Join</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>
        </section>
        {joinError && (
          <p role="alert" className="text-xs text-[#F87171] -mt-3">
            {joinError}
          </p>
        )}

        {/* Live Rooms Table / Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Active Rooms</h2>
            <span className="font-mono text-xs tabular-nums text-[#6B7280]">
              {publicRooms.length} {publicRooms.length === 1 ? 'online' : 'online'}
            </span>
          </div>

          {loadingRooms ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl bg-[#14171F] border border-white/[0.06] animate-pulse"
                />
              ))}
            </div>
          ) : publicRooms.length === 0 ? (
            <div className="p-8 rounded-xl bg-[#14171F] border border-white/[0.08] text-center space-y-2">
              <p className="text-sm font-medium text-white">
                {p2pHostMode ? 'Peer-Hosted Desktop Mode Ready' : 'No open rooms right now'}
              </p>
              <p className="text-xs text-[#9CA3AF]">
                {p2pHostMode
                  ? 'Host a room directly from your computer and share the 8-character code, or enter a friend’s code above to join peer-to-peer.'
                  : 'Start a new listening room to stream desktop audio or sync a shared queue.'}
              </p>
              <button
                type="button"
                onClick={onOpenCreateModal}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{p2pHostMode ? 'Host a Room' : 'Create First Room'}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {publicRooms.map((room) => (
                <button
                  key={room.code}
                  type="button"
                  onClick={() => onEnterRoom(room.code)}
                  className="group text-left flex items-center gap-3.5 p-3.5 rounded-xl bg-[#14171F] hover:bg-[#1B1F2A] border border-white/[0.08] transition-colors"
                >
                  <img
                    src={room.artworkUrl || DEFAULT_TRACK_ART}
                    alt={room.currentTrackTitle || room.name}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-lg object-cover bg-[#1A1D24] shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white group-hover:text-[#FB923C] transition-colors truncate">
                        {room.name}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#6B7280] shrink-0">
                        {room.code}
                      </span>
                    </div>
                    <p className="text-xs text-[#D1D5DB] truncate">
                      {room.hasLiveStream
                        ? `Live WebRTC · ${room.liveStreamerName}`
                        : room.currentTrackTitle
                          ? `${room.currentTrackTitle} · ${room.currentTrackArtist}`
                          : 'Empty queue — ready to play'}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-[#9CA3AF]">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Headphones className="w-3 h-3" />
                        {room.listenerCount}
                      </span>
                      {room.hasLiveStream ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#FB923C]">
                            <Radio className="w-3 h-3" />
                            <span>Live Audio</span>
                          </span>
                        </>
                      ) : (
                        room.currentTrackPlatform && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{getPlatformLabel(room.currentTrackPlatform)}</span>
                          </>
                        )
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Compact Source Reference Row (Interactive Guide Shortcuts) */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenGuide('webrtc')}
            className="group text-left p-4 rounded-xl bg-[#14171F] hover:bg-[#1A1E28] border border-white/[0.07] transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white group-hover:text-[#FB923C] transition-colors">
                WebRTC Desktop Stream
              </p>
              <ArrowRight className="w-3.5 h-3.5 text-[#6B7280] group-hover:text-[#FB923C] transition-colors shrink-0" />
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Broadcast system, tab, or virtual cable stereo audio directly to peers with zero
              listener accounts.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onOpenGuide('spotify')}
            className="group text-left p-4 rounded-xl bg-[#14171F] hover:bg-[#1A1E28] border border-white/[0.07] transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white group-hover:text-[#FB923C] transition-colors">
                Secret-Free Spotify PKCE
              </p>
              <ArrowRight className="w-3.5 h-3.5 text-[#6B7280] group-hover:text-[#FB923C] transition-colors shrink-0" />
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Sign in with only a public Client ID—no client secret needed for open-source desktop
              builds.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onOpenGuide('cross-platform')}
            className="group text-left p-4 rounded-xl bg-[#14171F] hover:bg-[#1A1E28] border border-white/[0.07] transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white group-hover:text-[#FB923C] transition-colors">
                Mixed-Platform Rooms
              </p>
              <ArrowRight className="w-3.5 h-3.5 text-[#6B7280] group-hover:text-[#FB923C] transition-colors shrink-0" />
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Learn how friends on Spotify, Apple Music, YouTube, SoundCloud, and local files listen
              in the same room.
            </p>
          </button>
        </section>
      </div>
    </div>
  );
}
