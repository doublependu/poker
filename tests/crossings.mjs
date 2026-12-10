// Cards that pass through each other: a frame-by-frame check for the shuffle and deal tests (plan 2, Part 4), with the stand-in decks they
// run on. Each card is a thin box, CARD_T thick; a bent card (a bow or a peel, as material.js bends it) is checked as three flat pieces
// along its bent axis. In a frame:
//   a cut          an edge of one card's piece crosses another card's piece, more than 1 mm in from its edges;
//   too close      two cards that lie parallel and overlap are less than 90% of a card's thickness apart;
// and from one frame to the next:
//   a pass-through two parallel cards that overlap swap which one is on top.
import { Vector3, Quaternion, Euler } from 'three';
import { CARD_W, CARD_H, CARD_T, FELT_Y, DECK, BURN, MUCK, READ_SCALE, seatSpot, boardSpot } from '../src/table/layout.js';
import { bendHeight } from '../src/cards/geometry.js';

const MARGIN = 0.001;
const PARALLEL = 0.985;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

/** A card's pieces in world space: { c (centre), u, v (unit axes in its plane), hu, hv (half sizes), n (normal), corners } */
export function pieces(p, bendOn = true) {
  const s = p.scale ?? 1;
  const bend = bendOn ? p.bend ?? 0 : 0;
  const ax = new Vector3(), az = new Vector3(), ay = new Vector3();
  ax.copy(X).applyQuaternion(p.quat);
  ay.copy(Y).applyQuaternion(p.quat);
  az.copy(Z).applyQuaternion(p.quat);
  if (Math.abs(bend) < 1e-4) return [flat(p.pos.clone(), ax, az, ay, (CARD_W / 2) * s, (CARD_H / 2) * s)];
  // The bent axis: 0 along the card (z), 1 across (x)
  const along = (p.axis ?? 0) < 0.5;
  const half = (along ? CARD_H : CARD_W) / 2 * s, side = (along ? CARD_W : CARD_H) / 2 * s;
  const dir = along ? az : ax, other = along ? ax : az;
  const out = [];
  const N = 3;
  for (let k = 0; k < N; k++) {
    const c0 = -1 + (2 * k) / N, c1 = -1 + (2 * (k + 1)) / N;
    const a = p.pos.clone().addScaledVector(dir, c0 * half).addScaledVector(ay, bendHeight(c0, bend, p.peel ?? 0) * half);
    const b = p.pos.clone().addScaledVector(dir, c1 * half).addScaledVector(ay, bendHeight(c1, bend, p.peel ?? 0) * half);
    const u = b.clone().sub(a);
    const len = u.length();
    u.divideScalar(len || 1);
    const n = new Vector3().crossVectors(other, u).normalize();
    if (n.dot(ay) < 0) n.negate();
    out.push(flat(a.add(b).multiplyScalar(0.5), other.clone(), u, n, side, len / 2));
  }
  return out;
}

function flat(c, u, v, n, hu, hv) {
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => c.clone().addScaledVector(u, a * hu).addScaledVector(v, b * hv));
  return { c, u, v, n, hu, hv, corners };
}

const tA = new Vector3(), tB = new Vector3();
/** Whether segment a-b crosses the face of piece R, more than MARGIN in from its edges */
function segCrosses(a, b, R) {
  const da = tA.subVectors(a, R.c).dot(R.n), db = tB.subVectors(b, R.c).dot(R.n);
  if (da * db >= 0 || Math.abs(da - db) < 1e-12) return false;
  const t = da / (da - db);
  const px = a.x + (b.x - a.x) * t - R.c.x, py = a.y + (b.y - a.y) * t - R.c.y, pz = a.z + (b.z - a.z) * t - R.c.z;
  const lu = px * R.u.x + py * R.u.y + pz * R.u.z, lv = px * R.v.x + py * R.v.y + pz * R.v.z;
  return Math.abs(lu) < R.hu - MARGIN && Math.abs(lv) < R.hv - MARGIN;
}

function cuts(A, B) {
  for (let k = 0; k < 4; k++) if (segCrosses(A.corners[k], A.corners[(k + 1) % 4], B)) return true;
  for (let k = 0; k < 4; k++) if (segCrosses(B.corners[k], B.corners[(k + 1) % 4], A)) return true;
  return false;
}

