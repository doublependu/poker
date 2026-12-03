// The shuffle, played before each hand: gather, riffle, bridge, square and cut, about 2-2.5 s at normal speed. A tap skips it. On High a
// warm light runs along the edges of falling cards and a glint sweeps the backs as the deck arches. Every few hands a flourish replaces
// the riffle: a spring from hand to hand, or a fan that flips over like dominoes and back. On Low the riffle has no bend and there are
// no flourishes. The animation is only a show: the deal's order comes from the dealer's shuffle (crypto), not from this.

import { Vector3 } from 'three';
import { faceDown, faceUp, pileY } from './deck-view.js';
import { tween, wait, ease } from '../render/anim.js';
import { DECK, CARD_H, CARD_W, FELT_Y } from '../table/layout.js';
import { BACK_LAYER } from './atlas.js';

const at = (x, z, n) => new Vector3(x, pileY(n), z);
const GROUP = 'shuffle';

/** Every card to the deck spot, squared, face down. `cards`: instance ids, any order; returns them top first. */
export async function gather(deck, cards, { quick = false } = {}) {
  const order = cards.slice();
  const flights = order.map((i, n) => {
    const p = deck.pose(i);
    deck.set(i, { visible: true, glow: 0, close: -1 });
    const height = order.length - 1 - n;
    const from = p.pos.clone();
    const far = from.distanceTo(new Vector3(DECK.x, from.y, DECK.z));
    return deck.move(i, { pos: at(DECK.x, DECK.z, height), quat: faceDown(0), bend: 0 }, {
      duration: (quick ? 0.25 : 0.35) + far * 0.25, delay: n * (quick ? 0.003 : 0.006), lift: 0.02 + far * 0.04, group: GROUP
    }).then(() => deck.set(i, { layer: BACK_LAYER }));
  });
  await Promise.all(flights);
  return order;
}

/** Riffle: split into two halves end to end, thumbs bend them up, cards drop alternately in clumps of 1-3, and the halves merge */
export async function riffle(deck, order, rng, { bend = true, edge = false } = {}) {
  const top = order.slice(0, 26), bottom = order.slice(26);
  const yaw = Math.PI / 2;
  const gap = CARD_H / 2 + 0.006;
  const L = { x: DECK.x - gap, z: DECK.z }, R = { x: DECK.x + gap, z: DECK.z };
  // Split: the top half to the right, the bottom to the left, both turned crosswise
  await Promise.all([
    ...top.map((i, n) => deck.move(i, { pos: at(R.x, R.z, top.length - 1 - n), quat: faceDown(yaw) }, { duration: 0.28, lift: 0.025, group: GROUP })),
    ...bottom.map((i, n) => deck.move(i, { pos: at(L.x, L.z, bottom.length - 1 - n), quat: faceDown(yaw) }, { duration: 0.28, lift: 0.004, group: GROUP }))
  ]);
  // Thumbs lift the inner ends: both halves bow
  if (bend) {
    await tween(0.18, (k) => {
      for (const [half, side] of [[top, 1], [bottom, -1]]) {
        half.forEach((i, n) => {
          const p = deck.pose(i);
          const h = half.length - 1 - n;
          deck.set(i, { bend: 0.22 * k, axis: 0, pos: new Vector3((side > 0 ? R.x : L.x) - side * 0.008 * k, pileY(h) + 0.012 * k * (h / half.length), p.pos.z) });
        });
      }
    }, { group: GROUP });
  }
  // Release from the bottom of each half, alternating clumps
  const drops = [];
  let a = bottom.length - 1, b = top.length - 1;
  let fromLeft = (rng() & 1) === 0;
  while (a >= 0 || b >= 0) {
    const clump = 1 + (rng() % 3);
    for (let c = 0; c < clump; c++) {
      if (fromLeft && a >= 0) drops.push(bottom[a--]);
      else if (!fromLeft && b >= 0) drops.push(top[b--]);
    }
    fromLeft = !fromLeft;
    if (a < 0) fromLeft = false;
    if (b < 0) fromLeft = true;
  }
  const step = 0.014;
  await Promise.all(drops.map((i, n) => {
    const left = bottom.includes(i);
    const x = DECK.x + (left ? -1 : 1) * CARD_H * 0.28;
    return deck.move(i, { pos: at(x, DECK.z, n), quat: faceDown(yaw), bend: 0 }, {
      duration: 0.12, delay: n * step, lift: 0.004, easing: ease.in, group: GROUP, edgeGlow: edge ? 1 : 0
    });
  }));
  // Push the two interleaved ends together
  await Promise.all(drops.map((i, n) => deck.move(i, { pos: at(DECK.x, DECK.z, n), quat: faceDown(yaw) }, { duration: 0.16, lift: 0, group: GROUP })));
  return drops.reverse();
}

/** Bridge: the merged deck arches up under the thumbs, then cascades flat from the top */
export async function bridge(deck, order, { edge = false, glint = null } = {}) {
  const yaw = Math.PI / 2;
  await tween(0.24, (k) => {
    order.forEach((i, n) => {
      const h = order.length - 1 - n;
      deck.set(i, { bend: 0.3 * k, axis: 0, pos: at(DECK.x, DECK.z, h).add(new Vector3(0, 0.006 * k, 0)), quat: faceDown(yaw) });
    });
    if (glint) glint.set(k * 1.6 - 0.3, 1.2);
  }, { group: GROUP });
  await Promise.all(order.map((i, n) => {
    const h = order.length - 1 - n;
    return deck.move(i, { pos: at(DECK.x, DECK.z, h), quat: faceDown(yaw), bend: 0 }, {
      duration: 0.14, delay: n * 0.006, lift: 0, easing: ease.out, group: GROUP, edgeGlow: edge ? 0.8 : 0
    });
  }));
  if (glint) glint.set(-1, 0);
}

