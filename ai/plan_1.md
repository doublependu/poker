# Plan 1: Home Poker on a cream carpet ringed with pillows, cards you can read, a showier shuffle, and a pause after the showdown

Answers `ai/prompt_1.md`. It also covers the rename asked for in chat: the game becomes "Home Poker", with the multiplayer game id
`home-poker`. It keeps to the Spec in `CLAUDE.md`.

Nothing is implemented. This file is the only change to the repo.

## Where things stand

The numbers come from `ai/next_0.md` and the screenshots in `recordings/`.

- **The living room.** `src/room/room.js` (490 lines) is loaded lazily and built in idle time. It holds the floor, rug, walls, window,
  fireplace, sofa, bookshelf, lamp, plant and poster. `src/figures/robots.js` (227 lines) seats the robots in chairs, with their hands
  on the rail, on Medium and High, and shows the chairs alone on Low. The menu looks at the room from the doorway (`roomPose` in
  `src/render/camera.js`).
- **The room is most of what the GPU draws.** Medium and High take about 190 draw calls and 71 k triangles, against 41 and 11 k on Low.
  Under SwiftShader, Medium and High run at 5 fps.
- **The table.** `src/table/table-mesh.js` builds the green felt (with a faint logo and "MAIZE.LIVE" on it), a wooden racetrack, a
  padded rail, an apron, two legs and two feet.
- **Low has no shadows at all.** Plan 0 promised soft blobs under cards and chips on Low, but they weren't built: cards, chips and the
  button cast shadows only when `quality.shadows > 0`. That's fine on dark green felt, but white cards on a cream carpet would barely
  stand out.
- **What's drawn over the scene is styled for a dark table.** The name plates are near-black (`rgba(8, 18, 11, .82)`), and the version
  tag is cream at 38% opacity, so it would disappear on a cream carpet.
- **The camera tilts with the mouse on High.** In `app.js`, a `pointermove` listener calls `stage.setParallax`.
- **The card back has text.** `drawBack()` in `src/cards/faces.js` draws the logo at 45% of the card's width, with "Maize.Live" and "by
  Man & Bot" under it. The favicon (`public/favicon.svg`) is already the back with the logo only.
- **Board cards are hard to read on a laptop.** In `recordings/look-…-laptop-medium/5-flop.png` (1280×720), a board card is about
  42 px wide and 37 px tall on screen. The corner index is 12.5% of the card's height, so it ends up about 5 px tall. Upright phones
  already get flat HTML cards over the board, because their board cards come out under 36 px wide (`src/ui/labels.js`).
- **The shuffle stays small on screen.** `src/cards/shuffle.js` gathers, riffles, bridges, squares and cuts at the deck spot, (-0.30,
  0.12) on the felt. Every 4th hand a spring or fan flourish replaces the riffle. The whole show stays within about a card's length of
  the deck spot: about 100 px across on the laptop.
- **The deal has no spin.** In `TableView.deal()` each card flies for 0.34 s on a 4 cm arc, 0.11 s after the one before. For the
  board, one card is burned, then each card slides to its slot and flips.
- **The next hand starts by itself.** Offline, `OfflineGame.betweenHands()` waits for the camera, then 1.1 s, then deals again. In
  multiplayer the next hand starts 4.5 s after the last op (`BETWEEN_MS`). In the lessons, the scripts say why a hand won in their own
  words, and only some of them do.
- **Moving the camera redraws the shadows.** `applyPose()` marks the shadow map dirty on every camera move. A zoom gesture would then
  redraw the shadow map on every frame, though the lamp's shadows don't depend on the camera at all.
- **Where the name appears:**
  - `index.html`: the title, the heading, the description, the noscript message and the download link;
  - the menu's header in `src/app.js`;
  - `package.json` and `package-lock.json`;
  - the single file's name, in `vite.config.js`, `src/ui/dom.js`, `tools/check-dist.mjs` and `public/_headers`;
  - `README.md` and `THIRD_PARTY_NOTICES.md`;
  - the p3p2 game id in `src/net/boot.js`.

  Saves are stored under `poker-…` keys, which don't contain the name.

## Prompt items

