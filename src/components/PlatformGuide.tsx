import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Disc3,
  ExternalLink,
  Headphones,
  Keyboard,
  Link2,
  MonitorUp,
  Music,
  Radio,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { SpotifyAuthStatus } from '../types';

export type GuideTopicId =
  | 'cross-platform'
  | 'webrtc'
  | 'youtube'
  | 'spotify'
  | 'apple'
  | 'soundcloud-local';

interface PlatformGuideProps {
  mode: 'page' | 'modal';
  initialTopic?: GuideTopicId;
  inRoom: boolean;
  spotifyAuth: SpotifyAuthStatus;
  onClose?: () => void;
  onOpenSpotifyModal: () => void;
  onOpenCreateModal: () => void;
}

interface GuideStep {
  title: string;
  detail: string;
}

const TOPICS: { id: GuideTopicId; label: string; shortLabel: string; icon: typeof Radio }[] = [
  {
    id: 'cross-platform',
    label: 'Two Users, Different Platforms',
    shortLabel: 'Cross-Platform',
    icon: Users,
  },
  {
    id: 'webrtc',
    label: 'WebRTC Desktop Stream',
    shortLabel: 'Live WebRTC',
    icon: Radio,
  },
  {
    id: 'youtube',
    label: 'YouTube & YouTube Music',
    shortLabel: 'YouTube',
    icon: Disc3,
  },
  {
    id: 'spotify',
    label: 'Spotify (PKCE)',
    shortLabel: 'Spotify',
    icon: Headphones,
  },
  {
    id: 'apple',
    label: 'Apple Music',
    shortLabel: 'Apple Music',
    icon: Music,
  },
  {
    id: 'soundcloud-local',
    label: 'SoundCloud & Local Files',
    shortLabel: 'SoundCloud & Files',
    icon: Upload,
  },
];

const COMPATIBILITY_ROWS = [
  {
    platform: 'WebRTC Live Stream',
    listenerAccount: 'None needed',
    syncType: 'Live stereo audio (real-time)',
    nonUserExperience: 'Hears full song from ANY app the host plays (Spotify, Apple, Tidal, VLC)',
  },
  {
    platform: 'YouTube / YT Music',
    listenerAccount: 'None needed',
    syncType: 'Full video & timestamp sync',
    nonUserExperience: 'Full track plays in sync automatically for everyone',
  },
  {
    platform: 'Local Audio Files',
    listenerAccount: 'None needed',
    syncType: 'Full audio & timestamp sync',
    nonUserExperience: 'MP3/WAV/FLAC streams directly in full sync to all listeners',
  },
  {
    platform: 'Spotify (Queue)',
    listenerAccount: 'Premium for full SDK sync',
    syncType: 'Full SDK sync / Embed fallback',
    nonUserExperience: 'Non-Spotify users see the Spotify Embed (preview) — use WebRTC for full audio',
  },
  {
    platform: 'Apple Music (Queue)',
    listenerAccount: 'None for 30s synced preview',
    syncType: 'Synced 30s preview / Embed',
    nonUserExperience: 'Everyone hears synced 30s preview; switch to WebRTC for full Apple playback',
  },
  {
    platform: 'SoundCloud (Queue)',
    listenerAccount: 'None needed',
    syncType: 'Embedded player',
    nonUserExperience: 'Plays in the shared room stage via SoundCloud embed',
  },
];

