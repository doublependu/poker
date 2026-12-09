# Plan 2: Rooms that work, a status line, a dealer who also plays, cards that can't pass through each other, and Pip on phones

Answers `ai/prompt_2.md`. It keeps to the Spec in `CLAUDE.md`.

Nothing is implemented. This file is the only change to the repo.

## Where things stand

### Why rooms don't work

- **The bug.** `src/net/room-game.js` has two methods called `present`:
  - `present(events, before, state)` at line 104 draws each op's events;
  - `present()` at line 157 returns the ids of the players who are here. It was added in itr 1 for "Waiting for …".

  In a class, a later method with the same name replaces the earlier one. So when `onOp` calls `this.present(r.events, …)`, it gets the
  set of players, and no page ever draws an op's events.
- **What follows from it.** Every page still applies every op to its state correctly, through `state.js`, but:
  - **Nothing on the carpet moves.** No page draws the deal, the bets, the board, the showdown or the chips. Only the name plates
    (names, stacks, bet tags) follow the state. That's "nothing happens after I call or bet".
  - **Players don't see their own cards.** `receiveMine` turns up the cards the deal laid in front of you, and on screen there was no
    deal.
  - **The result card never shows**, so nobody can press Next hand. After every showdown the next hand waits the full 20 s
    (`READY_MS`), and nothing on screen says why.
  - **Each page shows a different table.** A page draws the table again only when its own seat changes (`relayout`). Each page
    shows the table as it was when it last sat down: "different screens showing different game state", and "some players have no
    cards or chips".
- **The evidence.** Plan 1's multiplayer run, `recordings/mp-2026-12-03-12-01/Ada.png`, is taken on hand 2's flop. It shows the deck
  still squared and "Pot 30", with no dealt cards, no board and no chips. Plan 0's run, `recordings/mp-2026-12-03-06-34/Ada.png`,
  shows the dealt cards, the bets and your hand.
- **Why the checks missed it:**
  - `npm run mp` compares each page's state (`visible()`), never what the page draws;
  - it always runs with a table screen, never with a player who deals;
  - nobody looked at its screenshots.

  The line in `ai/next_1.md`, "Players pressed Next hand on the result card (or Rebuy), and the dealer waited for them", was wrong. The
  script presses Next only when a result card shows, and none ever did.
- **Nothing else is like it.** `esbuild` (0.28.2, installed with wrangler) reports one warning for everything reachable from
  `src/main.js`, the room and the lessons: "Duplicate member "present" in class body", at `room-game.js:157`.

### Other things in rooms

- **A player already deals when there's no table screen.** `designated()` picks the table screen if one is here, otherwise the p3p2 host,
  which is the first page in the room. Nothing on screen says so. The "Use this screen as the table" button and the "Who deals" text on
  the friends screen make it look as if a separate dealer page is needed. With nothing drawn, it was natural to think one was missing.
- **The clock runs during the shuffle.** A turn's clock starts at the op's server time. The first player to act loses the shuffle and the
  deal from it: about 4.5 s at normal speed, out of 20-30 s.
- **A page that falls behind replays everything.** Ops queue up and each is animated in turn. A phone that comes back from the
  background after two hands would play both hands' shows and deals before it caught up.
- **The p3p2 badge** (top-left) covers the plate of the seat drawn there, as `Ada.png` shows with Cy's plate.

### Cards passing through each other

I measured every shuffle show with a throwaway script, which isn't in the repo. It runs each show on the shuffle tests' stand-in deck at
60 frames a second and checks every pair of cards in every frame, with each card as a thin box:

- **A cut:** an edge of one card crosses another card's face, more than 1 mm in from its edges.
- **A pass-through:** two cards that lie roughly parallel and overlap swap which one is on top from one frame to the next.

Each show starts from a squared deck, so the gather has nothing to do. With Off, which only gathers, the check finds nothing, so it
doesn't report false alarms on a squared pile.

