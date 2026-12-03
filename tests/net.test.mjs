// The room's ops: who may do what, commitments that must open, clocks by the server's time, and the sealing round trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNet, netApply, places, seatOf, VOID_MS, BETWEEN_MS, READY_MS, waitingFor, nextHandAt } from '../src/net/state.js';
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
