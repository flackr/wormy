# AGENTS.md

Guidance for AI coding agents and developers working on **Wormy**.

## Project Overview

Wormy is a real-time multiplayer snake/worm game built with vanilla JavaScript, HTML5 Canvas, and WebRTC peer-to-peer networking powered by **Lobby** (`https://lobby.serializer.ca`).

- **Live site:** `https://flackr.github.io/wormy/` (deployed directly from the `gh-pages` branch — no build step).
- **Lobby SDK:** Loaded via `<script src="https://lobby.serializer.ca/lobby.min.js"></script>` in `index.html` (exposes the global `lobby` namespace).
- **Architecture:** Pure client-side static PWA. There is no dedicated Wormy backend server — whichever peer Lobby elects as the room's **broadcaster** runs `wormy.Server` locally in the browser and relays game simulation events over Lobby's `PeerMesh`.

---

## Project Structure

```text
.
├── index.html            # App shell, dialogs (lobby, instructions, controls), canvas, HUD & templates
├── css/
│   └── wormy.css         # Responsive desktop & mobile touch D-pad styling
├── js/
│   ├── wormy-levels.js   # 80x50 level layouts (8 levels, 3 vertical layers: underground/surface/unused)
│   ├── wormy-common.js   # Deterministic Game simulation, rollback buffer, Lobby transport adapters
│   ├── wormy-server.js   # Authoritative broadcaster host (food spawning, level progression, client sync)
│   ├── wormy-client.js   # Lobby auth/rooms, broadcaster failover, Canvas renderer, input & turn queue
│   └── main.js           # Service worker registration
├── gfx/
│   └── wormy.png         # Sprite sheet dynamically recolored per player at startup
├── manifest.json         # PWA manifest
├── sw.js                 # Cache-first service worker (MUST bump CACHE_VERSION on asset edits!)
└── icon_*.png / favicon.ico
```

---

## Lobby Integration

### Client Initialization & Query Parameters
`js/wormy-client.js` initializes a single `lobby.LobbyClient` with `persistSession: true`.

- **Default server:** `https://lobby.serializer.ca`
- **URL overrides / deep links:**
  - `?server=https://...` — override the Lobby server URL for local testing.
  - `?log=silent|error|warn|info|debug` — override Lobby SDK log verbosity (default `info`).
  - `?room=CODE` (or `#room=CODE`) — invite deep link; automatically joins the room after authentication.

### Authentication & Rooms
- Uses Lobby redirect PKCE auth (`startRedirectAuth({ scopes: ['profile', 'rooms'] })`), `handleRedirectCallback()`, and `restoreSession()`.
- Rooms are created with `persistenceMode: 'p2p_only'` and `visibility: 'public' | 'friends' | 'private'` (mapped from the UI selector).
- **Room metadata:** Speed, current level, and active playing worm count are stored as JSON in Lobby's synchronized `room.description` (`room.description.set(...)`) so the lobby room list can display live level, speed, and player count.
- **Shared state:** `room.defineState({ config: { speed } })` shares the room's speed setting across peers and broadcaster failovers.

### Broadcaster-as-Server & Host Migration
Wormy does **not** pin the server to the room creator. Instead, Lobby's broadcaster election decides who hosts `wormy.Server`:

- `room.onBroadcasterChange(broadcasterId, epoch)` drives hosting transitions in `handleBroadcasterChange_`:
  - **When `room.isBroadcaster` becomes `true`:** Starts `wormy.Server` locally using `LobbyServerTransport(room)` (`js/wormy-common.js`), seeding it from the local client's live simulation snapshot (`level`, `gameInterval`, `frame`, `gameStartTime`, `baseGameState`, `moves`, `state`) if already playing so host migration is seamless. The host's own client connects in-process via `hostTransport_.createLocalConnection(userId, alias)` (`createLocalConnectionPair()`).
  - **When another peer is broadcaster:** Tears down any local `wormy.Server`, waits for the mesh link via `room.waitForBroadcaster()` (fallback `room.waitForMesh([broadcasterId])`), and connects via `LobbyClientConnection(room)`. Existing worms are reattached using the `reclaim` message.
