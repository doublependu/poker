# Plan 0: Poker in a living room

Answers `ai/prompt_0.md`, and covers the Spec in `CLAUDE.md`.

Nothing is implemented. This file is the only change to the repo.

## Where things stand

- **This repo is the static web game template.** It has `README.md`, `CLAUDE.md`, `.gitignore`, the GPL-3.0 `LICENSE` and
  `ai/prompt_0.md`. There's no code and no `package.json` yet.
- **The sibling games set the conventions this plan follows** (drone, lattice and friends in `~/Repos/mine/private`):
  - Vite vanilla with three.js.
  - `wrangler.jsonc` as an assets-only Worker, with `"preview_urls": false`.
  - `v.abcd` taken from `git rev-parse HEAD` in `vite.config.js`, and `public/_headers` for caching.
  - A device probe with Auto/Low/Medium/High levels (drone's `src/quality.js`, ported from m-sydney).
  - `playwright-core` driving the installed Chrome from `tools/play/`, with recordings git-ignored.
- **friends already uses `@p3p2/client` 0.2.0**, which is the newest on npm. It loads lazily, so an ordinary visit pays about 2 KB for it.
- **The maize.live favicon is tiny.** `https://maize.live/favicon.svg` is 245 bytes: a rounded square in `#06190b`, an "M" path in
  `#5cb947` and a dot in `#ffd23f`. Canvas2D's `Path2D` takes the same path string, so the card back draws the logo in code and
  downloads nothing.
- **This PC can't test the Spec's weak-GPU targets.** It has an i5-11400F and an RTX 3060, with no integrated GPU, plus Node 24, Docker
  29 and Chrome. Weak hardware is estimated here with CPU throttling and SwiftShader, and needs confirming on real devices with
  `?stats=1`.
- **The fork link may 404 for visitors.** `git remote` points at `github.com/doublependu/poker`, and the link only works for others
  if that repo is public. I couldn't check: the folder is under `private/` and `gh` isn't installed.

## Multiplayer with p3p2: the investigation (prompt item 3)

I read these:

- p3p2 v0.2.0's docs, as synced into `websites/p3p2.me/content/p3p2/`.
- The client's types in friends' `node_modules/@p3p2/client`.
- The `examples/cards.html` example in the archived p3p2 checkout.
- hub.p3p2.me's README.
- maize.live's `setup-p3p2.html`.

### What p3p2 gives a card game

| Need | p3p2 |
|---|---|
| Everyone sees the same seats, bets, pots and board | **The room's log.** The server numbers each op and gives it to everybody in one order, with the sender's player id (`entry.pid`) and the server time (`entry.ts`). Every page runs every op through the same rules engine and ignores invalid ones, as `turns.html` does, so no host has to referee bets |
| Hole cards seen only by their owner | **`room.sendEach(channel, [[member, bytes], …])`.** It's one message, which the server splits so that each member gets only its own part. Any member may send it, not only the host |
| An action clock nobody can fake | A `timeout` op counts only if its server `ts` is past the deadline. Anyone may send it, and the first one wins |
| Who is still at the table | `member.state`: `here`, `away` (page in the background) or `lost` |
| Joining, reloads, chat | Invite link and QR code, the 👥 panel with its chat, and automatic return to the room after a reload |
| A server | The user's own (one Docker image), or a free temporary one from hub.p3p2.me. The hub is an alpha: one room, 5 members, deleted 20 min after it empties and after 60 min at most |

### Does one player have to be the dealer?

**Some page has to shuffle, yes.** The p3p2 server only relays messages. It never runs a game's rules: its design notes rule out "a
referee that nobody in the room controls". Whichever page shuffles knows the whole deck.

**But it doesn't have to be a player's page:**

- **With a table screen.** A TV, laptop or tablet in the living room joins the room as *the table*. It shows the felt, the board and
  the pot, deals the cards, and takes no seat. No player then knows another player's cards, just like a casino dealer.
- **Without a table screen**, the p3p2 host's page deals: the first member who joined, usually whoever made the room. The game never
  shows the deck on that page, but developer tools could. Every other player's page only ever receives its own cards.

Three safeguards go on top of either:

1. **Fair-deal commitments.** Before dealing, the dealer logs a salted SHA-256 hash for each deck position (52 × 16 bytes). Every card
   dealt or shown later comes with its salt, and every page checks it. So the dealer can't swap the river after seeing the bets, or
   deal a card that wasn't in place. It can still peek.
2. **End-to-end encrypted hole cards.** Each player's page makes a WebCrypto P-256 key pair and publishes the public key as a player
   value. The dealer encrypts each player's part with AES-GCM. p3p2's `security.md` says whoever runs the server can read everything
   that passes through it, and with this they see only ciphertext.
3. **A privacy test.** The multiplayer test records every WebSocket frame each page receives. It fails if any frame decodes to another
   player's hole cards.

### With no trusted dealer at all: mental poker

This works over p3p2, but it isn't in this plan (Decision 7). Here's the sketch for later:

- **How it works.** Each page in turn locks every card with its own key and shuffles. The encryption is commutative, on the
  ristretto255 group via `@noble/curves`. Then each page re-locks every card with a separate per-card key, so no page alone can read
  any card.
- **Dealing.** A hole card is dealt when every other page sends its owner that card's key. A board card is turned when every page
  publishes its key.
- **The speed cost is small.** It takes two trips round the table per hand (about 2N server hops), plus about 100 scalar
  multiplications per page, roughly 0.1-0.5 s on a phone. The shuffle animation would hide that.
- **The real cost is that every active player's page is needed for every card.** Phones freeze pages in the background, so one player
  who switches apps mid-hand stalls the whole hand. With a dealer, only the dealer's page matters. A folded player can hand over its
  keys for the rest of the deck, but an active player who has gone away can't.
- **It isn't cheat-proof either.** Without zero-knowledge shuffle proofs, a page that lies about its shuffle is caught only by an
  end-of-hand audit, and that audit reveals everybody's cards, mucked hands included.

The rules engine reaches the deal only through one `Dealer` interface, so this can replace the dealer page later without touching the
rules.

### So

**Yes, p3p2 can carry multiplayer poker** among friends. That's the kind of game it's for: "people you would hand a pack of cards to".
It isn't for strangers or for stakes, which fits the T&C: chips are worth nothing. Part 7 implements it.

Some limits to keep in mind:

- **On the hub, a game lasts at most an hour.** A hub server takes 5 members, a table screen included, and is deleted after 60 minutes
  along with the room's log, so the stacks go too. A self-hosted server keeps the room.
- **The downloaded single file can't join rooms.** A `file://` page's origin is `null`, and a p3p2 room accepts only its game's site.
  The file hides multiplayer and says why.
- **Rooms that cross a deploy.** The game passes `game.version` = the op format's version, which only goes up when ops change. Players
  on different deploys can then keep playing together until that happens.

## Prompt items

| Prompt item | How | Part |
|---|---|---|
| Make a poker game | No-Limit Texas Hold'em, 2-6 seats: cash tables and sit & go (Decision 1) | 2, 5 |
| Realistic 3D cards, as good as the device allows without hurting play | Real-size cards in one instanced draw call: a bend shader, faces drawn in code, an embossed finish, and clearcoat on High | 3 |
| An interesting visual effect when cards are shuffled | A riffle and bridge where a warm light runs along the falling edges, and a flourish every few hands | 3 |
| Card art: the maize.live favicon logo, "Maize.Live", "by Man & Bot", font smaller than the logo | On every card back | 3 |
| A living room where the game happens | A living room built in code around the table, finished after the table is playable | 4 |
| 1. Offline mode with bots | Six robot personalities and three difficulties | 5 |
| 2. Tutorials with hints: beginner rules; intermediate (left blank); advanced card counting | Three lesson tracks with a coach. Intermediate content is proposed. "Counting" is taught as outs and odds (Decision 3) | 6 |
| 3. p3p2 multiplayer with hidden cards; does someone have to deal? | Yes, it can be done. A table screen deals, or else the host's page does (above) | 7 |
| Chips you win and lose | A saved bankroll, table stacks and six denominations | 4, 5 |
| T&C: chips can't be bought or turned into real money | Shown at first start, and linked from the loading, pause and multiplayer screens | 1 |
| Loading and pause screens: "fork me on GitHub", "more games on Maize.Live" | Both screens, plus the download link | 1 |
| Static site; Cloudflare via wrangler; preview URL off | `wrangler.jsonc` with `"preview_urls": false`, deployed with `npm run deploy` | 1 |
| `v.<first 4 of commit>` in an unused corner | Bottom-left, inside the safe area | 1 |
| Full screen and responsive; rotation mid-game; no stuck zoom | Camera fit on every resize, and zoom gestures blocked. Checked by `npm run viewports`, including rotation mid-hand | 1, 8 |
| Scripts that play as a human; balance and fun; recordings not committed | `tools/play/` drives real Chrome through real input. `recordings/` is git-ignored | 2, 5, 8 |
| A link to download the whole game as one HTML file | A second build into `dist/living-room-poker.html`, linked from the loading and pause screens | 1 |
| three.js | `WebGLRenderer` (WebGL2) | 1 |
| p3p2 | `@p3p2/client` 0.2, loaded only when a room opens | 7 |
| Physics engine | None (Decision 6) | - |
| Spec: interactive in 2-3 s, 4 s at most | About 220 KB gzip before play, and nothing else fetched. Budget and load-time checks fail the build | 1 |
| Spec: plays on an iGPU PC and an entry-level phone; probe the device; options up and down | Auto/Low/Medium/High, and rendering only when something moves | 1, 3, 4 |

## Decisions

Tell me if you want any of these changed. Decision 7 is the one I most want you to confirm.

1. **The game is No-Limit Texas Hold'em, with 2-6 seats.** It's the most played form, with the most to teach. Six seats fit around a
   living-room table, and also fit the hub's 5-member rooms. There are four modes:
   - **Cash table**: you buy in from your bankroll.
   - **Sit & go**: 6 players and rising blinds.
   - **Learn**: the three tutorials.
   - **Play with friends**.
2. **The working title is "Living Room Poker"**, shown in the page title, the menu and the single file's name. Renaming is a
   find-and-replace.
3. **"How to count cards" means counting outs and odds.** Every Hold'em hand starts from a freshly shuffled deck, so blackjack-style
   counting across hands does nothing. Counting in poker means counting outs and the cards you can see (dead cards, blockers), then
   turning outs into odds (the rule of 2 and 4) and weighing them against pot odds. The Advanced track teaches that, and its first
   lesson explains why blackjack counting doesn't carry over. Tell me if you meant a blackjack mode instead.
4. **Intermediate content is proposed, since the prompt left it blank.** It covers starting hands by position, pot odds, bet sizing,
   board texture and draws, and reading bet patterns. See "Tutorials and hints".
5. **The chip economy is play money and never sold.**
   - **Bankroll.** You start with 10,000, saved in the browser.
   - **Tables.** There are three: blinds 5/10, 25/50 and 100/200.
   - **Sit & go.** It costs 1,000 to enter and pays 3,000 / 1,800 / 1,200.
   - **Going broke.** When your bankroll can't cover the smallest buy-in, the house spots you 2,000, and your stats count it.
   - **No shop.** There is no purchase, ad or reward flow anywhere in the code.
6. **No physics engine.** Cards and chips are choreographed: splines, easing, the bend shader, and small random offsets so nothing
   looks machined. Nothing on a poker table flies free. Scripted motion is deterministic, so play scripts can replay it, looks
   controlled, and adds nothing to the download.
7. **Multiplayer uses a dealer page: the table screen if there is one, else the host.** It comes with commitments, end-to-end
   encrypted hole cards and the privacy test. Mental poker waits behind the `Dealer` interface, because phones in the background would
   stall it. Tell me if you want it in this plan anyway; it adds roughly a part of its own.
8. **Everything visual is made in code**: card faces, backs, chips, felt, wood and the room. No model, image or audio file is fetched
   before play. The one asset is a subset of a single OFL font (about 10 KB), inlined for the card text and the logo lines.
9. **Opponents are robots, after "Man & Bot".** Each is a figure built from primitives, sitting in a chair, with LED eyes that blink,
   glance at cards and spin a "thinking" ring. Remote people in multiplayer get a plain figure in their chosen colour. Everyone has a
   name plate. On Low, it's chairs and name plates only.
10. **The renderer is `WebGLRenderer` on WebGL2, and it renders on demand.** A poker table is still most of the time, so a frame is
    drawn only while something moves. An idle table costs nothing, which matters on phone batteries and weak GPUs. three r163+
    requires WebGL2, which every target device from the last five years has. A device without it gets a plain message.
11. **Layout.** The game lives in `src/`, the bakes, checks and play scripts in `tools/`, and unit tests in `tests/` under
    `node --test`. Dependencies are pinned: `three` 0.187.0 (as in drone) and `@p3p2/client` 0.2.0. Dev only:
    `vite-plugin-singlefile`, `playwright-core` and `wrangler`.
12. **Port two pieces of your own code from drone**: `src/quality.js` (the device probe and levels) and `tools/play/lib.mjs` (the play
    harness).
13. **The licence stays GPL-3.0, as committed.** "Fork me" then means forks stay open. Third-party code (three MIT, `@p3p2/client`
    MIT, the OFL font) is listed in `THIRD_PARTY_NOTICES.md`.
14. **Sound wasn't asked for, but it's cheap.** Short sounds for the card snap, riffle, chip clack and room ambience are synthesized
    with WebAudio, so there are no files. A mute toggle sits in the pause menu, and sound starts after the first tap, as browsers
    require.

## Design

### Rules engine (Part 2)

- **Cards** (`src/poker/cards.js`): each card is an integer 0-51 (`rank * 4 + suit`), sent over the network as one byte.
- **Evaluator** (`src/poker/evaluate.js`):
  - **What it returns.** One integer per best 5-of-7 hand, in which a bigger number is a better hand.
  - **How it works.** Per-suit rank bitmasks catch flushes, a 13-bit table built at start catches straights, and rank counts give
    pairs and trips.
  - **Speed.** The target is at least 3 M hands a second on this PC.
  - **Tests.** It's checked against a brute-force best-of-21 evaluator on 1 M random hands, and on the known edge cases: the wheel,
    the steel wheel, two sets of trips, three pairs, and a flush beating a straight on the same board.
- **Table** (`src/poker/table.js`): a pure reducer, `apply(state, action) → { state, events }`. All chip arithmetic is integers.
  - **Seats and blinds.** Sitting in and out, moving the button, and posting blinds. Heads-up, the button posts the small blind and
    acts first before the flop.
  - **Betting.** Four rounds. The minimum raise is the last full raise. An all-in short of a full raise doesn't reopen betting for
    players who already acted. An uncalled bet goes back.
  - **Pots.** Side pots, a runout when everyone is all-in, and split pots with the odd chip to the first winner left of the button.
  - **Showdown.** The last aggressor shows first, and the others may muck.
  - **Timeouts.** A timeout checks if checking is free and folds otherwise. Two in a row sit the player out.
  - **Errors.** An invalid action is refused with a reason. It never throws.
- **One reducer for every mode**: offline (actions applied directly), tutorials (with a stacked deck), multiplayer (ops from the log),
  and the headless sims and tests.
- **Deck** (`src/poker/deck.js`): a Fisher-Yates shuffle from `crypto.getRandomValues`, using rejection sampling so there's no modulo
  bias.
  - `?seed=` swaps in a seeded generator for tests and recordings.
  - It always takes a fixed number of draws, avoiding the sort-with-random trap in p3p2's docs.
- **History** (`src/poker/history.js`): each hand is a small JSON record. The last 50 are kept, shown in a "Last hands" drawer, and
  written out by play scripts.
- **Odds** (`src/poker/odds.js`): equity by Monte Carlo, outs and pot odds. Bots, hints and tutorials all use it.

### Bots (Part 5)

- **Bots see what a human would.** A bot decides from a view object holding the public state and its own two cards. It never gets the
  table state, so it can't cheat by accident.
- **Before the flop**, a baked table gives each of the 169 starting hands its equity against 1-5 random opponents
  (`tools/bake-preflop.mjs`, about 2 KB). The bot combines that with its position and the action so far.
- **After the flop**, it runs Monte Carlo equity in a Web Worker. Opponents' ranges are narrowed by what they've done (a raise weights
  them towards stronger hands).
  - 1,000-3,000 trials per decision, which should be under 30 ms on a mid-range phone, and fewer on Low.
  - The bot then weighs equity against pot odds, coloured by its personality.
- **Personalities are parameters, not separate code**: looseness, aggression, bluffing, stickiness (calling down), bet-size habits,
  and tilt after a bad beat. Six robots, each with its own look and an original name:

  | Robot | Style |
  |---|---|
  | Rivet | Tight and solid |
  | Sprocket | Loose and aggressive |
  | Dial-Up | Calling station |
  | Gasket | Rock |
  | Widget | Tricky; slow-plays |
  | Volt | Maniac |
- **Difficulty sets how many mistakes they make.** Easy adds noise to equity, ignores position, mis-sizes bets and runs fewer trials.
  Hard uses position, bluffs with draws, controls the pot and sometimes check-raises.
- **Pace.** A bot thinks for 0.6-3 s depending on how hard the decision is: it snap-folds junk and tanks on big river calls. The time
  scales with the animation speed setting, which includes a Fast option.

### Chips, bankroll and T&C (Parts 1, 4 and 5)

- **Denominations.** 5 red, 25 green, 100 black, 500 purple, 1,000 maize yellow (`#ffd23f`, with the M inlaid), 5,000 orange.
- **Saved locally.** The bankroll and stats (hands, net, biggest pot, refills) live in `localStorage`, versioned so a later format can
  migrate them.
- **Tables.**

  | Blinds | Buy-in |
  |---|---|
  | 5/10 | 400-1,000 |
  | 25/50 | 2,000-5,000 |
  | 100/200 | 8,000-20,000 |

  A table stays locked until your bankroll covers its minimum buy-in.
- **Sit & go.** Six players with 1,500 tournament chips each. Blinds go up every 10 hands. It pays 3,000 / 1,800 / 1,200.
- **Terms & Conditions** (`src/ui/terms.js`).
  - **What it says**, in plain language:
    - Chips are for play only. They can't be bought, sold, traded, or exchanged for money, prizes or anything of value.
    - Nothing in the game is real-money gambling.
    - Multiplayer goes through a p3p2 server run by whoever made the room, not by the game's makers.
    - Your saves stay in your browser.
  - **Where it appears.** It's shown once at first start with "I understand", and linked from the loading, pause and multiplayer
    screens and from the README.
  - This is a plain-language draft, not legal advice.

### Cards (Part 3)

- **Real poker size and scale.** A card is 63.5 × 88.9 mm, with 3 mm corners and 0.3 mm thickness. The scene is in metres, so lights
  and shadows behave at real scale.
- **One draw call for the whole deck.** Each card is a subdivided rounded rectangle, front and back, plus an edge strip: about 300
  vertices. All 52 cards are one `InstancedMesh`. Each instance carries its transform, its face layer and its bend (amount and axis).
- **Cards bend in the vertex shader**, added to the standard material through `onBeforeCompile`. That's how riffles, bridges and peeks
  curve. On Low, cards stay rigid.
- **Faces are drawn with Canvas2D into a `DataArrayTexture`**, one layer per card plus the back. The size depends on the level:

  | Level | Layer size | Extra |
  |---|---|---|
  | Low | 128 × 180 | - |
  | Medium | 256 × 358 | - |
  | High | 256 × 358 | 512 × 716 textures for your hole cards and the board, the cards seen close up |

  Layers are drawn progressively, the back and the first cards needed going first.
- **Face design is original but classic.**
  - Corner indices at top-left and bottom-right, and the standard pip layouts for 2-10.
  - Aces have a large centre pip.
  - Court cards are original geometric portraits with mirrored halves, like a traditional deck, drawn from SVG paths in code. They
    copy no existing deck's art.
  - There's an optional four-colour deck (♠ black, ♥ red, ♦ blue, ♣ green) for small screens.
- **Back**: a white border around a `#06190b` field with a fine lattice of maize kernels. In the centre is the maize.live logo, drawn
  from its own path, and under it two lines, "Maize.Live" and "by Man & Bot".
  - Both lines are smaller than the logo. The logo is about 45% of the card's width; "Maize.Live" has a cap height of about 7% and
    "by Man & Bot" about 5%.
  - Cards are always dealt the same way round, so the text's orientation gives nothing away.
- **Finish.** An embossed-linen normal map made in code, like the "air cushion" finish of real cards. Standard material on Low and
  Medium; Physical with a thin clearcoat on High, so the backs catch the lamp.
- **Your own cards** sit nearer the camera, tilted towards you. Holding them lifts their corners for a peek. On Low they simply lie face
  up.

### The shuffle (Part 3)

It takes about 2-2.5 s at normal speed. A tap skips it, and the setting offers Full, Quick or Off. The sequence (`src/cards/shuffle.js`):

1. **Gather.** The cards sweep in from the felt into a squared deck.
2. **Riffle.** The deck splits and both halves bend up under unseen thumbs. Cards drop alternately in random clumps of 1-3, a few
   milliseconds apart, with a soft flutter sound.
3. **Bridge.** The merged deck arches and cascades flat.
4. **Square and cut.**

The effect, on top of realism:

- **Light on the edges.** On High, a warm streak runs along the falling cards' edges. It's an additive edge highlight in the card
  shader, driven by how fast each card unbends.
- **Glint on the logo.** As the deck arches, the clearcoat glint sweeps across the logo on the backs.
- **A flourish every few hands, in place of the riffle**: either a spring, where the cards arc from one hand to the other in a ribbon,
  or a fan spread across the felt that flips over like dominoes to show the faces and back again.
- **In multiplayer, the shuffle covers the wait.** It plays while the dealer's commitment goes through the log.
- **On Low**, the riffle has no bend (the cards slide together interleaved), and there are no flourishes.

### Table, chips and the living room (Part 4)

- **The table** is built first and has the most detail: an oval for 6 seats, a padded leather rail, a wooden edge, and green felt with
  a fibre-noise texture and a faint Maize.Live mark in the middle.
- **Chips** are 39 × 3.3 mm, with edge spots and an inlay. There's one `InstancedMesh` per denomination.
  - **Stacks.** A greedy breakdown into denominations, in columns of at most 20.
  - **Bets.** They slide to the betting line, gather into the pot at the end of each round, and get pushed to the winner.
- **The room is built in idle chunks once the table is playable.**
  - **Floor and walls**: a wooden floor and a rug, and walls with a window showing a night sky and distant city lights.
  - **Lights**: a pendant lamp over the table, which is the key light and the only shadow caster, and a floor lamp.
  - **Furniture**: a sofa and armchairs at the seats, a bookshelf of instanced books, and a plant.
  - **Fireplace**: shader flames, with a flickering light on High.
  - **Decoration**: a framed maize.live poster.
  - Everything is boxes, lathes and extrusions with textures made in code.
- **Lighting.** A warm 2700 K spotlight from the pendant, a cool fill from the window, and a hemisphere light. On Medium and High, a
  PMREM environment made once from the room gives the clearcoat and chips something real to reflect.
- **Shadows.** The shadow map updates only on frames where something moved. On Low, a soft blob under each card and stack stands in for
  shadows.

### Camera and layout (Parts 1 and 4)

- **The camera sits at your seat**, at eye height, looking down 35-45° at the table.
- **It refits on every resize.** It moves back and up until the table and every seat fit both ways. A portrait phone gets a steeper
  view from higher up; landscape gets the wide one. A rotation tweens the camera smoothly, so nothing jumps or scales wrongly.
- **Your hole cards hang from the camera rig** at the bottom centre, so they stay large at any aspect ratio.
- **Labels are DOM elements.** Name plates, stacks and bets are placed from 3D seat anchors, and reprojected only when the camera moves.
- **At showdown**, the camera dollies towards the board on Medium and High, and cuts on Low. High also gets a slight parallax that
  follows the mouse.

### Graphics levels (Parts 1, 3 and 4)

`src/quality.js` is ported from drone.

- **Auto's first guess** comes from the WebGL renderer's name and GPU kind, `deviceMemory`, core count, whether it's a phone, and the
  screen's pixel count.
- **Auto then corrects itself.** It watches frame times while animations run. Idle frames aren't drawn, so they don't count. It steps
  down on its own and offers to step up.
- **Pause → Settings overrides** the level, resolution scale, shuffle (Full/Quick/Off), animation speed, four-colour deck and sound.

| | Low | Medium | High |
|---|---|---|---|
| Pixel ratio cap | 1 | 1.5 | 2 |
| Anti-aliasing | MSAA 4× (nearly free on phone GPUs; off for software renderers) | MSAA 4× | MSAA 4× |
| Shadows | Blob quads | 1024 PCF, pendant only | 2048 soft PCF |
| Card material | Standard | Standard + linen normal map | Physical + clearcoat + normal map |
| Card faces | 128 px wide | 256 px | 256 px, and 512 px close up |
| Card bend | Off | On | On |
| Room | Table, chairs, floor and walls | Full room, environment reflections | Plus fire, lamp flicker and parallax |
| Figures | Name plates only | Robots | Robots with eye animation |
| Shuffle | Quick riffle, no bend | Riffle and bridge | All shuffles, edge light and glints |

### Loading (Part 1, checked in every part)

- **`index.html` paints the loading screen before any JS runs**, using inline CSS. It shows the title, a progress bar, "Fork me on
  GitHub", "More games on Maize.Live", T&C, "Download the offline version" and `v.abcd`.
- **The JS before play is about 200-240 KB gzip** (an estimate until Part 1 measures it). That's three (renderer, standard and physical
  materials, instancing), the game code, and p3p2's 2 KB entry. `tools/check-budget.mjs` fails the build above 260 KB.
