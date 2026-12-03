// The shuffle shows, played before each hand (Decision 10). Each starts by sweeping every card into the deck spot on curved paths, the
// farthest first, and ends with the deck squared there, face down, flat and unbent:
//   riffle  the air riffle: rise to the stage, split, bow, riffle in clumps with a flutter (slowing in the middle), bridge with a glint
//           and a cascade, a springy square with a ripple and sparks, a Charlier cut, and settle (about 2.9 s)
//   wash    the casino scramble on the carpet: a spiral burst, two eddies turning opposite ways with trails, a spiral into a column
//   strip   at the stage: packets hop from pile to pile with an overshoot, then a high twisted ribbon springs across with trails
//   helix   at the stage: the halves peel off into a turning double helix along the screen's vertical, braid, and collapse top down
//   pack    the session's first: a new pack spreads face up in an arc in new-deck order, a wave turns it down, and it's swept up
// Quick gathers and riffles flat on the carpet (about 1.2 s); Off only gathers. The stage is a frame floating towards the camera (see
// choreo.js); without one, staged shows play on the deck spot. Effects come through `fx` (trails, snap, sound, glint), so this file
// draws nothing itself and runs in Node for the tests. It's only a show: the deal's order comes from the dealer's shuffle.

import { Vector3, Quaternion } from 'three';
import { DECK, CARD_H, CARD_W, CARD_T, FELT_Y, BACK_LAYER } from '../table/layout.js';
import {
  drive, span, smooth, easeOut, easeIn, spring, stagger, midSlow, bezier, unit, Frame, carpetFrame, stackY, AXIS_Y, AXIS_Z, lerp
} from './choreo.js';

const GROUP = 'shuffle';
export const SHUFFLE_GROUP = GROUP;
/** The shows, by name (`?shuffle=` takes these) */
export const SHOWS = ['riffle', 'wash', 'strip', 'helix', 'pack'];

const FLIP = new Quaternion().setFromAxisAngle(AXIS_Z, Math.PI);
const P = new Vector3(), Q = new Quaternion(), LP = new Vector3(), LQ = new Quaternion(), RQ = new Quaternion(), TQ = new Quaternion();
const A3 = new Vector3(), B3 = new Vector3(), C3 = new Vector3(), D3 = new Vector3();
const F = new Frame();

/** Face down in a frame, turned `yaw` about its y */
const fd = (yaw, out = LQ) => out.setFromAxisAngle(AXIS_Y, yaw).multiply(FLIP);
/** Face up, turned `yaw` */
const fu = (yaw, out = LQ) => out.setFromAxisAngle(AXIS_Y, yaw);
/** Height of the n-th card in a pile on the carpet (as deck-view's pileY) */
const pileY = (n) => FELT_Y + CARD_T * (n + 0.5) + 0.0002;

function place(deck, frame, i, lp, lq, extra = null) {
  frame.toWorld(lp, lq, P, Q);
  const patch = extra ?? {};
  patch.pos = P;
  patch.quat = Q;
  deck.set(i, patch);
}

