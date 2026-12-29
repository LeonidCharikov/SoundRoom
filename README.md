<div align="center">
  <img src="public/icon.svg" alt="Soundroom logo" width="64" height="64" />
  <h1>Soundroom</h1>
  <p>
    <strong>Real-time synced listening rooms, global live radio &amp; audio-only WebRTC broadcasts.</strong><br />
    Listen together with friends across YouTube, YouTube Music, Live Radio, Spotify, Apple Music, SoundCloud, Mini Web Players, and local audio — peer-hosted straight from desktop or via self-hosted relay.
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

  <img src="docs/screenshots/synced-playback.png" alt="Soundroom real-time synced playback with expandable stage and music search" width="100%" />
</div>

---

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/radio-stations.png" alt="Soundroom Live Global Radio Directory" width="100%" />
      <p align="center"><sub><strong>Live Global Radio Directory</strong> — Tune HTTPS radio stations worldwide with country flags, genre filters, and collapsible quick chips.</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/room-stage.png" alt="Soundroom Search-First Workspace and Compact Now Playing" width="100%" />
      <p align="center"><sub><strong>Search-First Background Workspace</strong> — Compact collapsible Now Playing banner, instant <code>/</code> or <code>Ctrl+K</code> search focus, and tabbed Queue / Chat / People drawer.</sub></p>
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <img src="docs/screenshots/home-directory.png" alt="Soundroom Rooms Directory" width="100%" />
      <p align="center"><sub><strong>Rooms Directory &amp; Peer Hosting</strong> — Host a room directly from desktop, rejoin your last session in one click, or join a friend by room code.</sub></p>
    </td>
  </tr>
</table>

---

## Features

- **Search-First Background Listening UI** — Compact, collapsible **Now Playing** banner by default so music search and live radio fill the workspace, with instant `/` or `Ctrl+K` / `Cmd+K` search focus, unread badges on the Chat tab, and a persistent high-contrast bottom transport dock.
- **Real-Time Playback Sync** — Play, pause, seek, and skip stay tightly synchronized across everyone in the room, whether using the player controls, bottom dock scrubber, or keyboard shortcuts.
- **Live Global Radio Stations** — Built-in directory of HTTPS radio streams filterable by 40+ countries (with flags) and 20+ genres, ready to queue or play live for the entire room.
- **Audio-Only WebRTC Desktop Streaming** — Broadcast desktop, app, Mini Web Player, or browser tab audio in pure stereo Opus (~128 kbps). Screen video is dropped immediately after picking a source so nobody sees your screen and zero video bandwidth is used.
- **Mini Web Players (Desktop)** — Launch Apple Music, Spotify, YouTube Music, SoundCloud, TIDAL, or Deezer in clean, isolated floating Tauri windows with your own saved login session and optional **Always on Top** pinning.
- **Zero-Setup Peer Hosting + Relay Fallback** — Desktop users can host rooms peer-to-peer with a single room code (no server required), or connect through a self-hosted Express/WebSocket relay server. Web clients can seamlessly join desktop peer-hosted rooms.
- **Room Protection &amp; Access Control** — Built-in room security designed for open-source safety:
  - 8-character room codes &amp; optional **Room Passcode** (salted `scrypt` hashing + brute-force lockout)
  - **Lock Room** to prevent new joins at any time
  - **Host Approval** knock-to-join waiting lobby (approve, deny, or ban)
  - **Host-Only Playback Controls** toggle &amp; one-click **Kick / Ban** (immediately drops active WebRTC peers)
  - Cryptographic host verification to prevent host impersonation
- **Secret-Free Spotify PKCE** — Connect Spotify with only a public Client ID (zero client secrets embedded in open-source builds) to browse your playlists/liked songs and use synced Spotify Premium Web Playback SDK.
- **Profiles, Chat, Reactions &amp; Themes** — Custom display names, uploaded profile avatars, live emoji reactions, and 4 selectable themes in Settings (**Dark Studio**, **Light Studio**, **OLED Black**, and **Midnight Slate**).
- **Native Desktop App with Auto-Updates** — Built with Tauri v2 and Rust, featuring a frameless custom window titlebar and signed GitHub Releases updater.

---

## Supported Media Sources

| Platform | Sync Capability | Notes |
| --- | --- | --- |
| **YouTube &amp; YouTube Music** | Full Real-Time Sync | Built-in search, synced play/pause/seek, and collapsible video stage |
| **Live Global Radio** | Live Room Stream | Country-flag &amp; genre-filtered HTTPS radio stations |
| **Live WebRTC Audio** | Audio-Only Stereo Stream | Pure ~128 kbps stereo desktop/tab/mic audio with zero video traffic |
| **Mini Web Players** | Native Window + WebRTC | Isolated desktop windows for Apple Music, Spotify, YT Music, TIDAL, Deezer &amp; SoundCloud |
| **Spotify** | SDK Sync (Premium) / Embed | Secret-free PKCE OAuth with playlist &amp; liked songs browser |
| **Apple Music** | Synced Preview / Mini Player | Built-in catalog search + full account playback via Mini Web Player |
| **SoundCloud &amp; Local Audio** | Shared Embed / Synced Upload | Paste SoundCloud links or upload MP3, WAV, OGG, FLAC, and M4A tracks |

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
