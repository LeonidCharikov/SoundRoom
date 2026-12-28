import { useEffect, useRef, useState } from 'react';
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

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeTab]);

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
    <aside className="w-full lg:w-[336px] shrink-0 h-full flex flex-col bg-[#0D0E12] border-t lg:border-t-0 lg:border-l border-white/[0.08] overflow-hidden">
      {/* Docked Inspector Tabs */}
      <div className="px-3 py-2.5 border-b border-white/[0.07]">
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#14161C] rounded-lg border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'queue'
                ? 'bg-[#222631] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>Queue</span>
            <span className="font-mono tabular-nums text-[11px] opacity-70">{queue.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'chat'
                ? 'bg-[#222631] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('listeners')}
            className={`relative inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'listeners'
                ? 'bg-[#222631] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>People</span>
            <span className="font-mono tabular-nums text-[11px] opacity-70">{users.length}</span>
            {pendingCount > 0 && (
              <span
                title={`${pendingCount} waiting to join`}
                className="ml-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-[#F97316] text-[#0B0C0F]"
              >
                +{pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Queue List */}
      {activeTab === 'queue' && (
        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
          {queue.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
              <p className="text-xs font-semibold text-white mb-1">Queue is empty</p>
              <p className="text-xs text-[#6B7280] max-w-[220px]">
                Add a YouTube, Spotify, Apple Music, or local audio track to build the room queue.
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
                    isCurrent ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!canControl}
                    onClick={() => onSelectTrack(item.id)}
                    aria-label={`Play ${item.title}`}
                    className="relative w-9 h-9 rounded overflow-hidden bg-[#1A1D24] shrink-0 disabled:cursor-default"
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
                      <span className="font-mono text-[10px] tabular-nums text-[#6B7280] shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <p
                        className={`text-[13px] font-medium truncate ${
                          isCurrent ? 'text-[#FB923C]' : 'text-white'
                        }`}
                      >
                        {item.title}
                      </p>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] truncate">
                      {getPlatformLabel(item.platform)} · {item.addedByName}
                      {item.durationSec ? ` · ${formatDuration(item.durationSec)}` : ''}
                    </p>
                  </div>

                  {canRemove && (
                    <button
                      type="button"
                      onClick={() => onRemoveTrack(item.id)}
                      aria-label={`Remove ${item.title}`}
                      className="w-7 h-7 inline-flex items-center justify-center rounded text-[#6B7280] hover:text-[#F87171] hover:bg-white/[0.06] transition-colors shrink-0"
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
                <p className="text-xs font-semibold text-white mb-1">Room chat ready</p>
                <p className="text-xs text-[#6B7280]">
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
                      className="flex items-baseline justify-between gap-2 text-[11px] text-[#6B7280]"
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
                        <span className="font-mono text-[10px] tabular-nums text-[#6B7280] shrink-0">
                          {timeLabel}
                        </span>
                      </div>
                      <p className="text-[13px] text-[#E5E7EB] break-words leading-snug">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="p-3 border-t border-white/[0.07] space-y-2 bg-[#0B0C10]">
            <div className="flex items-center justify-between gap-1">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSendReaction(emoji)}
                  aria-label={`React ${emoji}`}
                  className="flex-1 py-1 text-sm rounded hover:bg-white/[0.07] active:scale-95 transition-transform"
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
                className="flex-1 min-w-0 px-3 py-2 text-xs text-white placeholder-[#6B7280] bg-[#14161C] border border-white/[0.09] rounded-md focus:outline-none focus:border-[#F97316]"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-[#F97316] hover:bg-[#FB923C] text-[#0B0C0F] transition-colors shrink-0"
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
            <div className="p-3 border-b border-white/[0.08] bg-[#14171F] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#FB923C]">
                <span>Waiting for Approval ({pendingRequests.length})</span>
              </div>
              <div className="space-y-1.5">
                {pendingRequests.map((req) => (
                  <div
                    key={req.requestId}
                    className="flex items-center gap-2 p-2 rounded-md bg-[#0B0C10] border border-white/[0.08]"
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
                    <p className="text-xs font-medium text-white truncate flex-1">{req.userName}</p>
                    <button
                      type="button"
                      onClick={() => onApproveJoin(req.requestId)}
                      title="Allow listener into room"
                      aria-label={`Allow ${req.userName}`}
                      className="w-6 h-6 inline-flex items-center justify-center rounded bg-[#34D399]/20 text-[#34D399] hover:bg-[#34D399] hover:text-[#0B0C0F] transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDenyJoin(req.requestId, false)}
                      title="Decline request"
                      aria-label={`Decline ${req.userName}`}
                      className="w-6 h-6 inline-flex items-center justify-center rounded bg-white/[0.06] text-[#9CA3AF] hover:text-white transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDenyJoin(req.requestId, true)}
                      title="Decline and ban"
                      aria-label={`Ban ${req.userName}`}
                      className="w-6 h-6 inline-flex items-center justify-center rounded bg-[#EF4444]/15 text-[#F87171] hover:bg-[#EF4444] hover:text-white transition-colors"
                    >
                      <Ban className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Admitted Listeners */}
          <div className="divide-y divide-white/[0.05] flex-1">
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
                      <p className="text-[13px] font-medium text-white truncate">
                        {u.name}
                        {u.id === currentUserId ? ' (You)' : ''}
                      </p>
                      {u.isHost && <Crown className="w-3.5 h-3.5 text-[#FB923C] shrink-0" />}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">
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
                        className="w-7 h-7 inline-flex items-center justify-center rounded text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] transition-colors"
                      >
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onKickUser(u.id, true)}
                        title={`Ban ${u.name} from rejoining`}
                        aria-label={`Ban ${u.name}`}
                        className="w-7 h-7 inline-flex items-center justify-center rounded text-[#9CA3AF] hover:text-[#F87171] hover:bg-[#EF4444]/15 transition-colors"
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
            <div className="p-3 border-t border-white/[0.07] bg-[#0B0C10] space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" />
                <span>Room Protection</span>
              </div>

              <button
                type="button"
                onClick={() => onUpdateSettings({ isLocked: !settings.isLocked })}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[#14161C] hover:bg-[#1C1F27] border border-white/[0.08] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[#E5E7EB] font-medium">
                  {settings.isLocked ? (
                    <DoorClosed className="w-3.5 h-3.5 text-[#F87171]" />
                  ) : (
                    <DoorOpen className="w-3.5 h-3.5 text-[#34D399]" />
                  )}
                  <span>Room door</span>
                </span>
                <span
                  className={`whitespace-nowrap font-medium ${
                    settings.isLocked ? 'text-[#F87171]' : 'text-[#9CA3AF]'
                  }`}
                >
                  {settings.isLocked ? 'Locked' : 'Open'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onUpdateSettings({ requireApproval: !settings.requireApproval })}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[#14161C] hover:bg-[#1C1F27] border border-white/[0.08] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[#E5E7EB] font-medium">
                  <UserCheck
                    className={`w-3.5 h-3.5 ${
                      settings.requireApproval ? 'text-[#FB923C]' : 'text-[#9CA3AF]'
                    }`}
                  />
                  <span>Host approval</span>
                </span>
                <span className="text-[#9CA3AF] whitespace-nowrap">
                  {settings.requireApproval ? 'Knock-to-Join' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setEditingPasscode((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[#14161C] hover:bg-[#1C1F27] border border-white/[0.08] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[#E5E7EB] font-medium">
                  <KeyRound
                    className={`w-3.5 h-3.5 ${
                      settings.hasPasscode ? 'text-[#34D399]' : 'text-[#9CA3AF]'
                    }`}
                  />
                  <span>Room passcode</span>
                </span>
                <span
                  className={`whitespace-nowrap ${
                    settings.hasPasscode ? 'text-[#34D399]' : 'text-[#9CA3AF]'
                  }`}
                >
                  {settings.hasPasscode ? 'Protected' : 'None'}
                </span>
              </button>

              {editingPasscode && (
                <form
                  onSubmit={handleSavePasscode}
                  className="p-2 rounded-md bg-[#14161C] border border-white/[0.1] space-y-2"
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
                    className="w-full px-2.5 py-1.5 text-xs text-white placeholder-[#6B7280] bg-[#0B0C10] border border-white/[0.1] rounded focus:outline-none focus:border-[#F97316]"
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
                        className="px-2 py-1 text-[11px] text-[#F87171] hover:bg-white/[0.05] rounded"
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
                      className="px-2 py-1 text-[11px] text-[#9CA3AF] hover:text-white rounded"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[#F97316] hover:bg-[#FB923C] text-[#0B0C0F] rounded"
                    >
                      Save
                    </button>
                  </div>
                </form>
              )}

              <button
                type="button"
                onClick={() => onUpdateSettings({ hostOnlyControls: !settings.hostOnlyControls })}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs bg-[#14161C] hover:bg-[#1C1F27] border border-white/[0.08] rounded-md transition-colors"
              >
                <span className="flex items-center gap-2 text-[#E5E7EB] font-medium">
                  {settings.hostOnlyControls ? (
                    <Lock className="w-3.5 h-3.5 text-[#FB923C]" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5 text-[#9CA3AF]" />
                  )}
                  <span>Playback control</span>
                </span>
                <span className="text-[#9CA3AF] whitespace-nowrap">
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
