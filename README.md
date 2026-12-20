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