- **Before the first interaction**: the table, the deck, the chips and your seat.
  - The card back and faces are drawn, which should take under 150 ms on a mid-range phone; on Low, layer by layer.
  - The few materials are compiled with `renderer.compileAsync` behind the loading screen.
- **After it**: the bot worker's chunk and the room's furniture. The tutorials load when opened, and p3p2's room client and panel only
  when a room opens.
- **Targets.**

  | Profile | Interactive in |
  |---|---|
  | Desktop broadband | ≤ 1 s |
  | "Fast 4G" with 4× CPU throttle | ≤ 2 s |
  | `npm run loadtime` fails above | 4 s |

### Screens, HUD and controls (Parts 1 and 5)

- **Menu**: Play (cash tables), Sit & Go, Learn, Play with friends, Settings, T&C, and the links.
- **HUD**: the pot, the board, bets, each seat's stack and last action, a 3D dealer button, and an action-clock ring around whoever is
  acting.
- **Action bar**: Fold / Check or Call n / Bet or Raise to n.
  - A slider with presets for ½ pot, ⅔ pot, pot and all-in.
  - While you wait: pre-actions (check/fold, call any).
  - **Keys**: F folds, C checks or calls, R raises, arrows or the wheel adjust, Enter confirms, Esc pauses.
  - **Touch**: buttons are at least 48 px, in the thumb zone. In portrait, the slider is a vertical drag.
