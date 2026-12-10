// The room's ops: who may do what, commitments that must open, clocks by the server's time, and the sealing round trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNet, netApply, places, seatOf, VOID_MS, BETWEEN_MS, READY_MS, START_GRACE, STREET_GRACE, waitingFor, nextHandAt } from '../src/net/state.js';
import { commitDeck, opens, sha256, hashCard } from '../src/net/commit.js';
import { shuffledDeck, seededRng } from '../src/poker/deck.js';
import { legalMoves } from '../src/poker/table.js';

const A = 'pid-ada', B = 'pid-bo', T = 'pid-tv';
let clock = 1_000_000;
const at = (pid, ms = 100) => ({ pid, ts: (clock += ms) });

function must(net, op, entry) {
  const r = netApply(net, op, entry);
  assert.equal(r.error, null, `${op.t}: ${r.error}`);
  return r.net;
}

function setup() {
  let net = createNet({ bb: 10, buyIn: 1000, seconds: 30, robots: 1 });
  net = must(net, { t: 'seat', seat: 0, name: 'Ada' }, at(A));
  net = must(net, { t: 'seat', seat: 3, name: 'Bo' }, at(B));
  net = must(net, { t: 'go' }, at(A));
  return net;
}

function deal(net, dealer = A, seed = 'x') {
  const deck = shuffledDeck(seededRng(seed));
  const rng = seededRng(`salt-${seed}`);
  const { salts, commits } = commitDeck(deck, (n) => new Uint8Array(n).map(() => rng() & 255));
  net = must(net, { t: 'start', no: net.table.handNo + 1, commits }, at(dealer));
  return { net, deck, salts };
}