const d3 = new Vector3();
/** Two near-parallel pieces overlap, seen along A's normal (separating axes in the plane), by more than MARGIN */
function overlaps(A, B) {
  d3.subVectors(B.c, A.c);
  for (const ax of [A.u, A.v, B.u, B.v]) {
    const ra = A.hu * Math.abs(A.u.dot(ax)) + A.hv * Math.abs(A.v.dot(ax));
    const rb = B.hu * Math.abs(B.u.dot(ax)) + B.hv * Math.abs(B.v.dot(ax));
    if (Math.abs(d3.dot(ax)) > ra + rb - 2 * MARGIN) return false;
  }
  return true;
}

/**
 * Watches a deck frame by frame. `look(poses)` after each frame; `report()` → { cuts, close, passes, frames, worst, examples }.
 * `cards`: which instances to watch (all by default).
 */
export class CrossingWatch {
  constructor({ bendOn = true, cards = null, label = '', keep = 8 } = {}) {
    this.bendOn = bendOn;
    this.keep = keep;
    this.cards = cards;
    this.label = label;
    this.prev = new Map();
    this.counts = { cuts: 0, close: 0, passes: 0, frames: 0, cutFrames: 0, worstCut: 0, minGap: Infinity };
    this.examples = [];
    this.t = 0;
  }

  example(text) {
    if (this.examples.length < this.keep) this.examples.push(`${text} at ${this.t.toFixed(2)} s`);
  }

  look(poses, t = this.t) {
    this.t = t;
    const ids = this.cards ?? poses.map((_, i) => i);
    const P = ids.map((i) => ({ i, list: poses[i].visible === false ? [] : pieces(poses[i], this.bendOn), pos: poses[i].pos, s: poses[i].scale ?? 1 }));
    const sign = new Map();
    let cutsNow = 0;
    for (let a = 0; a < P.length; a++) {
      for (let b = a + 1; b < P.length; b++) {
        const A = P[a], B = P[b];
        if (A.pos.distanceTo(B.pos) > (CARD_H * 1.05) * Math.max(A.s, B.s) + 0.002) continue;
        let cut = false, close = false;
        A.list.forEach((pa, ka) => B.list.forEach((pb, kb) => {
          if (!cut && cuts(pa, pb)) cut = true;
          if (Math.abs(pa.n.dot(pb.n)) < PARALLEL || !overlaps(pa, pb)) return;
          const gap = d3.subVectors(pb.c, pa.c).dot(pa.n);
          const s = Math.sign(gap) * Math.sign(pa.n.dot(pb.n));
          const key = (A.i * 64 + B.i) * 16 + ka * 4 + kb;
          sign.set(key, s);
          const was = this.prev.get(key);
          if (was !== undefined && was !== s && s !== 0 && was !== 0) { this.counts.passes++; this.example(`pass ${A.i}/${B.i}`); }
          if (Math.abs(gap) < 0.9 * CARD_T) { close = true; this.counts.minGap = Math.min(this.counts.minGap, Math.abs(gap)); }
        }));
        if (cut) { cutsNow++; this.counts.cuts++; this.example(`cut ${A.i}/${B.i}`); }
        if (close) { this.counts.close++; this.example(`close ${A.i}/${B.i}`); }
      }
    }
    this.prev = sign;
    this.counts.frames++;
    if (cutsNow) { this.counts.cutFrames++; this.counts.worstCut = Math.max(this.counts.worstCut, cutsNow); }
  }

  report() {
    return { ...this.counts, minGap: Number.isFinite(this.counts.minGap) ? +(this.counts.minGap * 1000).toFixed(3) : null, examples: this.examples };
  }
}

const pileY = (n) => FELT_Y + CARD_T * (n + 0.5) + 0.0002;
const faceUpQ = (yaw) => new Quaternion().setFromEuler(new Euler(0, yaw, 0));
const faceDownQ = (yaw) => faceUpQ(yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI));
const blank = () => ({ pos: new Vector3(), quat: new Quaternion(), bend: 0, axis: 0, peel: 0, scale: 1, visible: true, layer: 52, glow: 0, edge: 0, close: -1, dim: 0 });

