import { useEffect, useRef, useState } from 'react';
import {
  Crown,
  ListMusic,
  Lock,
  MessageSquare,
  Play,
  Send,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import {
  DEFAULT_TRACK_ART,
  formatDuration,
  getInitials,
  getPlatformLabel,
} from '../lib/platformMeta';
import type { ChatMessage, RoomSettings, RoomUser, TrackItem } from '../types';

type SidebarTab = 'queue' | 'chat' | 'listeners';

const REACTION_EMOJIS = ['🔥', '🎵', '❤️', '👏', '⚡', '🎧'];

interface RoomSidebarProps {
  queue: TrackItem[];
  currentTrackId: string | null;
  messages: ChatMessage[];
  users: RoomUser[];
  settings: RoomSettings;
  currentUserId: string;
  isHost: boolean;
  canControl: boolean;
  onSelectTrack: (trackId: string) => void;
  onRemoveTrack: (trackId: string) => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onUpdateSettings: (patch: { hostOnlyControls?: boolean; isPublic?: boolean }) => void;
}

export function RoomSidebar({
  queue,
  currentTrackId,
  messages,
  users,
  settings,
  currentUserId,
  isHost,
  canControl,
  onSelectTrack,
  onRemoveTrack,
  onSendChat,
  onSendReaction,
  onUpdateSettings,
}: RoomSidebarProps) {
  const [activeTab, setActiveTab] = useState<SidebarTab>('queue');
  const [chatText, setChatText] = useState('');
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
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'listeners'
                ? 'bg-[#222631] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>People</span>
            <span className="font-mono tabular-nums text-[11px] opacity-70">{users.length}</span>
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

      {/* People & Host Lock */}
      {activeTab === 'listeners' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
          <div className="divide-y divide-white/[0.05] flex-1">
            {users.map((u) => (
              <div key={u.id} className="flex items-center gap-2.5 px-3.5 py-2.5">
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
              </div>
            ))}
          </div>

          {isHost && (
            <div className="p-3 border-t border-white/[0.07] bg-[#0B0C10]">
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