test('sha256 matches known vectors', () => {
  assert.equal(sha256(new TextEncoder().encode('')), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const long = new TextEncoder().encode('a'.repeat(1000));
  assert.equal(sha256(long), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
});

test('commitments open only for the right card, place and salt', () => {
  const deck = shuffledDeck(seededRng('c'));
  const { salts, commits } = commitDeck(deck);
  assert.ok(opens(commits, 5, deck[5], salts[5]));
  assert.ok(!opens(commits, 5, (deck[5] + 1) % 52, salts[5]));
  assert.ok(!opens(commits, 6, deck[5], salts[5]));
  assert.ok(!opens(commits, 5, deck[5], salts[6]));
  assert.equal(hashCard(salts[0], 0, deck[0]).slice(0, 32), commits[0]);
});

test('seats belong to their players', () => {
  let net = setup();
  assert.equal(seatOf(net, A), 0);
  assert.ok(netApply(net, { t: 'seat', seat: 3, name: 'X' }, at('pid-x')).error, 'taken');
  assert.ok(netApply(net, { t: 'seat', seat: 4, name: 'Ada again' }, at(A)).error, 'one seat each');
  assert.ok(netApply(net, { t: 'leave', seat: 3 }, at(A)).error, 'not yours');
  net = must(net, { t: 'leave', seat: 3 }, at(B));
  assert.equal(seatOf(net, B), -1);
});

test('a hand: only the owner acts, the board must open its commitments, chips are kept', () => {
  let { net, deck, salts } = deal(setup());
  const h = net.table.hand;
  const total = () => net.table.seats.reduce((a, p) => a + (p?.stack ?? 0), 0) + net.table.hand.committed.reduce((a, b) => a + b, 0);
  assert.equal(total(), 2000);
  const toAct = h.toAct;
  const owner = toAct === 0 ? A : B;
  const other = toAct === 0 ? B : A;
  assert.ok(netApply(net, { t: 'act', no: h.no, seat: toAct, move: 'call' }, at(other)).error, 'someone else’s seat');
  assert.ok(netApply(net, { t: 'act', no: h.no + 1, seat: toAct, move: 'call' }, at(owner)).error, 'wrong hand');
  net = must(net, { t: 'act', no: h.no, seat: toAct, move: 'call' }, at(owner));
  const next = net.table.hand.toAct;
  net = must(net, { t: 'act', no: h.no, seat: next, move: 'check' }, at(next === 0 ? A : B));
  assert.equal(net.table.hand.phase, 'board');
  const flop = places(net.hand.order).board[0];
  const cards = flop.map((p) => deck[p]);
  // Not the dealer, a swapped card, a wrong salt: all refused
  assert.ok(netApply(net, { t: 'board', no: h.no, cards, salts: flop.map((p) => salts[p]) }, at(B)).error);
  assert.ok(netApply(net, { t: 'board', no: h.no, cards: [cards[0], cards[1], deck[40]], salts: flop.map((p) => salts[p]) }, at(A)).error);
  assert.ok(netApply(net, { t: 'board', no: h.no, cards, salts: flop.map((p) => salts[p + 1]) }, at(A)).error);
  net = must(net, { t: 'board', no: h.no, cards, salts: flop.map((p) => salts[p]) }, at(A));
  assert.deepEqual(net.table.hand.board, cards);
  assert.equal(total(), 2000);
});

test('a clock runs out only by the server’s time', () => {
  let { net } = deal(setup());
  const h = net.table.hand;
  const early = { pid: 'pid-anyone', ts: net.turnTs + 29_000 };
  assert.ok(netApply(net, { t: 'timeout', no: h.no, seat: h.toAct }, early).error);
  const late = { pid: 'pid-anyone', ts: net.turnTs + 30_000 };
  net = must(net, { t: 'timeout', no: h.no, seat: h.toAct }, late);
  assert.notEqual(net.table.hand.toAct, h.toAct);
});

test('the first clock of a hand waits for the shuffle and the deal, and a street’s for its cards', () => {
  const before = clock;
  let { net, deck, salts } = deal(setup());
  const h = net.table.hand;
  const startTs = net.lastTs;
  assert.ok(startTs > before);
  assert.equal(net.turnTs, startTs + START_GRACE);
  // 30 s after the deal is too early; 30 s after the grace is not
  assert.ok(netApply(net, { t: 'timeout', no: h.no, seat: h.toAct }, { pid: B, ts: startTs + 30_000 }).error);
  assert.equal(netApply(net, { t: 'timeout', no: h.no, seat: h.toAct }, { pid: B, ts: startTs + START_GRACE + 30_000 }).error, null);
  // A move: the next clock starts at once
  net = must(net, { t: 'act', no: h.no, seat: h.toAct, move: 'call' }, at(h.toAct === 0 ? A : B));
  assert.equal(net.turnTs, net.lastTs);
  const n = net.table.hand.toAct;
  net = must(net, { t: 'act', no: h.no, seat: n, move: 'check' }, at(n === 0 ? A : B));
  const flop = places(net.hand.order).board[0];
  net = must(net, { t: 'board', no: h.no, cards: flop.map((p) => deck[p]), salts: flop.map((p) => salts[p]) }, at(A));
  assert.equal(net.turnTs, net.lastTs + STREET_GRACE);
  // A quiet dealer is still timed from the last op, not the clock
  assert.equal(net.lastTs + VOID_MS > net.turnTs, true);
});

test('a player or the table screen can ask to deal; only they can stop', () => {
  let net = setup();
  assert.equal(net.dealer, null);
  assert.ok(netApply(net, { t: 'dealer' }, at('pid-watcher')).error, 'someone watching can’t deal');
  net = must(net, { t: 'dealer' }, at(B));
  assert.equal(net.dealer, B);
  assert.ok(netApply(net, { t: 'dealer' }, at(B)).error, 'already');
  assert.ok(netApply(net, { t: 'dealer', off: true }, at(A)).error, 'not Ada’s to stop');
  net = must(net, { t: 'dealer' }, at(A));
  assert.equal(net.dealer, A);
  net = must(net, { t: 'dealer', off: true }, at(A));
  assert.equal(net.dealer, null);
  // Leaving your seat stops it
  net = must(net, { t: 'dealer' }, at(B));
  net = must(net, { t: 'leave', seat: 3 }, at(B));
  assert.equal(net.dealer, null);
  // The table screen can too
  net = must(net, { t: 'screen' }, at(T));
  net = must(net, { t: 'dealer' }, at(T));
  assert.equal(net.dealer, T);
});

test('the table screen can take a seat: it stops being the table, and the hand it deals goes on', () => {
  let net = setup();
  net = must(net, { t: 'screen' }, at(T));
  assert.ok(netApply(net, { t: 'screen' }, at(A)).error, 'a seated player can’t be the table');
  const { net: dealt, deck, salts } = deal(net, T);
  net = dealt;
  const h = net.table.hand;
  // Mid-hand: it sits out this hand and plays from the next
  net = must(net, { t: 'seat', seat: 5, name: 'Tia' }, at(T));
  assert.equal(net.screen, null);
  assert.equal(seatOf(net, T), 5);
  assert.ok(!net.table.hand.inHand[5]);
  assert.ok(netApply(net, { t: 'screen' }, at(T)).error, 'seated now: it can’t be the table again without leaving');
  // Still this hand's dealer: it turns the flop
  net = must(net, { t: 'act', no: h.no, seat: h.toAct, move: 'call' }, at(h.toAct === 0 ? A : B));
  const n = net.table.hand.toAct;
  net = must(net, { t: 'act', no: h.no, seat: n, move: 'check' }, at(n === 0 ? A : B));
  const flop = places(net.hand.order).board[0];
  net = must(net, { t: 'board', no: h.no, cards: flop.map((p) => deck[p]), salts: flop.map((p) => salts[p]) }, at(T));
  assert.equal(net.table.hand.board.length, 3);
});

test('a hand that waits on a quiet dealer can be voided, and every chip goes back', () => {
  let { net } = deal(setup());
  const h = net.table.hand;
  net = must(net, { t: 'act', no: h.no, seat: h.toAct, move: 'call' }, at(h.toAct === 0 ? A : B));
  const n = net.table.hand.toAct;
  net = must(net, { t: 'act', no: h.no, seat: n, move: 'check' }, at(n === 0 ? A : B));
  assert.equal(net.table.hand.phase, 'board');
  assert.ok(netApply(net, { t: 'void', no: h.no }, { pid: B, ts: net.lastTs + VOID_MS - 1 }).error);
  net = must(net, { t: 'void', no: h.no }, { pid: B, ts: net.lastTs + VOID_MS });
  assert.equal(net.table.seats[0].stack, 1000);
  assert.equal(net.table.seats[3].stack, 1000);
});

/** Plays a hand to its end with checks and calls, turning the board and showing both hands */
function toShowdown(net, deck, salts) {
  const owner = (s) => (s === 0 ? A : B);
  for (let guard = 0; guard < 40 && net.table.hand.phase !== 'done'; guard++) {
    const h = net.table.hand;
    const pl = places(net.hand.order);
    if (h.phase === 'bet') {
      const legal = legalMoves(net.table, h.toAct);
      net = must(net, { t: 'act', no: h.no, seat: h.toAct, move: legal.check ? 'check' : 'call' }, at(owner(h.toAct)));
    } else if (h.phase === 'board') {
      const want = pl.board[h.board.length === 0 ? 0 : h.board.length - 2];
      net = must(net, { t: 'board', no: h.no, cards: want.map((p) => deck[p]), salts: want.map((p) => salts[p]) }, at(A));
    } else {
      const seat = h.phase === 'reveal' ? h.inHand.findIndex((x, i) => x && !h.folded[i] && !h.shown[i]) : h.showOrder[0];
      const pos = pl.holes[seat];
      net = must(net, { t: 'show', no: h.no, seat, cards: pos.map((p) => deck[p]), salts: pos.map((p) => salts[p]) }, at(A));
    }
  }
  return net;
}

test('after a showdown the next hand waits for Next hand from everyone here, or 20 s', () => {
  let { net, deck, salts } = deal(setup());
  net = toShowdown(net, deck, salts);
  const no = net.table.hand.no;
  assert.equal(net.table.hand.phase, 'done');
  assert.ok(net.hand.showdown);
  const end = net.hand.endTs;
  assert.deepEqual(waitingFor(net).sort(), [0, 3]);
  assert.equal(nextHandAt(net), end + READY_MS);
  // Only the seat's owner, only for this hand, once
  assert.ok(netApply(net, { t: 'ready', no, seat: 3 }, at(A)).error, 'not yours');
  assert.ok(netApply(net, { t: 'ready', no: no + 1, seat: 0 }, at(A)).error, 'wrong hand');
  net = must(net, { t: 'ready', no, seat: 0 }, at(A));
  assert.ok(netApply(net, { t: 'ready', no, seat: 0 }, at(A)).error, 'already ready');
  assert.deepEqual(waitingFor(net), [3]);
  assert.equal(nextHandAt(net), end + READY_MS);
  // Someone who isn't here isn't waited for
  assert.equal(waitingFor(net, new Set([A])).length, 0);
  net = must(net, { t: 'ready', no, seat: 3 }, at(B));
  assert.deepEqual(waitingFor(net), []);
  assert.ok(nextHandAt(net) < end + READY_MS);
  assert.ok(nextHandAt(net) >= end + 1500);
  // The next hand: ready is for the hand that ended, never one in play
  ({ net } = deal(net));
  assert.ok(netApply(net, { t: 'ready', no: net.table.hand.no, seat: 0 }, at(A)).error);
});

test('a hand won by folds waits only the short pause', () => {
  let { net } = deal(setup());
  const h = net.table.hand;
  net = must(net, { t: 'act', no: h.no, seat: h.toAct, move: 'fold' }, at(h.toAct === 0 ? A : B));
  assert.equal(net.table.hand.phase, 'done');
  assert.equal(net.hand.showdown, false);
  assert.deepEqual(waitingFor(net), []);
  assert.equal(nextHandAt(net), net.hand.endTs + BETWEEN_MS);
});

test('robots act only through the hand’s dealer', () => {
  let net = setup();
  net = must(net, { t: 'bot', seat: 1, robot: 'rivet' }, at(A));
  assert.ok(netApply(net, { t: 'bot', seat: 2, robot: 'volt' }, at(A)).error, 'only one robot in this room');
  ({ net } = deal(net, T));
  let guard = 0;
  while (net.table.hand.phase === 'bet' && guard++ < 10) {
    const seat = net.table.hand.toAct;
    const legal = legalMoves(net.table, seat);
    const move = legal.check ? 'check' : 'call';
    if (seat === 1) {
      assert.ok(netApply(net, { t: 'act', no: net.table.hand.no, seat, move }, at(A)).error, 'a player can’t move the robot');
      net = must(net, { t: 'act', no: net.table.hand.no, seat, move }, at(T));
    } else net = must(net, { t: 'act', no: net.table.hand.no, seat, move }, at(seat === 0 ? A : B));
  }
  assert.equal(net.table.hand.phase, 'board');
});

test('sealing round trip between two key pairs (WebCrypto)', async () => {
  const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
  const a = await crypto.subtle.generateKey(ECDH, true, ['deriveKey']);
  const b = await crypto.subtle.generateKey(ECDH, true, ['deriveKey']);
  const derive = (priv, pub) => crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const ka = await derive(a.privateKey, b.publicKey), kb = await derive(b.privateKey, a.publicKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, ka, new TextEncoder().encode('{"cards":[1,2]}'));
  const pt = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, kb, ct));
  assert.equal(pt, '{"cards":[1,2]}');
});