- **Pause** (Esc, or the button at top-right): resume, settings, how to play, last hands, T&C, download, "Fork me on GitHub", "More
  games on Maize.Live". In multiplayer, pausing doesn't stop the table, and the pause screen says so.
- **Corners**: the version `v.abcd` sits bottom-left inside the safe area, small and low-contrast. p3p2's 👥 button goes top-left, and
  pause goes top-right.
- **Accessibility**: an ARIA live region announces actions ("Rivet raises to 120"). With reduced motion set, the shuffle is Quick and
  the camera doesn't dolly.

### Tutorials and hints (Part 6)

- **Lessons are data.** Each step holds:
  - a stacked deal and the bots' scripted actions;
  - the action expected from you;
  - the coach's text;
  - what to highlight (glowing cards or chips, a pulsing button).

  The rules engine plays it like any other hand.
- **The coach is a friendly robot in the seat next to you.** The "?" hint gives:
  - your hand's name and your equity against the field;
  - the pot odds;
  - a suggested action, and why.

  Hints are always on in tutorials. A Hints toggle, off by default, brings them to normal offline play.
- **Beginner** ("Learn the rules", about 8 lessons):
  1. Hand rankings, with a "which hand wins?" quiz played with 3D cards.
  2. The deal and the four betting rounds.
  3. The blinds and the button.
  4. Check, bet, call, raise and fold.
  5. The best five of seven.
  6. Showdowns and split pots.
  7. All-in and side pots.
  8. A free hand against Easy bots, with hints on.
