import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Crown,
  DoorClosed,
  DoorOpen,
  KeyRound,
  ListMusic,
  Lock,
  MessageSquare,
  Play,
  Send,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_TRACK_ART,
  formatDuration,
  getInitials,
  getPlatformLabel,
} from '../lib/platformMeta';
import type {
  ChatMessage,
  PendingJoinRequest,
  RoomSettings,
  RoomUser,
  TrackItem,
} from '../types';

type SidebarTab = 'queue' | 'chat' | 'listeners';

const REACTION_EMOJIS = ['🔥', '🎵', '❤️', '👏', '⚡', '🎧'];

interface RoomSidebarProps {
  queue: TrackItem[];
  currentTrackId: string | null;
  messages: ChatMessage[];
  users: RoomUser[];
  pendingRequests: PendingJoinRequest[];
  settings: RoomSettings;
  currentUserId: string;
  isHost: boolean;
  canControl: boolean;
  onSelectTrack: (trackId: string) => void;
  onRemoveTrack: (trackId: string) => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onUpdateSettings: (patch: {
    hostOnlyControls?: boolean;
    isPublic?: boolean;
    isLocked?: boolean;
    requireApproval?: boolean;
    passcode?: string | null;
  }) => void;
  onKickUser: (targetUserId: string, ban?: boolean) => void;
  onApproveJoin: (requestId: string) => void;
  onDenyJoin: (requestId: string, ban?: boolean) => void;
}

