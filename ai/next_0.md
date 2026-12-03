# Next 0: plan 0 implemented

All eight parts of plan 0 are in. Nothing is committed. Numbers below are from this PC (`npm run …` scripts, recordings in
`recordings/`, git-ignored).

## What's there

- **Shell (Part 1).** Loading screen with its links, the T&C at first start, menu, cash tables, sit & go, pause, settings (graphics,
  speed, shuffle, four-colour deck, hints, difficulty), stats, last hands. Device probe and Auto graphics, on-demand rendering,
  Cloudflare config, version tag, predeploy check.
- **Rules (Part 2).** A pure reducer (`src/poker/table.js`), evaluator, odds, history. `npm test`: 26 tests pass (rules, robots, the
  room protocol, Auto graphics).
- **Cards (Part 3).** One instanced deck with the bend shader, faces and backs drawn in code, the shuffle (riffle, bridge, cut, spring,
  fan), close-ups on High.
- **Table and room (Part 4).** Felt, chips, dealer button, seat plates. The living room is built in idle time after the menu shows:
  floor, rug, walls, window; on Medium and High also the fireplace (flames on High), sofa, lamp, bookshelf, plant and poster.
  Robots sit in the chairs on Medium and High.
- **Playing alone (Part 5).** Cash tables and the sit & go against six robot personalities at Easy, Normal or Hard.
- **Learning (Part 6).** 20 lessons in three tracks with a scripted coach and stacked decks, plus outs drills and in-game hints.
  `npm run lessons` finishes every one through the interface.
- **Friends (Part 7).** `src/net/`: the room's ops (`state.js`, pure and unit-tested), salted SHA-256 commitments to every card
  before the deal (`commit.js`), hole cards sealed to each player with ECDH P-256 + AES-GCM (`seal.js`), the controller
  (`room-game.js`), the p3p2 boot (lazy, after the menu) and the "Play with friends" screen. One page deals: the table screen if there
  is one, else the p3p2 host. Timeouts and voided hands go by the server's clock; robots fill empty seats; a phone, tablet or TV can
  be the table screen (a high, wide view of every seat).
- **Play, balance, budgets (Part 8).** `run.mjs` (strategies through the real buttons), `balance.mjs`, `viewports.mjs`, `perf.mjs`,
  `loadtime.mjs`, `mp.mjs`, `look.mjs`, `THIRD_PARTY_NOTICES.md` and the README.

## Measured

- **Size.** 201.4 KB gzip before play (budget 260 KB). Lazy: tutorial 11.3 KB, p3p2 17 KB, room 4.7 KB, room game 4.7 KB, robots
  2.0 KB. Single file `dist/living-room-poker.html` 0.83 MB.
- **Load time** (`npm run loadtime`, median of 5, cold cache): laptop 0.27 s, phone (4× CPU, 50 Mbps) 0.89 s, the Spec's slow phone
  (Fast 4G, 4× CPU) 1.28 s. The limit is 4 s.
- **Frames** (`npm run perf`, 1280×720, p95 frame time while cards move):
  - This PC's GPU: 60 fps at every level; with the CPU slowed 4×, 57-60 fps; slowed 6×, Low 60 fps, Medium and High about 40 fps
    (p95 33 ms).
  - Software rendering (SwiftShader, the stand-in for the weakest GPUs): Low 11 fps, Medium and High 5 fps. Auto picks Low there and
    now drops the resolution to 0.63× within about 10 s of animation, which halves the frame time (play p95 133 → 67 ms).
  - What the GPU holds: textures about 5.7 MB on Low and 9.5 MB on Medium and High; 41 draw calls and 11 k triangles on Low, about
    190 and 71 k on Medium and High.
- **Viewports** (`npm run viewports`): small phone to ultrawide, both orientations, the phone turned mid-shuffle, mid-action and at
  showdown: the canvas fills the screen, every button is on screen, nothing overflows or zooms.
