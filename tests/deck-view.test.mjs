// DeckView.move on a stepped clock: no part of a card goes into the carpet. Measured on the real card mesh, every vertex bent as the
// vertex shader bends it: a card turning over on the carpet rolls on its edge, the peek before your cards lift (and the all-in squeeze)
// lifts the near end off the carpet, a packet turning as one stays apart, and a flat card's flight is left as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';

let fakeMs = 1000;
performance.now = () => fakeMs;
// faces.js builds its suit shapes when it loads; nothing here draws them
globalThis.Path2D = class { constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k] : () => {}) }); } };
const { tick } = await import('../src/render/anim.js');
const { DeckView, faceUp, faceDown, pileY, bendHeight } = await import('../src/cards/deck-view.js');
const { FELT_Y, CARD_W, CARD_H, READ_SCALE } = await import('../src/table/layout.js');

function makeDeck(bend = true) {
  const stage = { beforeFrame: new Set(), request() {} };
  return new DeckView(stage, { texture: null, closeTexture: null, ensure() {} }, { bend, shadows: 1, physical: false, normalMap: false });
}

/** Every vertex of the card mesh where pose p puts it, bent as material.js does */
function vertices(deck, p) {
  const pos = deck.mesh.geometry.attributes.position;
  const out = [];
  const k = deck.bendOn ? p.bend : 0;
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v), z = pos.getZ(v);
    const c = p.axis < 0.5 ? Math.max(-1, Math.min(1, z / (CARD_H / 2))) : Math.max(-1, Math.min(1, x / (CARD_W / 2)));
    const half = p.axis < 0.5 ? CARD_H / 2 : CARD_W / 2;
    const y = pos.getY(v) + bendHeight(c, k, p.peel) * half;
    out.push(new Vector3(x, y, z).multiplyScalar(p.scale).applyQuaternion(p.quat).add(p.pos));
  }
  return out;
}
const lowest = (deck, p) => Math.min(...vertices(deck, p).map((v) => v.y));

/** Steps the clock in 1/120 s frames until the moves settle, calling `each` after every frame */
async function run(moves, each = () => {}) {
  let done = false;
  Promise.all(moves).then(() => { done = true; });
  for (let f = 0; f < 600 && !done; f++) {
    fakeMs += 1000 / 120;
    tick(fakeMs / 1000);
    each();
    await Promise.resolve();
  }
  await Promise.all(moves);
}

test('a board card turning over on the carpet never goes into it, and lands where it should', async () => {
  for (const bend of [true, false]) {
    const deck = makeDeck(bend);
    const at = new Vector3(0.1, pileY(0), 0);
    deck.set(0, { pos: at, quat: faceDown(0), scale: READ_SCALE, bend: 0, axis: 0, peel: 0 });
    let low = Infinity, high = 0;
    await run([deck.move(0, { pos: at, quat: faceUp(0) }, { duration: 0.26, lift: 0.025, bendPeak: bend ? 0.12 : 0 })], () => {
      low = Math.min(low, lowest(deck, deck.pose(0)));
      high = Math.max(high, deck.pose(0).pos.y);
    });
    assert.ok(low >= FELT_Y, `bend ${bend}: ${((FELT_Y - low) * 1000).toFixed(2)} mm into the carpet`);
    // Standing on its edge, its middle is at least half a card's width up: it rolled rather than sank
    assert.ok(high - FELT_Y >= (CARD_W / 2) * READ_SCALE, `rose only ${((high - FELT_Y) * 1000).toFixed(1)} mm`);
    const p = deck.pose(0);
    assert.ok(p.pos.distanceTo(at) < 1e-9, 'lands on its spot');
    assert.ok(Math.abs(p.quat.angleTo(faceUp(0))) < 1e-6, 'lands face up');
  }
});