/** Square the deck lengthwise again and cut it: the top half aside, the bottom half over it */
export async function squareAndCut(deck, order, rng) {
  const cut = 18 + (rng() % 17);
  const top = order.slice(0, cut), bottom = order.slice(cut);
  const aside = { x: DECK.x + CARD_W + 0.012, z: DECK.z };
  await Promise.all(top.map((i, n) => deck.move(i, { pos: at(aside.x, aside.z, top.length - 1 - n), quat: faceDown(0) }, { duration: 0.22, lift: 0.02, group: GROUP })));
  await Promise.all(bottom.map((i, n) => deck.move(i, { pos: at(aside.x, aside.z, top.length + bottom.length - 1 - n), quat: faceDown(0) }, { duration: 0.24, lift: 0.03, group: GROUP })));
  const next = bottom.concat(top);
  await Promise.all(next.map((i, n) => deck.move(i, { pos: at(DECK.x, DECK.z, next.length - 1 - n), quat: faceDown(0) }, { duration: 0.18, lift: 0, group: GROUP })));
  return next;
}

/** A spring: the cards arc from one hand to the other in a ribbon */
export async function spring(deck, order) {
  const from = { x: DECK.x - 0.09, z: DECK.z - 0.02 }, to = { x: DECK.x + 0.09, z: DECK.z - 0.02 };
  await Promise.all(order.map((i, n) => deck.move(i, { pos: at(from.x, from.z, order.length - 1 - n), quat: faceDown(0.3) }, { duration: 0.2, lift: 0.01, group: GROUP })));
  await Promise.all(order.map((i, n) => deck.move(i, { pos: at(to.x, to.z, n), quat: faceDown(-0.3), bend: 0 }, {
    duration: 0.32, delay: n * 0.011, lift: 0.14, bendPeak: 0.35, easing: ease.sine, group: GROUP
  })));
  const next = order.slice().reverse();
  await Promise.all(next.map((i, n) => deck.move(i, { pos: at(DECK.x, DECK.z, next.length - 1 - n), quat: faceDown(0) }, { duration: 0.2, lift: 0.01, group: GROUP })));
  return next;
}

/** A fan across the felt that flips face up like dominoes, shows a fresh deck in order, and flips back */
export async function fan(deck, order) {
  const n = order.length;
  const centre = { x: 0, z: 0.02 };
  const radius = 0.3;
  const spots = order.map((_, k) => {
    const a = -0.95 + (1.9 * k) / (n - 1);
    return { x: centre.x + Math.sin(a) * radius, z: centre.z - Math.cos(a) * radius * 0.35 + 0.08, yaw: -a * 0.6, k };
  });
  await Promise.all(order.map((i, k) => deck.move(i, { pos: new Vector3(spots[k].x, pileY(k), spots[k].z), quat: faceDown(spots[k].yaw) }, {
    duration: 0.3, delay: k * 0.006, lift: 0.01, group: GROUP
  })));
  // A fresh deck's order to show: spades A-K, hearts, clubs, diamonds, as a new pack comes
  const fresh = [];
  for (const s of [3, 2, 0, 1]) for (const r of [12, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) fresh.push(r * 4 + s);
  deck.atlas.ensure(fresh);
  const flip = (up) => Promise.all(order.map((i, k) => {
    const s = spots[k];
    if (up) deck.set(i, { layer: fresh[k] });
    return deck.move(i, { pos: new Vector3(s.x, pileY(k) + 0.0005, s.z), quat: up ? faceUp(s.yaw) : faceDown(s.yaw) }, {
      duration: 0.18, delay: k * 0.012, lift: 0.012, group: GROUP
    });
  }));
  await flip(true);
  await wait(0.35, { group: GROUP });
  await flip(false);
  for (const i of order) deck.set(i, { layer: BACK_LAYER });
  return order;
}

/**
 * The whole show. mode: 'full' | 'quick' | 'off'; `flourish`: 'spring' | 'fan' | null. Returns the instance order, top first.
 * `rng` is a 32-bit generator (Math.random would do: this is only the show).
 */
export async function shuffleShow(deck, cards, { mode = 'full', flourish = null, rng, quality, glint }) {
  let order = await gather(deck, cards, { quick: mode !== 'full' });
  if (mode === 'off') return order;
  const bend = quality.bend && mode === 'full';
  const edge = quality.edgeLight && mode === 'full';
  if (mode === 'full' && flourish === 'spring' && quality.shuffle === 'full') order = await spring(deck, order);
  else if (mode === 'full' && flourish === 'fan' && quality.shuffle === 'full') order = await riffle(deck, await fan(deck, order), rng, { bend, edge });
  else order = await riffle(deck, order, rng, { bend, edge });
  if (mode === 'full' && bend) await bridge(deck, order, { edge, glint: quality.physical ? glint : null });
  else await tween(0.1, () => {}, { group: GROUP });
  order = await squareAndCut(deck, order, rng);
  for (const i of order) deck.set(i, { bend: 0, edge: 0 });
  return order;
}

export const SHUFFLE_GROUP = GROUP;
export { FELT_Y };
