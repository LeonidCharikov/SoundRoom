import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Menu,
  Mic,
  Minus,
  MonitorUp,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Square,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AddMediaBar } from './components/AddMediaBar';
import { CreateRoomModal, type CreatedRoomMeta } from './components/CreateRoomModal';
import { DesktopHomeView } from './components/DesktopHomeView';
import { OfflineIndicator } from './components/DesktopInstallButton';
import { DesktopPlayerDock } from './components/DesktopPlayerDock';
import { DesktopSidebar } from './components/DesktopSidebar';
import { EmbeddedWebPlayerStage } from './components/EmbeddedWebPlayerStage';
import { HybridStagePlayer } from './components/HybridStagePlayer';
import { MiniWebPlayerModal } from './components/MiniWebPlayerModal';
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
import { applyTheme, getSavedTheme, type AppThemeId } from './lib/themeService';
import {
  hideEmbeddedWebPlayer,
  openMiniWebPlayer,
  type MiniPlayerServiceId,
} from './services/miniPlayerService';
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
    Partial<CreatedRoomMeta> | undefined
  >(undefined);
  const [passcodeInput, setPasscodeInput] = useState('');

  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);

  const [spotifyModalOpen, setSpotifyModalOpen] = useState(false);
  const [miniPlayerModalOpen, setMiniPlayerModalOpen] = useState(false);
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
  const [embeddedWebPlayer, setEmbeddedWebPlayer] = useState<MiniPlayerServiceId | null>(null);
  const [broadcastPickerOpen, setBroadcastPickerOpen] = useState(false);
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [theme, setTheme] = useState<AppThemeId>(() => getSavedTheme());
  const [updaterState, setUpdaterState] = useState<UpdaterState>(() => updaterService.getState());

  // Unified master dock state
  const [volume, setVolume] = useState(82);
  const [muted, setMuted] = useState(false);
  const [displayPos, setDisplayPos] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [resyncNonce, setResyncNonce] = useState(0);
  const [connectNonce, setConnectNonce] = useState(0);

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
    connectionDetail,
    clockOffsetMs,
    reactions,
    socketError,
    pendingRequests,
    joinGate,
    sendRawSignal,
    subscribeWebRtcSignal,
    submitPasscode,
    addTrack,
    removeTrack,
    selectTrack,
    nextTrack,
    prevTrack,
    updatePlayback,
    updateSettings,
    kickUser,
    approveJoin,
    denyJoin,
    sendChat,
    sendReaction,
  } = useRoomSocket({
    roomCode: activeRoomCode,
    roomName: pendingRoomMeta?.name,
    isPublic: pendingRoomMeta?.isPublic,
    p2pRole: pendingRoomMeta?.p2pRole ?? 'join',
    initialPasscode: pendingRoomMeta?.passcode ?? null,
    initialRequireApproval: pendingRoomMeta?.requireApproval ?? false,
    initialHostToken: pendingRoomMeta?.hostToken,
    userId,
    userName,
    userAvatar,
    spotifyConnected: spotifyAuth.status.connected,
    serverBaseUrl,
    connectNonce,
  });

  const webrtc = useWebRTCStream({
    userId,
    liveStream: roomState?.liveStream ?? null,
    connected: connectionState === 'connected' && Boolean(roomState) && !joinGate,
    sendSignal: sendRawSignal,
    subscribeSignal: subscribeWebRtcSignal,
  });

  // Immediately stop local broadcast if user is kicked or gated out
  useEffect(() => {
    if (joinGate) {
      webrtc.stopBroadcast();
    }
  }, [joinGate, webrtc.stopBroadcast]);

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

  const handleChangeTheme = useCallback((nextTheme: AppThemeId) => {
    applyTheme(nextTheme);
    setTheme(nextTheme);
  }, []);

  const handleEnterRoom = useCallback(
    (code: string, meta?: Partial<CreatedRoomMeta>) => {
      const normalized = code.trim().toUpperCase();
      if (activeRoomCode && activeRoomCode !== normalized) {
        webrtc.stopBroadcast();
      }
      setPasscodeInput('');

      // Manual room-code joins MUST always join as guest; only explicit room creation
      // or clicking "Reopen Room" (handleRejoinLastRoom) sets p2pRole: 'host'.
      const resolvedRole: 'host' | 'join' = meta?.p2pRole === 'host' ? 'host' : 'join';
      const resolvedMeta = meta ? { ...meta, p2pRole: resolvedRole } : undefined;

      const record: LastRoomRecord = {
        code: normalized,
        name: (resolvedMeta?.name || (lastRoom?.code === normalized ? lastRoom.name : '') || `Room ${normalized}`).trim(),
        isPublic: resolvedMeta?.isPublic ?? false,
        p2pRole: resolvedRole,
        updatedAtMs: Date.now(),
      };
      setLastRoom(record);
      saveLastRoom(record);

      setPendingRoomMeta(resolvedMeta);
      setActiveRoomCode(normalized);
      setConnectNonce((n) => n + 1);
      setGuideOpen(false);
      setMobileNavOpen(false);
    },
    [activeRoomCode, lastRoom, webrtc],
  );

  const handleKickUser = useCallback(
    (targetUserId: string, ban = false) => {
      kickUser(targetUserId, ban);
      webrtc.disconnectPeer(targetUserId);
    },
    [kickUser, webrtc],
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
    setEmbeddedWebPlayer(null);
    setMobileNavOpen(false);
  }, [webrtc]);

  const handleOpenGuide = useCallback((topic: GuideTopicId = 'cross-platform') => {
    setGuideTopic(topic);
    setGuideOpen(true);
    setMobileNavOpen(false);
  }, []);

  const handleOpenEmbeddedWebPlayer = useCallback((serviceId: MiniPlayerServiceId) => {
    setGuideOpen(false);
    setMiniPlayerModalOpen(false);
    setMobileNavOpen(false);
    setEmbeddedWebPlayer(serviceId);
  }, []);

  const handlePopOutWebPlayer = useCallback(async (serviceId: MiniPlayerServiceId) => {
    setEmbeddedWebPlayer(null);
    try {
      await openMiniWebPlayer(serviceId, true);
    } catch {
      // Ignore pop-out errors in web mode
    }
  }, []);

  const handleStartBroadcast = useCallback(
    async (mode: 'display_audio' | 'audio_input') => {
      setBroadcastPickerOpen(true);
      if (embeddedWebPlayer) {
        // Hide the native child webview immediately (without breaking user-gesture activation)
        // so WebView2's screen/system-audio picker is never covered behind Spotify or Apple Music.
        void hideEmbeddedWebPlayer();
      }
      try {
        await webrtc.startBroadcast(mode);
      } finally {
        setBroadcastPickerOpen(false);
      }
    },
    [embeddedWebPlayer, webrtc],
  );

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
  const showingEmbeddedInRoom = Boolean(
    embeddedWebPlayer && (!showingLiveStage || webrtc.isBroadcasting),
  );
  const isOverlayObscuringWebview = Boolean(
    broadcastPickerOpen ||
      createModalOpen ||
      spotifyModalOpen ||
      miniPlayerModalOpen ||
      updatesModalOpen ||
      serverModalOpen ||
      settingsModalOpen ||
      mobileNavOpen ||
      (Boolean(activeRoomCode) && guideOpen),
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--sr-bg-app)] text-[var(--sr-text-primary)]">
      {/* Native-Style Frameless Desktop Titlebar (44px) with Window Controls */}
      <header
        data-tauri-drag-region
        className="h-11 shrink-0 bg-[var(--sr-bg-shell)] border-b border-[var(--sr-border)] pl-3.5 pr-0 flex items-center justify-between gap-4 select-none z-30"
      >
        {/* Zone 1: App Title + Active Room Breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label="Toggle rooms sidebar"
            className="md:hidden w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)]"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleSelectHome}
            className="inline-flex items-center gap-2 font-display text-sm font-bold tracking-tight text-[var(--sr-text-primary)] whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="" className="w-4 h-4 rounded-sm" />
            <span>Soundroom</span>
          </button>

          {activeRoomCode && (
            <div className="hidden sm:flex items-center gap-2 text-xs text-[var(--sr-text-muted)] min-w-0">
              <span className="text-[var(--sr-text-subtle)]" aria-hidden="true">
                /
              </span>
              <span className="text-[var(--sr-text-primary)] font-medium truncate max-w-[220px]">
                {roomState?.settings.name || `Room ${activeRoomCode}`}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--sr-text-muted)] shrink-0">
                {activeRoomCode}
              </span>
            </div>
          )}
        </div>

        {/* Zone 2: Live Connection Status (Draggable Spacer) */}
        <div
          data-tauri-drag-region
          className="hidden md:flex flex-1 items-center justify-center gap-5 text-xs text-[var(--sr-text-muted)] h-full"
        >
          {activeRoomCode && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {connectionState === 'connected' ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[var(--sr-success)]" />
                  <span className="text-[var(--sr-text-secondary)]">Connected</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-[var(--sr-warning)]" />
                  <span className="text-[var(--sr-warning)]">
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
            {activeRoomCode && !joinGate ? (
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap shrink-0"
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
                className="px-3 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                New Room
              </button>
            )}
          </div>

          {/* Native Desktop Window Controls: Minimize, Maximize/Restore, Close */}
          <div className="flex items-center h-full border-l border-[var(--sr-border)]">
            <button
              type="button"
              onClick={() => void minimizeWindow()}
              aria-label="Minimize window"
              title="Minimize"
              className="w-11 h-full inline-flex items-center justify-center text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)] transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMaximizeWindow().then(setWindowMaximized)}
              aria-label={windowMaximized ? 'Restore window' : 'Maximize window'}
              title={windowMaximized ? 'Restore' : 'Maximize'}
              className="w-11 h-full inline-flex items-center justify-center text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-subtle-hover)] transition-colors"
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
              className="w-11 h-full inline-flex items-center justify-center text-[var(--sr-text-muted)] hover:text-white hover:bg-[#E81123] transition-colors"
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
            activeRoomName={roomState?.settings.name ?? null}
            activeListenerCount={roomState?.users.length}
            activeIsHost={isHost}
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
            onOpenMiniPlayers={() => setMiniPlayerModalOpen(true)}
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
                activeRoomName={roomState?.settings.name ?? null}
                activeListenerCount={roomState?.users.length}
                activeIsHost={isHost}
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
                onOpenMiniPlayers={() => {
                  setMobileNavOpen(false);
                  setMiniPlayerModalOpen(true);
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
          ) : embeddedWebPlayer ? (
            <div className="flex-1 min-w-0 h-full flex flex-col p-4 bg-[var(--sr-bg-workspace)] overflow-hidden">
              <EmbeddedWebPlayerStage
                serviceId={embeddedWebPlayer}
                inRoom={false}
                canControl={false}
                isBroadcasting={false}
                obscured={isOverlayObscuringWebview}
                fullHeight={true}
                onSelectService={setEmbeddedWebPlayer}
                onPopOut={(id) => void handlePopOutWebPlayer(id)}
                onClose={() => setEmbeddedWebPlayer(null)}
              />
            </div>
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
        ) : joinGate ? (
          <div className="flex-1 min-w-0 h-full flex items-center justify-center p-6 bg-[var(--sr-bg-workspace)]">
            <div className="w-full max-w-md bg-[var(--sr-bg-panel)] border border-[var(--sr-border-strong)] rounded-xl p-6 space-y-4 text-center">
              <div className="w-12 h-12 mx-auto rounded-xl bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] flex items-center justify-center">
                {joinGate.kind === 'passcode' ? (
                  <KeyRound className="w-5 h-5 text-[var(--sr-accent)]" />
                ) : joinGate.kind === 'waiting' ? (
                  <Loader2 className="w-5 h-5 text-[var(--sr-success)] animate-spin" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-[var(--sr-danger)]" />
                )}
              </div>

              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--sr-text-primary)]">
                  {joinGate.kind === 'passcode'
                    ? `Passcode Required · ${activeRoomCode}`
                    : joinGate.kind === 'waiting'
                      ? `Waiting for Host Approval · ${activeRoomCode}`
                      : `Access Restricted · ${activeRoomCode}`}
                </h2>
                <p className="text-xs text-[var(--sr-text-muted)] leading-relaxed">
                  {joinGate.message}
                </p>
              </div>

              {joinGate.kind === 'passcode' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!passcodeInput.trim()) return;
                    submitPasscode(passcodeInput);
                  }}
                  className="space-y-3 text-left"
                >
                  <input
                    type="password"
                    autoFocus
                    maxLength={64}
                    disabled={joinGate.reason === 'rate_limited'}
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Enter room passcode..."
                    className="w-full px-3.5 py-2.5 text-sm text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-lg focus:outline-none focus:border-[var(--sr-accent)] disabled:opacity-50"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleSelectHome}
                      className="px-3.5 py-2 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] rounded-lg transition-colors"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={!passcodeInput.trim() || joinGate.reason === 'rate_limited'}
                      className="px-4 py-2 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors disabled:opacity-50"
                    >
                      Unlock Room
                    </button>
                  </div>
                </form>
              )}

              {joinGate.kind !== 'passcode' && (
                <div className="pt-1 flex items-center justify-center gap-2">
                  {joinGate.kind === 'rejected' &&
                    joinGate.reason !== 'banned' &&
                    joinGate.reason !== 'kicked' && (
                      <button
                        type="button"
                        onClick={() => setConnectNonce((n) => n + 1)}
                        className="px-4 py-2 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors"
                      >
                        Try Again
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={handleSelectHome}
                    className="px-4 py-2 text-xs font-semibold text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-lg transition-colors"
                  >
                    {joinGate.kind === 'waiting' ? 'Cancel & Return Home' : 'Return to Home'}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : !roomState ? (
          <div className="flex-1 min-w-0 h-full flex items-center justify-center p-6 bg-[var(--sr-bg-workspace)]">
            <div className="w-full max-w-md bg-[var(--sr-bg-panel)] border border-[var(--sr-border-strong)] rounded-xl p-6 space-y-4 text-center">
              <div className="w-12 h-12 mx-auto rounded-xl bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-[var(--sr-accent)] animate-spin" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--sr-text-primary)]">
                  {pendingRoomMeta?.p2pRole === 'host'
                    ? `Opening Room · ${activeRoomCode}`
                    : `Connecting to Room · ${activeRoomCode}`}
                </h2>
                <p className="text-xs text-[var(--sr-text-muted)] leading-relaxed">
                  {connectionDetail ||
                    (pendingRoomMeta?.p2pRole === 'host'
                      ? 'Registering peer-hosted room...'
                      : 'Establishing connection with room host...')}
                </p>
                {socketError && (
                  <p role="alert" className="text-xs text-[var(--sr-danger)] pt-1">
                    {socketError}
                  </p>
                )}
              </div>
              <div className="pt-1 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setConnectNonce((n) => n + 1)}
                  className="px-4 py-2 text-xs font-semibold text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-lg transition-colors"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={handleSelectHome}
                  className="px-4 py-2 text-xs font-medium text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-inset)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-w-0 h-full flex flex-col lg:flex-row overflow-hidden bg-[var(--sr-bg-workspace)]">
            {/* Search-First Center Workspace OR Full-Height Embedded Web Player */}
            <main
              className={`flex-1 min-w-0 min-h-0 flex flex-col gap-3 p-4 ${
                showingEmbeddedInRoom ? 'overflow-hidden' : 'overflow-y-auto lg:overflow-hidden'
              }`}
            >
              {/* Compact Room Header & Live Broadcast Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="font-display text-base font-semibold text-[var(--sr-text-primary)] truncate">
                    {roomState?.settings.name || `Room ${activeRoomCode}`}
                  </h1>
                  <span className="font-mono text-xs tabular-nums text-[var(--sr-text-muted)] shrink-0">
                    {activeRoomCode}
                  </span>
                  {roomState?.settings.isLocked && (
                    <span
                      title="Room is locked to new listeners"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--sr-danger)] shrink-0"
                    >
                      <Lock className="w-3 h-3" />
                      <span>Locked</span>
                    </span>
                  )}
                  {roomState?.settings.hasPasscode && (
                    <span
                      title="Passcode protected"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--sr-success)] shrink-0"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      <span>Passcode</span>
                    </span>
                  )}
                  {roomState?.settings.requireApproval && (
                    <span
                      title="Host approves every new listener"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--sr-accent-text)] shrink-0"
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>Approval</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {hasLiveStream && (
                    <div className="flex items-center gap-0.5 p-0.5 bg-[var(--sr-bg-inset)] rounded-md border border-[var(--sr-border)]">
                      <button
                        type="button"
                        onClick={() => setStageView('live')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                          showingLiveStage
                            ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                            : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
                        }`}
                      >
                        <Radio className="w-3 h-3 text-[var(--sr-accent)]" />
                        <span>Live Stream</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStageView('queue')}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                          !showingLiveStage
                            ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                            : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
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
                        onClick={() => void handleStartBroadcast('display_audio')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border-strong)] rounded-md transition-colors whitespace-nowrap disabled:opacity-40"
                      >
                        <MonitorUp className="w-3.5 h-3.5 text-[var(--sr-accent-text)]" />
                        <span>Stream Desktop Audio</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canControl}
                        onClick={() => void handleStartBroadcast('audio_input')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors whitespace-nowrap disabled:opacity-40"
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
                  className="px-3.5 py-2 text-xs text-[var(--sr-danger)] bg-[var(--sr-danger)]/10 border border-[var(--sr-danger)]/30 rounded-lg shrink-0"
                >
                  {socketError}
                </div>
              )}

              {showingEmbeddedInRoom && embeddedWebPlayer ? (
                <EmbeddedWebPlayerStage
                  serviceId={embeddedWebPlayer}
                  inRoom={true}
                  canControl={canControl}
                  isBroadcasting={webrtc.isBroadcasting}
                  obscured={isOverlayObscuringWebview}
                  pickerActive={broadcastPickerOpen}
                  fullHeight={true}
                  onSelectService={setEmbeddedWebPlayer}
                  onPopOut={(id) => void handlePopOutWebPlayer(id)}
                  onStartDesktopStream={() => void handleStartBroadcast('display_audio')}
                  onStopBroadcast={webrtc.stopBroadcast}
                  onClose={() => setEmbeddedWebPlayer(null)}
                />
              ) : (
                <>
                  {/* Compact Collapsible Now Playing Banner */}
                  <div className="shrink-0">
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
                        hostOnlyControls={Boolean(roomState?.settings.hostOnlyControls)}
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
                        }}
                      />
                    )}
                  </div>

                  {/* Search-First Workspace filling the remaining viewport */}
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
                    onStartBroadcast={(mode) => void handleStartBroadcast(mode)}
                    onStopBroadcast={webrtc.stopBroadcast}
                    onOpenConnectSpotify={() => setSpotifyModalOpen(true)}
                    onOpenMiniPlayers={() => setMiniPlayerModalOpen(true)}
                  />
                </>
              )}
            </main>

            {/* Right Docked Inspector Pane (Queue / Chat / People) */}
            <RoomSidebar
              queue={roomState?.queue ?? []}
              currentTrackId={roomState?.playback.currentTrackId ?? null}
              messages={roomState?.messages ?? []}
              users={roomState?.users ?? []}
              pendingRequests={pendingRequests}
              settings={
                roomState?.settings ?? {
                  name: `Room ${activeRoomCode}`,
                  isPublic: false,
                  hostOnlyControls: false,
                  isLocked: false,
                  hasPasscode: false,
                  requireApproval: false,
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
              onKickUser={handleKickUser}
              onApproveJoin={approveJoin}
              onDenyJoin={denyJoin}
            />
          </div>
        )}
      </div>

      {/* Persistent Full-Width Desktop Transport Dock */}
      {activeRoomCode && !joinGate && roomState && (
        <DesktopPlayerDock
          track={currentTrack}
          liveStream={roomState?.liveStream ?? null}
          isBroadcasting={webrtc.isBroadcasting}
          isPlaying={Boolean(roomState?.playback.isPlaying)}
          displayPos={displayPos}
          durationSec={durationSec}
          canControl={canControl}
          hostOnlyControls={Boolean(roomState?.settings.hostOnlyControls)}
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
        theme={theme}
        updaterState={updaterState}
        p2pHostMode={p2pHostMode}
        serverBaseUrl={serverBaseUrl}
        onClose={() => setSettingsModalOpen(false)}
        onChangeUserName={handleChangeUserName}
        onChangeUserAvatar={handleChangeUserAvatar}
        onChangeTheme={handleChangeTheme}
        onOpenUpdatesModal={() => setUpdatesModalOpen(true)}
      />

      <MiniWebPlayerModal
        open={miniPlayerModalOpen}
        inRoom={Boolean(activeRoomCode && !joinGate && roomState)}
        canControl={canControl}
        activeEmbeddedService={embeddedWebPlayer}
        onClose={() => setMiniPlayerModalOpen(false)}
        onOpenEmbedded={handleOpenEmbeddedWebPlayer}
        onCloseEmbedded={() => setEmbeddedWebPlayer(null)}
        onStartDesktopStream={() => void handleStartBroadcast('display_audio')}
      />

      <OfflineIndicator />
    </div>
  );
}