// --- the status line (status.js): one test per row of plan 2's table ---
import { statusLine } from '../src/net/status.js';

function line(net, over = {}) {
  const presence = over.presence ?? (() => 'here');
  return statusLine({
    net, me: 0, screen: false, presence, now: net.lastTs + 100, connected: true, catching: false, dealing: false, hasCards: true,
    dealer: { pid: A, label: 'your page' }, ...over
  }).text;
}

test('status: watching, seated alone, and before the first deal', () => {
  let net = createNet({ robots: 0 });
  assert.equal(line(net, { me: -1 }), 'Take a seat to play, or watch from here');
  net = must(net, { t: 'seat', seat: 0, name: 'Ada' }, at(A));
  assert.match(line(net), /^Waiting for another player: send them the invite link/);
  net = must(net, { t: 'seat', seat: 3, name: 'Bo' }, at(B));
  assert.equal(line(net, { me: 3, dealer: { pid: A, label: 'Ada’s page' } }), 'Press Deal when everyone’s in · Ada’s page deals');
  // With robots to come, one player is enough to deal
  let solo = must(createNet({ robots: 2 }), { t: 'seat', seat: 0, name: 'Ada' }, at(A));
  assert.match(line(solo), /^Press Deal/);
  void solo;
});

test('status: between hands, a late deal, and the hand being dealt', () => {
  let net = setup();
  assert.match(line(net), /^Next hand in \d+ s · your page deals$/);
  const late = { now: net.lastTs + BETWEEN_MS + 4000, dealer: { pid: B, label: 'Bo’s page' } };
  assert.equal(line(net, { ...late, presence: (p) => (p === B ? 'away' : 'here') }), 'Waiting for Bo’s page to deal: it’s in the background');
  assert.equal(line(net, { ...late, presence: (p) => (p === B ? 'lost' : 'here') }), 'Waiting for Bo’s page to deal: its connection dropped');
  ({ net } = deal(net));
  assert.equal(line(net, { dealing: true, dealer: { pid: A, label: 'Ada’s page' } }), `Hand ${net.table.hand.no} · Ada’s page is dealing`);
});

