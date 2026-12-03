# Living Room Poker

No-limit Texas hold'em at a card table in a living room, against robots or with friends, in the browser. Play chips only: nothing
can be bought, sold or cashed out (see the Terms in the game).

- **Play alone**: cash tables at three stakes and a six-player sit & go, against six robots with their own styles, at Easy, Normal
  or Hard.
- **Learn**: beginner, intermediate and advanced lessons with a coach who deals the hands that teach each idea, plus outs drills.
  The coach's hints work in any game too.
- **Play with friends**: each player on their own phone, tablet or computer, in a [p3p2](https://github.com/doublependu/p3p2) room.
  A TV or laptop can be the table. Every card is committed to with a hash before the deal, and each player's cards are sealed
  (ECDH + AES-GCM) so that only they can read them.
- **Runs on what people have**: interactive in about a second, on integrated graphics and entry-level phones. The game measures the
  device and picks Low, Medium or High graphics, which you can change in Settings.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/ for hosting, dist/living-room-poker.html as one file; checks the size budget
npm test           # rules, evaluator, robots, the room protocol
```

## Checks

The play scripts drive the installed Chrome (`playwright-core`, channel `chrome`) against the production build: run
`npm run build` first. Results go to `recordings/` (git-ignored).

| Script | What it does |
|---|---|
| `npm run sim` | Robots against robots, headless: chips kept, personalities in their bands, Hard > Normal > Easy |
| `npm run balance` | The play scripts' strategies against each difficulty, headless, against the balance targets |
| `npm run play -- abc normal 40` | A strategy (`abc`, `novice`, `aggro`, `clicker`) playing through the buttons in Chrome |
| `npm run lessons` | Every lesson and the drills, finished through the interface |
| `npm run viewports` | Phone to ultrawide, both orientations, turning the phone mid-hand |
| `npm run loadtime` | Time to interactive on a laptop, a phone and a slow phone; fails above 4 s |
| `npm run perf` | Frame times while cards move, at each level, with the CPU slowed and in software rendering |
| `npm run mp` | A room on a local p3p2 server (Docker `p3p2/p3p2:0.2.0`): a table screen, three players, two robots, a reload, a dropped connection and a frozen dealer, with a check that nobody receives anyone else's cards |
| `npm run look -- phone low` | Screenshots of the menu and a hand |

## Multiplayer

Rooms need a p3p2 server: a free temporary one at [hub.p3p2.me](https://hub.p3p2.me) (one room, up to 5 people, an hour), or
[your own](https://maize.live/setup-p3p2.html). Its owner makes a room for the game's address and shares the invite link or QR code.
One page deals each hand: the table screen if there is one, else whoever opened the room. The deal is checkable but that page
could see the deck through developer tools, so use a table screen when it matters.

## Deploy

Cloudflare Workers static assets (`wrangler.jsonc`, `public/_headers`):

```bash
npx wrangler login
npm run deploy
```

## Licence

GPL-3.0 (`LICENSE`). Third-party code and the font are listed in `THIRD_PARTY_NOTICES.md`.

## Backed by

Man & Bot

Web games,
browse and play on [Maize.Live](https://maize.live),
watch on YouTube [@RadWebGame](https://www.youtube.com/@RadWebGame),
latest on X [RadWebGame](https://x.com/RadWebGame).
