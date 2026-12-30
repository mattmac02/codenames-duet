# Asset provenance and licences

Everything in this public bundle is original, CC0, MIT or SIL OFL.
No artwork, words or audio from the physical game are included. The word
pool in `src/game.ts` is an original list written for this recreation.

## Sounds: CC0, self-hosted in `assets/sfx/`

Trimmed and level-matched with ffmpeg from these CC0 packs:

- Kenney Casino Audio (cards, chips, shuffle), CC0.
  Pack page https://kenney.nl/assets/casino-audio (page states CC0);
  files from the OpenGameArt mirror
  https://opengameart.org/content/54-casino-sound-effects-cards-dice-chips
  (License(s): CC0; License.txt in the zip confirms CC0).
  Files: shuffle, fan, slide-1..3, place-1..3, shove-1, chip-1..3, chips.
- Kenney Interface Sounds (click, pen scratch), CC0.
  https://opengameart.org/content/interface-sounds (License(s): CC0).
  Files: click, pen.
- Kenney Music Jingles (win, loss, sudden death stingers), CC0.
  https://opengameart.org/content/85-short-music-jingles (License(s): CC0).
  Files: win, loss, sudden.
- Thwack Sounds by Jordan Irwin (AntumDeluge), stamp thuds, CC0.
  https://opengameart.org/content/thwack-sounds (License(s): CC0).
  Files: stamp-1, stamp-2, thud, thud-2.

All 22 files were re-verified for this bundle: present, decodable MP3,
and matching the CC0 sources above.

## Fonts: SIL Open Font License 1.1, in `assets/fonts/`

- Barlow (400, 500, 600, 700) and Barlow Semi Condensed (600, 700),
  latin woff2 subsets via Fontsource. Licence texts:
  `assets/fonts/barlow.LICENSE`,
  `assets/fonts/barlow-semi-condensed.LICENSE`.

## Libraries

- PeerJS client 1.5.5, MIT, vendored unmodified at
  `assets/vendor/peerjs.min.js` with `assets/vendor/peerjs.LICENSE`.
  Source: https://www.npmjs.com/package/peerjs (license: MIT).
  Used only to introduce the two browsers for online rooms; game data
  flows directly between them.
- React and ReactDOM 19.2.5, MIT, bundled into `assets/app.js`.
- Tailwind CSS 4.1.13, MIT, used at build time for `assets/app.css`.

## Images

- `assets/favicon.svg` and `assets/og-image.png` are original artwork
  drawn for this project (seal motif in code and PIL).
