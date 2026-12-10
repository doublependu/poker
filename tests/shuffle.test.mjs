// The shuffle shows on a stand-in deck with a stepped clock: every show, in every mode, ends with every card squared on the deck spot,
// face down and unbent, as a permutation of the 52, and no pose is ever NaN along the way. And no card ever passes through another
// (tests/crossings.mjs, every frame): no cuts, no pass-throughs, no parallel cards closer than 90% of a card's thickness, in every show,
// with and without bend and a stage, from a squared deck and from the table at the end of a hand, in Quick and Off, and skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion, Euler } from 'three';

// A clock the test steps: anim.js reads performance.now() when a tween starts and gets tick(seconds) each frame
let fakeMs = 1000;
performance.now = () => fakeMs;
const { tick, finish, resume } = await import('../src/render/anim.js');
const { shuffleShow, SHOWS, SHUFFLE_GROUP } = await import('../src/cards/shuffle.js');
const { stageFrame } = await import('../src/cards/choreo.js');
const { DECK, FELT_Y, CARD_T, BACK_LAYER } = await import('../src/table/layout.js');
const { seededRng } = await import('../src/poker/deck.js');
const { CrossingWatch, squaredPoses, endOfHandPoses, StandInDeck } = await import('./crossings.mjs');

const UP = new Vector3(0, 1, 0);

class StandIn {
  constructor() {
    this.count = 52;
    this.atlas = { ensure() {} };
    this.bad = 0;
    // Scattered as after a hand: some face up and scaled, some bent, all over the carpet
    const rng = seededRng('scatter');
    this.poses = Array.from({ length: 52 }, (_, i) => ({
      pos: new Vector3((rng() % 1000) / 1000 - 0.5, FELT_Y + 0.001 + (i % 3) * 0.02, (rng() % 1000) / 1000 - 0.4),
      quat: new Quaternion().setFromEuler(new Euler(i % 2 ? Math.PI : 0, i * 0.3, 0)),
      bend: i % 5 ? 0 : 0.1, axis: 0, peel: 0, scale: i % 4 ? 1 : 1.25, visible: true, layer: i, glow: 0, edge: 0, close: -1, dim: 0
    }));
  }

  pose(i) { return this.poses[i]; }

  set(i, patch) {
    const p = this.poses[i];
    if (patch.pos) p.pos.copy(patch.pos);
    if (patch.quat) p.quat.copy(patch.quat);
    for (const k of ['bend', 'axis', 'peel', 'scale', 'visible', 'layer', 'glow', 'edge', 'close', 'dim']) if (patch[k] !== undefined) p[k] = patch[k];
    const nums = [p.pos.x, p.pos.y, p.pos.z, p.quat.x, p.quat.y, p.quat.z, p.quat.w, p.bend, p.scale, p.glow, p.edge];
    if (nums.some((x) => !Number.isFinite(x))) this.bad++;
  }
}

/** Runs a show to its end at 60 frames a second; `skipAt`: a tap that skips it after that many seconds */
async function run(options, { skipAt = Infinity } = {}) {
  const deck = new StandIn();
  const fx = { counts: {}, snaps: 0, trails: (on) => { fx.trailsOn = on; }, snap: () => { fx.snaps++; }, sound: (n) => { fx.counts[n] = (fx.counts[n] ?? 0) + 1; }, glint: () => {} };
  let done = false, order = null;
  const show = shuffleShow(deck, [...Array(52).keys()], { rng: seededRng('show'), fx, ...options }).then((o) => { order = o; done = true; });
  let seconds = 0;
  while (!done && seconds < 30) {
    await new Promise((r) => setImmediate(r));
    fakeMs += 1000 / 60;
    seconds += 1 / 60;
    if (seconds >= skipAt) { finish(SHUFFLE_GROUP); skipAt = Infinity; }
    tick(fakeMs / 1000);
  }
  await show;
  resume(SHUFFLE_GROUP);
  return { deck, order, seconds, fx };
}

function checkSquared({ deck, order }, label) {
  assert.equal(deck.bad, 0, `${label}: NaN poses`);
  assert.equal(order.length, 52, `${label}: 52 cards`);
  assert.deepEqual(order.slice().sort((a, b) => a - b), [...Array(52).keys()], `${label}: a permutation`);
  const down = new Vector3();
  order.forEach((i, idx) => {
    const p = deck.pose(i);
    const h = 51 - idx;
    assert.ok(Math.abs(p.pos.x - DECK.x) < 1e-6 && Math.abs(p.pos.z - DECK.z) < 1e-6, `${label}: card ${i} on the deck spot`);
    assert.ok(Math.abs(p.pos.y - (FELT_Y + CARD_T * (h + 0.5) + 0.0002)) < 1e-6, `${label}: card ${i} at its height`);
    down.set(0, 1, 0).applyQuaternion(p.quat);
    assert.ok(down.dot(UP) < -0.9999, `${label}: card ${i} face down`);
    assert.equal(p.bend, 0, `${label}: card ${i} unbent`);
    assert.equal(p.peel, 0, `${label}: card ${i} not peeled`);
    assert.equal(p.scale, 1, `${label}: card ${i} real size`);
    assert.equal(p.layer, BACK_LAYER, `${label}: card ${i} shows its back`);
  });
}