- **Intermediate** (proposed, about 6 lessons):
  1. Starting hands by position.
  2. Pot odds: when a call pays.
  3. Bet sizing for value and for bluffs.
  4. Board texture and draws.
  5. Reading bet patterns. The robots' personalities are readable on purpose.
  6. Playing out of position.
- **Advanced** ("Counting cards", about 6 lessons):
  1. Why blackjack counting doesn't apply.
  2. Counting outs, clean and tainted.
  3. The rule of 2 and 4.
  4. Outs → equity, weighed against pot odds: call or fold.
  5. Dead cards and blockers: what you can see removes outs.
  6. Implied odds.

  Then **count drills**: live hands pause on the flop or turn and ask "how many outs?". After you answer, the outs fan out above the
  deck as glowing cards. The drills are scored.

### Multiplayer (Part 7)

- **Getting a room.** "Play with friends" says what's needed in one paragraph. It links to a free temporary server (hub.p3p2.me) and the
  setup guide (maize.live/setup-p3p2.html), then opens p3p2's panel. The game is `{ id: 'living-room-poker' }`. `vite.config.js`
  excludes `@p3p2/client` from `optimizeDeps`, as its README asks.
- **Setting up the table.**
  - The first page to arrive sets the table with `room.offer('table', …)`: blinds, buy-in, seconds to act, and whether robots fill
    empty seats.
  - Members take seats with a `seat` op, which binds the seat to their `pid`.
  - Anyone seated presses Start.
