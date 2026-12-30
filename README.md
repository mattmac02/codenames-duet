# Codenames Duet

Two agents, two secret keys, fifteen contacts, nine turns. A cooperative
word game for two players, recreated for the browser with the official
rules: double-sided key (9 green, 3 black, 13 tan per side, 15 distinct
agents), one-word clues with zero clues legal, bystander arrow tokens,
voluntary stops, side-complete announcements, sudden death, standard
9-9 scoring, invalid-clue penalty, and the mission map presets.

Unofficial fan recreation. Original CSS and SVG artwork, original word
pool. Sounds are CC0 recordings, see [ASSETS.md](ASSETS.md).

## Play

- **Tutorial**: a guided practice mission with a scripted partner, from
  the lobby or the in-game Tutorial button. Optional, skippable, replayable.
- **Rule sheet**: the Rules button opens a one-screen reference over the
  game without losing your place. The full field manual is inside it.
- **Pass and play**: one device, privacy gates at every handoff.
- **Online room**: two devices with a room code, direct browser-to-browser
  over WebRTC (PeerJS). The host creates the room and must keep the tab
  open; the host browser is authoritative and the partner only ever
  receives their own key plus public state. If the PeerJS broker is
  unreachable, online rooms cannot start and pass and play still works.

## Deploy

Static site, no build step at deploy. GitHub Pages publishes this folder
as-is via `.github/workflows/pages.yml` (actions/deploy-pages). All paths
are relative, so it works from a project subpath such as
`/codenames-duet/` and from `file://` for pass and play.

## Develop

Source is in `src/` (React + TypeScript, rules engine in `src/game.ts`).
Built assets (`assets/app.js`, `assets/app.css`) are committed.

```sh
bun install
bun run build   # rebuild assets/app.js and assets/app.css from src/
bun run serve   # python3 -m http.server 8000, then open localhost:8000
```

## Rules reference

Implemented against the official Czech Games Edition rulebook:
https://filemanager.czechgames.com/storage/files/codenames-duet-2017/rules/codenames-duet-rules-en.pdf