| Prompt item | How | Part |
|---|---|---|
| Rename (asked in chat): "Home Poker", game id `home-poker` | Title, menu, page text, package name and single file (`dist/home-poker.html`). The p3p2 id becomes `home-poker`. Saves keep their keys | 1 |
| Feature 1: remove the environment | The room and its furniture go, along with the robots and chairs (Decision 1) | 1 |
| Feature 2: replace the green table with a creamy white carpet | The whole table goes: felt, rail, wood and legs. A plush cream carpet fills the view, with a soft sheen on High. Cards and chips cast shadows at every level, so white faces stand out on cream | 1 |
| Feature 2: pillows of different sizes and colours round the play area | About 16 pillows of four kinds in a loose ring where the rail was. A floor cushion at each seat takes that player's colour. The ring opens at your seat | 1 |
| Feature 2: the mouse doesn't tilt anything | High's parallax goes. Zooming moves the camera towards the point without tilting it, and nothing else follows the pointer | 1, 2 |
| Feature 5: card back, no text, just the logo | `drawBack()` loses both lines. The logo is centred and larger. The border, the kernel lattice and the gold rule stay | 2 |
| Issue 1: the cards on the table are too small to read | Bigger corner indices, board and shown cards drawn 1.25× real size, a faint edge on faces, and a steeper camera. The target is a board index at least 12 px tall at 1280×720, up from about 5 px | 2 |
| Issue 1: zoom in on part of the table | Wheel, pinch and drag to zoom and pan. A tap on the board, a shown hand or the pot zooms to it, and a magnifier button and the Z key do too. At a showdown the camera frames the board and the shown hands | 2 |
| Feature 3: better shuffling and dealing, inspired by real shuffles, fancy | Five shuffle shows staged in front of the carpet, where they look larger, their shadows showing how high they float. Gold trails, edge light and a ripple through the carpet's pile. Cards are dealt with spin and skid, the flop is spread like a casino dealer does it, and an all-in runout squeezes its cards | 4 |
| Feature 4: after the showdown, wait for a button before the next hand | A result card with **Next hand** (Enter, Space or N). Hands won without a showdown carry on as now. In multiplayer, the next hand waits until everyone has pressed Next or 20 s have passed | 3 |
| Feature 4: in tutorial mode, explain why someone wins | `src/poker/explain.js` compares the hands: their categories, the kicker that decides, the board playing, side pots. Pip says it after every showdown in the lessons and practice hands | 3 |
| Spec: load time and weak devices | Removing the room and table pays for the new effects. Effects are gated by level, and the budget, load-time and perf checks run again | 1, 4, 5 |

## Decisions

Tell me if you want any of these changed. Decisions 1-4 are the ones I most want you to confirm.

1. **The robots and chairs go too.** They were built around the table: sitting in chairs, with their hands on the rail. Without the
   table and the chairs they'd need new poses. The floor cushions, one in each player's colour, now show who sits where.
   - **What's lost.** Plan 0's Decision 9 put a robot in each seat, after "Man & Bot". Each name plate keeps the robot's colour, and
     the plate's "thinking" state (already there) stands in for the spinning ring.
   - **Pip** becomes just the speech bubble.
   - If you want the robots kept, I'd seat them cross-legged on their floor cushions on Medium and High.
