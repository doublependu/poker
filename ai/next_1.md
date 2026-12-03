# Next 1: plan 1 implemented

All five parts of plan 1 are in: Home Poker on a cream carpet ringed with pillows, cards you can read and zoom into, Next hand and
Why?, five shuffle shows and a new deal, and the checks. Nothing is committed. Numbers are from this PC (`npm run …` scripts,
recordings in `recordings/`, which is git-ignored). Screenshots are in `ai/next_1/`.

## Before and after

The same seeded hand (A♠ K♠, flop Q♥ 6♠ 2♥) at 1280×720 on High, from `npm run look`:

| Before (plan 0) | After |
|---|---|
| ![before](next_1/before-table.jpg) | ![after](next_1/after-table.jpg) |
| ![before board](next_1/before-board.jpg) | ![after board](next_1/after-board.jpg) |
| ![before cards](next_1/before-cards.jpg) | ![after cards](next_1/after-cards.jpg) |

The board and hand rows are 1:1 crops of the same frames.

The showdown, framed on the board and Volt's hand above yours, and its result card with Hints on and Why? open:

![showdown](next_1/after-showdown.jpg)

![why](next_1/after-why.jpg)

## What's there

- **The name (Part 1).** Home Poker everywhere: title, menu, page text, `dist/home-poker.html`, package name. The p3p2 game id is
  `home-poker`, and `OP_VERSION` is 2, so old and new deploys never share a room. Saves keep their keys.
- **The carpet and pillows (Part 1).** The room, the furniture, the robots, the chairs and the whole table are gone (`room.js`,
  `robots.js`, `table-mesh.js` deleted).
  - **The carpet** (`carpet.js`): a cream pile drawn in code, with a normal map on Medium and High and sheen on High.
  - **The pillows** (`pillows.js`): 16 in a loose ring of four kinds (floor cushions, throws, lumbars, poufs), with puffy rounded
    shapes and baked shading. The floor cushion at each seat takes that player's colour; empty seats are oatmeal. On the table screen
    the ring closes.
  - **Shadows at every level**: a shadow map on Medium and High, and soft blobs on Low (`blobs.js`).
  - **The light** is a warm wide key, a bright hemisphere and a soft fill from behind your seat.
  - **The mouse tilts nothing.**