| Show | Most cutting pairs at once | Pass-throughs | Where |
|---|---|---|---|
| Air riffle | 476 | 1,004 | The split: the top half comes down beside the bottom half while still over it. Then the halves turning inwards, the drops, and the Charlier cut |
| Wash | 0 | 869 | The burst turns the pile upside down as it spreads (the top card ends lowest). The gather lifts cards through each other into the column |
| Strip and spring | 1 | 517 | The last packets move sideways faster than they rise, so they slide into pile B below its top. Then the ribbon |
| Helix | 360 | 98 | All of it. Its cards lie on the skin of a cylinder, 7 mm apart along the axis, but each is 89 mm long, so each one overlaps the next dozen |
| New pack (then the riffle) | 494 | 1,977 | Cards turn face up while flying out from under each other. The spread's cards are 0.18 mm apart, thinner than a card (0.3 mm) |
| Quick | 480 | 427 | The flat riffle |
| Off | 0 | 0 | |

So it isn't one show: every show has it, and the helix, the riffle and the new pack worst. Not measured yet:

- **The gather from a real end-of-hand table.** The stand-in's scattered start overlaps more than a real table does.
- **The deal.** By reading the code, the flop's packet turns over as three cards, each turning about its own centre, so they pass through
  each other halfway through the turn. It's tiny, but it's the same fault.

### Pip

- **The bubble's place is fixed per screen shape.** On an upright phone it sits just above the action bar (`bottom: 200px`), which is
  where your cards are held. On a phone on its side it's top-left and 44% of the width, over the left-hand plates and the board's first
  cards. On a laptop it's top-left.
- **Nothing keeps it clear of the cards**, and it can't be moved or minimised.
- **Pip has no history.** `Coach.say()` replaces the bubble's content, and a lesson is an async script that only goes forward.

## Prompt items

| Prompt item | How | Part |
|---|---|---|
| p3p2: different screens show different game states | The duplicate `present` goes, so every page draws every op. A page that falls behind lays the table out at once. `npm run mp` checks what each page draws against the room's state | 1 |
| p3p2: nothing happens after I call or bet | Same fix: bets, the board and the showdown are drawn, and the result card and Next hand come back. The next hand starts as soon as everyone has pressed Next | 1 |
| p3p2: some players have no cards or chips | Same fix, and checked for every seat on every page | 1 |
| p3p2: a status update of what's happening now | A status line on every page in a room: whose turn it is, with their clock, who is dealing, what the table waits for, and anything that's wrong (a page away, a reconnect) | 2 |
| p3p2: one player can be the dealer too | It already works that way: whoever opened the room deals and plays. That becomes visible (a "deals" tag on the plate, and the status line). Any seated player can also press **Deal from my page**. A table screen stays optional | 2 |
| Mobile: Pip's words can block cards | The bubble goes wherever it covers the fewest cards: your cards, the board, shown hands, fanned outs. When there's no room it goes compact. A minimise button turns it into a tab | 3 |
| Feature: a Previous button for Pip | **‹** pages back through what Pip said in this lesson. A hand-ranking picture or face-off is laid out again as it was. A dealt hand isn't rewound. **›** comes forward to now | 3 |
| Visuals: cards cross through each other in a shuffle | Every show and the deal follow three rules (below), checked frame by frame by a new test, which must find nothing. The helix changes most | 4 |
| Spec: load time and weak devices | The status line and Pip's history are in lazy chunks. The shuffle changes add about 2-3 KB to the main bundle. The budget, load-time and perf checks run again | 5 |

## Decisions

Tell me if you want any of these changed. Decisions 1, 5 and 7 are the ones I most want you to confirm.

1. **Who deals.** In order:
   1. the table screen, if there is one and it's here;
   2. the player who pressed **Deal from my page**, if they're here;
   3. the p3p2 host: the first page in the room, which is usually a player.

   - **What's new is the button**, so a group can pick the laptop on Wi-Fi rather than a phone that sleeps. The rest is today's rule, made
     visible. No one needs a second browser profile.
   - **Trust.** The page that deals could read the deck through the browser's developer tools. That's true today, and the friends screen
     already says so. The button says it again in one line.
2. **The status line is for rooms only.** Offline, the plates and the action bar already say all of it, and the robots never keep you
   waiting. It sits on top of the action bar, at its width, and takes the bar's place when the bar is empty. Each layout already places
   the bar clear of your cards. On the table screen it sits at the bottom centre, larger.