2. **The carpet fills the view**, so no edge of it ever shows and nothing lies beyond it. The pillows frame the play area, not an edge
   of the carpet.
   - **Colour.** A warm cream, a step darker than the card faces (around `#ece2cd` against the faces' `#fbf8f0`), so a face-up card
     still stands apart. Shadows and a faint edge on the faces (Decision 5) do the rest.
   - **Light.** Soft, warm and even, with a gentle falloff towards the screen's edges.
   - The alternative is a rug with bound edges on a dark floor. That would bring back a bit of a room, so I'd rather not.
3. **Pillows ring the play area and mark the seats.**
   - **The ring.** A large floor cushion at each other seat, in that player's colour (the same as their name plate). Smaller throw
     pillows, lumbar pillows and round poufs sit between them, in a warm palette that stands out on cream.
   - **Your seat.** The ring opens there. You're sitting there, and pillows between the camera and the cards would block your view.
   - **Placement.** It comes from a fixed seed, so it looks casual but is the same every time.
4. **Nothing follows the mouse.**
   - **No parallax.** High's slight parallax goes.
   - **Zooming doesn't tilt.** The wheel is the mouse too, so zooming moves the camera straight towards the point you're looking at,
     keeping its angle.
   - **Zoom range.** Up to about 4×, set per screen so that a board card can fill about a fifth of the screen's height.
   - **When the camera moves.** Only in four cases:
     - you zoom or pan;
     - a showdown;
     - the start of a hand, which brings it back to your seat;
     - the screen turning.

     The menu's room view goes with the room: the menu sits over the carpet.
5. **Cards are drawn for reading, not exact realism.** "This is a computer simulation" allows it.
   - **Jumbo corner indices on every face.** The rank goes from 12.5% to about 21% of the card's height, with the suit under it, as on
     jumbo-index decks. The pips and court art move inwards to make room, and the 10 is drawn condensed.
   - **The board and shown hands are drawn at 1.25× real size.** The board's slots are spaced out to suit. Opponents' face-down cards
     and the deck stay real size.
   - **A faint grey edge** (1% of the card's width) runs inside every face, so white cards don't merge into the cream carpet.
6. **The back has the logo only.** The two lines go. The logo moves from 40% of the height to the centre, and grows from 45% to about
   60% of the width. The white border, the dark green kernel lattice and the gold rule stay. This drops plan 0's two lines, as the
   prompt now asks. The favicon already shows the logo only, so it doesn't change.
7. **The game waits after showdowns only.** A hand won by everyone folding carries on after a short pause, as now. Waiting after every
   folded preflop would be tedious. Settings gets "After a showdown: Wait for me / Carry on", which defaults to Wait for me.
8. **Multiplayer gets a `ready` op.** The next hand starts when every seated person has pressed Next, or after 20 s. One player who
   walks away then can't hold up the table. Hands won by folds keep the 4.5 s gap. The op format's version (`OP_VERSION`) goes from 1
   to 2, following plan 0's rule.
9. **Who gets explanations.** They come automatically in the lessons and practice hands, which are the tutorial mode. In ordinary play,
   when Hints are on, the result card also has a **Why?** button with the same text. That's a small step beyond the prompt, and costs
   nothing, since the text is already there.
10. **The shuffle is a rotation of shows, about 3 s each at normal speed.**
    - **The rotation.** The first hand of a session opens a new pack and then does the air riffle. After that it's the air riffle on
      most hands, and every third hand one of the wash, the strip and spring, or the helix in turn.
    - **Settings.** Full, Quick (about 1.2 s) and Off stay. A tap still skips the show.
    - **Faces.** They show only in the new-pack opening, because a shuffle that showed faces would look as if it could be tracked.
11. **The deal still comes from the deck spot**, now with spin, skid and rhythm. Your two cards land in front of you, then lift and
    turn up into your hand.
12. **The effects are made for a light surface.** Additive light, as used for the old edge glow on green felt, all but vanishes on
    cream.
    - **Trails and sparks** use ordinary blending, in maize gold (`#e0a800`) and the back's deep green.
    - **The "ring of light"** becomes a ripple through the carpet's pile. It's done in the carpet's own shader, so it adds no draw
      call.
    - **Cards in the air** cast shadows on the carpet, which shows how high they float.
13. **The name is Home Poker.**
    - **Changed:** the game id (`home-poker`), the single file (`home-poker.html`) and the package name (`home-poker`).
    - **Kept: the Worker's name** in `wrangler.jsonc`, `poker`. Renaming it would make a new Worker at a new URL. Say if you want that
      too.
    - **Kept: the save keys** (`poker-settings`, `poker-history`, `poker-quality` and the others), so bankrolls, stats and settings
      carry over.
    - **Old rooms.** A room opened from an older deploy stays on `living-room-poker`, so pages on the old and new versions never meet.
      The `OP_VERSION` bump would separate them anyway.

## Design

### The name (Part 1)

- **"Home Poker"** replaces "Living Room Poker" in `index.html` (the title, the heading and the noscript message), the menu's header,
  `README.md` and `THIRD_PARTY_NOTICES.md`.
- **Wording about the living room changes:**
  - the description becomes "Texas Hold'em at home: play robots, learn the game, or deal for friends. Play money only.";
  - the menu's "Phones round a living room, through a p3p2 server" becomes "Friends on their phones, through a p3p2 server".
- **The single file** becomes `dist/home-poker.html`. That covers `SINGLE_NAME` in `vite.config.js`, `SINGLE_FILE` in
  `src/ui/dom.js`, the download link in `index.html`, its cache rule in `public/_headers`, `tools/check-dist.mjs` and the README.
- **`package.json`** and the two `name` fields in `package-lock.json` become `home-poker`.
- **In `src/net/boot.js`**, the game becomes `{ id: 'home-poker', version: OP_VERSION }`.
- **Comments** that mention the living room are updated as their files are touched. `ai/` keeps its history as written.

### The carpet instead of the room and the table (Part 1)

- **Removed:**
  - `src/room/room.js`, `src/figures/robots.js` and `tools/play/room-shots.mjs`;
  - every `app.figures?.…` call, in `offline.js`, `tutorial/engine.js` and `net/room-game.js`. Where seats change, the call becomes
    `app.pillows.colour(…)`, which recolours the floor cushions;
  - the `room` view and `roomPose`;
  - the parallax: the `pointermove` listener in `app.js` and `stage.setParallax`;
  - the whole table in `src/table/table-mesh.js`: felt, racetrack, rail, apron, legs and feet. The logo and text on the felt go with
    it.
- **The carpet** (`src/table/carpet.js`):
  - **Placement.** It's one plane at the felt's old height, so every spot in `src/table/layout.js` keeps its coordinates. It's 8 × 8 m,
    larger than any view takes in.
  - **Texture.** Drawn in code and tiled: a cream base with tufted pile noise (the felt's fibre code, reworked), as a colour map and a
    normal map.
  - **By level.** Low: the colour map on a standard material. Medium: plus the normal map. High: `MeshPhysicalMaterial` with
    `sheen`, three's fabric term, so the pile catches the light at low angles.
  - **The ripple** (Decision 12) lives in its shader. Two uniforms, a centre and a start time, bend the normals in an expanding ring and
    shade it a little, so the pile looks as if a wave pressed it flat.
- **The pillows mark the seats.** The old felt's betting line goes with the felt. The floor cushions (below), chips, cards and plates
  show where each player sits. The old felt outline stays as an invisible ring in `layout.js`: it bounds the play area, the zoom and the
  pillows.
- **Light** (`src/render/lights.js`):
  - **The key light.** The warm light from above stays as the key light and the shadow caster, wider and softer.
  - **Fill.** The hemisphere light is brighter.
  - **Exposure.** It's tuned so the cream stays cream and doesn't clip to white. The screenshots are checked for clipping at each level.
  - **Reflections.** The reflection environment on Medium and High stays. It's three's `RoomEnvironment`, which is never seen; it only
    gives the chips and the clearcoat something to reflect.
- **Shadows at every level:**
  - **Medium and High** use the key light's shadow map, as now.
  - **Low** gets the soft blobs plan 0 promised (`src/table/blobs.js`): one instanced mesh of soft dark quads, under each card, each
    chip pile, the button and each pillow. That's 1 draw call, and it follows the poses each frame.
- **What's drawn over the scene:**
  - **Plates, bet tags and the pot tag** become light (cream-white with dark text and a soft shadow), so they read on cream.
  - **The version tag** turns dark grey.
  - **The flat board cards** get a thin border.
  - The action bar, the panels and Pip's bubble keep their dark backgrounds.
- **Quality levels** drop `room`, `figures`, `eyes`, `fire` and `parallax`. They gain:
  - `sheen`;
  - `pillows`: how many pillows there are, and how finely they're shaped;
  - `trails`, `ripple` and `sparks` (Part 4).
- **The menu** sits over the carpet at your seat's view, inside the ring of pillows, with the deck squared and no chips. The floor
  cushions take the colours of the robots shown on the menu.
- **The test hook's `roomReady`** becomes `idleReady`, set once the deck's faces have all been drawn. `look.mjs`, `perf.mjs` and
  `viewports.mjs` wait on it instead.
- **Measure again:**
  - **Draw calls and frame times.** I expect Medium and High to fall from about 190 draw calls to about 45, with the pillows' 4
    included.
  - **Auto's first guess for phones.** If Medium now holds 60 fps with the CPU slowed 4× and does far better under SwiftShader, Auto
    starts phones with 4 GB or more at Medium.

### Pillows round the play area (Part 1)

- **Where.** In a loose ring just outside the play area, where the table's rail used to be.
  - **At your seat** the ring opens (Decision 3).
  - **On the table screen**, the multiplayer view from above where every seat is shown, the ring closes all the way round.
- **What.** About 16 pillows of four kinds:

  | Kind | Size | Where |
  |---|---|---|
  | Floor cushion, square, with a button tuft in the middle | about 60 × 60 × 14 cm | One at each other seat, in that seat's colour |
  | Throw pillow | 40-50 cm square, 12 cm thick | Two or three in each gap between seats |
  | Lumbar pillow | about 30 × 50 cm | Here and there among the throw pillows |
  | Round pouf | about 45 cm across | At the ends of the long sides |

  Sizes vary by up to 15%. Each pillow lies at a slight angle, and some lean on a neighbour. The arrangement comes from a fixed seed, so
  it's the same every time and in every screenshot.
- **Colours.**
  - **Floor cushions** take their player's colour, the same as their name plate. An empty seat's cushion is a neutral oatmeal.
  - **The rest** come from a warm palette that stands out on cream: terracotta, mustard (near the logo's maize), sage, teal, dusty rose,
    navy, and the logo's green.
- **How they're made** (`src/table/pillows.js`):
  - **Shape.** One shape per kind, built in code like a real pillow: two sheets sewn at the edge, puffed in the middle, with pinched
    corners. The pouf is a short cylinder with a domed top.
  - **Draw calls.** Each kind is one instanced mesh with a colour per instance, so 4 draw calls in all.
  - **Fabric.** The cards' linen normal map, at a coarser scale. On High the material adds `sheen`, as the carpet does.
- **By level:**
  - **Low:** about 10 pillows, coarser shapes, a plain material, and blob shadows.
  - **Medium:** all of them, with the weave.
  - **High:** the same, with sheen.

  Medium and High come to about 12 k triangles (an estimate).
- **When they're built.** Before the loading screen goes, since they're part of the first view. I expect that to take under 20 ms on the
  slow-phone profile. If it measures over 30 ms, they move to idle time after the menu shows, as the room did.
- **Framing.** The camera's fit doesn't change: the play area must fit, and pillows may be cropped at the screen's edges, the far ones
  at the top.
- **Shadows.** On Medium and High they cast shadows on the carpet. They never move, so they only cost something when moving cards make
  the shadow map redraw.

### Card design and readable cards (Part 2)

- **The back** (Decision 6): `drawBack()` without the two lines, and `drawLogo()` centred at about 60% of the width. The soft glow behind
  the logo moves with it.
- **Jumbo indices** in `drawFace()`, as in Decision 5. The four-colour deck still applies.
- **The faint edge** inside every face, drawn in `drawFace()`.
- **A scale for each card.** `DeckView` poses gain a `scale` (it's always 1 today), used when the instance matrix is composed. Board and
  shown cards use 1.25. The board's spacing goes from 7.4 to about 8.8 cm, so five cards span about 42 cm. The bend in the shader
  scales with the card.
- **A steeper camera.** `fitCamera()`'s pitch goes from 42° to about 50° in landscape, and from 62° to about 66° in portrait. Both are
  starting values, to be tuned by measurement. This is your seat's fixed view, so it doesn't change with the mouse or the zoom. The far
  rail leaves the fit points, since the rail is gone.
- **The flat board on small screens** now turns on when the board's index would be under 10 px tall, not when a card is under 36 px
  wide. It's the same idea, measured on what you actually read.
- **Targets at your seat's view**, checked by a new step in `npm run viewports`, which projects a board card and reports its index
  height:

  | Screen | Index now | Target |
  |---|---|---|
  | Laptop 1280×720 | about 5 px | 12 px or more |
  | Desktop 1920×1080 | (to measure) | 16 px or more |
  | Landscape phone 844×390 | (to measure) | 10 px or more |
  | Upright phone | flat HTML cards | unchanged |

  `npm run look` also takes a close crop of a face-up card on the carpet at each level, to check the contrast by eye.

### Zoom (Part 2)

A new `src/render/view-control.js` works out the camera's pose from your seat's view (the "home" pose), a zoom level `z` from 1 to
about 4, and a focus point on the carpet:

- distance = home distance / `z`;
- the pitch stays at the home pose's, so zooming moves the camera straight in and never tilts it (Decision 4);
- the focus point is clamped inside the play area (the old felt outline), and snaps back to home below `z` = 1.03.

**Input on the canvas** (pointer events; the canvas already has `touch-action: none`):

| Input | Desktop | Touch |
|---|---|---|
| Zoom | Wheel, towards the cursor: the point under the cursor stays under it | Pinch, around the fingers' midpoint |
| Pan when zoomed | Drag | One-finger drag; two fingers while pinching |
| Look closer | Click the board, a shown hand or the pot: the camera glides to frame it | Tap the same |
| Back | Click anywhere when zoomed, `0`, or the magnifier button | Tap anywhere when zoomed, or the magnifier button |
| Keys | `Z` toggles the board view; `+` and `-` zoom about the centre | - |

- **Tap or drag.** A press that moves more than 6 px is a drag, and one that doesn't is a tap. While the shuffle runs, a tap still
  skips it.
- **Easing.** Wheel and pinch ease in with a critically damped spring. Taps glide in about 0.4 s.
- **The magnifier button** sits under the pause button during play, and turns into a "fit" icon when zoomed.
- **Your cards.** They hang from the camera, so they stay put on screen as you zoom. Past 1.5× they tuck halfway down the screen's edge,
  out of the way, and a tap on them lifts them back.
- **Name plates for seats off screen** turn into small chips at the screen's edge, with the name and stack and an arrow towards the
  seat. The chip of whoever is acting pulses.
- **When the camera moves by itself:**
  - **The start of a hand** returns it home, so you see the shuffle and the deal.
  - **At a showdown** it glides, at your seat's angle, to frame the board and every shown hand, and stays there while the result card
    waits (Part 3). This replaces the old dolly, which ran on Medium and High only: a camera move costs nothing, so it now runs at every level. With
    reduced motion it cuts instead of gliding.
  - **When the screen turns** it keeps the zoom and focus, clamped to the new shape.
- **Shadows.** Camera moves stop marking the shadow map dirty. Only moving cards and chips do.
- **Test hook.** `state().zoom` gives `{ z, focus, tucked }`, and `__poker.zoom(z, x, z)` sets it from the scripts.

### Next hand (Part 3)

- **The result card** (`ActionBar.showResult`) sits where the action bar goes.
  - **The outcome**, one line per pot: "Rivet wins 340 with a flush, ace high", or "Main pot: Rivet · Side pot: Volt".
  - **Your result for the hand**, + or −.
  - **The buttons.** **Next hand** is the main one (Enter, Space or N). **Why?** shows when Hints are on.
  - **Busted at a cash table.** Rebuy and Leave replace Next hand, as now.
  - **Sit & go.** A blinds-up note when it applies. When you're out, the results screen as now.
- **While it waits:**
  - the camera holds the showdown frame, and you can zoom and pan;
  - the winning five cards lift and glow, and losing hands dim (a new dim value in the card shader's effects);
  - plates name each hand shown (already there);
  - Pause works as usual.
- **`OfflineGame.betweenHands()`** waits on the card when the hand went to a showdown and the setting is "Wait for me". Otherwise it
  carries on as now. `fast` (the play scripts) can still skip it.
- **Multiplayer** (Decision 8):
  - `state.js` gains a `ready` op `{ no }`, accepted only from a seat's owner, and the reducer keeps who is ready for each hand.
  - The dealing page starts the next hand when every seated person who is here or away is ready, or 20 s after the showdown.
  - The table screen shows "Waiting for Ana, Ben · 14 s".
  - Unit tests cover the op, and `npm run mp` presses Next.

### Why someone wins (Part 3)

`src/poker/explain.js` is pure and unit-tested. Given the board, the shown hands, the mucked seats and the pots, it returns each
player's best five, the hand's name, and sentences like these:

| Case | Sentence |
|---|---|
| Different kinds of hand | "Rivet's flush beats your straight: a flush ranks above a straight." |
| Same kind, decided by rank | "Both have a straight; Rivet's runs to the king, yours to the ten." |
| Same pair, decided by the kicker | "Both have a pair of kings. Next comes the best other card: Rivet's ace beats your queen." |
| Two pair, decided by the fifth card | "Both have kings and sevens; the fifth card decides: Rivet's ace beats your jack." |
| Full houses | "Both have a full house; the three of a kind counts first: queens beat nines." |
| The board plays | "The best five for both of you are the five on the board: the pot is split." |
| A tie | "Same five ranks, and suits never break a tie: split pot." The odd chip is explained too |
| Side pots | "Main pot (all four players): Rivet. Side pot (you and Volt, because Rivet was all in for less): Volt." |
| Mucked hands | "Gasket didn't show, so their cards couldn't win." |

It works from the evaluator's packed score: it finds the first rank that differs and names what that rank means for the category
(the pair, the kicker, the top card of a straight, and so on).

- **In the lessons.** `LessonTable.play()` ends a hand that reached a showdown with Pip giving the explanation. The facts box lists each
  player's best five and hand name, and the deciding cards glow. A lesson whose script already explains its own showdown (b2 does) can
  opt out with `explain: false` on `deal()`. Its wording is then checked against the generated text, and the generated text wins where
  it's clearer.
- **In practice hands** (the lessons' free play), the result card shows Pip's explanation by itself.
- **In ordinary play, with Hints on**, the result card's **Why?** button shows the same text.

### The shuffle (Part 4)

**Staging.** A show plays at a stage point placed a third of the way from the play area's centre towards the camera, tilted to face it.
It then looks about 1.4-1.5× larger than a deck lying on the carpet (an estimate), with a gap above the empty board, and its shadow
falls on the carpet below. The stage comes from the camera's pose, so it works on an upright phone and on the table screen. When the
show ends, the deck glides down to the deck spot.

**The shows** (lengths at normal speed):

| Show | After | Steps |
|---|---|---|
| A. **Air riffle** (the main one, about 2.8 s) | The riffle and bridge | **Gather**: cards sweep in on curved paths, the farthest first, and spiral into a squared deck. **Rise** to the stage. **Split** into two halves that slide apart and turn inwards, with a small dip first. **Bow**: both halves bend. **Riffle**: cards drop from each half in turn, in clumps of 1-3, each falling with a flutter and a twist, and interleave in mid-air. The edges light up, and the middle runs at 60% speed before catching up. **Bridge**: the merged deck arches, a glint sweeps the backs, and the deck cascades flat from one end in a wave. **Square** with a springy snap and a ripple through the carpet below. **Cut**: one Charlier cut, the deck opening like a book and the bottom half swinging over. **Settle** onto the deck spot |
| B. **Wash** (about 3 s) | The casino scramble | The deck bursts out across the carpet in a spiral, face down, each card spinning. The cards swirl in two eddies turning opposite ways, with trails showing the flow. Then they spiral into the centre ever faster, landing one on another in a column that snaps square |
| C. **Strip and spring** (about 2.8 s) | The overhand and the spring flourish | At the stage, five or six packets of random size hop from the top of one pile to another, with a little overshoot. Then the cards spring from one side to the other in a high ribbon, each bowed, the ribbon slightly twisted, with trails |
| D. **Helix** (about 3 s) | The riffle's two halves, drawn the way a computer would | Cards peel off the deck into a turning double helix, one strand for each half, along the screen's vertical. The strands braid together while the light catches the logo on each back, and the helix collapses top-down into a squared deck |
| E. **New pack** (the first hand of a session, then A) | Spreading a new deck | The deck spreads face up across the carpet in a long arc, in new-deck order. A wave turns them face down like dominoes, with a light following the wave, and then they're swept up |

- **Quick** gathers and riffles flat on the carpet, with no stage or bridge: about 1.2 s. **Off** only gathers.
- **Reduced motion** gets Quick.
- **The rotation** follows Decision 10. `?shuffle=wash` (and the other names) forces a show, for the scripts and for review.

**Effects, gated by level:**

| | Low | Medium | High |
|---|---|---|---|
| The five shows | Yes, without the bend (cards slide where they would bow) | Yes | Yes |
| Shadows of cards in the air | A blob under each card | Shadow map | Soft shadow map |
| Trails (gold, ordinary blending) | - | Short (5 points) | Long (10 points) |
| Edge light and logo glint | - | Yes | Yes, and the clearcoat glint |
| Ripple through the carpet's pile | - | Yes | Yes |
| Sparks (≤ 120 gold motes at the snaps) | - | - | Yes |

- **Trails** (`src/cards/trails.js`) are one ribbon mesh. Each card keeps its last N positions, and each segment fades with age and with
  how fast the card is moving. It's hidden, so it costs nothing, when nothing moves.
- **Edge light** keeps its place in the card shader, and turns a deeper, more saturated gold so it still shows against cream.
- **The sparks** are one `Points` mesh. The ripple costs nothing extra, since it's in the carpet's shader. The show adds at most 2 draw
  calls to the deck's 1.
- **Sound** (`src/audio/sound.js`):
  - the riffle becomes grains timed to each clump;
  - a whoosh for the wash and the spring;
  - a snap for squaring;
  - a flick for each card dealt.
- **The choreography toolkit** (`src/cards/choreo.js`):
  - Bézier and arc paths, spin, damped springs with overshoot, and stagger helpers;
  - `drive(duration, (t) => …)`, which poses all 52 cards from a single tween. The wash and the helix need this, and it's cheaper than
    52 promises;
  - the existing `deck.move()` stays for single cards.
- **Peeling** (for the squeeze below) needs a bend that lifts from one end instead of bowing about the middle. The card shader gains a
  bend centre, set per card.
- **The show is only a show**, as now: the deal's order comes from the dealer's crypto shuffle. The show's randomness comes from
  `showRng`, which is seeded in tests.

### The deal (Part 4)

- **Dealt to a seat.** The top card slides off the deck and is pitched low over the carpet: a 1-1.5 cm hop and 1 to 1.5 turns of
  spin, slowing hard (ease-out) and skidding a few millimetres past its place before settling back. Cards follow each other about
  0.09 s apart, with short trails on Medium and High.
- **Your two cards** land in front of you, then lift and turn face up into your hand in one movement. They peek at a corner first on
  Medium and High.
- **The flop** is spread the way a casino dealer does it:
  1. the burn card is flicked to the burn pile, spinning;
  2. three cards slide together as a packet to the first slot, face down;
  3. the packet turns over as one, bending;
  4. the cards spread to their three slots.
- **The turn and river.** Burn, slide face down, then a flip with a bend and a light sweeping across the face.
- **An all-in runout** (no more betting possible): the turn and river are squeezed. The card peels up from its near end, holds for
  0.4 s, then flips. On Low it just flips.
- **At the showdown**, shown hands turn over with a bend, in show order. The winning five lift 6 mm (enough for their shadow to show)
  and glow, the losing hands dim, and the chips arc to the winner as now.
- **Speed and skipping.** Everything scales with the speed setting. A tap skips the shuffle, not the deal.

### Size and frames

- **Size.** The shows, effects, zoom, carpet, pillows and blobs should add about 15-19 KB gzip before play (an estimate). The table's
  code leaves the main bundle; the room and robots were lazy, so they didn't count. That makes about 218 KB against the 260 KB budget.
- **Frames.** Each frame of a show updates 52 matrices, 52 blobs on Low and up to 52 trails on the CPU, plus at most 3 draw calls. The
  room and table took about 150, so the shows should cost far less than the room did. The pillows are 4 draw calls that never move.
- **Targets** for `npm run perf` during every show:
  - 60 fps at every level on this PC;
  - Low at 30 fps or more with the CPU slowed 6×;
  - Auto still stepping down under SwiftShader.

## Parts

Each part leaves the game playable.

### Part 1: The name, the carpet and the pillows

- **The rename** to Home Poker and `home-poker`.
- **Removed:** the room, the robots, the chairs, the table and the parallax.
- **Added:**
  - the carpet and its levels, and the light;
  - the pillows, coloured by seat;
  - blob shadows on Low;
  - light plates and a dark version tag;
  - the menu over the carpet.
- **Tidied:** the trimmed quality flags, and `idleReady` for the scripts.
- **Measured again:** perf and Auto's guess.

**Done when**:

- The menu and a hand show only the carpet, the pillows, the cards, the chips and the button, and nothing logs an error.
- The floor cushions match their players' colours, and an empty seat's cushion is oatmeal.
- Nothing moves with the mouse. A new step in `npm run viewports` sweeps the mouse over the canvas and checks that the camera and every
  card stay where they were.
- No "Living Room" or `living-room-poker` is left outside `ai/`.
- `npm run build` writes `dist/home-poker.html`, and `check-dist` passes.
- `npm run perf` and `npm run viewports` pass, with the new numbers recorded.

### Part 2: Card design, readable cards and zoom

The logo-only back, the jumbo indices, the faint edge, the 1.25× board and shown cards, the steeper camera and the new threshold for the
flat board. Then `view-control.js` and its input, the magnifier button and keys, your cards tucking, edge chips for plates, the showdown
frame, and no shadow redraws on camera moves.

**Done when**:

- `npm run viewports` reports index heights at or above the targets.
- A new zoom step in `viewports.mjs` passes:
  - wheel, pinch (CDP touch events with two points) and drag change `state().zoom`;
  - a tap on the board frames it;
  - turning the phone while zoomed keeps the zoom;
  - the page itself never zooms (`visualViewport.scale` stays 1).

### Part 3: Next hand and why

The result card, the setting, the wait in `OfflineGame`, the multiplayer `ready` op, `explain.js` with tests, Pip's explanations in the
lessons and practice hands, and **Why?** in ordinary play when Hints are on.

**Done when**:

- `npm test` passes, with new tests for `explain.js` (every case in the table above) and for the `ready` op.
- `npm run lessons` finishes every lesson.
- `npm run play` presses Next hand.
- `npm run mp` passes on the `home-poker` id.

### Part 4: The shuffle and the deal

The toolkit, the five shows, the rotation, trails, the carpet ripple, sparks, sounds, the peel bend, and the new deal, flop, turn,
river, squeeze and showdown moves.

**Done when**:

- A new `tests/shuffle.test.mjs` passes. It runs each show on a stand-in deck with a stepped clock, and checks that every card ends
  squared on the deck spot, face down and unbent, as a permutation of the 52, with no NaN poses.
- `npm run perf` meets the targets above.
- A hand still takes 20-40 s at normal speed.

### Part 5: Checks, a reel, and next_1.md

- **Every check runs again**: test, play, lessons, viewports, perf, loadtime, mp and the budget.
- **Screenshots.** `npm run look` takes screenshots at each level, including the contrast crops.
- **A reel for you.** A new `tools/play/reel.mjs` records each shuffle show, a deal, a squeezed runout and a showdown frame at Low,
  Medium and High into `recordings/`, which isn't committed, for you to review. "Fancy" is a matter of taste, so expect a round of
  changes after you've watched it.
- **Then** `ai/next_1.md`, with before-and-after screenshots of the cards and the table.

## Not verified

- **Gestures on real phones.** iOS Safari's pinch, with page zoom blocked through `gesturestart`, and Android Chrome. Touch is emulated
  here with CDP.
- **Weak GPUs.** The trails' and the carpet's cost there is estimated from CPU throttling and SwiftShader, as in plan 0.
- **The carpet on real screens.** Cream sits near the top of a screen's range, so a cheap phone panel or a dim laptop may show it
  greyer or more washed out than this PC's monitor.
- **Every size and length in this plan is an estimate** until it's measured: the zoom range, the pitch, the 1.25× scale, the shows'
  lengths and the KB.

## Risks

1. **White cards on a cream carpet.** This is the contrast problem the new surface brings. A darker cream, shadows at every level (blobs
   on Low) and the faint edge on faces answer it, and the contrast crops check it at each level. If it's still weak, the carpet goes a
   shade darker.
2. **Fancy is taste.** The reel and the `?shuffle=` switch make a review round quick.
3. **Shows that drag after many hands.** Each is capped at about 3 s and rotates, a tap skips it, and Quick and Off remain. The hand
   time stays measured.
4. **Taps that mean two things**: skipping the shuffle, looking closer, and going back. The 6 px threshold and a clear order of
   precedence handle it (a shuffle running, then zoomed, then a region under the tap). The zoom tests cover each case.
5. **The jumbo indices and the logo-only back change how the cards look.** The before-and-after screenshots go in `next_1.md`.
6. **Losing the robots loses character** (Decision 1). The plates and floor cushions keep each robot's colour, and the robots can come
   back sitting on their cushions if you want them.
7. **Pillows made in code can look like programmer art**, as the room risked. Soft shapes, the weave and sheen, a warm palette and
   casual placement carry most of it. The screenshots go in `next_1.md` for your feedback.
8. **The rename and the protocol change** split rooms between old and new deploys. The new id and the bumped `OP_VERSION` keep them
   apart cleanly instead of mixing them.

## Files

```
src/room/room.js               deleted
src/figures/robots.js          deleted
tools/play/room-shots.mjs      deleted
index.html                     Home Poker; description; home-poker.html link; dark version tag
package.json, package-lock.json   name: home-poker
vite.config.js                 SINGLE_NAME = 'home-poker.html'
public/_headers                cache rule for /home-poker.html
src/ui/dom.js                  SINGLE_FILE = 'home-poker.html'
tools/check-dist.mjs           dist/home-poker.html
src/net/boot.js                game id home-poker
src/app.js                     Home Poker header; no room, figures or parallax; menu over the carpet; pillows; magnifier button; idleReady; result-card wiring
src/quality.js                 drop room/figures/eyes/fire/parallax; add sheen/pillows/trails/ripple/sparks
src/render/stage.js            no room view or parallax; poses come from view-control; camera moves don't redraw shadows
src/render/camera.js           steeper fit, no far-rail point, no roomPose; showdown frame from the shown cards
src/render/view-control.js     new: zoom, focus, gestures, taps, keys
src/render/lights.js           soft warm light for a cream carpet; exposure
src/table/table-mesh.js        deleted (felt, rail, wood, legs)
src/table/carpet.js            new: the carpet, its pile textures, sheen on High, the ripple
src/table/pillows.js           new: the ring of pillows; floor cushions coloured by seat
src/table/blobs.js             new: Low's soft shadows under cards, chip piles, the button and the pillows
src/table/layout.js            board spacing for 1.25× cards; the stage point; the felt outline kept as the invisible play area
src/cards/faces.js             logo-only back; jumbo indices; faint edge on faces
src/cards/deck-view.js         per-card scale; dim; peel centre
src/cards/material.js          peel bend; dim; deeper gold edge light
src/cards/choreo.js            new: paths, springs, stagger, drive()
src/cards/shuffle.js           the five shows and the rotation (split into src/cards/shows/ if it grows past ~400 lines)
src/cards/trails.js            new: gold trails
src/cards/sparks.js            new: High's motes
src/game/view.js               new deal, flop spread, turn/river flip, squeeze, showdown reveal; tucking your cards
src/game/presenter.js          showdown frame; result lines
src/game/offline.js            waits on the result card; colours the cushions instead of seating figures
src/ui/actions.js              showResult()
src/ui/labels.js               edge chips when zoomed; board threshold by index height
src/ui/style.css               light plates and tags; result card; edge chips; magnifier; bordered flat cards
src/audio/sound.js             riffle grains, whoosh, snap, flick
src/save.js                    afterShowdown setting
src/poker/explain.js           new: why a hand wins
src/tutorial/engine.js         explanation after showdowns; colours the cushions instead of seating figures
src/tutorial/lessons.js        opt-outs and wording where a lesson explains its own showdown
src/tutorial/coach.js          Why? text
src/net/state.js               ready op; OP_VERSION 2
src/net/room-game.js           waits for ready or 20 s; colours the cushions instead of seating figures
tests/explain.test.mjs         new
tests/shuffle.test.mjs         new
tests/net.test.mjs             ready op
tools/play/viewports.mjs       index heights; zoom checks; the mouse sweep that must move nothing
tools/play/run.mjs             presses Next hand
tools/play/lessons.mjs         gets through Pip's explanations
tools/play/mp.mjs              presses Next
tools/play/look.mjs            idleReady; contrast crops
tools/perf.mjs                 idleReady; perf for each show
tools/play/reel.mjs            new: recordings of the shows for review
README.md                      Home Poker; the carpet and pillows; zoom and Next hand; dist/home-poker.html
THIRD_PARTY_NOTICES.md         Home Poker
ai/next_1.md                   written at the end of Part 5
```