- **The state is the log.** Its ops: `seat`, `leave`, `start`, `deal`, `act`, `timeout`, `board`, `show`, `muck`, `void`, `rebuy`,
  `table-screen`.
- **Every page applies every op with the same reducer, and checks it.**
  - **`act`**: its `pid` must own the seat; bots' ops must come from the page running them.
  - **`timeout`**: its server `ts` must be past the deadline.
  - **`board` and `show`**: they must open the dealer's commitments.
  - Duplicates are ignored, so the first op wins.
- **The dealer** is named in the hand's `deal` op: the table screen if one is here, else the p3p2 host.
  1. It shuffles and logs the commitments in the `deal` op.
  2. It sends the hole cards with one `sendEach` on the `hole` channel. Each part is the player's two cards and salts, about 60 bytes
     encrypted with AES-GCM.
  3. It turns board cards with `board` ops.
- **A page that reloads mid-hand** asks the dealer for its cards again (`room.send('hole?', …, { to: dealerId })`).
- **When someone isn't there:**
  - **Dealer gone.** If a hand needs the dealer and it has been away or lost for 20 s, any page may log `void`. Every page then returns
    that hand's bets, since the reducer knows the stacks at hand start. The next hand gets a new dealer.
  - **Player gone.** An away player's clock runs as usual (30 s by default, 15 s while away), and then any page logs the timeout. After
    two timeouts in a row, the player sits out until they press "I'm back".