function StepList({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li
          key={step.title}
          className="flex items-start gap-3.5 p-3.5 rounded-lg bg-[#0B0C10] border border-white/[0.07]"
        >
          <span className="w-6 h-6 rounded-md bg-[#1F232C] text-[#FB923C] font-mono text-xs font-semibold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
            {index + 1}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold text-white">{step.title}</p>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">{step.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function PlatformGuide({
  mode,
  initialTopic = 'cross-platform',
  inRoom,
  spotifyAuth,
  onClose,
  onOpenSpotifyModal,
  onOpenCreateModal,
}: PlatformGuideProps) {
  const [activeTopic, setActiveTopic] = useState<GuideTopicId>(initialTopic);

  const content = (
    <div className="flex flex-col h-full min-h-0 bg-[#0F1116]">
      {/* Guide Header */}
      <div className="shrink-0 px-6 py-4 border-b border-white/[0.08] bg-[#111319] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen className="w-4 h-4 text-[#F97316] shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-base font-semibold text-white truncate">
              Platform Guide & Cross-Platform Listening
            </h1>
            <p className="text-xs text-[#9CA3AF] truncate">
              Step-by-step setup for every music source and how mixed-platform rooms work together.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!inRoom && (
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="px-3 py-1.5 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-md transition-colors whitespace-nowrap"
            >
              Create Room
            </button>
          )}
          {mode === 'modal' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close guide"
              className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body: Left Topic List + Right Detail Pane */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* Topic Selector */}
        <nav
          aria-label="Platform guide topics"
          className="md:w-[228px] shrink-0 border-b md:border-b-0 md:border-r border-white/[0.08] bg-[#0D0E12] p-2.5 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto"
        >
          {TOPICS.map((topic) => {
            const Icon = topic.icon;
            const active = activeTopic === topic.id;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => setActiveTopic(topic.id)}
                className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap md:whitespace-normal text-left shrink-0 ${
                  active
                    ? 'bg-[#1A1D24] text-white'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#F97316]' : 'text-[#6B7280]'}`}
                />
                <span className="md:hidden">{topic.shortLabel}</span>
                <span className="hidden md:inline">{topic.label}</span>
              </button>
            );
          })}

          <div className="hidden md:block mt-auto pt-4 px-2 space-y-2 border-t border-white/[0.06]">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#9CA3AF]">
              <Keyboard className="w-3.5 h-3.5 text-[#6B7280]" />
              <span>Room Shortcuts</span>
            </div>
            <div className="space-y-1.5 text-[11px] text-[#9CA3AF]">
              <div className="flex items-center justify-between gap-2">
                <span>Play / Pause</span>
                <kbd className="px-1.5 py-0.5 font-mono text-[10px] text-[#E5E7EB] bg-[#14171F] border border-white/[0.08] rounded">
                  Space
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Mute audio</span>
                <kbd className="px-1.5 py-0.5 font-mono text-[10px] text-[#E5E7EB] bg-[#14171F] border border-white/[0.08] rounded">
                  M
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Next / Prev</span>
                <kbd className="px-1.5 py-0.5 font-mono text-[10px] text-[#E5E7EB] bg-[#14171F] border border-white/[0.08] rounded">
                  Shift+N / P
                </kbd>
              </div>
            </div>
          </div>
        </nav>

        {/* Scrollable Topic Content */}
        <div className="flex-1 min-w-0 overflow-y-auto p-6">
          <div className="max-w-3xl space-y-6">
            {activeTopic === 'cross-platform' && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#FB923C]">Mixed-Platform Rooms</p>
                  <h2 className="font-display text-xl font-bold text-white">
                    Yes — two users on different platforms can play in the same room
                  </h2>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Friends using Spotify, Apple Music, YouTube Music, SoundCloud, or local files
                    can all share one Soundroom session. Depending on whether everyone has the same
                    subscription, there are two ways to listen together:
                  </p>
                </div>

                {/* Two Core Strategies */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="p-4 rounded-xl bg-[#14171F] border border-white/[0.08] space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Radio className="w-4 h-4 text-[#F97316] shrink-0" />
                      <span>1. Take turns with Live WebRTC (Best for different subscriptions)</span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Example: User A has <strong className="text-[#E5E7EB]">Spotify</strong> and
                      User B has <strong className="text-[#E5E7EB]">Apple Music</strong>. User A
                      clicks <strong className="text-[#E5E7EB]">Stream Desktop Audio</strong> and
                      plays full Spotify tracks—User B hears everything live with zero Spotify
                      account. When User B wants to play from Apple Music, User A stops streaming
                      and User B starts their WebRTC broadcast.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTopic('webrtc')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#FB923C] hover:text-white transition-colors"
                    >
                      <span>See WebRTC setup steps</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-4 rounded-xl bg-[#14171F] border border-white/[0.08] space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Link2 className="w-4 h-4 text-[#F97316] shrink-0" />
                      <span>2. Mix links in one Shared Queue</span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Anyone in the room can queue YouTube, YouTube Music, Spotify, Apple Music,
                      SoundCloud, or MP3 files into the same playlist. Tracks play in order:
                      YouTube and uploaded files play in full sync for everyone automatically, while
                      Spotify and Apple links use synced SDK/previews or embedded players.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTopic('youtube')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#FB923C] hover:text-white transition-colors"
                    >
                      <span>See Queue & YouTube guide</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Cross-Platform Compatibility Matrix */}
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-white">
                    What every listener hears by platform
                  </h3>
                  <div className="rounded-xl border border-white/[0.08] overflow-hidden bg-[#14171F]">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-white/[0.08] bg-[#111319] text-[#9CA3AF]">
                            <th className="py-2.5 px-3.5 font-medium">Source</th>
                            <th className="py-2.5 px-3.5 font-medium">Listener Account</th>
                            <th className="py-2.5 px-3.5 font-medium">What Listeners Hear</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {COMPATIBILITY_ROWS.map((row) => (
                            <tr key={row.platform} className="hover:bg-white/[0.02]">
                              <td className="py-2.5 px-3.5 font-medium text-white whitespace-nowrap">
                                {row.platform}
                              </td>
                              <td className="py-2.5 px-3.5 text-[#D1D5DB] whitespace-nowrap">
                                {row.listenerAccount}
                              </td>
                              <td className="py-2.5 px-3.5 text-[#9CA3AF] leading-relaxed">
                                {row.nonUserExperience}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Practical Tip */}
                <div className="p-4 rounded-xl bg-[#14171F] border border-white/[0.08] space-y-1.5">
                  <p className="text-xs font-semibold text-white">
                    Tip for taking turns as DJ in the same room
                  </p>
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">
                    Open the <strong className="text-[#E5E7EB]">People</strong> tab in the right
                    inspector and make sure{' '}
                    <strong className="text-[#E5E7EB]">Host-Only Controls</strong> is turned off.
                    Then either user can queue tracks, skip songs, or take over the WebRTC desktop
                    audio stream whenever they want to play from their own music app.
                  </p>
                </div>
              </>
            )}

            {activeTopic === 'webrtc' && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#FB923C]">Universal Stereo Audio</p>
                  <h2 className="font-display text-xl font-bold text-white">
                    Live WebRTC Desktop, Tab & Audio Input Streaming
                  </h2>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Stream stereo audio directly from your computer to everyone in the room with
                    low-latency peer-to-peer WebRTC. Works with Spotify Desktop, Apple Music, Tidal,
                    YouTube Music, browser tabs, DJ apps, or virtual audio cables.
                  </p>
                </div>

                <StepList
                  steps={[
                    {
                      title: 'Enter or create a room and invite your friends',
                      detail:
                        'Click Copy Invite in the top titlebar (or share the room code from the sidebar) so everyone is inside the same room.',
                    },
                    {
                      title: 'Click "Stream Desktop Audio" in the room toolbar',
                      detail:
                        'You can also open the Live WebRTC tab below the stage and choose "Share Desktop / Tab Audio".',
                    },
                    {
                      title: 'Select your music tab or screen and enable audio sharing',
                      detail:
                        'In the system picker, pick the browser tab (e.g., Spotify Web, YouTube Music) or Entire Screen, and make sure "Also share tab audio" or "Share system audio" is checked.',
                    },
                    {
                      title: 'Optional: Use "Audio Input" for virtual cables or mixers',
                      detail:
                        'If you route your desktop player (Spotify, Apple Music, Rekordbox, Serato) through VB-Cable (Windows) or BlackHole (macOS), click "Audio Input" to stream pure studio stereo audio without screen capture.',
                    },
                    {
                      title: 'Switch back or hand off anytime',
                      detail:
                        'Click "Stop WebRTC" in the toolbar or bottom player dock when finished. Listeners can adjust their own volume independently in the bottom dock.',
                    },
                  ]}
                />

                <div className="p-4 rounded-xl bg-[#14171F] border border-white/[0.08] flex items-start gap-3">
                  <MonitorUp className="w-4 h-4 text-[#FB923C] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">
                    <strong className="text-white">Best browser support:</strong> Chrome, Edge, and
                    Chromium desktop PWAs support both browser-tab audio and Windows system audio
                    capture natively. On macOS, select a browser tab or route desktop apps via
                    BlackHole into <strong className="text-[#E5E7EB]">Audio Input</strong>.
                  </p>
                </div>
              </>
            )}

            {activeTopic === 'youtube' && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#FB923C]">Full Sync · Zero Login</p>
                  <h2 className="font-display text-xl font-bold text-white">
                    YouTube & YouTube Music
                  </h2>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    YouTube and YouTube Music links play full songs and videos in synchronized
                    real-time across every listener in the room—no account login required.
                  </p>
                </div>

                <StepList
                  steps={[
                    {
                      title: 'Copy any YouTube or YouTube Music link',
                      detail:
                        'Supports youtube.com/watch?v=..., youtu.be/..., music.youtube.com/watch?v=..., and Shorts links.',
                    },
                    {
                      title: 'Open the "Paste Link" tab below the stage',
                      detail:
                        'Paste the URL into the input box and click "Add to Queue" to line it up next, or "Play Now" to start immediately.',
                    },
                    {
                      title: 'Control playback together from the bottom dock',
                      detail:
                        'Play, pause, seek along the timeline, or skip tracks. Every listener automatically syncs to the shared room clock.',
                    },
                    {
                      title: 'Fix autoplay blocks with one click',
                      detail:
                        'If a listener joins mid-song and their browser blocks autoplay, they simply click "Join Live Audio" on the stage or the Resync icon in the bottom dock.',
                    },
                  ]}
                />
              </>
            )}

            {activeTopic === 'spotify' && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#FB923C]">Secret-Free OAuth 2.0 PKCE</p>
                  <h2 className="font-display text-xl font-bold text-white">
                    Spotify Setup & Synced Playback
                  </h2>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Soundroom uses <strong className="text-white">OAuth 2.0 PKCE</strong> so only a
                    public Client ID is needed—no Client Secret is ever stored or exposed.
                  </p>
                </div>

                <StepList
                  steps={[
                    {
                      title: 'Create a free Spotify App (one-time setup)',
                      detail:
                        'Open developer.spotify.com/dashboard, create an app, copy its public Client ID, and add your Soundroom Redirect URI (found inside Spotify PKCE settings). Enable the Web Playback SDK checkbox.',
                    },
                    {
                      title: 'Connect via the bottom-left Spotify PKCE button',
                      detail:
                        'Click "Spotify PKCE" in the sidebar footer, paste your public Client ID, and click "Continue with Spotify (PKCE)".',
                    },
                    {
                      title: 'Search Spotify or paste Spotify links',
                      detail:
                        'Once connected, open "Search Music" -> "Spotify" to search tracks directly, or paste any open.spotify.com/track/... link in "Paste Link".',
                    },
                    {
                      title: 'Premium vs. Free / Non-Spotify friends',
                      detail:
                        'Spotify Premium users get full timestamp-synced playback via the Live SDK. Friends without Spotify see the Spotify Embed—or you can stream full Spotify audio to them via Live WebRTC.',
                    },
                  ]}
                />

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onOpenSpotifyModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors"
                  >
                    {spotifyAuth.connected ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Manage Spotify PKCE ({spotifyAuth.displayName || 'Connected'})</span>
                      </>
                    ) : (
                      <span>Open Spotify PKCE Setup</span>
                    )}
                  </button>
                  <a
                    href="https://developer.spotify.com/dashboard"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D25] hover:bg-[#232732] border border-white/[0.08] rounded-lg transition-colors"
                  >
                    <span>Spotify Developer Dashboard</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </>
            )}

            {activeTopic === 'apple' && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#FB923C]">Instant Search · Zero Login</p>
                  <h2 className="font-display text-xl font-bold text-white">Apple Music</h2>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Search Apple Music’s catalog directly inside any room or paste an Apple Music
                    song/album link with no login required.
                  </p>
                </div>

                <StepList
                  steps={[
                    {
                      title: 'Search Apple Music directly in the room',
                      detail:
                        'Open the "Search Music" tab below the stage, keep "Apple Music" selected, type any song or artist, and click "Queue" or "Play".',
                    },
                    {
                      title: 'Or paste an Apple Music link',
                      detail:
                        'Copy any music.apple.com song or album URL and paste it in the "Paste Link" tab.',
                    },
                    {
                      title: 'Switch between Synced Preview and Apple Embed',
                      detail:
                        'By default, everyone hears a fully synchronized 30-second audio preview. Apple Music subscribers can click "Apple Embed" in the stage header to play via Apple’s official embed.',
                    },
                    {
                      title: 'Want full-length Apple Music songs for non-Apple friends?',
                      detail:
                        'Play Apple Music in a browser tab or desktop app and click "Stream Desktop Audio" (Live WebRTC) so everyone hears full tracks in real time.',
                    },
                  ]}
                />
              </>
            )}

            {activeTopic === 'soundcloud-local' && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#FB923C]">
                    Independent & Direct Room Audio
                  </p>
                  <h2 className="font-display text-xl font-bold text-white">
                    SoundCloud & Local Audio Files
                  </h2>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Share SoundCloud tracks/sets via links, or upload your own MP3, WAV, M4A, OGG,
                    or FLAC files for full-length synchronized playback across the whole room.
                  </p>
                </div>

                <StepList
                  steps={[
                    {
                      title: 'Queue SoundCloud links',
                      detail:
                        'Copy any soundcloud.com track or playlist URL, open "Paste Link", and add it to the shared room queue.',
                    },
                    {
                      title: 'Upload local audio files (up to 15 MB)',
                      detail:
                        'Open the "Upload Audio" tab and drag & drop an MP3, WAV, M4A, OGG, or FLAC file (or click "Choose Audio File").',
                    },
                    {
                      title: 'Full real-time sync for every listener',
                      detail:
                        'Uploaded files stream directly from your room session—everyone hears the exact full audio file in sync with play, pause, and scrubber controls.',
                    },
                  ]}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (mode === 'modal') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Platform Guide"
      >
        <div className="w-full max-w-4xl h-[82vh] rounded-xl border border-white/[0.1] overflow-hidden shadow-2xl">
          {content}
        </div>
      </div>
    );
  }

  return <div className="flex-1 min-w-0 h-full overflow-hidden">{content}</div>;
}
