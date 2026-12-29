<div align="center">
  <img src="public/icon.svg" alt="Soundroom logo" width="64" height="64" />
  <h1>Soundroom</h1>
  <p>
    <strong>Real-time synced listening rooms &amp; live WebRTC desktop audio broadcasts.</strong><br />
    Listen together with friends across YouTube, YouTube Music, Spotify, Apple Music, SoundCloud, and local audio — peer-hosted straight from desktop or via self-hosted relay.
  </p>

  <p>
    <a href="https://github.com/LeonidCharikov/Soundroom/releases/latest">
      <img src="https://img.shields.io/github/v/release/LeonidCharikov/Soundroom?style=flat-square&color=F97316&label=Release" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  </p>

  <br />

  <img src="docs/screenshots/synced-playback.png" alt="Soundroom real-time synced playback" width="100%" />
</div>

---

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/home-directory.png" alt="Soundroom Rooms Directory" width="100%" />
      <p align="center"><sub><strong>Rooms Directory &amp; Peer Hosting</strong> — Host a room directly from desktop or join a friend by room code.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/room-stage.png" alt="Soundroom Room Stage and Media Search" width="100%" />
      <p align="center"><sub><strong>Room Stage &amp; Media Search</strong> — Search YouTube, YT Music, Apple Music, and Spotify, or start a live WebRTC broadcast.</sub></p>
    </td>
  </tr>
</table>

---

## Features

- **Real-Time Playback Sync** — Play, pause, seek, and skip stay tightly synchronized across everyone in the room, whether using the player controls, bottom dock scrubber, or keyboard shortcuts.
- **Zero-Setup Peer Hosting + Relay Fallback** — Desktop users can host rooms peer-to-peer with a single room code (no server required), or connect through a self-hosted Express/WebSocket relay server. Web clients can seamlessly join desktop peer-hosted rooms.
- **Live WebRTC Desktop Audio** — Broadcast system audio, app/tab audio, or microphone input directly to listeners with low-latency stereo WebRTC streams—no external music accounts needed for listeners.
- **Room Protection & Access Control** — Built-in room security designed for open-source safety:
  - 8-character room codes &amp; optional **Room Passcode** (salted `scrypt` hashing + brute-force lockout)
  - **Lock Room** to prevent new joins at any time
  - **Host Approval** knock-to-join waiting lobby (approve, deny, or ban)
  - **Host-Only Playback Controls** toggle &amp; one-click **Kick / Ban** (immediately drops active WebRTC peers)
  - Cryptographic host verification to prevent host impersonation
- **Secret-Free Spotify PKCE** — Connect Spotify with only a public Client ID (zero client secrets embedded in open-source builds) to browse your playlists/liked songs and use synced Spotify Premium Web Playback SDK.
- **Profiles, Chat &amp; Live Reactions** — Custom display names, uploaded profile avatars visible across the People list and room chat, plus floating emoji reactions.
- **Native Desktop App with Auto-Updates** — Built with Tauri v2 and Rust, featuring a frameless custom window titlebar and signed GitHub Releases updater.

---

## Supported Media Sources

| Platform | Sync Capability | Notes |
| --- | --- | --- |
| **YouTube &amp; YouTube Music** | Full Real-Time Sync | Built-in search, synced play/pause/seek, and shared queue |
| **Live WebRTC Audio** | Live Stereo Stream | Stream desktop/tab audio or mic input directly to the room |
| **Local Audio Uploads** | Full Real-Time Sync | Upload MP3, WAV, OGG, FLAC, or M4A tracks to play together |
| **Spotify** | SDK Sync (Premium) / Embed | Secret-free PKCE OAuth with playlist &amp; liked songs browser |
| **Apple Music** | Synced Preview / Embed | Built-in catalog search with synced preview or Apple embed |
| **SoundCloud** | Shared Embed | Paste any SoundCloud track or set URL directly into the queue |

---

## Download

Pre-built desktop installers are published on the [**Releases**](https://github.com/LeonidCharikov/Soundroom/releases/latest) page.

- **Windows** — `.exe` (NSIS) / `.msi`
- **macOS** — `.dmg`
- **Linux** — `.AppImage` / `.deb`

---

## Spotify PKCE Setup (Optional)

Soundroom uses **OAuth 2.0 PKCE**, so no client secret is ever needed:

1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard).
2. Copy the **Redirect URI** shown inside Soundroom's **Spotify PKCE** modal and add it to your Spotify app settings.
3. Paste your public **Client ID** into Soundroom and click **Connect**.
4. *(Sharing with friends)* If your Spotify app is in Development Mode, add your friends' Spotify emails under **Settings → User Management** in the Spotify Developer Dashboard (up to 25 users).

---

## Development

### Prerequisites

- **Node.js** 20+
- **Rust** &amp; **Tauri v2** prerequisites *(only required for desktop builds)*

### Run Locally (Web + Relay Server)

```bash
git clone https://github.com/LeonidCharikov/Soundroom.git
cd Soundroom
npm install
npm run dev
```

The development server runs at `http://localhost:3000`.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + WebSocket relay server with Vite middleware |
| `npm run build` | Build production frontend bundle (`dist/`) |
| `npm run lint` | Run TypeScript type checks (`tsc --noEmit`) |
| `npm start` | Run production server (`node server.ts`) |

### Desktop App (Tauri v2)

```bash
# Run desktop app in development mode
npx tauri dev

# Build native desktop installer
npx tauri build
```

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite 8, Lucide Icons
- **Desktop:** Tauri v2, Rust
- **Realtime &amp; Networking:** PeerJS (WebRTC DataChannels &amp; P2P hosting), native WebRTC MediaStreams, Express + `ws` WebSockets