/** Shortest-way angle lerp */
const lerpAngle = (a, b, t) => a + ((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) * t;

/** Every card into the deck spot on curved paths, the farthest first, spinning in. Returns the order, top first. */
export async function gatherDeck(ctx, cards, { duration = 0.55 } = {}) {
  const { deck, r } = ctx;
  const spot = new Vector3(DECK.x, FELT_Y, DECK.z);
  const list = cards.map((i, k) => {
    const p = deck.pose(i);
    deck.set(i, { visible: true, glow: 0, close: -1, dim: 0, peel: 0, edge: 0 });
    const far = Math.round(Math.hypot(p.pos.x - spot.x, p.pos.z - spot.z) * 1000);
    return { i, k, pos: p.pos.clone(), quat: p.quat.clone(), bend: p.bend, scale: p.scale ?? 1, far, spin: (r() - 0.5) * 2.4 };
  });
  // Farthest first (they end at the bottom); cards already in the pile keep their places
  list.sort((a, b) => b.far - a.far || a.pos.y - b.pos.y || a.k - b.k);
  const n = list.length;
  const ends = list.map((c, s) => {
    const end = new Vector3(DECK.x, pileY(s), DECK.z);
    const d = A3.subVectors(end, c.pos);
    const dist = Math.hypot(d.x, d.z);
    // The same side for all: the cards spiral in
    const perp = new Vector3(-d.z, 0, d.x).normalize().multiplyScalar(dist * 0.32);
    const lift = 0.02 + dist * 0.05;
    return {
      end,
      p1: c.pos.clone().add(perp).add(new Vector3(0, lift, 0)),
      p2: end.clone().addScaledVector(perp, -0.35).add(new Vector3(0, lift * 0.5 + 0.005, 0)),
      moves: dist > 0.002 || Math.abs(d.y) > 0.002
    };
  });
  const down = fd(0, new Quaternion());
  await drive(duration, (t) => {
    list.forEach((c, s) => {
      const e = ends[s];
      const u = smooth(stagger(t, s, n, 0.4));
      if (e.moves) bezier(c.pos, e.p1, e.p2, e.end, u, P);
      else P.lerpVectors(c.pos, e.end, u);
      Q.slerpQuaternions(c.quat, down, u).premultiply(RQ.setFromAxisAngle(AXIS_Y, c.spin * (1 - u) * u * 4));
      deck.set(c.i, { pos: P, quat: Q, bend: c.bend * (1 - u), scale: lerp(c.scale, 1, u) });
    });
  }, { group: GROUP });
  for (const c of list) deck.set(c.i, { layer: BACK_LAYER });
  return list.map((c) => c.i).reverse();
}

/** The squared deck from one frame to another; `lead`: which end moves first ('top' rising, 'bottom' settling) */
export function pileMove(ctx, order, from, to, duration, lead = 'top') {
  const n = order.length;
  return drive(duration, (t) => {
    order.forEach((i, idx) => {
      const h = n - 1 - idx;
      const u = smooth(stagger(t, lead === 'top' ? idx : h, n, 0.06));
      from.lerp(to, u, F);
      LP.set(0, stackY(h), 0);
      place(ctx.deck, F, i, LP, fd(0), { bend: 0 });
    });
  }, { group: GROUP });
}

/**
 * The riffle in a frame: split into two halves end to end that turn inwards with a dip, bow, drop in alternating clumps of 1-3 with a
 * flutter and a twist (the middle at 60% speed), then (with `bridge`) arch, glint and cascade, and square with a springy snap, turned back
 * lengthwise. Returns the new order, top first.
 */
export async function riffleIn(ctx, order, fr, { duration = 1.45, bend = true, edge = false, bridge = true } = {}) {
  const { deck, r, fx } = ctx;
  const n = order.length;
  const top = order.slice(0, n >> 1), bottom = order.slice(n >> 1);
  const gap = CARD_H / 2 + 0.005;
  const T = bridge ? { split: 0.16, bow: 0.25, riffle: 0.6, bridge: 0.82 } : { split: 0.2, bow: 0.2, riffle: 0.74, bridge: 0.74 };
  // Who drops when: from the bottom of each half, alternating clumps
  const drops = [];
  const clumpStart = [];
  let a = bottom.length - 1, b = top.length - 1;
  let fromLeft = r() < 0.5;
  while (a >= 0 || b >= 0) {
    const clump = 1 + Math.floor(r() * 3);
    let first = true;
    for (let c = 0; c < clump; c++) {
      if (fromLeft && a >= 0) { drops.push(bottom[a--]); clumpStart.push(first); first = false; }
      else if (!fromLeft && b >= 0) { drops.push(top[b--]); clumpStart.push(first); first = false; }
    }
    fromLeft = !fromLeft;
    if (a < 0) fromLeft = false;
    if (b < 0) fromLeft = true;
  }
  const info = new Map();
  top.forEach((i, j) => info.set(i, { side: 1, hHalf: top.length - 1 - j }));
  bottom.forEach((i, j) => info.set(i, { side: -1, hHalf: bottom.length - 1 - j }));
  order.forEach((i, idx) => { info.get(i).h0 = n - 1 - idx; });
  const flight = Math.min(0.12, 0.1 / duration);
  const window = T.riffle - T.bow - flight;
  drops.forEach((i, k) => {
    const c = info.get(i);
    c.k = k;
    c.release = T.bow + midSlow(k / Math.max(1, n - 1)) * window;
    c.roll = (r() - 0.5) * 0.5;
    c.twist = (r() - 0.5) * 0.3;
  });
  const bowMax = bend ? 0.22 : 0;
  let nextSound = 0, snapped = false;
  const W = T.bridge - T.riffle;
  await drive(duration, (t) => {
    // Sounds: a grain at each clump's release, at most a few a frame (a skip would fire them all)
    let fired = 0;
    while (nextSound < drops.length && t >= info.get(drops[nextSound]).release) {
      if (clumpStart[nextSound] && fired++ < 2) fx.sound('grain');
      nextSound++;
    }
    const us = smooth(span(t, 0, T.split));
    const ub = smooth(span(t, T.split, T.bow));
    const arch = bridge ? smooth(span(t, T.riffle, T.riffle + W * 0.3)) : 0;
    const sq = span(t, T.bridge, 1);
    if (bridge && edge) fx.glint(t > T.riffle && t < T.bridge ? span(t, T.riffle + W * 0.1, T.riffle + W * 0.6) * 1.6 - 0.3 : -1, t > T.riffle && t < T.bridge ? 1.2 : 0);
    if (!snapped && sq > 0.3) {
      snapped = true;
      fr.toWorld(A3.set(0, stackY(n), 0), null, B3);
      fx.snap(B3, 1);
    }
    for (const i of order) {
      const c = info.get(i);
      const v = span(t, c.release, c.release + flight);
      let x, y, yaw, tilt, bendNow, roll = 0, edgeNow = 0;
      // Held in a half: split (with a dip), turned inwards, bowed
      const sideX = c.side * gap;
      const hx = lerp(0, sideX, us);
      const hy = lerp(stackY(c.h0), stackY(c.hHalf), us) - 0.006 * Math.sin(Math.PI * us);
      const hTilt = -c.side * (0.16 * us + 0.08 * ub);
      if (v <= 0) {
        x = hx; y = hy; yaw = (Math.PI / 2) * us; tilt = hTilt; bendNow = bowMax * ub;
      } else {
        // Falling into the merged pile, fluttering
        const mx = c.side * CARD_H * 0.28;
        const my = stackY(c.k);
        const f = easeIn(v);
        x = lerp(hx, mx, v); y = lerp(hy, my, f); yaw = Math.PI / 2 + c.twist * Math.sin(Math.PI * v);
        tilt = hTilt * (1 - v); bendNow = bowMax * (1 - v);
        roll = c.roll * Math.sin(Math.PI * v) * Math.sin(3 * Math.PI * v);
        edgeNow = edge ? Math.sin(Math.PI * v) : 0;
        if (v >= 1) {
          // Merged: the bridge arches it and it cascades flat, bottom first; then it squares with a spring, turning lengthwise
          const wave = bridge ? smooth(span(t, T.riffle + W * 0.45 + (c.k / Math.max(1, n - 1)) * W * 0.4, T.riffle + W * 0.6 + (c.k / Math.max(1, n - 1)) * W * 0.4)) : 1;
          const held = arch * (1 - wave);
          bendNow = (bend ? 0.3 : 0) * held;
          y = my + 0.008 * held;
          edgeNow = edge && bridge ? 0.8 * Math.sin(Math.PI * wave) * arch : 0;
          x = mx * (1 - spring(sq, { freq: 2.6, damp: 6 }));
          yaw = (Math.PI / 2) * (1 - smooth(sq));
          roll = 0;
        }
      }
      LP.set(x, y, 0);
      // Tilt (about the frame's z, lifting the inner end), then yaw, then a roll about the card's length
      TQ.setFromAxisAngle(AXIS_Z, tilt).multiply(RQ.setFromAxisAngle(AXIS_Y, yaw));
      if (roll) TQ.multiply(RQ.setFromAxisAngle(AXIS_Z, roll));
      TQ.multiply(FLIP);
      place(deck, fr, i, LP, TQ, { bend: bendNow, axis: 0, peel: 0, edge: edgeNow });
    }
  }, { group: GROUP });
  fx.glint(-1, 0);
  return drops.slice().reverse();
}

/** A Charlier cut: the top packet opens like a book from its left edge, the bottom slides out and swings over onto it */
export async function charlier(ctx, order, fr, { duration = 0.45 } = {}) {
  const { deck, r, fx } = ctx;
  const n = order.length;
  const c = 18 + Math.floor(r() * 17);
  const W = CARD_W;
  const base = (n - c) * CARD_T;
  let snapped = false;
  await drive(duration, (t) => {
    if (!snapped && t > 0.97) { snapped = true; fx.sound('snap', 0.5); }
    order.forEach((i, idx) => {
      const h = n - 1 - idx;
      if (idx < c) {
        const theta = 1.9 * smooth(span(t, 0, 0.35)) * (1 - smooth(span(t, 0.5, 0.85)));
        const drop = base * smooth(span(t, 0.5, 0.85));
        const rx = W / 2, ry = stackY(h) - base;
        const cs = Math.cos(theta), sn = Math.sin(theta);
        LP.set(-W / 2 + rx * cs - ry * sn, base - drop + rx * sn + ry * cs, 0);
        TQ.setFromAxisAngle(AXIS_Z, theta).multiply(FLIP);
      } else {
        const s = span(t, 0.62, 1);
        const out = W * 1.15 * smooth(span(t, 0.25, 0.5)) * (1 - smooth(s));
        LP.set(out, stackY(h) + c * CARD_T * smooth(s) + 0.025 * Math.sin(Math.PI * s), 0);
        TQ.setFromAxisAngle(AXIS_Z, 0.35 * Math.sin(Math.PI * s)).multiply(FLIP);
      }
      place(deck, fr, i, LP, TQ, { bend: 0 });
    });
  }, { group: GROUP });
  return order.slice(c).concat(order.slice(0, c));
}

/** The wash, on the carpet: burst out in a spiral, swirl in two eddies turning opposite ways, spiral into a column that snaps square */
export async function wash(ctx, order, { duration = 2.3 } = {}) {
  const { deck, r, fx } = ctx;
  const n = order.length;
  const eddies = [{ x: -0.12, z: 0.03, dir: 1 }, { x: 0.12, z: 0.03, dir: -1 }];
  const heights = order.map((_, k) => k);
  for (let k = n - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [heights[k], heights[j]] = [heights[j], heights[k]]; }
  const cards = order.map((i, idx) => ({
    i, idx, e: eddies[idx % 2], rad: 0.03 + r() * 0.085, phase: r() * Math.PI * 2, w: 1.5 + r() * 1.3, spin: (r() - 0.5) * 6,
    h: heights[idx], h0: n - 1 - idx, jitter: (r() - 0.5) * 0.4
  }));
  const T_B = 0.2, T_G = 0.66;
  fx.trails(true);
  fx.sound('whoosh');
  let whooshed = false, snapped = false;
  await drive(duration, (t) => {
    if (!whooshed && t > T_G) { whooshed = true; fx.sound('whoosh'); }
    if (!snapped && t > 0.965) { snapped = true; fx.snap(A3.set(DECK.x, pileY(n), DECK.z), 0.8); }
    for (const c of cards) {
      const land = Math.min(0.95, T_G + 0.08 + (c.h / Math.max(1, n - 1)) * 0.2);
      const g = span(t, T_G, land);
      const ang = c.phase + c.e.dir * (c.w * duration * t + 6 * g * g);
      const rr = c.rad * (1 + 0.18 * Math.sin(t * 9 + c.phase)) * (1 - easeIn(g));
      const cx = lerp(c.e.x, DECK.x, smooth(g)), cz = lerp(c.e.z, DECK.z, smooth(g));
      B3.set(cx + Math.cos(ang) * rr, 0, cz + Math.sin(ang) * rr * 0.8);
      const b = easeOut(span(t, (c.idx / n) * 0.05, T_B));
      const lay = FELT_Y + 0.0003 + c.idx * 0.00022;
      P.set(lerp(DECK.x, B3.x, b), 0, lerp(DECK.z, B3.z, b));
      P.y = lerp(lerp(pileY(c.h0), lay, b), pileY(c.h), g) + 0.006 * Math.sin(Math.PI * g) + 0.01 * Math.sin(Math.PI * span(t, 0, T_B)) * (1 - g);
      // Along its path, spinning; on landing, squared (a little askew until the snap)
      const tangent = Math.atan2(-Math.sin(ang) * c.e.dir, Math.cos(ang) * c.e.dir * 0.8);
      const moving = tangent + c.spin * t;
      const settle = c.jitter * (1 - spring(span(t, 0.965, 1), { freq: 2.4, damp: 6 }));
      const yaw = lerpAngle(lerpAngle(0, moving, b), settle, smooth(g));
      deck.set(c.i, { pos: P, quat: fd(yaw, Q), bend: 0 });
    }
  }, { group: GROUP });
  fx.trails(false);
  return cards.slice().sort((a, b) => b.h - a.h).map((c) => c.i);
}

/** Strip and spring, in a frame: packets hop from one pile to the other with an overshoot, then a high twisted ribbon springs back */
export async function stripSpring(ctx, order, fr, { bend = true, strip = 0.95, springTime = 0.8 } = {}) {
  const { deck, r, fx } = ctx;
  const n = order.length;
  const AX = -0.05, BX = 0.05;
  const count = 5 + (r() < 0.5 ? 1 : 0);
  const sizes = [];
  let left = n;
  for (let k = 0; k < count - 1; k++) {
    const want = Math.round((left / (count - k)) * (0.6 + r() * 0.8));
    const s = Math.max(3, Math.min(want, left - (count - k - 1) * 3));
    sizes.push(s);
    left -= s;
  }
  sizes.push(left);
  // Where each card goes: packet j lands on top of what's in B already
  const plan = new Map();
  let start = 0, base = 0;
  sizes.forEach((s, j) => {
    for (let q = 0; q < s; q++) plan.set(order[start + q], { j, hA: n - 1 - (start + q), hB: base + (s - 1 - q) });
    start += s;
    base += s;
  });
  const hw = 0.84 / count;
  let hops = 0;
  await drive(strip, (t) => {
    while (hops < count && t >= 0.14 + hops * hw) { fx.sound('flick'); hops++; }
    const slide = smooth(span(t, 0, 0.12));
    for (const i of order) {
      const c = plan.get(i);
      const v = span(t, 0.14 + c.j * hw, 0.14 + c.j * hw + hw * 0.9);
      const x = v > 0 ? lerp(AX, BX, spring(v, { freq: 2.2, damp: 6 })) : lerp(0, AX, slide);
      const y = lerp(stackY(c.hA), stackY(c.hB), v) + 0.03 * Math.sin(Math.PI * v);
      LP.set(x, y, 0);
      TQ.setFromAxisAngle(AXIS_Z, -0.25 * Math.sin(Math.PI * v)).multiply(FLIP);
      place(deck, fr, i, LP, TQ, { bend: 0 });
    }
  }, { group: GROUP });
  const inB = [...plan.entries()].sort((a, b) => b[1].hB - a[1].hB).map(([i]) => i);
  fx.trails(true);
  fx.sound('whoosh');
  let snapped = false;
  await drive(springTime, (t) => {
    if (!snapped && t > 0.97) { snapped = true; fr.toWorld(A3.set(0, stackY(n), 0), null, B3); fx.snap(B3, 0.7); }
    const settle = smooth(span(t, 0.9, 1));
    inB.forEach((i, k) => {
      const hB = n - 1 - k;
      const s0 = (k / Math.max(1, n - 1)) * 0.6;
      const v = span(t, s0, s0 + 0.32);
      const x = lerp(lerp(BX, AX, smooth(v)), 0, settle);
      const y = lerp(stackY(hB), stackY(k), v) + 0.035 * Math.sin(Math.PI * v);
      const z = -0.13 * Math.sin(Math.PI * v);
      LP.set(x, y, z);
      const twist = 0.6 * Math.sin(Math.PI * v) * (k / Math.max(1, n - 1) - 0.5);
      TQ.setFromAxisAngle(AXIS_Z, twist).multiply(FLIP);
      place(deck, fr, i, LP, TQ, { bend: bend ? 0.32 * Math.sin(Math.PI * v) : 0, axis: 0 });
    });
  }, { group: GROUP });
  fx.trails(false);
  return inB.slice().reverse();
}

/** The helix, in a frame: the halves peel off into a turning double helix along the screen's vertical, braid, and collapse top down */
export async function helix(ctx, order, fr, { duration = 1.9 } = {}) {
  const { deck, fx } = ctx;
  const n = order.length;
  const half = n >> 1;
  const L = 0.19, R0 = 0.062, YC = 0.05, OMEGA = Math.PI * 2 * 1.1;
  const cards = order.map((i, idx) => {
    const s = idx < half ? 0 : 1;
    const k = s ? idx - half : idx;
    const m = s ? n - half : half;
    return { i, h0: n - 1 - idx, s, k, z: (k / Math.max(1, m - 1) - 0.5) * L + (s ? L / (2 * m) : 0), peel: (k / Math.max(1, m - 1)) * 0.18 + s * 0.03 };
  });
  // Collapsing from the top of the screen (−z) down: the first to land is the bottom
  const landing = cards.slice().sort((a, b) => a.z - b.z);
  landing.forEach((c, m) => { c.m = m; });
  let snapped = false;
  const hq = new Quaternion(), pq = new Quaternion();
  await drive(duration, (t) => {
    const braid = smooth(span(t, 0.32, 0.6));
    fx.glint(t > 0.34 && t < 0.66 ? span(t, 0.36, 0.64) * 1.6 - 0.3 : -1, t > 0.34 && t < 0.66 ? 1.2 : 0);
    if (!snapped && t > 0.97) { snapped = true; fr.toWorld(A3.set(0, stackY(n), 0), null, B3); fx.snap(B3, 1); }
    const R = R0 * (1 + 0.2 * Math.sin(2 * Math.PI * 1.5 * t)) * (1 - 0.35 * braid);
    for (const c of cards) {
      const theta = c.k * 0.4 + c.s * Math.PI + OMEGA * t;
      C3.set(R * Math.cos(theta), YC + R * Math.sin(theta), c.z);
      hq.setFromAxisAngle(AXIS_Z, theta - Math.PI / 2).multiply(FLIP);
      const v = easeOut(span(t, c.peel, c.peel + 0.12));
      D3.set(0, stackY(c.h0), 0);
      fd(0, pq);
      LP.lerpVectors(D3, C3, v);
      TQ.slerpQuaternions(pq, hq, v);
      const c0 = 0.68 + (c.m / Math.max(1, n - 1)) * 0.24;
      const w = easeIn(span(t, c0, c0 + 0.08));
      if (w > 0) {
        D3.set(0, stackY(c.m), 0);
        LP.lerp(D3, w);
        TQ.slerp(fd(0, pq), w);
      }
      place(deck, fr, c.i, LP, TQ, { bend: 0 });
    }
  }, { group: GROUP });
  fx.glint(-1, 0);
  return landing.map((c) => c.i).reverse();
}

/** A new pack, on the carpet: spread face up in an arc in new-deck order, a wave turns it face down with a light following, swept up */
export async function newPack(ctx, order, { duration = 2.2 } = {}) {
  const { deck, fx } = ctx;
  const n = order.length;
  // A new pack's order: spades A-K, hearts, clubs, diamonds (rank * 4 + suit)
  const fresh = [];
  for (const s of [3, 2, 0, 1]) for (const rk of [12, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) fresh.push(rk * 4 + s);
  deck.atlas?.ensure?.(fresh);
  const R = 0.36;
  const spots = order.map((i, k) => {
    const a = -1.05 + (2.1 * k) / Math.max(1, n - 1);
    deck.set(i, { layer: fresh[k % 52] });
    return { x: Math.sin(a) * R, z: 0.06 - Math.cos(a) * R * 0.35 + 0.08, yaw: -a * 0.6, y: FELT_Y + 0.0003 + k * 0.00018, h0: n - 1 - k };
  });
  const from = order.map((i) => deck.pose(i).pos.clone());
  let flips = 0;
  const up = new Quaternion(), down = new Quaternion();
  await drive(duration, (t) => {
    order.forEach((i, k) => {
      const s = spots[k];
      const f = k / Math.max(1, n - 1);
      const v = smooth(span(t, f * 0.12, f * 0.12 + 0.2));
      const w0 = 0.42 + f * 0.28;
      const w = smooth(span(t, w0, w0 + 0.06));
      const sw = smooth(span(t, 0.8 + f * 0.1, 0.9 + f * 0.1));
      fu(s.yaw, up);
      fd(s.yaw, down);
      A3.set(s.x, s.y, s.z);
      P.lerpVectors(from[k], A3, v);
      P.y += 0.02 * Math.sin(Math.PI * v) + 0.012 * Math.sin(Math.PI * w);
      Q.slerpQuaternions(fd(0, TQ), up, v);
      if (w > 0) Q.slerpQuaternions(up, down, w);
      if (sw > 0) {
        P.lerp(A3.set(DECK.x, pileY(k), DECK.z), sw);
        Q.slerp(fd(0, TQ), sw);
      }
      const glow = Math.max(0, 1 - Math.abs(t - (w0 + 0.03)) / 0.06) * 0.8;
      deck.set(i, { pos: P, quat: Q, glow, bend: 0 });
    });
    while (flips < 6 && t > 0.42 + flips * 0.05) { fx.sound('flick'); flips++; }
  }, { group: GROUP });
  for (const i of order) deck.set(i, { layer: BACK_LAYER, glow: 0 });
  // Swept from the left: the left end is the bottom
  return order.slice().reverse();
}

/** Every card exactly squared on the deck spot, face down, flat: the deal starts from here */
function finalize(ctx, order) {
  const n = order.length;
  const q = fd(0, new Quaternion());
  order.forEach((i, idx) => {
    ctx.deck.set(i, { pos: A3.set(DECK.x, pileY(n - 1 - idx), DECK.z), quat: q, bend: 0, axis: 0, peel: 0, edge: 0, glow: 0, dim: 0, scale: 1, layer: BACK_LAYER, visible: true });
  });
  ctx.fx.glint(-1, 0);
  ctx.fx.trails(false);
  return order;
}

/**
 * The whole show. mode: 'full' | 'quick' | 'off'; show: one of SHOWS; stage: a Frame towards the camera (null plays on the deck spot);
 * fx: { trails(on), snap(worldPos, strength), sound(name, at), glint(x, strength) }, all optional. `rng` is a 32-bit generator (only
 * the show uses it). Returns the instance order, top first.
 */
export async function shuffleShow(deck, cards, { mode = 'full', show = 'riffle', rng, quality = {}, stage = null, fx = {} }) {
  const noop = () => {};
  const ctx = { deck, rng, r: unit(rng), quality, fx: { trails: noop, snap: noop, sound: noop, glint: noop, ...fx } };
  if (mode !== 'full') {
    let order = await gatherDeck(ctx, cards, { duration: 0.38 });
    if (mode !== 'off') order = await riffleIn(ctx, order, carpetFrame(), { duration: 0.8, bend: false, edge: false, bridge: false });
    return finalize(ctx, order);
  }
  const bend = !!quality.bend, edge = !!quality.edgeLight;
  let order = await gatherDeck(ctx, cards);
  const floor = carpetFrame();
  const fr = stage ?? floor;
  if (show === 'pack') {
    order = await newPack(ctx, order);
    show = 'riffle';
  }
  if (show === 'wash') order = await wash(ctx, order);
  else {
    await pileMove(ctx, order, floor, fr, 0.28, 'top');
    if (show === 'strip') order = await stripSpring(ctx, order, fr, { bend });
    else if (show === 'helix') order = await helix(ctx, order, fr);
    else {
      order = await riffleIn(ctx, order, fr, { bend, edge });
      order = await charlier(ctx, order, fr);
    }
    await pileMove(ctx, order, fr, floor, 0.3, 'bottom');
  }
  return finalize(ctx, order);
}