3. **A page that's behind skips to now** instead of replaying. With more than two ops waiting, or ops that arrived while the page was in
   the background, it finishes what's moving and lays the table out from the state at once, as on joining. It shows "Catching up…".
4. **Clocks allow for the show.** The first player's clock starts 6 s after the deal, and the next street's 2 s after its cards are dealt.
   Every page applies the same rule in `state.js`, so timeouts agree. This changes what the ops mean, so `OP_VERSION` goes from 2 to 3,
   and old and new pages never share a room. The game id stays `home-poker`.
5. **Previous pages back through what Pip said; it doesn't rewind hands.**
   - **Scenes come back.** A lesson's still scene (a hand-ranking picture, a "which wins?" face-off) is laid out again when you page back
     to it, because Pip's words there are about the cards in front of you.
   - **Hands stay where they are.** A bubble from earlier in a dealt hand shows as text with its facts, and the table stays where the
     hand is.
   - **The alternative** is real rewinding: replaying the lesson from its start to the step before, without animation, with your moves as
     you made them. It's more work and more fragile, so I'd only do it if paging back isn't enough.
6. **Pip moves rather than shrinking first.** The bubble takes the spot that covers the fewest cards. It goes compact (the first sentence
   and "More") only when every spot would cover a card. A new message opens a minimised bubble again, since the lesson waits on its
   button.
7. **Every move must be physically possible.** That covers the five shows, Quick, the gather and the deal.
   - **The rules.** Two cards never occupy the same space. A card that overlaps another stays on its side of it until they no longer
     overlap. A card turns over only where it has room.
   - **The ideas stay.** Each show keeps its idea and its length (about 3 s).
   - **The helix changes most.** Its cards become fins around the spindle, like a rolodex, because tiles on the skin of a cylinder can't
     help overlapping.
   - **"Fancy" stays a matter of taste,** so `npm run reel` records all of it again for you to review.
8. **A source check in `npm test`.** It builds `src/` with esbuild and fails on any warning: duplicate class members, duplicate keys,
   assigning to a constant, and so on. esbuild is already installed (wrangler pins 0.28.2). It becomes a devDependency at that version,
   so the check doesn't depend on wrangler. Nothing new is downloaded.

## Design

### Rooms that draw what happens (Part 1)

- **The fix.** The method that returns who is here becomes `herePids()`, and its callers in `waitText` and `dealerJobs` change with
  it. `present(events, …)` then runs for every op again, as it did in plan 0.
- **Everything that path reaches gets checked**, because it hasn't run since itr 1:
  - the result card and `ready`;
  - `receiveMine` after a sealed hand arrives;
  - the showdown camera;
  - the flat board on phones;
  - the deal's peek and lift when your cards arrive after the deal (in a room they come sealed, a moment later);
  - Rebuy on the result card.
- **Catching up** (Decision 3):
  - **When.** `onOp` counts the batches waiting. With more than two waiting, or when `document.hidden` was true when they arrived, the
    page marks itself behind.
  - **What the chain does then.** It stops animating the queued batches, finishes the `deal`, `shuffle` and `chips` groups, and calls
    `relayout()` once from the current state. That's the same layout a page gets on joining, and it already draws the board, the shown
    hands, every seat's cards and the chips.
  - **The result card.** A result card whose hand has already ended is skipped.
- **Clocks** (Decision 4). `netApply` sets `turnTs = ts + START_GRACE` (6 s) after a `start`, and `ts + STREET_GRACE` (2 s) after a
  `board`. The plate's clock and `timeout` both read `turnTs`, so they agree. `OP_VERSION` becomes `'3'`.
- **The p3p2 badge.** In a room, every plate keeps clear of the corners, not only the edge chips. `labels.place()` already keeps edge
  chips (zoomed, seat off screen) clear of the pause and zoom buttons on the right and the p3p2 badge on the left.