- **Cards you can read, and zoom (Part 2).**
  - **The faces**: jumbo corner indices (21% of the card's width) and a faint edge. The back is the logo alone.
  - **Bigger cards on the table**: the board and shown hands are drawn 1.25× real size, and the camera is steeper.
  - **Zoom** (`view-control.js`):
    - the wheel, a pinch, drag to pan, the magnifier button, Z, +/−, 0;
    - a tap on the board, a shown hand or the pot frames it;
    - zooming moves straight in and never tilts.
  - **Name plates** off screen while zoomed become edge chips pointing the way, and your cards tuck down out of the way.
  - **At a showdown** the camera frames the board and the shown hands.
- **Next hand and Why? (Part 3).**
  - **The result card** (`ActionBar.showResult`):
    - a line per pot ("Rivet wins 340 with a flush, ace high");
    - your result for the hand;
    - **Next hand** (Enter, Space or N);
    - **Why?** when Hints are on;
    - Rebuy and Leave in place of Next hand when you're busted;
    - the blinds-up note in a sit & go.
  - **The setting** "After a showdown: Wait for me / Carry on".
  - **While the card waits**, the winning five glow and lift 6 mm, and the losing hands dim.
  - **`src/poker/explain.js`** is pure and unit-tested on every case in the plan's table:
    - different kinds of hand;
    - the top of a straight;
    - the kicker;
    - two pair's fifth card;
    - full houses;
    - the board playing;
    - ties and the odd chip;
    - side pots;
    - hands that weren't shown.
  - **When you mucked**, it still compares your hand with the winner's, from your own cards, which only your page knows.
  - **In the lessons**, Pip explains every showdown with each player's best five listed and the deciding cards glowing. b2, b5 and b6
    opt out, because their scripts or quizzes cover it, and b7 now uses the generated text for its side pots. Practice hands show the
    explanation on the result card.
  - **Multiplayer**: a `ready` op. After a showdown the dealing page waits until everyone who's here has pressed Next hand, or 20 s
    (a hand won by folds still waits 4.5 s). The table screen and anyone who has pressed see "Waiting for Bo · 14 s".
- **The shuffle and the deal (Part 4).**
  - **`choreo.js`**: paths, damped springs, stagger, the stage frame, and `drive()`, which poses every card from one tween.
  - **`shuffle.js`**: five shows. The air riffle (rise to the stage, split, bow, riffle in clumps with a slow middle, bridge with a glint
    and cascade, a springy square with a ripple, a Charlier cut, settle). The wash. The strip and spring. The helix. The new pack.
    - The session opens with the new pack, then the riffle; after that it's the riffle, with the wash, strip and helix in turn every
      third hand. `?shuffle=wash` (or another name) forces one.
    - The stage floats 38% of the way from the play area's centre towards the camera, tilted to face it, so a show looks larger and its
      shadow falls on the carpet.
  - **Effects**: gold trails (`trails.js`, 5 or 10 points on Medium or High), sparks at the snaps (`sparks.js`, High), the carpet ripple
    (Medium and High), the glint and edge light (Medium and High).
  - **Sounds**: a grain per riffle clump, a whoosh, a snap, a flick per card dealt.
  - **Low gets the five shows too**, without the bend.
  - **The deal**:
    - cards pitched low with 1-1.5 turns of spin and a skid;
    - your two land in front of you, peek at a corner (Medium and High), then lift into your hand;
    - the flop slides as a packet, turns over as one and spreads;
    - the turn and river flip with a bend and a light across the face;
    - an all-in runout squeezes the turn and river;
    - shown hands turn over with a bend.
- **Checks (Part 5).**
  - `npm run look` covers every level by default, through to the showdown, with 1:1 contrast crops of the plates, tags and result
    card.
  - `npm run reel` records every show and an all-in runout at each level.
  - Plus `tests/explain.test.mjs`, `tests/shuffle.test.mjs`, and new `ready` tests in `tests/net.test.mjs`. The play scripts press
    Next hand.

## Measured

- **Tests.** `npm test`: 48 pass (26 before). The shuffle tests run every show (and Quick, Off and a skip) on a stand-in deck with a
  stepped clock. Each ends squared on the deck spot, face down, flat and real-size, as a permutation of the 52, with no NaN poses.
- **Size.** 206.3 KB gzip before play, up from 201.4 KB (budget 260 KB). The plan estimated 218 KB. Single file 0.82 MB.
- **Load time** (`npm run loadtime`, median of 5, cold cache): laptop 0.26 s, phone (4× CPU, 50 Mbps) 0.84 s, the Spec's slow phone
  (Fast 4G, 4× CPU) 1.25 s. In plan 0 they were 0.27, 0.89 and 1.28 s. The limit is 4 s.
- **Frames** (`npm run perf`, p95 frame time while cards move):
  - This PC's GPU: 60 fps through the shuffle, the deal and play at every level, with the CPU at 1× and 4× (p95 16.8 ms). With the CPU
    slowed 6×, 55-60 fps: a few late frames take the p95 to 33 ms in some runs, mostly on High. Three runs at 6× on the final build:
    Low 16.8 ms in all but one phase of one run, High 33 ms in one to three phases of each. In plan 0, Medium and High dropped to about
    40 fps at 6×.
  - Software rendering (SwiftShader), p95: Low 83 ms in the shuffle (20 fps), 100 ms in the deal, 50 ms in play. Medium 250 ms in the
    shuffle (8 fps), High 283 ms (7 fps). Plan 0 had Low at 11 fps. Auto picks Low there and drops the resolution, as before.
  - What the GPU holds: Low 0.6 MB of textures, 22 draws, 8 k triangles. Medium and High 3.4 MB, up to 41 draws and 64 k triangles
    (plan 0: 5.7 / 9.5 MB and 41 / 190 draws).
- **Readable cards** (`npm run viewports`). A board card's index is 12 px tall on a laptop and the touch laptop, and 18 px on the
  desktop and ultrawide (about 5 px before). The tablet in landscape gets 11 px. Phones and the upright tablet use the flat HTML board
  as before. Every size passes, in both orientations and with the phone turned mid-hand: every button is on screen and nothing
  overflows. The zoom checks pass too: the wheel, a drag, 0, a tap on the board and back, and a two-finger pinch, turning the phone
  while zoomed.
- **Play** (`npm run play`): Novice on Normal, 20 hands, with no errors. 50% of hands reached a showdown, and the script pressed Next
  hand each time. 12.8 s a hand at fast speed, 8.6 s of it robots thinking. Before you press Next, a hand at normal speed is about 25 s,
  inside the plan's 20-40 s. ABC on Normal, 15 hands on the final build, with no errors.
- **Lessons** (`npm run lessons`): 21 of 21 finished through the interface on the final build, with no errors.
- **Multiplayer** (`npm run mp`, local Docker p3p2 0.2.0, on the `home-poker` id): 12 hands with a table screen, three players and
  two robots, through a reload, a 6 s dropped connection and a 40 s frozen table screen. Players pressed Next hand on the result card
  (or Rebuy), and the dealer waited for them. All four pages end with the same table, with no page errors, and no player's cards
  reached another page outside a showdown. This run was on the build before the showdown camera fixes below, which only change
  where the camera looks.

## Changed while testing

- **The card stock reflects less.** Under the brighter key light, the faces' reflection laid a warm veil over the ink of the cards
  facing you. Your ace's black measured 84/255 on Low, against 26 before; it's about 30 now. The faces reflect 15% as much as before,
  and the backs half as much and rougher. That also keeps a deck tilted towards you at the stage deep green, not tan.
- **The shows' pile moves together** when it rises and settles. Staggered, it smeared into a long white slab in mid-air.
- **Low plays the shows.** It had been capped at the quick shuffle.
- **The helix is shorter** (19 cm), so it no longer runs off the top of a laptop's screen under the plates.
- **The busted card shows the showdown too.** Rebuy and Leave sit under the outcome, rather than replacing it.
- **The showdown camera after an all-in.** The hands were already turned up at the all-in, so the showdown's list of hands still to show
  was empty, and the camera framed only the board, with every hand off screen. It now frames every hand still in.
- **Your hand stays up at a showdown.** Past 1.5× zoom your cards tuck away, which hid your own hand at the showdown. When you're in it,
  they stay held up, and the framing keeps the board and the other hands above them (a new `floor` for `ViewControl.frame`).
- **Each level's reel is its own.** The first level's video was the browser's 1 s warm-up page, not the game.

## Next

1. **Watch the reel**: `low.webm`, `medium.webm` and `high.webm` in `recordings/reel-2026-12-03-12-13-laptop/`. "Fancy" is taste.
   Things I'd look at first:
   - the helix reads as a twisting tower more than an open double helix;
   - the strip's packet hops are small at the stage;
   - the wash's two eddies overlap in the middle;
   - the stage's size: 38% of the way to the camera, which a phone may want larger.
2. **Play it on real devices**, still. The pinch on iOS Safari and Android Chrome is emulated here with CDP. The cream may look greyer on
   a cheap panel. Weak GPUs are only stood in for by SwiftShader.
3. **A room on hub.p3p2.me with real phones**, to see the result card and "Waiting for …" across devices. "Carry on" sends Next hand
   by itself 3 s after a showdown.
4. **Your feedback on the look**: the pillows, the carpet's tone, the jumbo indices and the logo-only back.
5. **Hard's read** (from next 0) is still to do: remember how often each player bets and bluffs across hands.
6. **Small things.**
   - When the showdown zooms in, the folded cards at the seats nearest you loom large at the screen's edges.
   - The winning glow turns the ink of your held cards bronze. It marks them, but it's less crisp than the board's glow.
   - Low has no trails, so the wash on Low shows less of the flow.
   - The table screen's result card has no Why? (it follows the Hints setting of that page, which nobody sees there).