test('status: turns, robots, late cards and an away player', () => {
  let { net } = deal(setup());
  const h = net.table.hand;
  const mine = h.toAct;
  assert.match(line(net, { me: mine, now: net.lastTs }), /^Your turn · 30 s$/);
  // The grace: the clock still says 30 s until it starts
  assert.equal(line(net, { me: mine, now: net.turnTs + 10_000 }), 'Your turn · 20 s');
  const other = mine === 0 ? 3 : 0;
  const name = net.table.seats[mine].name;
  assert.match(line(net, { me: other }), new RegExp(`^${name} to act · \\d+ s$`));
  const pid = mine === 0 ? A : B;
  assert.match(line(net, { me: other, presence: (p) => (p === pid ? 'away' : 'here') }), new RegExp(`· ${name}’s page: it’s in the background$`));
  assert.equal(line(net, { me: other, hasCards: false, now: net.lastTs + 3000, dealer: { pid: A, label: 'Ada’s page' } }), 'Waiting for your cards from Ada’s page…');
  // A robot to act
  let r = setup();
  r = must(r, { t: 'bot', seat: 1, robot: 'rivet' }, at(A));
  ({ net: r } = deal(r));
  for (let guard = 0; guard < 4 && r.bots[r.table.hand.toAct] === undefined; guard++) {
    const s = r.table.hand.toAct;
    r = must(r, { t: 'act', no: r.table.hand.no, seat: s, move: legalMoves(r.table, s).check ? 'check' : 'call' }, at(s === 0 ? A : B));
  }
  assert.equal(line(r), 'Rivet (robot) is thinking');
});

