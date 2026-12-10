# Next 2: plan 2 implemented

All five parts of plan 2 are in:
- rooms that draw what happens;
- a status line, and a dealer who also plays;
- Pip clear of the cards on phones, with Previous;
- cards that can't pass through each other;
- the checks.

Nothing is committed. The numbers are from this PC, through the `npm run …` scripts. Recordings are in `recordings/`, which is
git-ignored, and the screenshots are in `ai/next_2/`.

## Before and after

### Rooms

Ada's page in room A (`npm run mp`), on a laptop.

| Before (plan 1) | After |
|---|---|
| ![room before](next_2/room-before.jpg) | ![room after](next_2/room-after.jpg) |

- **Before.** Plan 1's room check reported no problems, but no page drew the hand. There are no cards and no bets. "Pot 30" is
  stale, and so are the stacks.
- **After.** The flop, everyone's cards, the bets and the pot, as the room's state has them, and the status line above the buttons.
  Every page is checked against the state at every hand. The room check plays at Low, where the board used to be grey (see "Changed
  while testing").

### The status line

It says what the table is waiting for, above the buttons. Cy on an upright phone and Ada on a laptop, from the final room run:
- while Rivet thinks, at the flop;
- after a showdown, waiting for Bo to press Next hand.

![status line on a phone](next_2/status-phone.jpg)

![status line on a laptop](next_2/status-laptop.jpg)

On an upright phone it hides on your own turn, when the bar is at its tallest and the buttons say it already.

### Pip on an upright phone

The beginner hand (lesson b2) on the phone profile: your cards, the flop, the showdown.

| Before (plan 1) | After |
|---|---|
| ![pip before](next_2/pip-phone-before.jpg) | ![pip after](next_2/pip-phone-after.jpg) |

- **Before.** The bubble sat just above the action bar, over your cards, at every step.
- **After.** It takes the spot that covers the fewest cards, which here is the top of the screen. Pip's ‹ pages back through what he
  said.
- **At the showdown** Pip goes to the top, at full size, so "Your pair of queens beat Rivet's pair of nines" is in view. He covers
  Rivet's plate there, but Rivet's nines are also face up on the table.

### The helix

Frames from the helix, at High on a laptop.

Before: a cylinder of cards, each one cutting into its neighbours.

![helix before](next_2/helix-before.jpg)

After: the pack stands on its edge, curls into fins around one axis like the pages of a book, opens, spins once and closes again.
Fins around one axis meet only on the axis, so no card touches another.

![helix after](next_2/helix-after.jpg)

## What's there

### Rooms that draw what happens (Part 1)

- **The bug behind "rooms don't work"** was a p3p2 channel named `hole?`.
  - p3p2 channel names must match `[A-Za-z0-9_.:$-]{1,32}`. On any other name the server answers `bad-frame` and closes the socket.
  - So every page asking the dealer for its sealed cards was thrown off and reconnected in a loop. Stale stacks and an 18.6 s wait for
    the next hand followed from that.
  - The channel is now `hole-ask`. `tests/source.test.mjs` checks every channel name in `src/` against the server's rule.
- **Catching up.** A page that falls behind skips to the state rather than playing a queue of old animations. It does this when it was
  hidden, when more than 6 batches are queued, when a hand starts with 2 waiting, or when a batch is more than 8 s late. It then
  finishes the tweens and lays the hand out from the state (`room-game.js`, `catchUp()`).
- **What a page draws is checked.** `view.drawn()` reports the board, card counts, your cards, shown hands and chip piles, for the
  test hook. `npm run mp` compares it with the state on every page, at every hand.
- **The grace times.** The clock starts 6 s after `start` and 2 s after a street, so the shuffle and the deal aren't taken from
  someone's time to act. `OP_VERSION` is 3.
- **A finished hand stays on the table** (the board, shown hands, the winner's cards) until the next shuffle gathers it.
- **Plates keep clear** of the p3p2 badge and of the dock (`labels.js`, `keepOut()`).

### The status line and who deals (Part 2)

- **A status line** above the action buttons says what the table waits for. Examples: "Bo to act · 14 s", "Waiting for Ada to deal:
  it's in the background", "Reconnecting to the server…" (`src/net/status.js`). In portrait it hides on your turn.
- **Who deals,** in this order:
  - a table screen;
  - whoever chose **Deal from my page** (in the Escape/pause menu);
  - the player who opened the room;
  - anyone here.

  The friends page and the README say so: nobody needs a second screen.
- **After Next hand** the result card goes, and the status line says who the table is waiting for.

### Pip on phones, and Previous (Part 3)

- **Placement** (`coach.js`). The bubble takes the spot that covers the fewest cards: yours, the board, shown hands and fanned outs.
  Plates count against a spot a little, and the action bar can't be covered.
  - On a phone a shown hand is drawn twice, on the table and on its plate. It counts as covered only as far as its clearer copy is.
  - **Compact** is the first two lines, with More in the header, and the buttons. A row holding only ‹ folds away (More opens it), and a
    quiz's answers sit side by side. The bubble goes compact when every full-size spot covers a card and compact covers less.
  - It moves again on a resize, on a camera move, and whenever the table shows something new: a deal, a reveal, a scene
    (`view.cardsChanged`). It also checks every 700 ms.
  - A **–** minimises it to a tab.
- **Once you press Next,** the button goes and Pip's words stay while the lesson moves on. Before, a Next that did nothing stayed up
  while the table moved; plan 1 had this too.
- **Previous.** ‹ and › (and ← →, except on your turn) page through up to 200 things Pip said in the lesson.
  - A hand-ranking picture or a face-off is laid out again as it was.
  - A quiz shows its right answer and yours.
  - A dealt hand isn't rewound.

### Cards that can't pass through each other (Part 4)

**The rules.** Two cards never share space. A card that overlaps another stays on its side of it until they're clear. A card turns
over only where it has room.

**How the shows keep them** (the header of `shuffle.js`):
- **Lying flat.** Cards lying flat, with a consistent order wherever they overlap, can't cross. The layering helper in `choreo.js`
  (`Layers`) keeps that order and lifts each card just above the ones it overlaps.
- **A conveyor.** In a stream where every card moves the same distance along its normal, each card stays a card's thickness from the
  next.
- **Blocks.** A packet that moves rigidly can't cut itself.
- **Fins around one axis.** They meet only on the axis.

**The shows:**
- **Gather.** Cards that lie on others go last.
- **Air riffle.** The halves rise clear, tilt, drop from the bottom of each half onto the pile, are pushed together, bridge, and turn
  lengthwise. In the Charlier cut, the top packet closes before the bottom one swings over it, as a block.
- **Wash.** The same paths as before, with the heights from the layering helper.
- **Strip and spring.** Each packet rises above the other pile before it moves over. The spring rises into a pile held 4.5 cm up.
- **Helix.** The pack stands, curls into fins, opens, spins and closes.
- **New pack.** It turns over as a block, shears into a ribbon, turns card by card in a wave from the right, and is swept up.

**The deal** (`view.js`, `deck-view.js`):
- **Leaving the deck.** A card stays no lower than the top of the deck until it's clear of it (`move(…, { leave })`). The spin is a
  whole number of turns, so a pitched card no longer snaps round on its first frame.
- **The flop.** Three cards go one after another to the first slot. The packet turns over as one block about its right edge
  (`turnBlock`), then spreads to the slots, each card staying on its side of the others (`spreadFlat`).
- **Folds.** The top card goes first.
- **Your two cards.** They lift into your hand only once both are down, the top one first. On Low they slide apart face down before
  turning up (`takeUp`, also used for a room's sealed cards).
- **A showdown reveal.** The cards slide apart face down to where they'll be shown, then turn over.
- **Shown hands lie side by side across the screen.** At the side seats they used to lie along the seat's edge, at a slant, one over the
  other.
- **A drill's outs.** The top of the deck lifts off as a packet, turns over as one, and spreads into a fan floating 2 cm up, clear of
  the deck, the burned cards and the muck. Before, the fan's cards came from the bottom of the deck, through it.
- **Your held cards** are 1.12 card widths apart rather than 1.05, so their fan never makes them touch.

**The tests,** on a stand-in deck, every frame, with the checker in `tests/crossings.mjs`. Each test fails on any cut, any
pass-through, or any two parallel cards closer than 90% of a card's thickness.
- `tests/shuffle.test.mjs` runs every show:
  - at High and Low, with and without a stage;
  - from a squared deck, and from an end-of-hand table with your cards held up or on the felt;
  - with two seeds;
  - plus Quick and Off with three seeds each, and every show skipped at four moments.
- `tests/deal.test.mjs` runs a hand to the showdown at High and Low and on an upright phone, a room's sealed cards, and a drill's fan.

## Where it differs from plan 2

- **The helix** has no braid. Plan 2 had fins growing up out of the deck in two strands that braid into one. The fins are now one
  book around a single axis, which is what keeps every pair of them apart.
- **The new pack** turns over as a block and then shears into a ribbon, rather than being laid out face up card by card. Its wave runs
  from the right, and it's swept up from the right, not the left.
- **The spring** rises into a pile held 4.5 cm up and drops onto it, rather than arcing over the other pile.
- **The riffle** pushes its halves together before it bridges them.
- **The deal** does more than turn the flop as a block:
  - shown hands lie side by side, and a reveal slides them apart face down before they turn;
  - your cards lift only once both are down;
  - a drill's outs float in a fan clear of the deck.
- **The compact bubble** has no 30% height cap; More is in its header, and a row holding only ‹ folds away. A shown hand counts by its
  clearer copy. Pip's buttons go once pressed. None of this was in the plan; the lessons on the small phone needed it.
- **The deal's crossing test** is a file of its own, `tests/deal.test.mjs`, not part of `tests/shuffle.test.mjs`.
- **The room check** puts Cy on a phone.

## Measured

- **Tests.** `npm test`: 69 pass (48 after plan 1). New:
  - `tests/deal.test.mjs`;
  - the crossing checks in `tests/shuffle.test.mjs`;
  - `tests/source.test.mjs` (channel names);
  - more room tests in `tests/net.test.mjs`.
- **Cards crossing** (`tests/crossings.mjs`), counted every frame on a stand-in deck from a squared deck. Each cell gives the cuts,
  the cards too close, and the pass-throughs:

  | Show | Before (plan 1) | Now |
  |---|---|---|
  | Air riffle | 9229 · 2060 · 3211 | 0 · 0 · 0 |
  | Wash | 0 · 1923 · 862 | 0 · 0 · 0 |
  | Strip and spring | 2484 · 358 · 1058 | 0 · 0 · 0 |
  | Helix | 29491 · 2274 · 98 | 0 · 0 · 0 |
  | New pack | 18984 · 6909 · 4044 | 0 · 0 · 0 |
  | Quick | 6614 · 270 · 427 | 0 · 0 · 0 |

  Every other case the tests run is at zero too:
  - from a table at the end of a hand, the gather included (Off alone was 1098 · 408 · 1089 from there);
  - Low;
  - a skipped show;
  - the deal, a room's sealed cards and the fan.
- **Size.** 212.6 KB gzip before play, up from 206.3 KB (budget 260 KB). Single file 0.85 MB.
- **Load time** (`npm run loadtime`, median of 5, cold cache): laptop 0.25 s, phone (4× CPU, 50 Mbps) 0.85 s, the Spec's slow
  phone (Fast 4G, 4× CPU) 1.27 s. Plan 1 had 0.26, 0.84 and 1.25 s. The limit is 4 s.
- **Frames** (`npm run perf`, p95 frame time while cards move), as in plan 1:
  - **This PC's GPU:** 58-60 fps through the shuffle, the deal and play at every level, with the CPU at 1×, 4× and 6×. At 6× the
    play phase's p95 reaches 33 ms on Medium and High (one late frame), as it did in plan 1.
  - **Software rendering (SwiftShader):**
    - Low: 83 ms in the shuffle (19 fps), 100 ms in the deal and 50 ms in play;
    - Medium: 267 ms in the shuffle;
    - High: 283 ms in the shuffle.

    Auto picks Low there, as before.
  - **What the GPU holds:** 24.6 MB of textures on Low and 45.9 MB on Medium and High, with 21-41 draws and up to 62 k triangles.
    next_1 gave 0.6 and 3.4 MB, but "itr 1, take 2" (cd0246a), committed after next_1 was written, changed the figure. It added the
    close-up card atlas and began counting the card atlases, which the estimate had missed. Plan 2 adds no textures.
- **Readable cards and layout** (`npm run viewports`): every size passes, as in plan 1. The board's index is 12 px on a laptop and 18
  px on the desktop, and phones use the flat board.
- **Play** (`npm run play`): ABC on Normal, 40 hands, with no errors. 12.2 s a hand at fast speed, 8.9 s of it robots thinking. It ran
  on the build before the Low blob and flat-board fixes, which don't change it.
- **Lessons** (`npm run lessons`): 21 of 21 on each of the laptop, phone, small phone, phone on its side and tablet. The phones and
  the tablet ran on the final build. The laptop ran on the build before the Low blob and flat-board fixes, which don't change it.
  - Every profile counted the same 167 Pip steps, and at none did Pip cover a card.
  - Previous passed in b1 and i1 on every profile.
  - About 6 minutes a profile.
  - It now saves a screenshot of any covered card.
- **Rooms** (`npm run mp`, local Docker p3p2 0.2.0), on the final build, with no problems and no page errors:
  - **room A:** 20 hands with Ada, Bo, Cy on a phone, and a robot.
    - 604 checks of what a page draws against the state, and 1,102 of the status line.
    - The next hand started 0.63-0.99 s after the last Next hand (the limit is 2 s).
    - Cy's page caught up 0.11 s after coming back from the background, with one skip and no replay.
    - Bo took the deal at hand 7 and closed his page, and Ada's page dealt hand 8. Bo dealt from hand 9 on, back with Deal from my
      page still chosen.
  - **room B:** 12 hands with a table screen, three players and two robots, through a reload, a dropped connection and a frozen
    table screen. 212 drawing checks and 600 status checks. The next hand came within 0.63-0.93 s.
  - In both rooms, no page received another player's cards outside a show.
- **Shows' lengths.** Each show is about 3.3 s at normal speed, as before; the new pack is about 6.1 s.

## Changed while testing

Found by the new checks and fixed:
- **Pip printed his buttons as text.** The rewritten bubble put its button list into the text as `[object HTMLButtonElement]`, so no
  lesson could go past its first bubble. The lessons hadn't run since the rewrite. (`coach.js`: the parts are flattened.)
- **The test hook's `lesson` was always null.** A lesson runs as `app.game`, not `app.lesson`, so the lessons check never saw a single
  Pip step. It's now built from the coach, which covers practice lessons too.
- **The lessons check could press a bubble it hadn't checked.** It read Pip's words, then looked for buttons a moment later. When the
  next bubble came in between, it pressed that one unchecked, and b1's Previous check sometimes never ran. It now presses only a step
  it has measured, and reads the words and the buttons together. Every profile now counts the same 167 steps.
- **Previous in b1** paged back a fixed number of times. The lesson had sometimes moved on a bubble while the step was being checked,
  so it landed one bubble late. It now pages back to a given bubble. A covered card is reported with its kind and its box.
- **Pip sat over a face-off's shown hand for up to 0.7 s** after the reveal, until his next check. He now moves as soon as the table
  shows something new.
- **On phones, Pip could cover a shown hand drawn on its plate.** Those flat cards now count as shown cards.
- **A leftover Next.** The lessons check took the bubble left up after Next for a new step, and once found Pip "covering" the turn as
  it left the deck. The same leftover button swallowed the next real step unchecked. The buttons now go once pressed.
- **The compact bubble was cut off on a phone on its side.** Plan 2 capped it at 30% of the screen's height, which is 117 px there: half
  of ‹, More and Next were hidden below a scroll. There's no cap now; compact is short enough without one.
- **The room check has a phone now.** Cy plays room A on an upright phone (390 × 844, touch), so every run checks a phone's drawing
  and status line too. On it:
  - **at a showdown the flat board ran off the screen's edge.** The camera frames every hand still in, and the flat board, wider than
    the table's, overflowed. It now stays on screen (`labels.js`, `placeBoard()`);
  - **your plate grew over your own card** to fit "Two pair, Kings and Fives". On an upright phone it now stays 84 px wide and the
    hand wraps;
  - **the flat board could lie over your plate** at a showdown. It moves to the right of the plate, or above it.
- **On Low, cards lying on the table were grey.** The room screenshots (the room check plays at Low) showed it, and plan 1 had it too.
  Low draws soft blobs for shadows. They came after the cards, and a card lying 0.35 mm above the carpet wore its own blob on its face.
  The blobs now draw just after the carpet and before everything on it (`blobs.js`, `carpet.js`). The board is white again (246, 240,
  230 against 181, 173, 162), with its soft shadow round it.
- **On the small phone (360 × 640), every spot covered a card** at showdowns and quizzes, and 12 lessons failed. A shorter compact
  bubble and counting a shown hand by its clearer copy fixed them.
- **A skipped show** finished each remaining step in a frame of its own. It now goes straight to the squared deck.
- **Your two held cards touched** at the inner corners, because of the fan. They're now 1.12 card widths apart.
- **A pitched card dipped into the deck,** and turned by a fraction of a turn on its first frame. See "Leaving the deck" above.
- **The burn and the first flop card** used to leave the deck at the same moment.
- **The fan of outs** came from the bottom of the deck, and lay where the deck, the burned cards and the muck are.
- **Shown hands at the side seats overlapped,** so their reveal cut one card with the other.

## Next

1. **Watch the reel**, in `recordings/reel-2026-12-10-08-45-laptop/`: `low.webm`, `medium.webm` and `high.webm`. Some shows look
   different now that the cards are solid (see "Where it differs from plan 2"), and how fancy they are is a matter of taste:
   - the helix is a book of fins rather than a tower;
   - the new pack is swept up from the right, after a wave that runs right to left;
   - the spring rises into a pile held 4.5 cm up, rather than arcing across;
   - the riffle pushes the halves together before it bridges them;
   - a drill's outs float 2 cm above the carpet.
2. **hub.p3p2.me.** The hub makes a server only after a Cloudflare Turnstile check, which is there to keep scripts out, so I couldn't
   run it. Two phones and a laptop for a few hands would cover what `npm run mp` can't:
   - real background timers;
   - a phone locking mid-hand;
   - the status line on a real small screen.
3. **Real devices,** still. Weak GPUs are only stood in for by SwiftShader, and pinches are emulated.
4. **Hard's read** (from next 0) is still to do: remember how often each player bets and bluffs across hands.
5. **Small things.**
   - On Low, your held cards look grey on an upright phone (Cy's, in the status-line pictures), but not on a laptop. It isn't the
     blobs; I haven't looked into it.
   - Where the flat board moves aside (to stay on screen, or off your plate), the table's own small board shows beside it.
   - The checker covers cards only. Cards and chips can still meet: a fan of outs over a tall bet, for example.
   - On an upright phone at a showdown, Pip may cover a plate whose hand is also on the table, as in b2 above. That hides the plate's
     "Pair of Nines". On the small phone, a quiz bubble is often compact, so its question is cut to two lines until More.