- **Robots** in empty seats are run by the dealer page.
- **Snapshots.** Between hands, the host calls `room.log.snapshot()` with the seats, stacks, hand number and settings. That's a few KB,
  far under the 1 MB log cap.
- **Chips in a room** start from the room's buy-in. They're separate from your offline bankroll, so nothing in a room can be farmed into
  the bankroll. A rebuy is allowed when you're broke, if the room's settings allow it.
- **Table screen.** "Use this screen as the table" appears once in a room. That page claims the role with a `table-screen` op, shows
  the table from above with no action bar, and deals. If it was already the host, nothing changes; if not, the claim still holds,
  because any member can `sendEach`.
- **Chat** is p3p2's own, in its panel.
- **WebCrypto needs a secure context.** That's always true on the deployed https site, and p3p2 servers have to be https anyway (as
  maize.live's setup page says). For LAN tests, the dev scripts run Chrome with `--unsafely-treat-insecure-origin-as-secure`.

### Single-file download (Part 1)

- **`npm run build` runs two Vite builds.** The site goes into `dist/`. Then `vite build --mode single` with `vite-plugin-singlefile`
  writes `dist/living-room-poker.html`, with the JS, CSS, font and bot worker all inlined. It should come to about 0.8-1 MB.
- **The link** is on the loading and pause screens, with the `download` attribute.
- **In the file**, multiplayer is hidden with a note explaining why. The version still shows, and the bankroll lives in that file's own
  `localStorage`.
