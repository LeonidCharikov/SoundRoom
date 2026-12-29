export type MediaPlatform =
  | 'youtube'
  | 'youtube_music'
  | 'spotify'
  | 'apple_music'
  | 'soundcloud'
  | 'local_audio'
  | 'radio';

export type SyncCapability = 'full_sync' | 'sdk_or_embed' | 'preview_and_embed' | 'embed_sync';

export interface TrackItem {
  id: string;
  platform: MediaPlatform;
  title: string;
  artist: string;
  artworkUrl: string | null;
  sourceUrl: string;
  externalId: string;
  embedUrl: string | null;
  spotifyUri: string | null;
  audioUrl: string | null;
  durationSec: number | null;
  syncCapability: SyncCapability;
  addedByUserId: string;
  addedByName: string;
  addedAtMs: number;
}

export interface PlaybackState {
  currentTrackId: string | null;
  isPlaying: boolean;
  positionSec: number;
  updatedAtMs: number;
}

export interface LiveStreamInfo {
  streamerUserId: string;
  streamerName: string;
  sourceLabel: string;
  hasVideo: boolean;
  startedAtMs: number;
}

export interface RoomUser {
  id: string;
  name: string;
  avatarUrl?: string | null;
  accentColor: string;
  isHost: boolean;
  spotifyConnected: boolean;
  joinedAtMs: number;
}

export interface ChatMessage {
  id: string;
  userId: string;
  userName: string;
  avatarUrl?: string | null;
  accentColor: string;
  text: string;
  kind: 'user' | 'system';
  createdAtMs: number;
}

export interface RoomReaction {
  id: string;
  emoji: string;
  userName: string;
  createdAtMs: number;
}

export interface RoomSettings {
  name: string;
  isPublic: boolean;
  hostOnlyControls: boolean;
  isLocked: boolean;
  hasPasscode: boolean;
  requireApproval: boolean;
}

export interface PendingJoinRequest {
  requestId: string;
  userId: string;
  userName: string;
  avatarUrl?: string | null;
  requestedAtMs: number;
}

export interface RoomState {
  code: string;
  settings: RoomSettings;
  hostUserId: string;
  users: RoomUser[];
  queue: TrackItem[];
  playback: PlaybackState;
  liveStream: LiveStreamInfo | null;
  messages: ChatMessage[];
  serverTimeMs: number;
}

export interface PublicRoomSummary {
  code: string;
  name: string;
  listenerCount: number;
  currentTrackTitle: string | null;
  currentTrackArtist: string | null;
  currentTrackPlatform: MediaPlatform | null;
  artworkUrl: string | null;
  hasLiveStream: boolean;
  liveStreamerName: string | null;
  hasPasscode?: boolean;
  isLocked?: boolean;
  requireApproval?: boolean;
}

export interface ResolvedMediaDraft {
  platform: MediaPlatform;
  title: string;
  artist: string;
  artworkUrl: string | null;
  sourceUrl: string;
  externalId: string;
  embedUrl: string | null;
  spotifyUri: string | null;
  audioUrl: string | null;
  durationSec: number | null;
  syncCapability: SyncCapability;
}

export interface SpotifyAuthStatus {
  clientId: string;
  defaultClientId: string;
  connected: boolean;
  displayName: string | null;
  product: string | null;
  redirectUri: string;
}

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  owner: string;
  trackCount: number;
  artworkUrl: string | null;
}

export interface WebRtcSignalPayload {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export type ClientWsMessage =
  | {
      type: 'room:join';
      roomCode: string;
      roomName?: string;
      isPublic?: boolean;
      userId: string;
      userName: string;
      avatarUrl?: string | null;
      spotifyConnected: boolean;
      passcode?: string;
      hostToken?: string;
    }
  | {
      type: 'user:update';
      userName?: string;
      avatarUrl?: string | null;
      spotifyConnected?: boolean;
    }
  | {
      type: 'queue:add';
      track: ResolvedMediaDraft;
      playImmediately?: boolean;
    }
  | {
      type: 'queue:remove';
      trackId: string;
    }
  | {
      type: 'queue:select';
      trackId: string;
    }
  | {
      type: 'queue:next';
      endedTrackId?: string;
    }
  | {
      type: 'queue:prev';
    }
  | {
      type: 'playback:update';
      isPlaying: boolean;
      positionSec: number;
      trackId?: string;
    }
  | {
      type: 'room:settings';
      hostOnlyControls?: boolean;
      name?: string;
      isPublic?: boolean;
      isLocked?: boolean;
      requireApproval?: boolean;
      passcode?: string | null;
    }
  | {
      type: 'room:kick';
      targetUserId: string;
      ban?: boolean;
    }
  | {
      type: 'room:approve_join';
      requestId: string;
    }
  | {
      type: 'room:deny_join';
      requestId: string;
      ban?: boolean;
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'reaction:send';
      emoji: string;
    }
  | {
      type: 'sync:ping';
      clientTimeMs: number;
    }
  | {
      type: 'webrtc:start';
      sourceLabel: string;
      hasVideo: boolean;
    }
  | {
      type: 'webrtc:stop';
    }
  | {
      type: 'webrtc:request_offer';
    }
  | {
      type: 'webrtc:offer';
      toUserId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'webrtc:answer';
      toUserId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'webrtc:ice';
      toUserId: string;
      candidate: RTCIceCandidateInit;
    };

export type ServerWsMessage =
  | {
      type: 'room:state';
      state: RoomState;
    }
  | {
      type: 'room:host_token';
      roomCode: string;
      hostToken: string;
    }
  | {
      type: 'room:auth_required';
      roomCode: string;
      reason: 'passcode' | 'invalid_passcode' | 'rate_limited';
      message: string;
    }
  | {
      type: 'room:waiting_approval';
      roomCode: string;
      message: string;
    }
  | {
      type: 'room:rejected';
      roomCode: string;
      reason: 'locked' | 'denied' | 'banned' | 'full' | 'not_found';
      message: string;
    }
  | {
      type: 'room:kicked';
      roomCode: string;
      banned: boolean;
      message: string;
    }
  | {
      type: 'room:pending_requests';
      requests: PendingJoinRequest[];
    }
  | {
      type: 'room:users';
      users: RoomUser[];
      hostUserId: string;
    }
  | {
      type: 'queue:updated';
      queue: TrackItem[];
      playback: PlaybackState;
      serverTimeMs: number;
    }
  | {
      type: 'playback:sync';
      playback: PlaybackState;
      serverTimeMs: number;
    }
  | {
      type: 'room:settings_updated';
      settings: RoomSettings;
    }
  | {
      type: 'chat:message';
      message: ChatMessage;
    }
  | {
      type: 'reaction:burst';
      reaction: RoomReaction;
    }
  | {
      type: 'sync:pong';
      clientTimeMs: number;
      serverTimeMs: number;
    }
  | {
      type: 'webrtc:stream_updated';
      liveStream: LiveStreamInfo | null;
    }
  | {
      type: 'webrtc:peer_join';
      fromUserId: string;
      fromUserName: string;
    }
  | {
      type: 'webrtc:offer';
      fromUserId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'webrtc:answer';
      fromUserId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'webrtc:ice';
      fromUserId: string;
      candidate: RTCIceCandidateInit;
    }
  | {
      type: 'error';
      message: string;
    };