- **The source check** (Decision 8): `tests/source.test.mjs`.
  - **What it builds.** The entry points (`src/main.js`, every lazy chunk's module and the worker), bundled in memory with three and p3p2
    left external.
  - **When it fails.** On any warning. Today it would fail on the duplicate `present`.

### The status line (Part 2)

`src/net/status.js` is pure and unit-tested. Its inputs:

- the room's state;
- who is here, away or lost;
- which page deals;
- the server's time;
- whether this page is still drawing, has its own cards, and is the table screen.

It returns one line, and it says "your page" when the page is yours:

| When | The line |
|---|---|
| Watching, with a free seat | "Take a seat to play, or watch from here" |
| Seated, no one else yet and no robots | "Waiting for another player: send them the invite link (top-left)" |
| Seated, not dealing yet | "Press Deal when everyone's in · Ada's page deals" |
| Between hands | "Next hand in 3 s · Ada's page deals" |
| The deal is late (3 s past due) | "Waiting for Ada's page to deal: it's in the background" (or "…its connection dropped") |
| The show and the deal | "Hand 7 · Ada's page is dealing" |
| Your cards are late (2.5 s after the deal) | "Waiting for your cards from Ada's page…" |
| Your turn | "Your turn · 14 s" |
| Someone else's turn | "Bo to act · 14 s", with "· Bo's page is in the background" when it is |
| A robot's turn | "Rivet (robot) is thinking" |
| A street is due | "Ada's page turns the flop". After 3 s: "Waiting for Ada's page to turn the flop · the hand is cancelled in 24 s if it doesn't" |
| Showdown | "Showdown: Ada's page turns the hands up" |
| After a showdown | "Waiting for Bo and Cy to press Next hand · 14 s" (the result card's note says the same) |
| After a hand won by folds | "Rivet wins 30 · next hand in 4 s" |
| A hand voided | "Hand cancelled: Ada's page went quiet, so every bet went back" |
| Behind | "Catching up…" |
| Reconnecting | "Reconnecting to the server…" |

- **Updates.** It's recomputed in `changed()` and `tick()` (every 400 ms). The seconds count down from the server's clock.
- **Screen readers** hear it when who or what changes, not every second.
- **The plates.** The dealing page's plate gets a small "deals" tag. A table screen shows "Table screen · deals" in its own corner.
- **Away players.** Their plates keep the "away" tag they have now.

### Who deals (Part 2)

- **A new op, `dealer {}`**, from a seated player or the table screen, sets `net.dealer` to the sender. `dealer { off: true }` from that
  player clears it.
- **`designated()`** follows Decision 1, skipping pages that aren't here. Pages can briefly disagree about who is here, so two of them may
  both log a `start`. The reducer already takes only the first (`op.no` must be the next hand). The hand's dealer stays fixed from its
  `start` to its end, as now.
- **The button, Deal from my page.** It's among the between-hands buttons while the game is stopped, and in the pause menu during play.
  It's shown only when another page deals, and has one line on trust.
- **The friends screen's "Who deals"** is rewritten: "Whoever opens the room deals from their own page while they play: nobody needs a
  second screen. Any player can take over with Deal from my page, and a TV or tablet can be the table instead." The trust sentence and
  the sealing sentence stay.
- **"Use this screen as the table"** stays for pages that haven't sat down, below Take a seat, labelled "This screen is the table (deals,
  doesn't play)".

### Pip's bubble keeps clear of the cards (Part 3)

- **What it avoids.** Each time the bubble shows, and whenever the screen changes (resize, turning, zoom, a deal ending, the board
  changing, outs fanning), `Coach.place()` collects the screen boxes of what you need to see:
  - **Cards, weighted most:** your cards, the board (the 3D cards' projected corners, or the flat HTML board), shown hands, fanned outs
    and a picture's cards.
  - **Plates and chip piles, weighted less.**
  - **The action bar and the result card**, which are never covered (as now).
- **Where it can go.** A few spots per screen shape, and the bubble takes the one that covers the least:

  | Screen | Spots, in order of preference |
  |---|---|
  | Upright phone | Top, under the top plates · above the action bar (today's place) · middle left |
  | Phone on its side | Left column · top left · top right (the action bar is on the right) |
  | Tablet, laptop, desktop | Top left (today's place) · top right · bottom left |

- **When every spot covers a card**, the bubble goes compact: the first sentence, with **More** to open the rest. It's at most 30% of the
  screen's height, and scrolls inside.
- **A minimise button (–)** on every bubble turns it into a small "Pip" tab at the screen's edge. A tap opens it again, and so does a
  new message.
- **The test hook** gains `coachRect` and `cardsOnScreen`: a list of `{ kind, rect }` with screen boxes only, never faces.

### Previous (Part 3)

- **The history.** The coach keeps one per lesson, emptied when a lesson starts. Each entry holds:
  - the text and the facts;
  - for a quiz, the question, the right answer and the answer you settled on;
  - for a still scene (`picture`, `faceOff`), what's needed to lay it out again.
- **The buttons.**
  - **‹** sits at the left of the bubble's buttons whenever there's anything earlier. It shows the previous entry, headed "Earlier · 3 of
    9".
  - **›** walks forward. At the newest entry the live buttons come back: Next, the quiz's answers, or none while you make your move.
  - The script waits on the live entry the whole time, so paging can never skip a step or answer for you.
- **Scenes.**
  - **Paging back** to a picture or face-off lays it out at once, without animation.
  - **Coming forward to now** lays out the current scene again.
  - **Inside a dealt hand** nothing on the table changes.
- **Quizzes in the past** show the right answer marked and your answer. They can't be answered again.
- **Keys.** ← and → page when it isn't your move. On your move they change the bet amount, as now.
- **Drills and practice hands** keep a history too: their bubbles come from the same `say()`.

### Cards that can't pass through each other (Part 4)

**The rules** (Decision 7):

1. Two cards never occupy the same space.
2. A card that overlaps another stays on its side of it (on top stays on top) until they no longer overlap.
3. A card turns over only where it has room. It's lifted clear of its neighbours first, or the cards it would hit turn with it as one
   block.

**A layering helper** in `src/cards/choreo.js`, for cards that lie roughly flat (on the carpet, in a spread or in a pile):

- **Heights from overlaps.** Each frame, it works out which cards overlap. It puts each card at least a card's thickness above every card
  under it that it overlaps.
- **Order changes.** Two cards may change order only while they don't overlap, so a card that should go under another waits until it's
  clear. A real wash works the same way.
- **Cost.** 52 cards make 1,326 pairs of box tests a frame. I estimate about 0.1 ms on this PC, and a few tenths of a millisecond with the
  CPU slowed 4×.

**Each show:**

| Show | The change |
|---|---|
| Air riffle | The top half lifts clear of the bottom half before it slides aside, and only comes down once it's beside it. The halves turn inwards once they're apart. Each card drops from the bottom of its half and moves inwards only above the pile's top, so it lands on it. The interleave and the bridge stay. In the Charlier cut, the top packet closes before the bottom packet comes over it, above it |
| Quick | The same changes, flat on the carpet |
| Wash | The burst keeps the pile's order: the top card stays on top of the cards it overlaps. The swirl is unchanged, with the cards sliding over and under each other through the layering helper. The column takes the cards in the order they lie, each one rising only over what's already in it |
| Strip and spring | Each packet rises above B's top before it moves over B, so the springy overshoot happens above the pile. The ribbon's cards twist less and are spaced so that neighbours stay clear; the test sets how far |
| Helix | Each card becomes a fin: its long edge along the axis, its face turned to the side, its inner edge 1.5 cm from the axis. Fins at different angles never meet. The helix grows up out of the deck from its lower end and sinks back into it, so no card rises through the fins. It still turns, braids its two strands into one, and glints as the backs swing round to face you |
| New pack | The pack is spread face up from the start: lifted from the top and laid left to right, each card resting on the one before, a card's thickness apart. The turnover wave turns each card about its edge, with the cards ahead riding up on it, as in a real ribbon turnover. Then it's swept up from the left, as now |
| The gather | The test runs it from an end-of-hand table: each seat's cards, the board, the burn pile and the muck. If it finds anything, the gather uses the layering helper too |
| The deal | The flop's packet turns over as one block about its edge. The test checks the rest of the deal (the pitch, the burn, the turn, the river, the squeeze and the showdown reveal) on the same stand-in deck |

**The test.** `tests/shuffle.test.mjs` gains the crossing check. It's the throwaway script's method, made exact:

- **Bent cards** (the bow and the peel) are checked as three flat pieces along their length.
- **Cuts and pass-throughs** count as defined above. Parallel cards that overlap must also be at least 90% of a card's thickness apart.
- **What it runs:**
  - every show, at Full, with bend (High) and without (Low), with and without a stage;
  - Quick, Off and a skipped show;
  - from a squared deck and from an end-of-hand table;
  - the deal's moves.
- **The target** is zero of each.

The existing checks stay: every show still ends squared on the deck spot, face down, flat, as a permutation of the 52.

### Size and frames

- **Size** (my estimates):
  - **Main bundle:** the layering helper and the reworked shows add about 2-3 KB gzip, from 206.3 KB against the 260 KB budget. The
    source check adds nothing to the build.
  - **Room chunk:** the status line adds about 1.5 KB to its lazy chunk.
  - **Lessons chunk:** Pip's history and placement add about 1 KB.
- **Frames.** The layering helper is the only new cost each frame, during the wash, the new pack and the gather. `npm run perf` runs
  every show again at every level. The targets are plan 1's:
  - 60 fps at every level on this PC;
  - Low at 30 fps or more with the CPU slowed 6×;
  - Auto still stepping down under SwiftShader.

## Parts

Each part leaves the game playable. Part 1 comes first because rooms are broken in every build since itr 1.

### Part 1: Rooms that draw what happens

The `herePids()` rename and the paths it brings back to life, catching up, the clocks' grace and `OP_VERSION` 3, the plates kept clear of
the p3p2 badge, and the source check.

**Done when**:

- `npm test` passes, with the source check (it fails on today's code) and new `state.js` tests for the clocks' grace.
- **`npm run mp` runs two rooms:**
  - **A, new:** no table screen. Ada opens the room and deals while she plays, Bo and Cy join on their own profiles, with one robot, for
    20 hands.
  - **B:** as now, with a table screen, three players and two robots, through the reload, the dropped connection and the frozen table
    screen, for 12 hands.
- **New checks in both rooms:**
  - Once a page's queue is empty (within 4 s of the last op), what it draws matches the room's state: the board's cards, the number of
    cards at each seat still in the hand, your own two cards face up in your hand, and each seat's stack and bet and the pot as chip
    piles. The test hook gains `drawn`, which reads these from the view: card values for the board and your own hand only, plus counts
    and amounts.
  - After every showdown, each player with chips sees the result card and presses Next hand. The next hand starts within 2 s of the
    last press, not after 20 s.
  - A player's page hidden for two hands catches up within 3 s of coming back, without replaying.
- **Screenshots** of every page at hand 2's flop and at a showdown, in both rooms. I look at them before Part 2, and they go into
  `next_2.md`.

### Part 2: The status line and who deals

`status.js` with its tests, the line on top of the action bar and on the table screen, the "deals" tag, the `dealer` op, **Deal from my
page**, `designated()` in its new order, and the friends screen's text.

**Done when**:

- `npm test` passes, with a test for every row of the status table and for the `dealer` op.
- `npm run mp` records every page's status line on each pass:
  - it's never empty in a room;
  - while Bo acts, Bo's page says "Your turn" and every other page says "Bo to act".
- In room A, Bo presses **Deal from my page** between hands, and Bo's page deals the next hand. Bo's page then closes, and Ada's page
  deals the hand after.

### Part 3: Pip on phones, and Previous

`Coach.place()` and its spots, the compact bubble, minimise, the history, **‹** and **›**, the scenes laid out again, the keys, and the
test hook's `coachRect` and `cardsOnScreen`.

**Done when**:

- `npm run lessons` finishes every lesson on the laptop, phone, small-phone, phone-landscape and tablet profiles.
- **Pip never covers a card.** At every Pip step on those profiles, the bubble covers no card on screen. Where the bubble is compact, it
  covers less than 10% of any one card.
- **Previous works on b1.** After b1's third picture, the script pages back twice and checks that the first picture's cards are on the
  board and its text is in the bubble, then comes forward and checks the third picture again. The lesson then finishes as before.
- **Previous works during a move.** In i1, during your move, the script pages back and forward, and the move still goes through.

### Part 4: Cards that can't pass through each other

The layering helper, the reworked riffle, Quick, wash, strip, helix and new pack, the flop's packet turning as one, and the crossing test.

**Done when**:

- The crossing test finds no cuts and no pass-throughs anywhere in its list (above).
- Every show still lasts 2-4 s (the new pack 7 s with its riffle) and still ends squared.
- `npm run perf` meets the targets above.

### Part 5: Checks, a reel, and next_2.md

- **Every check runs again:** test, play, lessons, viewports, perf, loadtime, mp and the budget.
- **A reel for you:** `npm run reel` at Low, Medium and High, into `recordings/`, which isn't committed.
- **A room on hub.p3p2.me:** if the hub lets a script open a temporary room, two profiles and an emulated phone play a few hands
  there. If it doesn't, it's on your list in `next_2.md`.
- **Then `ai/next_2.md`**, with:
  - the room screenshots, before and after;
  - the status line on a phone and a laptop;
  - Pip on an upright phone, before and after;
  - frames from the helix, before and after.

## Not verified

- **Real phones in a real room.** A phone that locks its screen mid-hand, iOS Safari's background timers, and the status line on a small
  screen are all tested with emulation and CDP's frozen-page state only.
- **hub.p3p2.me.** `npm run mp` uses a local p3p2 server in Docker.
- **The grace times** (6 s and 2 s) are estimates from the show's and the deal's lengths at normal speed.
- **Every size and cost in this plan is an estimate** until it's measured: the KB, the layering helper's time, the spots' order for
  Pip.

## Risks

1. **More bugs behind the first one.** Nothing a room draws has run since itr 1. Part 1's drawing check, on every page and every hand,
   is there to find them, and the screenshots get looked at this time.
2. **The physical rules change how the shows look.** The helix's fins, a slower-looking split in the riffle, and cards in the wash riding
   up over each other. The reel lets you judge them, and each show keeps its idea.
3. **Pages disagreeing about who deals** for a moment, as presence changes. The reducer accepts one `start` per hand, so the worst case
   is a wasted message.
4. **Catching up hides animation** on a slow phone that falls behind often. The threshold (more than two batches waiting) is easy to
   tune, and the status line says when it happens.
5. **The protocol bump.** A room opened from an older deploy can't take pages from the new one. The `OP_VERSION` in the p3p2 game version
   keeps them apart cleanly instead of mixing them.
6. **Paging back while a hand is running** might confuse: Pip's words from the flop, with the river on the table. The "Earlier · n of m"
   header and the facts make it clear it's history. Decision 5's alternative (rewinding) is there if it isn't enough.

## Files

```
src/net/room-game.js         present() → herePids(); catching up; status line; "deals" tag; Deal from my page; designated() order
src/net/state.js             dealer op; turn clock grace after start and board; OP_VERSION 3
src/net/status.js            new: the status line, pure
src/net/friends.js           "Who deals" rewritten; the table-screen button's label
src/net/boot.js              (game version follows OP_VERSION)
src/ui/actions.js            status strip on top of the action bar, or in its place
src/ui/labels.js             plates clear of the p3p2 badge; "deals" tag
src/ui/style.css             status strip; table screen's status; Pip's spots, compact bubble, minimise tab, ‹ ›
src/app.js                   pause menu's Deal from my page in a room; test hook: drawn, coachRect, cardsOnScreen
src/game/view.js             screen boxes of cards on screen; drawn() for the test hook; the flop's packet turns as one block
src/tutorial/coach.js        place(); compact; minimise; history; ‹ and ›; keys
src/tutorial/engine.js       history entries for picture and faceOff scenes; laying a scene out again
src/cards/choreo.js          the layering helper
src/cards/shuffle.js         riffle, quick, wash, strip, helix and new pack reworked to the rules
tests/source.test.mjs        new: esbuild warnings fail the test
tests/shuffle.test.mjs       the crossing check: every show, Quick, Off, skips, the gather from an end-of-hand table, the deal
tests/net.test.mjs           dealer op; clock grace; status lines
tools/play/mp.mjs            room A without a table screen; what each page draws; Next hand timing; a hidden page; status lines; Deal from my page
tools/play/lessons.mjs       phone profiles; Pip covering no card; Previous in b1 and i1
tools/play/lib.mjs           (helpers for the boxes and screenshots, if needed)
package.json                 esbuild 0.28.2 as a devDependency
README.md                    rooms: who deals, the status line; Pip's Previous
ai/next_2.md                 written at the end of Part 5
```
