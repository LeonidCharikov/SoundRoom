import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Menu,
  Mic,
  Minus,
  MonitorUp,
  Radio,
  Square,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AddMediaBar } from './components/AddMediaBar';
import { CreateRoomModal } from './components/CreateRoomModal';
import { DesktopHomeView } from './components/DesktopHomeView';
import { OfflineIndicator } from './components/DesktopInstallButton';
import { DesktopPlayerDock } from './components/DesktopPlayerDock';
import { DesktopSidebar } from './components/DesktopSidebar';
import { HybridStagePlayer } from './components/HybridStagePlayer';
import { PlatformGuide, type GuideTopicId } from './components/PlatformGuide';
import { RoomSidebar } from './components/RoomSidebar';
import { ServerSettingsModal } from './components/ServerSettingsModal';
import { SettingsModal } from './components/SettingsModal';
import { SpotifyConnectModal } from './components/SpotifyConnectModal';
import { UpdatesModal } from './components/UpdatesModal';
import { WebRtcLiveStage } from './components/WebRtcLiveStage';
import { useRoomSocket } from './hooks/useRoomSocket';
import { useSpotifyAuth } from './hooks/useSpotifyAuth';
import { useWebRTCStream } from './hooks/useWebRTCStream';
import {
  getLastRoom,
  getLocalUserAvatar,
  getOrCreateLocalUser,
  saveLastRoom,
  saveLocalUserAvatar,
  saveLocalUserName,
  type LastRoomRecord,
} from './lib/platformMeta';
import {
  apiUrl,
  getInviteBaseUrl,
  getServerBaseUrl,
  isP2pHostMode,
  needsDesktopServerSetup,
} from './lib/serverConfig';
import { updaterService, type UpdaterState } from './services/updaterService';
import {
  closeWindow,
  isWindowMaximized,
  minimizeWindow,
  toggleMaximizeWindow,
} from './services/windowControlService';
import type { PublicRoomSummary } from './types';

function readRoomCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('room');
    if (!raw) return null;
    const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return cleaned.length >= 4 && cleaned.length <= 10 ? cleaned : null;
  } catch {
    return null;
  }
}