- **Multiplayer** (`npm run mp`, local Docker p3p2 0.2.0): 50 hands with a table screen, three players and two robots, through a
  reload, a 6 s dropped connection and a 40 s frozen table screen. All four pages end with the same table, no page logs an error,
  and no player's cards reach another page outside a showdown (150 player-hands checked; the check's control finds 52 shown-hand
  frames in an 8-hand run).
- **Play scripts in Chrome** (`npm run play`): ABC on Normal (25 hands), Novice on Easy (30) and Clicker on a touch phone (30), with
  no errors. About 12 s a hand at fast speed, 8.3 s of it robots thinking: about 24 s at normal speed, inside the plan's 20-40 s.
- **Balance** (`npm run balance`, 24,000 hands per row, stacks reset to 100 bb each hand, ± is a 95% interval):

  | Player | Easy | Normal | Hard | Plan's target (Easy / Normal / Hard) |
  |---|---|---|---|---|
  | ABC | +46 ± 19 | +15 ± 16 | +6 ± 14 | +15 to +40 / −5 to +15 / −20 to 0 |
  | Novice | −42 ± 49 | −308 ± 37 | −329 ± 35 | about break-even on Easy |
  | Aggro | +75 ± 48 | −404 ± 49 | −237 ± 44 | none |

  A Novice's 1,000 buy-in lasts 53 hands on Easy on average (target 30 or more). Every row's interval reaches its target, though ABC
  sits at the top of each band.
- **Robots against robots** (`npm run sim`, 60,000 hands): every personality in its VPIP/PFR/aggression band; Hard +28, Normal +22,
  Easy −49 bb/100. Personalities now range from −51 (Dial-Up) to +35 (Rivet), where before tuning Dial-Up lost about 250 and Volt won
  about 100.

## Changed while testing

- **Robots read bets.** After the flop a bet now narrows the bettor's range (`respect`, per difficulty), and robots stab when it's
  checked to them heads-up. Easy believes bets too much and bluffs a lot, so a beginner who calls wins and an aggressive player wins
  more. Before this, a simple tight player (ABC) won 120 to 170 bb/100 at every difficulty.
- **Your cards are held up near the camera at every level.** On Low they used to lie on the felt, too small to read on a phone.
- **The board as flat cards on small screens.** Where a board card would be under 36 CSS px wide (an upright phone, or the table
  screen's wide view), the board is drawn again as flat HTML cards over the table, with the winning cards outlined, and shown hands
  appear the same way on their plates.
- **Auto graphics steps down faster** when frames are far over budget (sized by how far, as pixels cost scale²), with a shorter
  warm-up.
- **Figures in a room** now appear when someone else sits down or a robot joins, not only when your own seat changes.
- **Your plate sits left on an upright phone**, clear of your cards.
- **Button text colours.** A `#ui button` reset outranked every button's own colour, so Raise and the menu's main button had pale text
  on yellow.

## Next

1. **Play it on real devices.** An iGPU laptop, an entry-level Android phone and an iPhone (Safari's zoom, fullscreen and `file://`).
   Perf here is from CPU throttling and SwiftShader only.
2. **A real read for Hard.** Hard believes bets by a fixed amount (`respect`), which makes it more exploitable by a player who bets a
   lot (Aggro loses less against Hard than against Normal). Next: remember how often each player bets and bluffs across hands.
3. **Software rendering is still slow** (about 15 fps after Auto steps down). If real weak devices look like that, Low could use
   cheaper materials (Lambert instead of Standard) for the room and table.
4. **Try a room on hub.p3p2.me** with real phones; `npm run mp` only uses a local server. Check the table screen on a TV.
5. **Your feedback on the look**: the room, the robots, the court cards and the flat board on phones.
6. **Small things.**
   - The portrait bet slider is horizontal, not the planned vertical drag.
   - On a table screen, the person in the seat nearest the camera has no figure (that chair is "yours" everywhere else).
   - On a laptop the board's court cards are hard to read at a glance; a larger corner index would help at every size.
   - The fork link depends on whether `github.com/doublependu/poker` is public.
7. **Plan 0's decisions still to confirm**, Decision 7 (the dealer page and its trust) above all.