/** The 52 squared on the deck spot, face down, instance i at depth i */
export function squaredPoses() {
  return Array.from({ length: 52 }, (_, i) => Object.assign(blank(), { pos: new Vector3(DECK.x, pileY(51 - i), DECK.z), quat: faceDownQ(0) }));
}

/**
 * The table at the end of a hand, as view.js leaves it: your two cards held up near the camera (`mine: 'held'`, High) or face up on the
 * felt by your seat ('low'); two seats' cards face down where they were dealt, two shown face up and 1.25×; the board; three burned
 * cards; six in the muck; the rest of the deck squared on its spot. Returns { poses, order } (order: every instance, the deck's first).
 */
export function endOfHandPoses({ mine = 'held' } = {}) {
  const poses = Array.from({ length: 52 }, blank);
  let i = 0;
  const put = (patch) => Object.assign(poses[i++], patch);
  for (let k = 0; k < 2; k++) {
    if (mine === 'held') {
      // As rigPose: tilted towards the camera, a little fanned, bent across
      put({ pos: new Vector3(-0.04 + k * CARD_W * 1.12, FELT_Y + 0.42, 0.6), quat: new Quaternion().setFromEuler(new Euler(-1.05, (0.5 - k) * 0.12, 0)), bend: 0.04, axis: 1 });
    } else {
      const s = seatSpot(0, 0.17, (k - 0.5) * 0.07);
      put({ pos: new Vector3(s.x, pileY(k), s.z), quat: faceUpQ(s.facing + (k - 0.5) * 0.08) });
    }
  }
  for (const seat of [1, 2, 4, 5]) {
    for (let k = 0; k < 2; k++) {
      if (seat === 2 || seat === 4) {
        const s = seatSpot(seat, 0.23);
        put({ pos: new Vector3(s.x + (k - 0.5) * 0.0925, pileY(k), s.z), quat: faceUpQ((k - 0.5) * 0.1), scale: READ_SCALE });
      } else {
        const s = seatSpot(seat, 0.2, (k - 0.5) * 0.026);
        put({ pos: new Vector3(s.x, pileY(k), s.z), quat: faceDownQ(s.facing + (k - 0.5) * 0.18) });
      }
    }
  }
  for (let k = 0; k < 5; k++) { const b = boardSpot(k); put({ pos: new Vector3(b.x, pileY(0), b.z), quat: faceUpQ(0), scale: READ_SCALE }); }
  for (let b = 0; b < 3; b++) put({ pos: new Vector3(BURN.x + b * 0.004, pileY(b), BURN.z), quat: faceDownQ(0.1 * b) });
  for (let n = 1; n <= 6; n++) put({ pos: new Vector3(MUCK.x + Math.sin(n * 2.3) * 0.012, pileY(n), MUCK.z + Math.cos(n * 1.7) * 0.012), quat: faceDownQ(n * 0.7) });
  const dealt = i, rest = 52 - dealt;
  for (let k = 0; k < rest; k++) put({ pos: new Vector3(DECK.x, pileY(rest - 1 - k), DECK.z), quat: faceDownQ(0) });
  // As view.shuffle passes them: what was dealt, then the deck
  const order = [...Array(dealt).keys()].concat([...Array(rest).keys()].map((k) => dealt + k));
  return { poses, order };
}

/** A stand-in for DeckView over `poses`: what shuffle.js and DeckView.move use */
export class StandInDeck {
  constructor(poses) {
    this.poses = poses;
    this.count = poses.length;
    this.atlas = { ensure() {} };
    this.bendOn = true;
  }

  pose(i) { return this.poses[i]; }

  set(i, patch) {
    const p = this.poses[i];
    if (patch.pos) p.pos.copy(patch.pos);
    if (patch.quat) p.quat.copy(patch.quat);
    for (const k of ['bend', 'axis', 'peel', 'scale', 'visible', 'layer', 'glow', 'edge', 'close', 'dim']) if (patch[k] !== undefined) p[k] = patch[k];
  }
}