- **`tools/check-dist.mjs`** checks that the single file fetches nothing from the network (it may still contain links) and that both
  builds carry the same version.

### Mobile and responsive (Parts 1 and 8)

- **No stuck zoom.**
  - The viewport meta sets `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover`.
  - The canvas has `touch-action: none`, and the UI `touch-action: manipulation`.
  - iOS Safari ignores `user-scalable`, so `gesturestart`, `gesturechange` and double-tap are blocked in code as well.
  - The page has `overscroll-behavior: none`.
- **Rotation.** `resize`, `visualViewport.resize` and `orientationchange` feed one handler, which runs on the next frame. It sizes the
  renderer (CSS px × the capped pixel ratio), sets the camera's aspect, refits, and reprojects the labels.
- **Full height and notches.** `100dvh` with safe-area insets. Phones that support the Fullscreen API get a fullscreen button; iOS
  Safari doesn't support it.

### Deploy and version (Part 1)

- **`wrangler.jsonc`**: `name: "poker"`, `assets.directory: "./dist"`, `"preview_urls": false`, `not_found_handling: "none"`.
- **Version.** `vite.config.js` slices four characters off `git rev-parse HEAD` into `VITE_APP_VERSION`, as drone does. It shows as
  `v.abcd`.
- **`npm run deploy`** runs `tools/predeploy.mjs` first. That warns about uncommitted changes, since a build from a dirty tree would show
  the last commit's version. Then it builds, checks `dist/`, and runs `wrangler deploy`.
- **`public/_headers`**:
  - Hashed assets are cached for a year as immutable, and `index.html` revalidates every time.
  - The single file is cached for a day.
  - A CSP lets the game connect to any `https:` or `wss:` host, since a p3p2 server can be anywhere, and allows `blob:` workers.

### Testing, play scripts and balance (Parts 2, 5 and 8)

- **Unit tests** (`npm test`) cover:
  - the evaluator, and the reducer's rules (side pots, short all-ins, heads-up, timeouts);
  - commitments and the encryption round trip (Node has WebCrypto);
  - chip conservation and seeded determinism;
  - bots never making an invalid action.
- **`npm run sim`** plays bots against bots headless, 100 k hands per setup in Node workers. It checks:
  - chips are conserved and no hand gets stuck;
  - each personality's VPIP, PFR and aggression land in its band;
  - Hard beats Normal beats Easy in bb/100, with confidence intervals.
- **`npm run play`** is Playwright driving real Chrome with real mouse, keyboard and touch input.
  - **Strategies**: Novice (plays too many hands, calls too much), ABC (tight and solid), Aggro, and Clicker (random legal clicks, to
    shake out UI bugs).
  - **What they can see**: only what's on screen, read through a `?test=1` hook that holds the visible state and never the deck.
  - **Recordings**: video, a trace, console errors and hand histories go to `recordings/<date>-<scenario>/`, which is git-ignored.
  - **Report**, per strategy and difficulty: bb/100, hands per hour, time spent waiting for bots, showdown %, how often a player busts
    in the first 100 hands, and the longest losing streak.
- **Balance targets** to tune against (starting values):

  | Player | Easy | Normal | Hard |
  |---|---|---|---|
  | ABC | +15 to +40 bb/100 | −5 to +15 | −20 to 0 |
  | Novice | About break-even, so a beginner can win sometimes | - | - |

  On top of those, on Easy a 1,000 buy-in shouldn't bust in fewer than 30 hands on average. A hand should take 20-40 s at normal speed.
- **`npm run viewports`** takes phone, tablet and desktop sizes in both orientations, and rotates mid-shuffle, mid-action and at
  showdown. It checks that the canvas fills the screen, the action bar is reachable, nothing overflows, and the page never zooms.
- **`npm run perf`** records frame times during the shuffle, deal and showdown at each level, with 4× and 6× CPU throttling and under
  SwiftShader.
- **`npm run loadtime`** measures time to interactive under network and CPU throttling, and fails above 4 s.
- **`npm run mp`** starts a local p3p2 server (Docker `p3p2/p3p2:0.2`) and plays 50 hands with a table screen, 3 players and 2 robots
  in one room. Along the way it reloads a player mid-hand, backgrounds the dealer and cuts a connection. It runs the privacy check on
  every frame each page receives.