test('the peek before your cards lift raises the near end off the carpet, and leaves the card where it lay', async () => {
  const deck = makeDeck();
  const land = { pos: new Vector3(0, pileY(0), 0.3), quat: faceDown(0.05) };
  deck.set(0, { ...land, scale: 1, bend: 0, axis: 1, peel: 0 });
  let low = Infinity, nearUp = 0, farUp = Infinity, rose = 0;
  await run([deck.move(0, { ...land, axis: 0, peel: 0.55 }, { duration: 0.22, lift: 0, bendPeak: -0.3 })], () => {
    const p = deck.pose(0);
    const vs = vertices(deck, p);
    low = Math.min(low, ...vs.map((v) => v.y));
    rose = Math.max(rose, p.pos.y - land.pos.y);
    // You sit at +z: the end towards you lifts, the far end stays down
    nearUp = Math.max(nearUp, ...vs.filter((v) => v.z > land.pos.z + 0.04).map((v) => v.y));
    farUp = Math.min(farUp, Math.max(...vs.filter((v) => v.z < land.pos.z - 0.04).map((v) => v.y)));
  });
  assert.ok(low >= FELT_Y, `${((FELT_Y - low) * 1000).toFixed(2)} mm into the carpet`);
  assert.ok(nearUp - FELT_Y > 0.01, `the near end lifted only ${((nearUp - FELT_Y) * 1000).toFixed(1)} mm`);
  assert.ok(farUp - FELT_Y < 0.002, 'the far end stays on the carpet');
  assert.ok(rose < 1e-9, 'the card itself stays down');
});

test('the all-in squeeze lifts the near end, then the flip unbends it, never into the carpet', async () => {
  const deck = makeDeck();
  const spot = { pos: new Vector3(0, pileY(0), 0), quat: faceDown(0), scale: READ_SCALE };
  deck.set(0, { ...spot, bend: 0, axis: 0, peel: 0 });
  let low = Infinity, nearUp = 0;
  const watch = () => {
    const vs = vertices(deck, deck.pose(0));
    low = Math.min(low, ...vs.map((v) => v.y));
    nearUp = Math.max(nearUp, ...vs.filter((v) => v.z > 0.04).map((v) => v.y));
  };
  await run([deck.move(0, { ...spot, axis: 0, peel: 0.6, bend: -0.32 }, { duration: 0.35, lift: 0 })], watch);
  assert.ok(nearUp - FELT_Y > 0.012, `the squeeze lifted the near end only ${((nearUp - FELT_Y) * 1000).toFixed(1)} mm`);
  await run([deck.move(0, { pos: spot.pos, quat: faceUp(0) }, { duration: 0.26, lift: 0.025, bendPeak: 0.12 })], watch);
  assert.ok(low >= FELT_Y, `${((FELT_Y - low) * 1000).toFixed(2)} mm into the carpet`);
  assert.ok(Math.abs(deck.pose(0).bend) < 1e-9, 'flat once face up');
});

test('a packet turning over as one stays apart: its cards are raised alike', async () => {
  const deck = makeDeck();
  const n = 3;
  for (let k = 0; k < n; k++) deck.set(k, { pos: new Vector3(-0.17, pileY(k), 0), quat: faceDown(0), scale: READ_SCALE, bend: 0, axis: 0, peel: 0 });
  let low = Infinity, worstGap = Infinity;
  const moves = [];
  for (let k = 0; k < n; k++) moves.push(deck.move(k, { pos: new Vector3(-0.17, pileY(n - 1 - k), 0), quat: faceUp(0) }, { duration: 0.26, lift: 0.03, bendPeak: 0.14 }));
  await run(moves, () => {
    for (let k = 0; k < n; k++) low = Math.min(low, lowest(deck, deck.pose(k)));
    // Their heights keep the packet's spacing (each card's own path, top and bottom swapping), so none of them meet early
    const ys = [0, 1, 2].map((k) => deck.pose(k).pos.y);
    worstGap = Math.min(worstGap, Math.abs((ys[0] - ys[1]) - (ys[1] - ys[2])));
  });
  assert.ok(low >= FELT_Y, `${((FELT_Y - low) * 1000).toFixed(2)} mm into the carpet`);
  assert.ok(worstGap < 1e-9, 'raised by the same amount');
});

test('a card pitched flat across the carpet flies exactly as before', async () => {
  const deck = makeDeck();
  const from = new Vector3(-0.3, pileY(10), 0.12), to = new Vector3(0.2, pileY(0), 0.3);
  deck.set(0, { pos: from, quat: faceDown(0), scale: 1, bend: 0, axis: 0, peel: 0 });
  const lift = 0.012;
  let worst = 0, start = null;
  await run([deck.move(0, { pos: to, quat: faceDown(0.4) }, { duration: 0.36, lift, spin: 1.2, easing: (t) => 1 - (1 - t) ** 3 })], () => {
    start ??= fakeMs - 1000 / 120;
    const t = Math.min(1, (fakeMs - start) / 360), k = 1 - (1 - t) ** 3;
    const y = from.y + (to.y - from.y) * k + Math.sin(Math.PI * t) * lift;
    worst = Math.max(worst, Math.abs(deck.pose(0).pos.y - y));
  });
  assert.ok(worst < 1e-9, `moved ${worst} m off its path`);
});
