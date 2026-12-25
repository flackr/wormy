# Wormy

**Wormy** is a real-time online and local multiplayer snake game where you compete to eat food, outmaneuver rivals with tactical powerups, and grow into the longest worm on the board.

Play directly in your browser at **[https://wormy.serializer.ca/](https://wormy.serializer.ca/)** — no downloads required, and installable as a Progressive Web App on desktop and mobile.

---

## How to Play

Steer your worm around the arena to collect food and grow longer while avoiding walls, other worms, and your own body.

- **Win a level:** Grow to at least **100 units long** and **3× longer** than the next-longest worm to win the round and advance everyone to the next map.
- **8 Arenas:** Progress through 8 distinct levels featuring walls, corridors, and wrap-around border openings.
- **Instant Respawn:** If you crash, press your join/respawn key (or tap the center button on touch screens) to jump right back into the action and take down the leader.

---

## Powerups

Eating colored food grants the matching powerup. Each powerup uses an energy bar that automatically recharges whenever the powerup is not active. Picking up a different color switches you to that powerup and resets its charge.

| Color | Powerup | Effect |
| --- | --- | --- |
| **Yellow** | **Speed** | Doubles your movement speed to race for food or cut off opponents. |
| **Red** | **Burrow** | Tunnel underground beneath walls and other worms to escape traps or set up ambushes. |
| **Green** | **Reverse** | Instantly flip your worm end-to-end so your tail becomes your head and escape tight corners. |
| **Blue** | **Freeze** | Pause in place while freely turning your head. Automatically triggers right before a crash if you have enough energy. |

---

## Features

- **Online Peer-to-Peer Multiplayer:** Connectivity, room discovery, WebRTC peer-to-peer networking, host migration, and voice chat are handled through **[Lobby](https://github.com/flackr/lobby/)**. Host or join **Public**, **Friends-only**, or **Private (invite code)** rooms with configurable game speed (`0–10`) and one-click invite links — seamless host migration keeps the match running even if the original host leaves, and brief disconnect protection lets you reclaim your worm if your connection blips.
- **Shared-Keyboard Local Multiplayer:** Play with up to **3 players on one keyboard** — either on your own or together in the same online room with remote friends.
- **Desktop & Mobile Touch Support:** Responsive keyboard controls with input turn queueing for tight, reliable corners, plus an on-screen touch D-pad and power/respawn button for phones and tablets.
- **Built-in Voice Chat:** Talk with players in your room using **Voice activation** (with an adjustable threshold and live mic level meter), **Push-to-talk** (`Space`), **Open mic**, or **Listen only** mode. Click any player's speaker icon in the HUD to adjust their individual volume or mute them.
- **Customizable Visuals & Audio:**
  - **Visual effects:** Lightning arcs for Speed, digging dirt and cave mouths for Burrow, frost and icy shine for Freeze, and a waking tail-eye for Reverse (toggleable in Settings).
  - **Sound effects:** Distinct audio cues for eating food, activating and channeling powerups (for all players), spawning, and crashing.
  - **Alignment grid:** Optional semi-transparent grid lines over map tiles for precision turns.
  - **Retro mode:** Press `R` at any time to switch to classic solid-block visuals.
  - All preferences are automatically saved in your browser.

---

## Controls

### Keyboard (up to 3 local players)

| Action | Player 1 | Player 2 | Player 3 |
| --- | --- | --- | --- |
| **Move** | Arrow Keys | `W` `A` `S` `D` | `I` `J` `K` `L` |
| **Use Powerup** | `Shift` / `Ctrl` / `Numpad 0` | `Z` / `C` | `N` / `.` |
| **Join / Respawn** | `Enter` | `E` | `O` |
| **Leave Worm** | `Backspace` | `Q` | `U` |

### Global Shortcuts

- **`R`** — Toggle Retro mode
- **`Space`** — Hold to talk (when Voice chat is set to Push-to-talk)
- **`Escape`** — Return to the lobby

### Touch Controls

- Tap or slide on the on-screen **D-pad** to steer your worm.
- Tap the **center button** to join or respawn when out of play, or to activate your powerup while alive.

### Optional phone controllers

Run `python3 tools/phones.py` once (Python 3.9+), then serve as usual, e.g.
`python3 -m http.server 9000 --bind 127.0.0.1`. Serve .mjs as JavaScript.
Use HTTPS outside localhost. The installer checks a pinned GitHub archive
SHA-256 and copies only host modules and the license. Keep the versioned
directory with the game if enabling phones on a static host. The SDK is
source-available under the [Controller+ SDK Integration License 0.1](https://github.com/controller-plus/sdk/blob/187c96002d2d372bbda6820a3cc6f713dfbbb21f/LICENSE.md)
(All Blue LLC), separate from Wormy's MIT license. Retain its notices.

Enter a Wormy game as usual. Dismiss instructions. Select **Phones** →
**Connect phones**. Keep the QR private. Scan or enter the code in Controller+,
use Auto layout and tap Join. Hide the panel to play, reopen for late arrivals.
One phone reserves one free local slot, starting with P3 so touch remains
available until P1 is taken. Its keys return when freed. The lower button
joins, respawns or toggles the shown power. Tap Leave twice within three
seconds to quit that seat. While reconnecting, worms still move and can
die. Release controls on return and tap once if asked to sync. Reuse the same tab within five minutes.
The server may retire idle dead worms. Stop with **Disconnect phones**.
Omit the optional directory to disable the service. With the SDK installed,
run `node tests/phones.mjs` (Node 24) for a local offline simulation.

Only Connect loads the local SDK and opens a hosted room. Trust Controller+
for relay discovery, signaling, names, private views, fallback input and
the current phone page. Input may also use WebRTC. Its hosted phone page
can send usage counts (see [shipping](https://github.com/controller-plus/sdk/blob/187c96002d2d372bbda6820a3cc6f713dfbbb21f/docs/shipping.md)).
No Lobby tokens or voice controls are sent to phones. Worm names are
visible to other game participants. The optional modules bypass the
service worker. Ordinary play retains its existing Lobby dependency.