export function RoomSidebar({
  queue,
  currentTrackId,
  messages,
  users,
  pendingRequests,
  settings,
  currentUserId,
  isHost,
  canControl,
  onSelectTrack,
  onRemoveTrack,
  onSendChat,
  onSendReaction,
  onUpdateSettings,
  onKickUser,
  onApproveJoin,
  onDenyJoin,
}: RoomSidebarProps) {
  const [activeTab, setActiveTab] = useState<SidebarTab>('queue');
  const [chatText, setChatText] = useState('');
  const [editingPasscode, setEditingPasscode] = useState(false);
  const [passcodeDraft, setPasscodeDraft] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const userMessageCount = useMemo(
    () => messages.filter((msg) => msg.kind === 'user' && msg.userId !== currentUserId).length,
    [messages, currentUserId],
  );
  const [seenUserMessageCount, setSeenUserMessageCount] = useState(userMessageCount);

  useEffect(() => {
    if (activeTab === 'chat' || userMessageCount < seenUserMessageCount) {
      setSeenUserMessageCount(userMessageCount);
    }
  }, [activeTab, userMessageCount, seenUserMessageCount]);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeTab]);

  const unreadChatCount =
    activeTab === 'chat' ? 0 : Math.max(0, userMessageCount - seenUserMessageCount);

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatText('');
  };

  const handleSavePasscode = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = passcodeDraft.trim().slice(0, 64);
    onUpdateSettings({ passcode: clean || null });
    setPasscodeDraft('');
    setEditingPasscode(false);
  };

  const pendingCount = isHost ? pendingRequests.length : 0;

  return (
    <aside className="w-full lg:w-[332px] shrink-0 h-full flex flex-col bg-[var(--sr-bg-rail)] border-t lg:border-t-0 lg:border-l border-[var(--sr-border)] overflow-hidden">
      {/* Docked Inspector Tabs (Defaults to Queue; Unread badge on Chat) */}
      <div className="px-3 py-2.5 border-b border-[var(--sr-border)]">
        <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--sr-bg-inset)] rounded-lg border border-[var(--sr-border)]">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'queue'
                ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>Queue</span>
            <span className="font-mono tabular-nums text-[11px] opacity-80">{queue.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'chat'
                ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat</span>
            {unreadChatCount > 0 && (
              <span
                aria-label={`${unreadChatCount} unread messages`}
                className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded text-[10px] font-bold font-mono tabular-nums bg-[var(--sr-accent)] text-[var(--sr-accent-fg)]"
              >
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('listeners')}
            className={`relative inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'listeners'
                ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)]'
                : 'text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>People</span>
            <span className="font-mono tabular-nums text-[11px] opacity-80">{users.length}</span>
            {pendingCount > 0 && (
              <span
                title={`${pendingCount} waiting to join`}
                className="ml-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-[var(--sr-accent)] text-[var(--sr-accent-fg)]"
              >
                +{pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Queue List */}
      {activeTab === 'queue' && (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--sr-border-subtle)]">
          {queue.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
              <p className="text-xs font-semibold text-[var(--sr-text-primary)] mb-1">
                Queue is empty
              </p>
              <p className="text-xs text-[var(--sr-text-muted)] max-w-[230px]">
                Search songs, tune a live radio station, or paste a link to build the room queue.
              </p>
            </div>
          ) : (
            queue.map((item, idx) => {
              const isCurrent = item.id === currentTrackId;
              const canRemove = canControl || item.addedByUserId === currentUserId;

              return (
                <div
                  key={item.id}
                  className={`group flex items-center gap-2.5 px-3 py-2.5 transition-colors ${
                    isCurrent ? 'bg-[var(--sr-bg-active)]/70' : 'hover:bg-[var(--sr-bg-subtle-hover)]'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!canControl}
                    onClick={() => onSelectTrack(item.id)}
                    aria-label={`Play ${item.title}`}
                    className="relative w-9 h-9 rounded overflow-hidden bg-[var(--sr-bg-control)] shrink-0 disabled:cursor-default"
                  >
                    <img
                      src={item.artworkUrl || DEFAULT_TRACK_ART}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    {canControl && (
                      <span
                        className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 text-white fill-current" />
                      </span>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] tabular-nums text-[var(--sr-text-muted)] shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <p
                        className={`text-[13px] font-medium truncate ${
                          isCurrent ? 'text-[var(--sr-accent-text)]' : 'text-[var(--sr-text-primary)]'
                        }`}
                      >
                        {item.title}
                      </p>
                    </div>
                    <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                      {getPlatformLabel(item.platform)} · {item.addedByName}
                      {item.durationSec ? ` · ${formatDuration(item.durationSec)}` : ''}
                    </p>
                  </div>

                  {canRemove && (
                    <button
                      type="button"
                      onClick={() => onRemoveTrack(item.id)}
                      aria-label={`Remove ${item.title}`}
                      className="w-7 h-7 inline-flex items-center justify-center rounded text-[var(--sr-text-muted)] hover:text-[var(--sr-danger)] hover:bg-[var(--sr-bg-control)] transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Live Chat */}
      {activeTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <p className="text-xs font-semibold text-[var(--sr-text-primary)] mb-1">
                  Room chat ready
                </p>
                <p className="text-xs text-[var(--sr-text-muted)]">
                  Messages and emoji reactions sync instantly across everyone in the room.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const timeLabel = new Date(msg.createdAtMs).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                if (msg.kind === 'system') {
                  return (
                    <div
                      key={msg.id}
                      className="flex items-baseline justify-between gap-2 text-[11px] text-[var(--sr-text-muted)]"
                    >
                      <span className="truncate">{msg.text}</span>
                      <span className="font-mono text-[10px] tabular-nums shrink-0">
                        {timeLabel}
                      </span>
                    </div>
                  );
                }

                const senderAvatar =
                  msg.avatarUrl ?? users.find((u) => u.id === msg.userId)?.avatarUrl ?? null;

                return (
                  <div key={msg.id} className="flex items-start gap-2">
                    <div
                      className="w-6 h-6 rounded-full overflow-hidden flex items-center justify-center text-[10px] font-semibold text-[#0B0C0F] shrink-0 mt-0.5"
                      style={{ backgroundColor: msg.accentColor }}
                    >
                      {senderAvatar ? (
                        <img
                          src={senderAvatar}
                          alt={msg.userName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        getInitials(msg.userName)
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className="text-xs font-semibold truncate"
                          style={{ color: msg.accentColor }}
                        >
                          {msg.userName}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-[var(--sr-text-muted)] shrink-0">
                          {timeLabel}
                        </span>
                      </div>
                      <p className="text-[13px] text-[var(--sr-text-primary)] break-words leading-snug">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="p-3 border-t border-[var(--sr-border)] space-y-2 bg-[var(--sr-bg-shell)]">
            <div className="flex items-center justify-between gap-1">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSendReaction(emoji)}
                  aria-label={`React ${emoji}`}
                  className="flex-1 py-1 text-sm rounded hover:bg-[var(--sr-bg-control)] active:scale-95 transition-transform"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <form onSubmit={handleChatSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={400}
                placeholder="Message room..."
                className="flex-1 min-w-0 px-3 py-2 text-xs text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-md focus:outline-none focus:border-[var(--sr-accent)]"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] text-[var(--sr-accent-fg)] transition-colors shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* People, Knock-to-Join Lobby & Host Protection Controls */}
      {activeTab === 'listeners' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
          {/* Pending Join Requests (Host Only) */}
          {isHost && pendingRequests.length > 0 && (
            <div className="p-3 border-b border-[var(--sr-border)] bg-[var(--sr-bg-panel)] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--sr-accent-text)]">
                <span>Waiting for Approval ({pendingRequests.length})</span>
              </div>
              <div className="space-y-1.5">
                {pendingRequests.map((req) => (
                  <div
                    key={req.requestId}
                    className="flex items-center gap-2 p-2 rounded-md bg-[var(--sr-bg-inset)] border border-[var(--sr-border)]"
                  >
                    <div className="w-7 h-7 rounded-full overflow-hidden flex items-center justify-center text-[10px] font-semibold text-[#0B0C0F] bg-[#38BDF8] shrink-0">
                      {req.avatarUrl ? (
                        <img
                          src={req.avatarUrl}
                          alt={req.userName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        getInitials(req.userName)
                      )}
                    </div>
                    <p className="text-xs font-medium text-[var(--sr-text-primary)] truncate flex-1">
                      {req.userName}
                    </p>
                    <button
                      type="button"
                      onClick={() => onApproveJoin(req.requestId)}
                      title="Allow listener into room"
                      aria-label={`Allow ${req.userName}`}
                      className="w-6 h-6 inline-flex items-center justify-center rounded bg-[var(--sr-success)]/20 text-[var(--sr-success)] hover:bg-[var(--sr-success)] hover:text-[#0B0C0F] transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDenyJoin(req.requestId, false)}
                      title="Decline request"
                      aria-label={`Decline ${req.userName}`}
                      className="w-6 h-6 inline-flex items-center justify-center rounded bg-[var(--sr-bg-control)] text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDenyJoin(req.requestId, true)}
                      title="Decline and ban"
                      aria-label={`Ban ${req.userName}`}
                      className="w-6 h-6 inline-flex items-center justify-center rounded bg-[var(--sr-danger)]/15 text-[var(--sr-danger)] hover:bg-[var(--sr-danger)] hover:text-white transition-colors"
                    >
                      <Ban className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Admitted Listeners */}
          <div className="divide-y divide-[var(--sr-border-subtle)] flex-1">
            {users.map((u) => {
              const canModerate = isHost && !u.isHost && u.id !== currentUserId;
              return (
                <div key={u.id} className="group flex items-center gap-2.5 px-3.5 py-2.5">
                  <div
                    className="w-8 h-8 rounded-full overflow-hidden flex items-center justify-center text-[11px] font-semibold text-[#0B0C0F] shrink-0"
                    style={{ backgroundColor: u.accentColor }}
                  >
                    {u.avatarUrl ? (
                      <img src={u.avatarUrl} alt={u.name} className="w-full h-full object-cover" />
                    ) : (
                      getInitials(u.name)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[13px] font-medium text-[var(--sr-text-primary)] truncate">
                        {u.name}
                        {u.id === currentUserId ? ' (You)' : ''}
                      </p>
                      {u.isHost && <Crown className="w-3.5 h-3.5 text-[var(--sr-accent-text)] shrink-0" />}
                    </div>
                    <p className="text-[11px] text-[var(--sr-text-muted)]">
                      {u.isHost ? 'Host' : 'Listener'}
                      {u.spotifyConnected ? ' · Spotify PKCE' : ''}
                    </p>
                  </div>

                  {canModerate && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onKickUser(u.id, false)}
                        title={`Remove ${u.name} from room`}
                        aria-label={`Remove ${u.name}`}
                        className="w-7 h-7 inline-flex items-center justify-center rounded text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] transition-colors"
                      >
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onKickUser(u.id, true)}
                        title={`Ban ${u.name} from rejoining`}
                        aria-label={`Ban ${u.name}`}
                        className="w-7 h-7 inline-flex items-center justify-center rounded text-[var(--sr-text-muted)] hover:text-[var(--sr-danger)] hover:bg-[var(--sr-danger)]/15 transition-colors"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Host Room Protection Controls */}
          {isHost && (
            <div className="p-3 border-t border-[var(--sr-border)] bg-[var(--sr-bg-shell)] space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--sr-text-muted)]">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--sr-success)]" />
                <span>Room Protection</span>
              </div>

              <button
                type="button"
                onClick={() => onUpdateSettings({ isLocked: !settings.isLocked })}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[var(--sr-text-primary)] font-medium">
                  {settings.isLocked ? (
                    <DoorClosed className="w-3.5 h-3.5 text-[var(--sr-danger)]" />
                  ) : (
                    <DoorOpen className="w-3.5 h-3.5 text-[var(--sr-success)]" />
                  )}
                  <span>Room door</span>
                </span>
                <span
                  className={`whitespace-nowrap font-medium ${
                    settings.isLocked ? 'text-[var(--sr-danger)]' : 'text-[var(--sr-text-muted)]'
                  }`}
                >
                  {settings.isLocked ? 'Locked' : 'Open'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onUpdateSettings({ requireApproval: !settings.requireApproval })}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[var(--sr-text-primary)] font-medium">
                  <UserCheck
                    className={`w-3.5 h-3.5 ${
                      settings.requireApproval
                        ? 'text-[var(--sr-accent-text)]'
                        : 'text-[var(--sr-text-muted)]'
                    }`}
                  />
                  <span>Host approval</span>
                </span>
                <span className="text-[var(--sr-text-muted)] whitespace-nowrap">
                  {settings.requireApproval ? 'Knock-to-Join' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setEditingPasscode((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[var(--sr-text-primary)] font-medium">
                  <KeyRound
                    className={`w-3.5 h-3.5 ${
                      settings.hasPasscode
                        ? 'text-[var(--sr-success)]'
                        : 'text-[var(--sr-text-muted)]'
                    }`}
                  />
                  <span>Room passcode</span>
                </span>
                <span
                  className={`whitespace-nowrap ${
                    settings.hasPasscode
                      ? 'text-[var(--sr-success)]'
                      : 'text-[var(--sr-text-muted)]'
                  }`}
                >
                  {settings.hasPasscode ? 'Protected' : 'None'}
                </span>
              </button>

              {editingPasscode && (
                <form
                  onSubmit={handleSavePasscode}
                  className="p-2 rounded-md bg-[var(--sr-bg-panel)] border border-[var(--sr-border-strong)] space-y-2"
                >
                  <input
                    type="password"
                    maxLength={64}
                    autoComplete="new-password"
                    value={passcodeDraft}
                    onChange={(e) => setPasscodeDraft(e.target.value)}
                    placeholder={
                      settings.hasPasscode ? 'New passcode (blank to clear)' : 'Set passcode...'
                    }
                    className="w-full px-2.5 py-1.5 text-xs text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded focus:outline-none focus:border-[var(--sr-accent)]"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    {settings.hasPasscode && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ passcode: null });
                          setPasscodeDraft('');
                          setEditingPasscode(false);
                        }}
                        className="px-2 py-1 text-[11px] text-[var(--sr-danger)] hover:bg-[var(--sr-bg-control)] rounded"
                      >
                        Remove
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPasscodeDraft('');
                        setEditingPasscode(false);
                      }}
                      className="px-2 py-1 text-[11px] text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] rounded"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] text-[var(--sr-accent-fg)] rounded"
                    >
                      Save
                    </button>
                  </div>
                </form>
              )}

              <button
                type="button"
                onClick={() => onUpdateSettings({ hostOnlyControls: !settings.hostOnlyControls })}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[var(--sr-bg-panel)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[var(--sr-text-primary)] font-medium">
                  {settings.hostOnlyControls ? (
                    <Lock className="w-3.5 h-3.5 text-[var(--sr-accent-text)]" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5 text-[var(--sr-text-muted)]" />
                  )}
                  <span>Playback control</span>
                </span>
                <span className="text-[var(--sr-text-muted)] whitespace-nowrap">
                  {settings.hostOnlyControls ? 'Host only' : 'Everyone'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
