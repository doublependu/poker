// The deal on a stand-in deck with a stepped clock, checked every frame for crossings (tests/crossings.mjs): the hole cards pitched to
// six seats with yours peeked and lifted into your hand (held up, or on the felt on Low), folds to the muck, the burns, the flop's packet
// turned over as one, the turn, the river squeezed, a showdown's reveals and the winning cards lifted; a room's hand, where your cards
// come sealed after the deal; and a drill's outs fanned and gathered. No card cuts another, passes through one, or lies closer to one
// than 90% of a card's thickness, at High or Low, and the flop always lands face up in its slots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';

globalThis.Path2D = class { constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k] : () => {}) }); } };
let fakeMs = 1000;
performance.now = () => fakeMs;
const { tick } = await import('../src/render/anim.js');
const { TableView } = await import('../src/game/view.js');
const { DeckView } = await import('../src/cards/deck-view.js');
const { fitCamera } = await import('../src/render/camera.js');
const { boardSpot, FELT_Y, READ_SCALE } = await import('../src/table/layout.js');
const { CrossingWatch, squaredPoses, StandInDeck } = await import('./crossings.mjs');

class MovingStandIn extends StandInDeck {}
MovingStandIn.prototype.move = DeckView.prototype.move;
MovingStandIn.prototype.drop = DeckView.prototype.drop;

/** A TableView with only what its card moves use: a stand-in deck, a camera where the game puts it, no labels, chips or sound */
function standInView({ bend, rig, aspect = 16 / 9 }) {
  const deck = new MovingStandIn(squaredPoses());
  deck.bendOn = bend;
  const camera = new PerspectiveCamera(45, aspect, 0.05, 40);
  const stage = { aspect, camera, viewControl: { z: 1 } };
  const home = fitCamera(camera, stage);
  camera.fov = home.fov;
  camera.position.copy(home.position);
  camera.lookAt(home.target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const view = Object.create(TableView.prototype);
  Object.assign(view, { deck, stage, quality: { bend }, me: 0, useRig: rig, atlas: { closeUp: () => -1 }, labels: { setBoard() {} } });
  view.reset();
  return view;
}

/** Plays `script(view)` to its end at 60 frames a second, looking at every frame */
async function play(view, script) {
  const watch = new CrossingWatch({ bendOn: view.deck.bendOn });
  let done = false, error = null;
  const run = script(view).then(() => { done = true; }, (e) => { error = e; done = true; });
  let seconds = 0;
  watch.look(view.deck.poses, 0);
  while (!done && seconds < 60) {
    await new Promise((r) => setImmediate(r));
    fakeMs += 1000 / 60;
    seconds += 1 / 60;
    tick(fakeMs / 1000);
    watch.look(view.deck.poses, seconds);
  }
  await run;
  if (error) throw error;
  return watch.report();
}

const ORDER = [1, 2, 3, 4, 5, 0];

/** A hand to the showdown: dealt, two fold (one before the flop), the board with the river squeezed, two hands shown, a winner lit */
async function hand(view) {
  await view.deal(ORDER, [12, 25]);
  await view.fold(3);
  await view.dealBoard([0, 13, 26]);
  await view.fold(5);
  await view.dealBoard([39]);
  await view.dealBoard([7], { squeeze: true });
  await Promise.all([view.reveal(1, [40, 41]), view.reveal(2, [42, 43])]);
  view.highlight([0, 13, 26, 42, 43], 2);
  await new Promise((r) => setTimeout(r, 0));
}

/** A room: everyone's cards dealt face down, yours arriving sealed a moment later; then a drill's fan of outs, gathered again */
async function roomThenFan(view) {
  await view.deal(ORDER, null);
  await view.receiveMine([12, 25]);
  await view.dealBoard([0, 13, 26]);
  await view.fanOuts([1, 2, 3, 14, 15, 16, 27, 28, 29, 40, 41, 42, 44, 45]);
  await view.unfan();
  await view.fanOuts([3, 4]);
  await view.unfan();
}

const say = (label, r) => `${label}: ${r.cuts} cuts, ${r.close} too close, ${r.passes} pass-throughs (${r.examples.slice(0, 3).join('; ')})`;

test('no card passes through another while a hand is dealt, at High or Low, held or on the felt', async () => {
  const failures = [];
  for (const [label, opts] of [['high, held', { bend: true, rig: true }], ['low, on the felt', { bend: false, rig: false }], ['high, upright phone', { bend: true, rig: true, aspect: 0.5 }]]) {
    const view = standInView(opts);
    const r = await play(view, hand);
    if (r.cuts + r.close + r.passes) failures.push(say(label, r));
  }
  assert.deepEqual(failures, []);
});

test('no card passes through another when your cards come sealed, or when a drill fans the outs', async () => {
  const failures = [];
  for (const [label, opts] of [['high, held', { bend: true, rig: true }], ['low, on the felt', { bend: false, rig: false }]]) {
    const view = standInView(opts);
    const r = await play(view, roomThenFan);
    if (r.cuts + r.close + r.passes) failures.push(say(label, r));
    assert.ok(view.order.slice(0, 14).every((i) => view.deck.pose(i).pos.distanceTo(view.deck.pose(view.order[14]).pos) < 0.02), `${label}: the fan is back on the deck`);
  }
  assert.deepEqual(failures, []);
});

test('the flop lands face up in its three slots, read-sized, in the order dealt', async () => {
  const view = standInView({ bend: true, rig: true });
  await play(view, async (v) => { await v.deal(ORDER, [12, 25]); await v.dealBoard([0, 13, 26]); });
  assert.deepEqual(view.boardCards(), [0, 13, 26]);
  view.board.forEach((i, k) => {
    const p = view.deck.pose(i), s = boardSpot(k);
    assert.ok(Math.abs(p.pos.x - s.x) < 1e-6 && Math.abs(p.pos.z - s.z) < 1e-6, `card ${k} in slot ${k}`);
    assert.ok(Math.abs(p.pos.y - FELT_Y) < 0.002, `card ${k} on the felt`);
    assert.ok(Math.abs(p.scale - READ_SCALE) < 1e-6, `card ${k} read-sized`);
    // The face's normal (the card's local y) points up
    assert.ok(1 - 2 * (p.quat.x ** 2 + p.quat.z ** 2) > 0.999, `card ${k} face up`);
  });
});