- **Transport framing:** `LobbyServerTransport` and `LobbyClientConnection` send JSON strings over `room.mesh`'s `'ordered'` channel wrapped in `{ __wormy: 'c2s' | 's2c', raw }`, adapted to `SocketAdapter` (`emit`/`on`).

### Synchronized Room Clock
- Both `wormy.Client` and `wormy.Server` inject Lobby's monotonic room play-time clock via `setClock(function() { return room.now(); })`.
- `room.now()` starts at `0` when the room is created, advances only while peers are connected, and is RTT-calibrated against Lobby — making Wormy immune to OS wall-clock jumps and keeping all peers aligned on the same frame index (`Math.floor((this.now() - this.gameStartTime_) / this.gameInterval)`).

### Player Identity, Reconnection & Pings
- Each spawned worm carries `uid: "<lobbyUserId>:<localIndex>"` (supporting up to 3 local keyboard players sharing one device).
- When a player disconnects, `wormy.Server` keeps their snake(s) alive in an idle grace window (`reconnectGraceFrames`) so reconnecting with the same Lobby `userId` automatically reclaims control.
- Connected peers in `room.getPeers()` who have not spawned a snake yet are displayed in the HUD's player list alongside active worms, with live 2-way P2P latency from `room.getPeerPing(clientId)` (updated via `room.onPeerPingUpdate(...)`).

---

## Game Simulation & Rollback Engine

### Timing & Constants (`js/wormy-common.js`)
- `moveInterval = 2` — normal worms advance 1 grid cell every 2 frames (`g.f % moveInterval == moveInterval - 1`). Speed powerup reduces `moveInterval` to `1`.
- `playAt = 12` — future move window (frames ahead of `this.frame` accepted by `addEvent()`).
- `buffer = 42` — rolling history buffer length; older frames are folded into `baseGameState_` in `step()`.
- `gameInterval` — ms per simulation frame, derived from the room speed slider (0–10).

### Deterministic Rollback & Out-of-Sync Recovery
- `baseGameState_` holds the finalized state `buffer - playAt` frames behind `this.frame`; `moves_` holds per-frame event lists across the rolling window.
- When `addEvent(evt)` inserts an event for a past frame (`evt.f < this.frame`), `stateStale_` is set and the next `step()` replays `baseGameState_` forward via `recomputeState()`.
- If `addEvent(evt)` returns `false` (event outside `[frame - (buffer - playAt - 1), frame + playAt]`):
  - On the **client** (`eventReceived`), emits `'oos'` to request a full `'load'` resync from the broadcaster (throttled to once per second).
  - On the **server** (`deliverImmediateCommand`), immediately calls `resetClient(socket)` + `emitAssignedControls_(idx)` to resync the lagging client.
- Returning from a backgrounded tab (`visibilitychange` in `handleBackground_`) restarts the loop and emits `'load'` if `oos` or hidden for > 1.5s.

### Socket & Frame Event Protocol
- **Socket messages (`SocketAdapter`):**
  - `'i'` (c→s): Immediate client command `{ f, d }` stamped with a target frame; server validates ownership and broadcasts as `'d'` to other peers.
  - `'d'` (c→s / s→c): Delayed command stamped by the server at server's current frame (used for `'r'` revive, `'d'` disconnect, `'a'` add player, `'f'` food) — or broadcast frame event `{ f, d }`.
  - `'c'` (s→c): Control notifications (`t: 'j'` player joined, `t: 'q'` player quit).
  - `'start'` (c→s): Request to spawn or reclaim worm for `[localIndex, playerName]`.
  - `'control'` (s→c): Assigns `[wormIndex, localIndex]` to a client.
  - `'load'`, `'oos'`, `'reclaim'`: Full state hydration and broadcaster failover worm reclamation.