test('status: streets, the showdown, and Next hand', () => {
  let { net, deck, salts } = deal(setup());
  const h = net.table.hand;
  net = must(net, { t: 'act', no: h.no, seat: h.toAct, move: 'call' }, at(h.toAct === 0 ? A : B));
  const n = net.table.hand.toAct;
  net = must(net, { t: 'act', no: h.no, seat: n, move: 'check' }, at(n === 0 ? A : B));
  const ada = { pid: A, label: 'Ada’s page' };
  assert.equal(line(net, { dealer: ada }), 'Ada’s page turns the flop');
  assert.match(line(net, { dealer: ada, now: net.lastTs + 6000 }), /^Waiting for Ada’s page to turn the flop · the hand is cancelled in 24 s if it doesn’t$/);
  assert.equal(line(net, { dealer: ada, now: net.lastTs + 6000, presence: (p) => (p === A ? 'away' : 'here') }),
    'Waiting for Ada’s page to turn the flop: it’s in the background · the hand is cancelled in 24 s if it doesn’t');
  net = toShowdown(net, deck, salts);
  assert.ok(net.hand.showdown);
  assert.match(line(net, { me: 0, now: net.hand.endTs + 6000 }), /^Waiting for you and Bo to press Next hand · 14 s$/);
  net = must(net, { t: 'ready', no: h.no, seat: 0 }, at(A));
  assert.match(line(net, { me: 0, now: net.hand.endTs + 6000 }), /^Waiting for Bo to press Next hand · 14 s$/);
  // Bo isn't here: not waited for
  assert.match(line(net, { me: 0, presence: (p) => (p === B ? 'away' : 'here') }), /^Next hand in \d+ s/);
});

