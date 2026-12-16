# SHIPBUILDING

A multiplayer horror shooter that starts as a boring design review. Up to 24 people play in their browsers on the same network. Only one computer needs to run the game.

![The title](docs/title.png)
![The presentation](docs/presentation.jpg)
![The engine room](docs/engine-room.jpg)
![The departments](docs/zombies.jpg)
![An RFI bomb going off](docs/rfi-bomb.jpg)
![A flange shuriken, and faces that met the oxy torch](docs/flange.jpg)

## Start a game

1. Install [Node.js](https://nodejs.org) (the LTS version) on the computer that will host.
2. Download this project (Code, then Download ZIP) and unzip it.
3. Double-click `Start game.bat`. On Mac or Linux, run `./start.sh`.
4. If Windows asks about the firewall, allow private networks.
5. Everyone else opens the address shown in the lobby, such as `http://192.168.1.20:3000`, in Chrome or Edge.

Only the host installs anything. Everyone else just opens the link.

## Play with people on another network

The address in the lobby only works on your own network. For a shipyard or client elsewhere, ask your IT team for one of these:

- VPN access for the other players, or
- a secure web address (https) that forwards to port 3000 on the host computer.

For the second option, first set a join code in `config.json`, for example `"joinCode": "keel42"`, and restart the game. Players type it once in the lobby. Without a code, anyone with the address can join.

## Controls

| Key | Action |
| --- | --- |
| W A S D, Shift, Space | Move, run, jump |
| Mouse | Aim and shoot |
| Right click | Throw the steel you are holding |
| B | Throw a Vendor RFI Bomb |
| G | Throw a Meeting Request grenade |
| 1 to 9, wheel, Q | Change weapon |
| 0 | Bracket or flange (press again to switch) |
| E | Approve a drawing or pay an invoice (heats the budget) |
| F | Torch |
| Enter | Chat |
| Tab | Scores |
| Esc | Pause, sound and picture settings. Also skips the intro |

## Weapons

| | Weapon | Click | Right click |
| --- | --- | --- | --- |
| 1 | Round Bar | Hit | Throw |
| 2 | Preliminary Revision | Paper balls, unlimited | |
| 3 | Angle Bar | Fire through several zombies | Throw |
| 4 | Bulb Profile | Wide swing | Throw |
| 5 | Welding Machine | Short arc | |
| 6 | DN350 Heavy Wall | Fire, explodes | Throw, rolls and knocks them over |
| 7 | Vendor RFI Bomb | Throw, burns for 2.6 seconds, explodes | |
| 8 | Meeting Request | Throw, pulls zombies into a meeting for 5 seconds | |
| 9 | Oxy Torch | Long flame. Sets faces on fire, and they keep burning for 4 seconds | |
| 0 | Bracket Shuriken | Throw, spins and sticks in the wall | |
| 0 | Flange Shuriken | Throw, spins and bounces off walls through several zombies | |

Thrown steel stays on the deck for 14 seconds. Walk over it to pick it up. If you miss your Round Bar or Bulb Profile, the store sends a new one.

## How it works

- **Hourglass:** every phase has a number of days. Time runs up to four times faster while people are in the engine room or pump room. At zero, the zombies run faster.
- **Budget heat:** rises with time, and with every invoice or approval. At 100% everyone burns. Killing zombies, finishing a phase and picking up cash cool it down.
- **Games:** Together (survive in phases), Yard vs Client, or everyone against everyone.

## Use your own Navisworks model

The game cannot read an NWD file directly. You need Navisworks Manage or Simulate to export it.

1. Hide everything except one deck or area. Leave out bolts, cable trays and insulation.
2. Output tab, Export Scene, FBX. Leave textures, lights and cameras off.
3. With the game running, open `http://localhost:3000/import` on the host computer and drop the FBX there.
4. Check the size shown. If it looks wrong, change the units.
5. Choose the deck, paint over closed doors to open them, and save.
6. Pick your ship in the lobby.

A map is one deck: stairs and slopes are not walkable. Imported ships are saved in `maps` and are excluded from GitHub. Get permission before you show a client's vessel to anyone else.

## Change things

Open `config.json` in Notepad, edit, save, and restart the game. It holds the title, the opening line, ship name, team names, zombie names and phrases, phase names, wall signs, number of zombies, days per phase, and each weapon's name, damage, throwing damage, speed and ammo.

Keep the words on the left of each colon as they are, and keep the commas. If there is a typo, the game says so when it starts.

| File | What it holds |
| --- | --- |
| `config.json` | Names, phrases, weapons, difficulty |
| `shared/world.js` | Ship layout, rooms, lamps, pickups |
| `public/gfx.js` | Looks of the ship, people, zombies and weapons |
| `public/audio.js` | Music and sounds |
| `public/zx.js` | The 8-bit title |
| `public/game.js` | Controls, screen, intro |
| `server.js` | Rules, zombies, scores |

## Credits

Built with [three.js](https://threejs.org) and [ws](https://github.com/websockets/ws) (MIT). Fonts: Barlow Condensed, Saira Stencil One and Press Start 2P (SIL Open Font License). The tune is original. Navisworks is a trademark of Autodesk. This project is not connected with Autodesk.