export default function App() {
  const initialUser = useMemo(() => getOrCreateLocalUser(), []);
  const [userId] = useState(initialUser.userId);
  const [userName, setUserName] = useState(initialUser.userName);
  const [userAvatar, setUserAvatar] = useState<string | null>(() => getLocalUserAvatar());

  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(() => readRoomCodeFromUrl());
  const [lastRoom, setLastRoom] = useState<LastRoomRecord | null>(() => getLastRoom());
  const [pendingRoomMeta, setPendingRoomMeta] = useState<
    { name?: string; isPublic?: boolean; p2pRole?: 'host' | 'join' } | undefined
  >(undefined);

  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);

  const [spotifyModalOpen, setSpotifyModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [updatesModalOpen, setUpdatesModalOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [serverBaseUrl, setServerBaseUrl] = useState(() => getServerBaseUrl());
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTopic, setGuideTopic] = useState<GuideTopicId>('cross-platform');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [stageView, setStageView] = useState<'auto' | 'live' | 'queue'>('auto');
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [updaterState, setUpdaterState] = useState<UpdaterState>(() => updaterService.getState());

  // Unified master dock state
  const [volume, setVolume] = useState(82);
  const [muted, setMuted] = useState(false);
  const [displayPos, setDisplayPos] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [resyncNonce, setResyncNonce] = useState(0);

  const addMediaInputRef = useRef<HTMLInputElement | null>(null);
  const spotifyAuth = useSpotifyAuth();

  // Initialize Tauri desktop auto-updater & sync window maximize state
  useEffect(() => {
    const unsubscribe = updaterService.subscribe(setUpdaterState);
    void updaterService.init(true);
    void isWindowMaximized().then(setWindowMaximized);
    const onFullscreenChange = () => {
      void isWindowMaximized().then(setWindowMaximized);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      unsubscribe();
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, []);

  const p2pHostMode = isP2pHostMode();

  // Keep left-rail active rooms list live (skipped in Peer-Hosted mode where rooms are direct P2P)
  useEffect(() => {
    if (p2pHostMode || needsDesktopServerSetup()) {
      setPublicRooms([]);
      setLoadingRooms(false);
      return;
    }

    let active = true;
    const fetchRooms = async () => {
      try {
        const resp = await fetch(apiUrl('/api/rooms'));
        if (resp.ok && active) {
          const data = (await resp.json()) as { rooms?: PublicRoomSummary[] };
          setPublicRooms(data.rooms ?? []);
        }
      } catch {
        // Ignore transient poll errors
      } finally {
        if (active) setLoadingRooms(false);
      }
    };

    fetchRooms();
    const timer = window.setInterval(fetchRooms, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeRoomCode, serverBaseUrl]);

  const {
    roomState,
    connectionState,
    clockOffsetMs,
    reactions,
    socketError,
    sendRawSignal,
    subscribeWebRtcSignal,
    addTrack,
    removeTrack,
    selectTrack,
    nextTrack,
    prevTrack,
    updatePlayback,
    updateSettings,
    sendChat,
    sendReaction,
  } = useRoomSocket({
    roomCode: activeRoomCode,
    roomName: pendingRoomMeta?.name,
    isPublic: pendingRoomMeta?.isPublic,
    p2pRole: pendingRoomMeta?.p2pRole ?? 'join',
    userId,
    userName,
    userAvatar,
    spotifyConnected: spotifyAuth.status.connected,
    serverBaseUrl,
  });

  const webrtc = useWebRTCStream({
    userId,
    liveStream: roomState?.liveStream ?? null,
    connected: connectionState === 'connected',
    sendSignal: sendRawSignal,
    subscribeSignal: subscribeWebRtcSignal,
  });

  useEffect(() => {
    const url = new URL(window.location.href);
    if (activeRoomCode) {
      url.searchParams.set('room', activeRoomCode);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url.toString());
  }, [activeRoomCode]);

  useEffect(() => {
    if (roomState?.liveStream) {
      setStageView('live');
    } else {
      setStageView('auto');
    }
  }, [roomState?.liveStream?.startedAtMs, Boolean(roomState?.liveStream)]);

  useEffect(() => {
    if (!roomState || !activeRoomCode) return;
    const role: 'host' | 'join' =
      roomState.hostUserId === userId || pendingRoomMeta?.p2pRole === 'host' ? 'host' : 'join';
    const nextRecord: LastRoomRecord = {
      code: activeRoomCode,
      name: roomState.settings.name || `Room ${activeRoomCode}`,
      isPublic: roomState.settings.isPublic,
      p2pRole: role,
      updatedAtMs: Date.now(),
    };
    setLastRoom((prev) => {
      if (
        prev &&
        prev.code === nextRecord.code &&
        prev.name === nextRecord.name &&
        prev.p2pRole === nextRecord.p2pRole &&
        prev.isPublic === nextRecord.isPublic
      ) {
        return prev;
      }
      saveLastRoom(nextRecord);
      return nextRecord;
    });
  }, [activeRoomCode, pendingRoomMeta?.p2pRole, roomState, userId]);

  const handleChangeUserName = useCallback((nextName: string) => {
    const trimmed = nextName.slice(0, 32);
    setUserName(trimmed);
    if (trimmed.trim()) saveLocalUserName(trimmed);
  }, []);

  const handleChangeUserAvatar = useCallback((nextAvatar: string | null) => {
    setUserAvatar(nextAvatar);
    saveLocalUserAvatar(nextAvatar);
  }, []);

  const handleEnterRoom = useCallback(
    (code: string, meta?: { name?: string; isPublic?: boolean; p2pRole?: 'host' | 'join' }) => {
      const normalized = code.trim().toUpperCase();
      if (activeRoomCode && activeRoomCode !== normalized) {
        webrtc.stopBroadcast();
      }

      // If user re-enters their own last hosted room code manually, restore host role automatically
      const matchingLastHost =
        !meta?.p2pRole && lastRoom && lastRoom.code === normalized && lastRoom.p2pRole === 'host';
      const resolvedMeta = matchingLastHost
        ? {
            name: meta?.name ?? lastRoom.name,
            isPublic: meta?.isPublic ?? lastRoom.isPublic,
            p2pRole: 'host' as const,
          }
        : meta;

      const record: LastRoomRecord = {
        code: normalized,
        name: (resolvedMeta?.name || (lastRoom?.code === normalized ? lastRoom.name : '') || `Room ${normalized}`).trim(),
        isPublic: resolvedMeta?.isPublic ?? false,
        p2pRole: resolvedMeta?.p2pRole ?? 'join',
        updatedAtMs: Date.now(),
      };
      setLastRoom(record);
      saveLastRoom(record);

      setPendingRoomMeta(resolvedMeta);
      setActiveRoomCode(normalized);
      setGuideOpen(false);
      setMobileNavOpen(false);
    },
    [activeRoomCode, lastRoom, webrtc],
  );

  const handleRejoinLastRoom = useCallback(() => {
    if (!lastRoom) return;
    handleEnterRoom(lastRoom.code, {
      name: lastRoom.name,
      isPublic: lastRoom.isPublic,
      p2pRole: lastRoom.p2pRole,
    });
  }, [handleEnterRoom, lastRoom]);

  const handleClearLastRoom = useCallback(() => {
    setLastRoom(null);
    saveLastRoom(null);
  }, []);

  const handleSelectHome = useCallback(() => {
    webrtc.stopBroadcast();
    setActiveRoomCode(null);
    setPendingRoomMeta(undefined);
    setGuideOpen(false);
    setMobileNavOpen(false);
  }, [webrtc]);

  const handleOpenGuide = useCallback((topic: GuideTopicId = 'cross-platform') => {
    setGuideTopic(topic);
    setGuideOpen(true);
    setMobileNavOpen(false);
  }, []);

  const handleCopyInvite = useCallback(async () => {
    if (!activeRoomCode) return;
    const textToCopy = isP2pHostMode()
      ? activeRoomCode
      : `${getInviteBaseUrl()}/?room=${encodeURIComponent(activeRoomCode)}`;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  }, [activeRoomCode]);

  const handleProgress = useCallback((pos: number, dur: number) => {
    setDisplayPos(pos);
    setDurationSec(dur);
  }, []);

  const currentTrack = useMemo(() => {
    if (!roomState || !roomState.playback.currentTrackId) return null;
    return roomState.queue.find((t) => t.id === roomState.playback.currentTrackId) ?? null;
  }, [roomState]);

  const isHost = Boolean(roomState && roomState.hostUserId === userId);
  const canControl = Boolean(roomState && (!roomState.settings.hostOnlyControls || isHost));

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack || !canControl || !roomState) return;
    updatePlayback(!roomState.playback.isPlaying, displayPos, currentTrack.id);
  }, [canControl, currentTrack, displayPos, roomState, updatePlayback]);

  const handleSeek = useCallback(
    (nextSec: number) => {
      if (!currentTrack || !canControl || !roomState) return;
      setDisplayPos(nextSec);
      updatePlayback(roomState.playback.isPlaying, nextSec, currentTrack.id);
    },
    [canControl, currentTrack, roomState, updatePlayback],
  );

  // Desktop keyboard media shortcuts
  useEffect(() => {
    if (!activeRoomCode || !roomState || !canControl) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.code === 'Space' && currentTrack && !roomState.liveStream) {
        event.preventDefault();
        const serverNow = Date.now() + clockOffsetMs;
        const pos = roomState.playback.isPlaying
          ? roomState.playback.positionSec +
            Math.max(0, (serverNow - roomState.playback.updatedAtMs) / 1000)
          : roomState.playback.positionSec;
        updatePlayback(!roomState.playback.isPlaying, pos, currentTrack.id);
      } else if (event.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        nextTrack();
      } else if (event.shiftKey && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        prevTrack();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeRoomCode,
    roomState,
    canControl,
    currentTrack,
    clockOffsetMs,
    updatePlayback,
    nextTrack,
    prevTrack,
  ]);

  useEffect(() => {
    if (!guideOpen || !activeRoomCode) return;
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [guideOpen, activeRoomCode]);

  const hasLiveStream = Boolean(roomState?.liveStream);
  const showingLiveStage = hasLiveStream && stageView !== 'queue';

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#090A0D] text-[#F3F4F6]">
      {/* Native-Style Frameless Desktop Titlebar (44px) with Window Controls */}
      <header
        data-tauri-drag-region
        className="h-11 shrink-0 bg-[#0B0C10] border-b border-white/[0.08] pl-3.5 pr-0 flex items-center justify-between gap-4 select-none z-30"
      >
        {/* Zone 1: App Title + Active Room Breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label="Toggle rooms sidebar"
            className="md:hidden w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleSelectHome}
            className="inline-flex items-center gap-2 font-display text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="" className="w-4 h-4 rounded-sm" />
            <span>Soundroom</span>
          </button>

          {activeRoomCode && (
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#9CA3AF] min-w-0">
              <span className="text-[#4B5563]" aria-hidden="true">
                /
              </span>
              <span className="text-[#E5E7EB] font-medium truncate max-w-[220px]">
                {roomState?.settings.name || `Room ${activeRoomCode}`}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#6B7280] shrink-0">
                {activeRoomCode}
              </span>
            </div>
          )}
        </div>

        {/* Zone 2: Live Connection Status (Draggable Spacer) */}
        <div
          data-tauri-drag-region
          className="hidden md:flex flex-1 items-center justify-center gap-5 text-xs text-[#9CA3AF] h-full"
        >
          {activeRoomCode && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {connectionState === 'connected' ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#34D399]" />
                  <span className="text-[#D1D5DB]">Connected</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-[#FBBF24]" />
                  <span className="text-[#FBBF24]">
                    {connectionState === 'connecting' ? 'Connecting...' : 'Reconnecting...'}
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        {/* Zone 3: Contextual Action + 3 Native Desktop Window Controls */}
        <div className="flex items-center h-full shrink-0">
          <div className="pr-3 flex items-center">
            {activeRoomCode ? (
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {copiedInvite ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{p2pHostMode ? 'Code Copied' : 'Invite Copied'}</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{p2pHostMode ? 'Copy Code' : 'Copy Invite'}</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                New Room
              </button>
            )}
          </div>

          {/* Native Desktop Window Controls: Minimize, Maximize/Restore, Close */}
          <div className="flex items-center h-full border-l border-white/[0.07]">
            <button
              type="button"
              onClick={() => void minimizeWindow()}
              aria-label="Minimize window"
              title="Minimize"
              className="w-11 h-full inline-flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMaximizeWindow().then(setWindowMaximized)}
              aria-label={windowMaximized ? 'Restore window' : 'Maximize window'}
              title={windowMaximized ? 'Restore' : 'Maximize'}
              className="w-11 h-full inline-flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              {windowMaximized ? (
                <Copy className="w-3 h-3" />
              ) : (
                <Square className="w-3 h-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void closeWindow()}
              aria-label="Close window"
              title="Close"
              className="w-11 h-full inline-flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-[#E81123] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Locked Desktop Workspace */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Persistent Left Desktop Navigation Rail */}
        <div className="hidden md:block h-full shrink-0">
          <DesktopSidebar
            activeRoomCode={activeRoomCode}
            lastRoom={lastRoom}
            guideActive={guideOpen}
            publicRooms={publicRooms}
            userName={userName}
            userAvatar={userAvatar}
            spotifyAuth={spotifyAuth.status}
            updateAvailable={
              updaterState.status === 'available' || updaterState.status === 'downloading'
            }
            serverBaseUrl={serverBaseUrl}
            p2pHostMode={p2pHostMode}
            needsServerSetup={needsDesktopServerSetup()}
            onSelectHome={handleSelectHome}
            onSelectGuide={() => handleOpenGuide('cross-platform')}
            onEnterRoom={handleEnterRoom}
            onRejoinLastRoom={handleRejoinLastRoom}
            onOpenCreateModal={() => setCreateModalOpen(true)}
            onOpenSpotifyModal={() => setSpotifyModalOpen(true)}
            onOpenUpdatesModal={() => setUpdatesModalOpen(true)}
            onOpenServerModal={() => setServerModalOpen(true)}
            onOpenSettingsModal={() => setSettingsModalOpen(true)}
          />
        </div>

        {/* Mobile Overlay Drawer for Narrow Windows */}
        {mobileNavOpen && (
          <div className="fixed inset-0 top-11 z-40 flex md:hidden">
            <div className="h-full shadow-2xl">
              <DesktopSidebar
                activeRoomCode={activeRoomCode}
                lastRoom={lastRoom}
                guideActive={guideOpen}
                publicRooms={publicRooms}
                userName={userName}
                userAvatar={userAvatar}
                spotifyAuth={spotifyAuth.status}
                updateAvailable={
                  updaterState.status === 'available' || updaterState.status === 'downloading'
                }
                serverBaseUrl={serverBaseUrl}
                p2pHostMode={p2pHostMode}
                needsServerSetup={needsDesktopServerSetup()}
                onSelectHome={handleSelectHome}
                onSelectGuide={() => handleOpenGuide('cross-platform')}
                onEnterRoom={handleEnterRoom}
                onRejoinLastRoom={handleRejoinLastRoom}
                onOpenCreateModal={() => {
                  setMobileNavOpen(false);
                  setCreateModalOpen(true);
                }}
                onOpenSpotifyModal={() => {
                  setMobileNavOpen(false);
                  setSpotifyModalOpen(true);
                }}
                onOpenUpdatesModal={() => {
                  setMobileNavOpen(false);
                  setUpdatesModalOpen(true);
                }}
                onOpenServerModal={() => {
                  setMobileNavOpen(false);
                  setServerModalOpen(true);
                }}
                onOpenSettingsModal={() => {
                  setMobileNavOpen(false);
                  setSettingsModalOpen(true);
                }}
              />
            </div>
            <button
              type="button"
              aria-label="Close sidebar"
              onClick={() => setMobileNavOpen(false)}
              className="flex-1 bg-black/60"
            />
          </div>
        )}

        {/* Center Pane + Right Inspector */}
        {!activeRoomCode ? (
          guideOpen ? (
            <PlatformGuide
              key={guideTopic}
              mode="page"
              initialTopic={guideTopic}
              inRoom={false}
              spotifyAuth={spotifyAuth.status}
              onOpenSpotifyModal={() => setSpotifyModalOpen(true)}
              onOpenCreateModal={() => setCreateModalOpen(true)}
            />
          ) : (
            <DesktopHomeView
              publicRooms={publicRooms}
              loadingRooms={loadingRooms}
              p2pHostMode={p2pHostMode}
              lastRoom={lastRoom}
              spotifyAuth={spotifyAuth.status}
              onEnterRoom={handleEnterRoom}
              onRejoinLastRoom={handleRejoinLastRoom}
              onClearLastRoom={handleClearLastRoom}
              onOpenCreateModal={() => setCreateModalOpen(true)}
              onOpenSpotifyModal={() => setSpotifyModalOpen(true)}
              onOpenGuide={handleOpenGuide}
            />
          )
        ) : (
          <div className="flex-1 min-w-0 h-full flex flex-col lg:flex-row overflow-hidden bg-[#0F1116]">
            {/* Center Stage & Media Deck (Independently Scrollable) */}
            <main className="flex-1 min-w-0 h-full overflow-y-auto p-4 space-y-4">
              {/* Studio Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pb-1">
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="font-display text-base font-semibold text-white truncate">
                    {roomState?.settings.name || `Room ${activeRoomCode}`}
                  </h1>
                  <span className="font-mono text-xs tabular-nums text-[#6B7280] shrink-0">
                    {activeRoomCode}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {hasLiveStream && (
                    <div className="flex items-center gap-0.5 p-0.5 bg-[#0B0C10] rounded-md border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => setStageView('live')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                          showingLiveStage
                            ? 'bg-[#1F232C] text-white'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        <Radio className="w-3 h-3 text-[#F97316]" />
                        <span>Live Stream</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStageView('queue')}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                          !showingLiveStage
                            ? 'bg-[#1F232C] text-white'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        Queue Deck
                      </button>
                    </div>
                  )}

                  {webrtc.isBroadcasting ? (
                    <button
                      type="button"
                      onClick={webrtc.stopBroadcast}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-md transition-colors whitespace-nowrap"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop WebRTC</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!canControl}
                        onClick={() => webrtc.startBroadcast('display_audio')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.09] rounded-md transition-colors whitespace-nowrap disabled:opacity-40"
                      >
                        <MonitorUp className="w-3.5 h-3.5 text-[#FB923C]" />
                        <span>Stream Desktop Audio</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canControl}
                        onClick={() => webrtc.startBroadcast('audio_input')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.09] rounded-md transition-colors whitespace-nowrap disabled:opacity-40"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>Audio Input</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {socketError && (
                <div
                  role="alert"
                  className="px-3.5 py-2 text-xs text-[#FCA5A5] bg-[#1F1215] border border-[#EF4444]/30 rounded-lg"
                >
                  {socketError}
                </div>
              )}

              {showingLiveStage && roomState?.liveStream ? (
                <WebRtcLiveStage
                  liveStream={roomState.liveStream}
                  isBroadcasting={webrtc.isBroadcasting}
                  localStream={webrtc.localStream}
                  remoteStream={webrtc.remoteStream}
                  connectedListenerCount={webrtc.connectedListenerCount}
                  peerStatus={webrtc.peerStatus}
                  volume={volume}
                  muted={muted}
                  reactions={reactions}
                  onStopBroadcast={webrtc.stopBroadcast}
                  onReconnect={webrtc.reconnectStream}
                />
              ) : (
                <HybridStagePlayer
                  track={currentTrack}
                  playback={
                    roomState?.playback ?? {
                      currentTrackId: null,
                      isPlaying: false,
                      positionSec: 0,
                      updatedAtMs: Date.now(),
                    }
                  }
                  clockOffsetMs={clockOffsetMs}
                  canControl={canControl}
                  volume={volume}
                  muted={muted}
                  resyncNonce={resyncNonce}
                  spotifyAuth={spotifyAuth.status}
                  getSpotifyToken={spotifyAuth.getAccessToken}
                  reactions={reactions}
                  onProgress={handleProgress}
                  onPlaybackChange={updatePlayback}
                  onNext={nextTrack}
                  onOpenConnectSpotify={() => setSpotifyModalOpen(true)}
                  onFocusAddTrack={() => {
                    addMediaInputRef.current?.focus();
                    addMediaInputRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    });
                  }}
                />
              )}

              <AddMediaBar
                roomCode={activeRoomCode}
                canControl={canControl}
                spotifyAuth={spotifyAuth.status}
                getSpotifyToken={spotifyAuth.getAccessToken}
                liveStream={roomState?.liveStream ?? null}
                isBroadcasting={webrtc.isBroadcasting}
                streamError={webrtc.streamError}
                inputRef={addMediaInputRef}
                onAddTrack={addTrack}
                onStartBroadcast={webrtc.startBroadcast}
                onStopBroadcast={webrtc.stopBroadcast}
                onOpenConnectSpotify={() => setSpotifyModalOpen(true)}
                onOpenGuide={handleOpenGuide}
              />
            </main>

            {/* Right Docked Inspector Pane (Queue / Chat / People) */}
            <RoomSidebar
              queue={roomState?.queue ?? []}
              currentTrackId={roomState?.playback.currentTrackId ?? null}
              messages={roomState?.messages ?? []}
              users={roomState?.users ?? []}
              settings={
                roomState?.settings ?? {
                  name: `Room ${activeRoomCode}`,
                  isPublic: true,
                  hostOnlyControls: false,
                }
              }
              currentUserId={userId}
              isHost={isHost}
              canControl={canControl}
              onSelectTrack={selectTrack}
              onRemoveTrack={removeTrack}
              onSendChat={sendChat}
              onSendReaction={sendReaction}
              onUpdateSettings={updateSettings}
            />
          </div>
        )}
      </div>

      {/* Persistent Full-Width Desktop Transport Dock */}
      {activeRoomCode && (
        <DesktopPlayerDock
          track={currentTrack}
          liveStream={roomState?.liveStream ?? null}
          isBroadcasting={webrtc.isBroadcasting}
          isPlaying={Boolean(roomState?.playback.isPlaying)}
          displayPos={displayPos}
          durationSec={durationSec}
          canControl={canControl}
          volume={volume}
          muted={muted}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onPrev={prevTrack}
          onNext={() => nextTrack()}
          onResync={() => setResyncNonce((n) => n + 1)}
          onVolumeChange={(v) => {
            setVolume(v);
            if (v > 0 && muted) setMuted(false);
          }}
          onToggleMute={() => setMuted((m) => !m)}
          onStopBroadcast={webrtc.stopBroadcast}
        />
      )}

      <CreateRoomModal
        open={createModalOpen}
        defaultOwnerName={userName}
        onClose={() => setCreateModalOpen(false)}
        onCreated={(code, meta) => handleEnterRoom(code, meta)}
        onOpenServerModal={() => setServerModalOpen(true)}
      />

      <SpotifyConnectModal
        open={spotifyModalOpen}
        status={spotifyAuth.status}
        connecting={spotifyAuth.connecting}
        error={spotifyAuth.error}
        onClose={() => setSpotifyModalOpen(false)}
        onConnect={spotifyAuth.connect}
        onDisconnect={spotifyAuth.disconnect}
        onSaveClientId={spotifyAuth.saveClientId}
      />

      {activeRoomCode && guideOpen && (
        <PlatformGuide
          key={guideTopic}
          mode="modal"
          initialTopic={guideTopic}
          inRoom={true}
          spotifyAuth={spotifyAuth.status}
          onClose={() => setGuideOpen(false)}
          onOpenSpotifyModal={() => setSpotifyModalOpen(true)}
          onOpenCreateModal={() => setCreateModalOpen(true)}
        />
      )}

      <UpdatesModal
        open={updatesModalOpen}
        state={updaterState}
        onClose={() => setUpdatesModalOpen(false)}
      />

      <ServerSettingsModal
        open={serverModalOpen}
        onClose={() => setServerModalOpen(false)}
        onSaved={(nextUrl) => setServerBaseUrl(nextUrl)}
      />

      <SettingsModal
        open={settingsModalOpen}
        userName={userName}
        userAvatar={userAvatar}
        updaterState={updaterState}
        p2pHostMode={p2pHostMode}
        serverBaseUrl={serverBaseUrl}
        onClose={() => setSettingsModalOpen(false)}
        onChangeUserName={handleChangeUserName}
        onChangeUserAvatar={handleChangeUserAvatar}
        onOpenUpdatesModal={() => setUpdatesModalOpen(true)}
      />

      <OfflineIndicator />
    </div>
  );
}