- **In-frame events (`md[i].t` in `Game.prototype.process`):**
  - `'m'`: Direction change `{ t: 'm', p, d }` (`0`=Up, `1`=Right, `2`=Down, `3`=Left). Rejects 180° turns into the worm's own neck (`(d + 2) % 4 == t[1][3]`).
  - `'p'`: Toggle powerup `{ t: 'p', p, f }`.
  - `'a'`: Spawn worm `{ t: 'a', p, l, n, uid }`.
  - `'r'`: Revive dead worm `{ t: 'r', p, l }`.
  - `'d'`: Disconnect/kill worm `{ t: 'd', p }`.
  - `'f'`: Spawn food `{ t: 'f', fy, fx, ft }`.

### Powerups & Win Condition
- `1` (**Speed**, yellow): Halves `moveInterval` (moves every frame instead of every 2 frames).
- `2` (**Burrow**, red): Moves on layer `0` (underground) beneath walls and other worms.
- `3` (**Reverse**, green): Instantly reverses tail order and head direction.
- `4` (**Freeze**, blue): Pauses movement (auto-activates before crashing if sufficient energy; allows pivoting in place).
- **Level win goal (`getEndGoal()`):** `Math.max(100, 3 * secondLongestWormLength)`.

---

## Controls & Input Queueing (`js/wormy-client.js`)

- **Local keyboard players (`controls`):**
  - Player 1: Arrow keys, `Enter` (join/revive), `Backspace` (leave), `Shift` / `Control` / `Numpad 0` (powerup).
  - Player 2: `W/D/S/A`, `E` (join/revive), `Q` (leave), `Z` / `C` (powerup).
  - Player 3: `I/L/K/J`, `O` (join/revive), `U` (leave), `N` / `.` (powerup).
  - Global: `R` toggles retro rendering; `Escape` disconnects to lobby.
- **Touch controls:** On-screen D-pad + center power/join/revive button.
- **Turn queueing (`handleDirection`):**
  - Calls `this.step()` before reading `this.frame` so inputs between `requestAnimationFrame` paints stamp the exact current synchronized frame.
  - Ignores OS key repeats (`e.repeat`), redundant same-direction presses, and invalid 180° reversals so they never waste a turn slot.
  - Tracks `(lastTurnFrame, lastTurnDir)` per local player and schedules consecutive turns onto subsequent movement steps (`nextStep * playerMoveInterval`), allowing up to **4 queued turns** ahead while staying within `this.playAt - 2` frames so network/clock jitter does not trigger server refusals.
  - Resets the turn queue on `takeControl`, `load`, `resetWorm_`, disconnect, and Reverse powerup activation.

---

## PWA & Service Worker Rules

**IMPORTANT:** `sw.js` uses a **cache-first** strategy for all static assets listed in `urlsToCache` (`index.html`, `css/wormy.css`, `js/*.js`, `manifest.json`, `gfx/wormy.png`, icons).

- **Always increment `CACHE_VERSION` in `sw.js`** whenever you modify any cached HTML, CSS, JS, manifest, or image file — otherwise installed PWAs and returning browsers will continue serving stale cached files.
- **Update `urlsToCache` in `sw.js`** if you add or rename any static asset.
- Note that `sw.js` intentionally bypasses cross-origin requests (`lobby.min.js`) and URLs with query strings (`?room=...`, OAuth `?code=...&state=...`).

---

## Conventions & Verification

- **No bundler / ES5-compatible browser scripts:** All JS files under `js/` are loaded directly via classic `<script>` tags in `index.html` (in order: `lobby.min.js` → `wormy-levels.js` → `wormy-common.js` → `wormy-server.js` → `wormy-client.js` → `main.js`). Do not introduce `import`/`export` ESM syntax without updating how scripts are loaded.
- **Quick verification commands:**
  - Syntax-check all scripts:
    ```bash
    node --check js/wormy-levels.js js/wormy-common.js js/wormy-server.js js/wormy-client.js js/main.js sw.js
    ```
  - Serve locally for manual testing (e.g. `python3 -m http.server 8080` or `npx serve .`), optionally pointing at a local Lobby server via `?server=http://localhost:8000&log=debug`.
- **Deployment:** Pushing to `gh-pages` publishes directly to `https://flackr.github.io/wormy/`.
