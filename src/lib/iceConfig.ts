/**
 * Shared WebRTC ICE server configuration for both PeerJS room connections
 * and live WebRTC desktop audio broadcasts across different networks/NATs.
 */
export function getRtcConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:openrelay.metered.ca:80' },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turn:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ];

  // Optional custom TURN server provided at build time for self-hosted deployments
  const customTurnUrl =
    typeof import.meta.env?.VITE_TURN_URL === 'string' ? import.meta.env.VITE_TURN_URL.trim() : '';
  const customTurnUser =
    typeof import.meta.env?.VITE_TURN_USERNAME === 'string'
      ? import.meta.env.VITE_TURN_USERNAME.trim()
      : '';
  const customTurnCred =
    typeof import.meta.env?.VITE_TURN_CREDENTIAL === 'string'
      ? import.meta.env.VITE_TURN_CREDENTIAL.trim()
      : '';

  if (customTurnUrl) {
    iceServers.unshift({
      urls: customTurnUrl
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean),
      ...(customTurnUser ? { username: customTurnUser } : {}),
      ...(customTurnCred ? { credential: customTurnCred } : {}),
    });
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}
