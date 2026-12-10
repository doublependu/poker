# Home Poker

No-limit Texas hold'em on a cream carpet ringed with floor cushions, against robots or with friends, in the browser. Play chips
only: nothing can be bought, sold or cashed out (see the Terms in the game).

- **Play alone**: cash tables at three stakes and a six-player sit & go, against six robots with their own styles, at Easy, Normal
  or Hard.
- **Learn**: beginner, intermediate and advanced lessons with a coach who deals the hands that teach each idea, plus outs drills.
  The coach's hints work in any game too.
- **Play with friends**: each player on their own phone, tablet or computer, in a [p3p2](https://github.com/doublependu/p3p2) room.
  Whoever opens the room deals from their own page while they play; a TV or laptop can be the table instead. Every card is committed to with a hash before the deal, and each player's cards are sealed
  (ECDH + AES-GCM) so that only they can read them.
- **Cards you can read**: big indexes, the board and shown hands drawn larger, your own cards held up in front of you. Zoom with the
  wheel, a pinch, the zoom button or Z, and drag to look around; a tap on the board, a shown hand or the pot frames it. The mouse
  never tilts the view.
- **A pause after the showdown**: the result card says who won what and your result, and waits for **Next hand** (Enter, Space or
  N). With Hints on, **Why?** explains the result: the hand that won, and the card that decided it. "Carry on" in Settings skips the
  wait.
- **A shuffle worth watching**: the air riffle, the wash, the strip and spring, the helix, and a new pack to open each session,
  with gold trails, a ripple through the carpet and sparks on the richer levels. Cards move like real ones: none ever passes through
  another, in the shows or the deal (the tests check every frame).
- **Runs on what people have**: interactive in about a second, on integrated graphics and entry-level phones. The game measures the
  device and picks Low, Medium or High graphics, which you can change in Settings.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/ for hosting, dist/home-poker.html as one file; checks the size budget
npm test           # rules, evaluator, why a hand won, robots, the room protocol, the shuffle shows and the deal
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
| `npm run mp -- 20 12` | Two rooms on a local p3p2 server (Docker `p3p2/p3p2:0.2.0`). A: three players (one on a phone) and a robot, no table screen; a page in the background catches up, a player takes the deal with Deal from my page, and the dealing page closes. B: a table screen, three players and two robots; a reload, a dropped connection and a frozen dealer. Every page must draw what the room's state says, the status line is never empty, the next hand starts within 2 s of the last Next hand, and nobody receives anyone else's cards |
| `npm run look -- phone low` | Screenshots of the menu and a hand to its showdown at each level (or one), with 1:1 crops of the plates, tags and result card |
| `npm run reel -- laptop` | A video per level of every shuffle show and an all-in runout with the turn and river squeezed, for review |

## Multiplayer

Rooms need a p3p2 server: a free temporary one at [hub.p3p2.me](https://hub.p3p2.me) (one room, up to 5 people, an hour), or
[your own](https://maize.live/setup-p3p2.html). Its owner makes a room for the game's address and shares the invite link or QR code.
One page deals each hand: the table screen if there is one, else the player who pressed **Deal from my page** (in the pause
menu), else whoever opened the room, else anyone who's here. Nobody needs a second screen. The deal is checkable but the dealing
page could see the deck through developer tools, so use a table screen when it matters: **This screen is the table**, in the
pause menu of a page that hasn't sat down. The table can take a seat later, and another page deals from the next hand. A status
line above the buttons always says what the table is waiting for and who deals ("Bo to act · 14 s", "Waiting for Ada to deal:
it’s in the background"), and a page that was in the background catches up at once rather than replaying what it missed. After a
showdown the room waits until everyone who's here has pressed Next hand, or 20 seconds. Pages on an older version of the game can't
join a room with newer ones (the room's op version is 4).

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