- **Tutorials** are each finished by a play script that follows the hints.

## Parts

Each part leaves something that runs and deploys.

### Part 1: The shell

- Vite and three: the loading screen with its links, the menu, the pause screen, the T&C, the version and settings.
- `wrangler.jsonc`, `_headers`, the deploy scripts and the single-file build.
- Full-screen responsive layout and zoom blocking.
- The device probe and levels, and the on-demand render loop.
- Budget and load-time checks.

**Done when**: an empty felt table deploys; `v.abcd` shows; the single file opens from disk; and the measured bundle confirms or
corrects the 220 KB estimate.

### Part 2: The rules

The cards, evaluator, deck, reducer, history and odds, with unit tests and the headless sim (using a trivial bot).

**Done when**: 100 k simulated hands conserve every chip, and the edge-case tests pass.

### Part 3: The cards

Card geometry, faces and back, materials, the texture array per level, and the deal, flip and peek animations. The shuffle and its
flourishes.

### Part 4: The table and the room

The table, chips and stacks, bet and pot movement, the living room built progressively, the lighting for each level, and the robots and
figures.

### Part 5: Playing alone

The HUD and action bar, the bots in their worker, bankroll and tables, sit & go, the history drawer, settings and sound.

**Done when**: a full session plays through by hand and by `npm run play`.

### Part 6: Learning

The lesson engine, the coach and hints, and the three tracks. A play script finishes every lesson.

### Part 7: Friends

p3p2: seats, ops, the dealer, commitments, encrypted hole cards, timeouts and voided hands, robots, snapshots and the table screen.

**Done when**: `npm run mp` passes, privacy check included.

### Part 8: Play, balance, budgets

Play-script runs across strategies and difficulties; tuning against the balance targets; viewports and rotation; perf at each level;
load time; and fixing what they find. Then `ai/next_0.md`.

## Not verified

- **Real weak hardware.** An Intel UHD 620 laptop, a Mali-G52 phone or an older iPhone can only be estimated here, from CPU throttling
  and SwiftShader.
- **iOS Safari.** Its zoom gestures, fullscreen and `file://` behaviour all need checking on a device.
- **hub.p3p2.me.** It's an alpha, so its uptime and limits may change. The tests run against a local Docker server.
- **Whether `github.com/doublependu/poker` is public**, which the fork link depends on.
- **Every size and time in this plan is an estimate** until Part 1 measures the real bundle and load time.
- **`vite-plugin-singlefile` with three and an inlined worker**: to be confirmed in Part 1.

## Risks

1. **three.js may eat the load budget.** Part 1 measures it before anything else is built, and trims imports if it's over.
2. **Texture memory on low-end phones.** The layer sizes per level are chosen for this, and `npm run perf` checks memory as well as
   frame times.
3. **A room made in code can look like programmer art.** Lighting and palette carry most of it. If it isn't enough, a few CC0 glTF
   models can be lazy-loaded after play starts, with no cost to the first load.
4. **Bots that are dull or that bully.** The difficulty spread, sims and play-script reports keep this honest. Expect a round of
   tuning with your feedback.
5. **Phones in the background during multiplayer.** Timeouts and voided hands keep the table moving, and a table screen avoids a phone
   dealer.
6. **Dealer trust.** The host could peek with developer tools. The game says so on the multiplayer screen, and suggests a table screen.
7. **The hub's one-hour limit ends sessions.** The multiplayer screen says so, and points to self-hosting.
8. **Court card art.** Original geometric designs will need a round of iteration with you.
9. **Scope.** This is a large prompt. The parts are ordered so the game is playable from Part 5, and Parts 6-7 can move to a later
   plan without blocking anything.

## Files

```
index.html                  loading screen markup and inline CSS
vite.config.js              version, single-file mode, optimizeDeps exclude for @p3p2/client
package.json
wrangler.jsonc
public/_headers             cache policy and CSP
public/favicon.svg          a card back in miniature
src/main.js                 boot: probe, renderer, loading → menu
src/app.js                  screens and modes
src/quality.js              levels and Auto (ported from drone)
src/render/                 renderer, on-demand loop, camera fit, lights, environment
src/cards/                  geometry, faces.js, back.js, material.js, deck.js (the view), shuffle.js, motion.js
src/table/                  table, chips, stacks, dealer button, seat labels
src/room/                   living room pieces, built progressively
src/figures/                robots and player figures
src/poker/                  cards, evaluate, deck, table (reducer), history, odds
src/bots/                   personalities, decide.js, worker.js, preflop.json (baked)
src/tutorial/               lesson engine, coach, beginner/intermediate/advanced lessons
src/net/                    p3p2 room, ops, dealer, commit.js, seal.js (ECDH + AES-GCM), table screen
src/ui/                     hud, action bar, menu, pause, settings, terms, history drawer
src/audio/                  synthesized sounds
src/fonts/                  the OFL font subset, inlined
tests/                      *.test.mjs under node --test
tools/                      bake-preflop.mjs, sim.mjs, check-budget.mjs, check-dist.mjs, loadtime.mjs, perf.mjs, predeploy.mjs
tools/play/                 lib.mjs (ported), run.mjs, strategies/, viewports.mjs, mp.mjs, balance.mjs
THIRD_PARTY_NOTICES.md
README.md                   updated for this game
.gitignore                  + recordings/, .wrangler/
ai/next_0.md                written at the end of Part 8
```