test('status: the showdown, a hand won by folds, a cancelled hand, catching up, reconnecting', () => {
  let { net } = deal(setup());
  const h = net.table.hand;
  const folder = h.toAct;
  net = must(net, { t: 'act', no: h.no, seat: folder, move: 'fold' }, at(folder === 0 ? A : B));
  const winner = folder === 0 ? 3 : 0;
  assert.match(line(net, { me: folder }), new RegExp(`^${net.table.seats[winner].name} wins \\d+ · next hand in \\d+ s$`));
  assert.match(line(net, { me: winner }), /^You win \d+ · next hand in \d+ s$/);
  ({ net } = deal(net));
  const g = net.table.hand;
  net = must(net, { t: 'act', no: g.no, seat: g.toAct, move: 'call' }, at(g.toAct === 0 ? A : B));
  const m = net.table.hand.toAct;
  net = must(net, { t: 'act', no: g.no, seat: m, move: 'check' }, at(m === 0 ? A : B));
  net = must(net, { t: 'void', no: g.no }, { pid: B, ts: net.lastTs + VOID_MS });
  assert.match(line(net), /^Hand cancelled: the dealing page went quiet, so every bet went back · next hand in \d+ s$/);
  assert.equal(line(net, { catching: true }), 'Catching up…');
  assert.equal(line(net, { connected: false }), 'Reconnecting to the server…');
  // Every status has its countdown out of the key
  const r = statusLine({ net, me: 0, screen: false, presence: () => 'here', now: net.lastTs, connected: true, dealer: { pid: A, label: 'your page' } });
  assert.ok(!/\d+ s/.test(r.key));
});

test('status: a showdown being turned up', () => {
  let { net, deck, salts } = deal(setup());
  // Play to the river's last check, so the next op is the showdown's
  const owner = (s) => (s === 0 ? A : B);
  for (let guard = 0; guard < 40; guard++) {
    const h = net.table.hand;
    if (h.phase === 'showdown' || h.phase === 'done') break;
    const pl = places(net.hand.order);
    if (h.phase === 'bet') net = must(net, { t: 'act', no: h.no, seat: h.toAct, move: legalMoves(net.table, h.toAct).check ? 'check' : 'call' }, at(owner(h.toAct)));
    else { const want = pl.board[h.board.length === 0 ? 0 : h.board.length - 2]; net = must(net, { t: 'board', no: h.no, cards: want.map((p) => deck[p]), salts: want.map((p) => salts[p]) }, at(A)); }
  }
  assert.equal(net.table.hand.phase, 'showdown');
  assert.equal(line(net, { dealer: { pid: A, label: 'Ada’s page' } }), 'Showdown: Ada’s page turns the hands up');
});