const QUALITY = { bend: true, edgeLight: true };
const stage = stageFrame({ position: new Vector3(0, FELT_Y + 1.2, 1.1), target: new Vector3(0, FELT_Y, 0) });

for (const show of SHOWS) {
  test(`the ${show} show ends squared on the deck spot`, async () => {
    const r = await run({ show, mode: 'full', quality: QUALITY, stage });
    checkSquared(r, show);
    assert.ok(r.seconds > 2 && r.seconds < (show === 'pack' ? 7 : 4), `${show}: ${r.seconds.toFixed(1)} s`);
    assert.equal(r.fx.trailsOn ?? false, false, `${show}: trails off at the end`);
  });
}

test('every show also ends squared at Low (no bend) and without a stage', async () => {
  for (const show of SHOWS) checkSquared(await run({ show, mode: 'full', quality: { bend: false, edgeLight: false }, stage: null }), `${show} low`);
});

test('quick and off end squared, and quickly', async () => {
  const quick = await run({ mode: 'quick', quality: QUALITY, stage });
  checkSquared(quick, 'quick');
  assert.ok(quick.seconds < 1.6, `quick: ${quick.seconds.toFixed(1)} s`);
  const off = await run({ mode: 'off', quality: QUALITY, stage });
  checkSquared(off, 'off');
  assert.ok(off.seconds < 0.8, `off: ${off.seconds.toFixed(1)} s`);
});

test('a tap that skips a show still leaves the deck squared', async () => {
  for (const show of ['riffle', 'helix', 'wash']) {
    const r = await run({ show, mode: 'full', quality: QUALITY, stage }, { skipAt: 0.9 });
    checkSquared(r, `${show} skipped`);
    assert.ok(r.seconds < 1.2, `${show} skipped: ${r.seconds.toFixed(1)} s`);
  }
});

test('the riffle sounds a grain per clump and snaps once when it squares', async () => {
  const r = await run({ show: 'riffle', mode: 'full', quality: QUALITY, stage });
  assert.ok(r.fx.counts.grain >= 15 && r.fx.counts.grain <= 52, `grains: ${r.fx.counts.grain}`);
  assert.equal(r.fx.snaps, 1, 'one ripple-and-sparks snap, when the halves meet');
});

/**
 * Runs a show on a stand-in deck from `start`, checking every frame for crossings; `skipAt`: a tap that skips it. After a skip the cards
 * jump rather than move, so from then on each frame is checked alone (cuts and cards too close), not against the one before.
 */
async function crossings(options, { start = 'squared', skipAt = Infinity } = {}) {
  const { poses, order } = start === 'squared' ? { poses: squaredPoses(), order: [...Array(52).keys()] } : endOfHandPoses({ mine: start === 'table-low' ? 'low' : 'held' });
  const deck = new StandInDeck(poses);
  const watch = new CrossingWatch({ bendOn: !!options.quality?.bend });
  let done = false;
  const show = shuffleShow(deck, order, { ...options, rng: seededRng(options.seed ?? 'show') }).then(() => { done = true; });
  let seconds = 0;
  watch.look(poses, 0);
  while (!done && seconds < 30) {
    await new Promise((r) => setImmediate(r));
    fakeMs += 1000 / 60;
    seconds += 1 / 60;
    if (seconds >= skipAt) { finish(SHUFFLE_GROUP); skipAt = -1; }
    tick(fakeMs / 1000);
    if (skipAt < 0) watch.prev = new Map();
    watch.look(poses, seconds);
  }
  await show;
  resume(SHUFFLE_GROUP);
  return watch.report();
}

const LOW = { bend: false, edgeLight: false };
const bad = (r) => r.cuts + r.close + r.passes > 0;
const say = (label, r) => `${label}: ${r.cuts} cuts, ${r.close} too close, ${r.passes} pass-throughs (${r.examples.slice(0, 2).join('; ')})`;

test('no card passes through another in any show, at High or Low, with or without a stage, from a squared deck or a table', async () => {
  const failures = [];
  for (const show of SHOWS) {
    for (const [q, quality] of [['high', QUALITY], ['low', LOW]]) {
      for (const [where, st] of [['stage', stage], ['carpet', null]]) {
        for (const start of ['squared', 'table', 'table-low']) {
          for (const seed of ['show', 'second']) {
            const r = await crossings({ show, mode: 'full', quality, stage: st, seed }, { start });
            if (bad(r)) failures.push(say(`${show} ${q} ${where} from ${start} (${seed})`, r));
          }
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('no card passes through another in Quick or Off', async () => {
  const failures = [];
  for (const mode of ['quick', 'off']) {
    for (const start of ['squared', 'table', 'table-low']) {
      for (const seed of ['show', 'second', 'third']) {
        const r = await crossings({ mode, quality: QUALITY, stage, seed }, { start });
        if (bad(r)) failures.push(say(`${mode} from ${start} (${seed})`, r));
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('no card passes through another when a show is skipped', async () => {
  const failures = [];
  for (const show of SHOWS) {
    for (const skipAt of [0.3, 0.9, 1.6, 3]) {
      const r = await crossings({ show, mode: 'full', quality: QUALITY, stage }, { start: 'table', skipAt });
      if (bad(r)) failures.push(say(`${show} skipped at ${skipAt} s`, r));
    }
  }
  assert.deepEqual(failures, []);
});
