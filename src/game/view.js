// The table as you see it: the carpet and its pillows, cards, chips, the dealer button and the name plates, and the moves between them. The game controllers
// (offline, lessons, multiplayer) tell it what happened; it never decides anything.

import { Vector3, Quaternion, Euler } from 'three';
import { CardAtlas, BACK_LAYER } from '../cards/atlas.js';
import { DeckView, faceDown, faceUp, pileY } from '../cards/deck-view.js';
import { shuffleShow, SHUFFLE_GROUP, SHOWS } from '../cards/shuffle.js';
import { stageFrame, Layers } from '../cards/choreo.js';
import { Trails } from '../cards/trails.js';
import { Sparks } from '../cards/sparks.js';
import { Chips } from '../table/chips.js';
import { createButton } from '../table/button.js';
import { buildCarpet } from '../table/carpet.js';
import { Pillows } from '../table/pillows.js';
import { Blobs } from '../table/blobs.js';
import { addLights } from '../render/lights.js';
import { SPOTS, DECK, BURN, MUCK, POT, boardSpot, seatSpot, CARD_H, CARD_W, CARD_T, SEATS, FELT_Y, READ_SCALE } from '../table/layout.js';
import { wait, finish, resume, tween, ease } from '../render/anim.js';
import { SeatLabels } from '../ui/labels.js';
import { loadSettings } from '../save.js';

const v3 = (x, y, z) => new Vector3(x, y, z);
// A shown hand's cards, centre to centre: 1.25× wide and fanned ±0.05, they stay 7 mm apart
export const SHOWN_DX = 0.0925;
// Where a lesson fans the outs: between the board and you, 2 cm up, clear of the deck, the burned cards and the muck under its ends
const FAN = { x: 0, z: 0.16 };
const FAN_Y = FELT_Y + 0.02;

export class TableView {
  constructor(stage, quality, { labelsRoot }) {
    this.stage = stage;
    this.quality = quality;
    const settings = loadSettings();
    const maxAniso = stage.renderer.capabilities.getMaxAnisotropy?.() ?? 4;
    this.atlas = new CardAtlas({
      size: quality.cardSize, closeMax: quality.closeMax, renderer: stage.renderer, fourColor: settings.fourColor, anisotropy: Math.min(8, maxAniso),
      request: () => stage.request(1),
      onClose: (texture) => { this.deck.uniforms.uClose.value = texture; this.deck.uniforms.uHasClose.value = 1; },
      inUse: () => this.deck.poses.map((p) => p.close).filter((c) => c >= 0)
    });
    this.atlas.ensure([BACK_LAYER]);
    this.deck = new DeckView(stage, this.atlas, quality);
    // Told when what the table shows has changed (a deal, a reveal, a scene laid): Pip moves out of the way at once
    this.cardsChanged = new Set();
    this.chips = new Chips(stage, quality);
    this.button = createButton(quality);
    this.carpet = buildCarpet(quality);
    this.pillows = new Pillows(stage, quality);
    this.lights = addLights(stage, quality);
    stage.scene.add(this.carpet.mesh, this.pillows.group, this.deck.mesh, this.chips.group, this.button.mesh);
    // Low has no shadow map: soft blobs under everything instead
    if (quality.shadows === 0) {
      this.blobs = new Blobs(stage, { deck: this.deck, chips: this.chips, button: this.button, pillows: this.pillows });
      stage.scene.add(this.blobs.mesh);
    }
    // The shows' effects: gold trails (Medium and High) and sparks at the snaps (High)
    if (quality.trails > 0) {
      this.trails = new Trails(stage, this.deck, quality.trails);
      stage.scene.add(this.trails.mesh);
    }
    if (quality.sparks) {
      this.sparks = new Sparks(stage);
      stage.scene.add(this.sparks.mesh);
    }
    this.labels = new SeatLabels(labelsRoot, stage);
    this.me = 0;
    // Your cards held up near the camera at every level: flat on the felt they were too small to read on a phone
    this.useRig = true;
    this.hole = {};
    this.board = [];
    this.burned = [];
    this.mucked = [];
    this.order = [];
    this.myCards = [];
    this.handCount = 0;
    this.reset();
    stage.onCamera.add(() => this.placeRig());
    // The close-ups follow the screen's size, once a resize (or a change of view) has settled
    this.atlas.sizeClose(this.largestCard());
    let sizing = 0;
    const resize = () => { clearTimeout(sizing); sizing = setTimeout(() => this.atlas.sizeClose(this.largestCard()), 250); };
    stage.onResize.add(resize);
    stage.onCamera.add(resize);
    for (let s = 0; s < SEATS; s++) {
      this.chips.setPile(`stack:${s}`, { ...xz(SPOTS.stack(s)), amount: 0 });
      this.chips.setPile(`bet:${s}`, { ...xz(SPOTS.bet(s)), amount: 0 });
    }
    this.chips.setPile('pot', { x: POT.x, z: POT.z, amount: 0 });
  }

  /** All 52 squared up on the deck spot, face down */
  reset() {
    this.order = [];
    this.fanned = null;
    this.labels?.setBoard([]);
    for (let i = 0; i < 52; i++) {
      this.deck.set(i, { pos: v3(DECK.x, pileY(51 - i), DECK.z), quat: faceDown(0), layer: BACK_LAYER, bend: 0, peel: 0, scale: 1, glow: 0, edge: 0, close: -1, dim: 0, visible: true });
      this.order.push(i);
    }
    this.hole = {};
    this.board = [];
    this.burned = [];
    this.mucked = [];
    this.myCards = [];
    this.changed();
  }

  /** What the table shows has changed */
  changed() {
    this.cardsChanged?.forEach((fn) => fn());
  }

  /** Back to an empty table: the deck squared up, no chips, no plates (between sessions) */
  tidy() {
    this.reset();
    // A new session opens a new pack
    this.handCount = 0;
    this.chips.clear('');
    for (let s = 0; s < SEATS; s++) {
      this.chips.setPile(`stack:${s}`, { ...xz(SPOTS.stack(s)), amount: 0 });
      this.chips.setPile(`bet:${s}`, { ...xz(SPOTS.bet(s)), amount: 0 });
      this.labels.setSeat(s, null);
      this.labels.setBet(s, 0);
    }
    this.chips.setPile('pot', { x: POT.x, z: POT.z, amount: 0 });
    this.labels.setPot(0);
    this.labels.setClock(-1, 0);
    this.stage.shadowsDirty = true;
    this.stage.request(2);
  }

  /** Cards in play this hand, for gathering */
  inPlay() {
    const all = new Set(this.order);
    for (const s of Object.values(this.hole)) for (const i of s) all.add(i);
    for (const i of [...this.board, ...this.burned, ...this.mucked]) all.add(i);
    for (let i = 0; i < 52; i++) all.add(i);
    return [...all];
  }

  /**
   * Which show: the session's first hand opens a new pack (then the air riffle); after that the air riffle, with every third hand the
   * wash, the strip and spring or the helix in turn. `?shuffle=wash` (or another name) forces one.
   */
  pickShow(force = null) {
    this.handCount++;
    if (SHOWS.includes(force)) return force;
    const forced = new URLSearchParams(location.search).get('shuffle');
    if (SHOWS.includes(forced)) return forced;
    if (this.handCount === 1) return 'pack';
    if (this.handCount % 3 === 0) return ['wash', 'strip', 'helix'][(this.handCount / 3 - 1) % 3];
    return 'riffle';
  }

  /** The shuffle show before a hand (shuffle.js); `show` forces one (the reel) */
  async shuffle(rng, { show: force = null } = {}) {
    const settings = loadSettings();
    let mode = settings.shuffle;
    if (this.quality.shuffle === 'quick' && mode === 'full') mode = 'quick';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches && mode === 'full') mode = 'quick';
    const show = this.pickShow(force);
    this.clearGlow();
    this.labels.setBoard([]);
    this.shuffling = true;
    if (mode === 'quick') this.sound?.('riffle', 0.4);
    const home = this.stage.homePose?.();
    const fx = {
      trails: (on) => this.trails?.set(on),
      snap: (at, strength = 1) => {
        if (this.quality.ripple) this.carpet.ripple(at.x, at.z, strength);
        this.sparks?.burst(at, Math.round(40 * strength));
        this.sound?.('snap');
      },
      sound: (name, at = 0) => this.sound?.(name, at),
      glint: (x, strength) => this.deck.uniforms.uGlint.value.set(x, strength)
    };
    try {
      // Gather from the far end first: the deck's current order, then the rest
      const cards = [...this.board, ...this.burned, ...this.mucked, ...Object.values(this.hole).flat(), ...this.order];
      const seen = new Set();
      const unique = cards.filter((i) => (seen.has(i) ? false : (seen.add(i), true)));
      for (let i = 0; i < 52; i++) if (!seen.has(i)) unique.push(i);
      this.order = await shuffleShow(this.deck, unique, { mode, show, rng, quality: this.quality, stage: home ? stageFrame(home) : null, fx });
    } finally {
      this.shuffling = false;
      resume(SHUFFLE_GROUP);
    }
    this.hole = {};
    this.board = [];
    this.burned = [];
    this.mucked = [];
    this.myCards = [];
  }

  skipShuffle() {
    if (this.shuffling) finish(SHUFFLE_GROUP);
  }

  holePose(seat, k) {
    const s = seatSpot(seat, 0.2, (k - 0.5) * 0.026);
    const yaw = s.facing + (k - 0.5) * 0.18;
    return { pos: v3(s.x, pileY(k), s.z), quat: faceDown(yaw) };
  }

  /** Your cards on Low: face up on the felt in front of you */
  lowPose(k) {
    const s = seatSpot(this.me, 0.17, (k - 0.5) * 0.07);
    return { pos: v3(s.x, pileY(k), s.z), quat: faceUp(s.facing + (k - 0.5) * 0.08) };
  }

  /** How far your cards are tucked down the screen's edge: past 1.5× zoom they make way, unless a tap lifted them */
  tuckAmount() {
    if (this.lifted) return 0;
    const z = this.stage.viewControl?.z ?? 1;
    const t = Math.min(1, Math.max(0, (z - 1.3) / 0.4));
    return t * t * (3 - 2 * t);
  }

  /** How far in front of the camera your held cards are: a card about 27% of the screen's height (17% upright), both inside 30% of its width (48%) */
  rigDistance() {
    const t = Math.tan((this.stage.camera.fov * Math.PI) / 360);
    const aspect = this.stage.aspect;
    const portrait = aspect < 0.9;
    const d = CARD_H / ((portrait ? 0.17 : 0.27) * 2 * t);
    return Math.max(d, (2 * CARD_W + 0.012) / ((portrait ? 0.48 : 0.3) * 2 * t * aspect));
  }

  /**
   * The widest a face-up card gets on this screen, in device px: one of yours held up, or a board card at full zoom. A shown hand nearer
   * the camera than the zoom's focus can be a little larger, hence the margin.
   */
  largestCard() {
    const stage = this.stage;
    const px = stage.renderer.getPixelRatio();
    const t = Math.tan((stage.camera.fov * Math.PI) / 360);
    const held = (CARD_W * stage.height * px) / (2 * this.rigDistance() * t);
    const vc = stage.viewControl;
    const c = boardSpot(2);
    const cam = vc.probe(stage.home, vc.maxZoom(), v3(c.x, FELT_Y, c.z));
    const half = (CARD_W * READ_SCALE) / 2;
    const a = v3(c.x - half, FELT_Y, c.z).project(cam).x, b = v3(c.x + half, FELT_Y, c.z).project(cam).x;
    const zoomed = (Math.abs(a - b) / 2) * stage.width * px;
    return Math.max(held, zoomed * 1.15);
  }

  /** Your cards held up near the camera, tilted towards you and a little fanned (apart enough that the fan never makes them meet), large at any screen shape */
  rigPose(k) {
    const cam = this.stage.camera;
    const t = Math.tan((cam.fov * Math.PI) / 360);
    const aspect = this.stage.aspect;
    const portrait = aspect < 0.9;
    const d = this.rigDistance();
    const tuck = this.tuckAmount();
    // Upright, the action bar spans the bottom: tucked cards stop where they still peek above it
    const ndcY = (portrait ? -0.5 : -0.62) + tuck * (portrait ? -0.15 : -0.4);
    const ndcX = portrait ? 0 : -0.04;
    const local = v3(ndcX * d * t * aspect + (k - 0.5) * CARD_W * 1.12, ndcY * d * t, -d);
    const pos = local.applyMatrix4(cam.matrixWorld);
    const fan = (0.5 - k) * 0.12;
    const q = cam.quaternion.clone().multiply(new Quaternion().setFromEuler(new Euler(Math.PI / 2 - 0.32, 0, 0)))
      .multiply(new Quaternion().setFromEuler(new Euler(0, fan, 0)));
    return { pos, quat: q, bend: this.quality.bend ? 0.04 : 0, axis: 1 };
  }

  myPose(k) {
    return this.useRig ? this.rigPose(k) : this.lowPose(k);
  }

  placeRig() {
    if (!this.myCards.length || this.myCardsMoving) return;
    this.myCards.forEach((i, k) => this.deck.set(i, this.myPose(k)));
  }

  /**
   * A card pitched from the deck to a pose: off the top of the deck, then low over the carpet (a 1-1.5 cm hop) with a turn of spin,
   * slowing hard, skidding a few millimetres past its place and settling back.
   */
  pitch(i, to, { delay = 0, duration = 0.36 } = {}) {
    const from = this.deck.pose(i).pos;
    const dir = v3(to.pos.x - from.x, 0, to.pos.z - from.z);
    const skid = dir.lengthSq() > 1e-8 ? dir.normalize().multiplyScalar(0.004) : dir;
    const past = { ...to, pos: to.pos.clone().add(skid) };
    const spin = (1 + this.showRand() * 0.5) * (this.showRand() < 0.5 ? -1 : 1);
    return this.deck.move(i, past, { duration, delay, lift: 0.01 + this.showRand() * 0.005, easing: ease.out, spin, leave: true, group: 'deal' })
      .then(() => this.deck.move(i, to, { duration: 0.1, lift: 0, group: 'deal' }));
  }

  /** Only the look of things (spins, skids) uses this: the deal's order never does */
  showRand() {
    this.randState = (Math.imul(this.randState ?? 0x9e3779b9, 1664525) + 1013904223) >>> 0;
    return this.randState / 4294967296;
  }

  /**
   * Deals two cards to each seat in `order`, one at a time, about 0.09 s apart. Your two land in front of you and peek at a corner
   * (Medium and High); once both are down they lift and turn up into your hand, the top one first, so neither passes through the
   * other. `mine`: your two card values (null when watching).
   */
  async deal(order, mine) {
    const flights = [], landed = [];
    let n = 0;
    this.myCardsMoving = true;
    this.trails?.set(true, { width: 0.006 });
    for (let round = 0; round < 2; round++) {
      for (const seat of order) {
        const i = this.order.shift();
        (this.hole[seat] ??= []).push(i);
        const delay = n++ * 0.09;
        if (seat === this.me && mine) {
          this.myCards.push(i);
          const card = mine[round];
          this.deck.set(i, { layer: card, close: this.atlas.closeUp(card) });
          const land = this.holePose(seat, round);
          // The peek lifts the near end off the carpet: face down, that's a negative bend (a positive one bent it into the carpet)
          landed.push(this.pitch(i, land, { delay })
            .then(() => (this.quality.bend ? this.deck.move(i, { ...land, axis: 0, peel: 0.55 }, { duration: 0.22, lift: 0, bendPeak: -0.3, group: 'deal' }) : null)));
        } else {
          flights.push(this.pitch(i, this.holePose(seat, round), { delay }));
        }
        this.sound?.('flick', delay);
      }
    }
    const up = Promise.all(landed).then(() => this.takeUp(this.myCards));
    await Promise.all([...flights, up]);
    this.trails?.set(false);
    this.myCardsMoving = false;
    this.placeRig();
    this.changed();
  }

  /**
   * Burns one (flicked, spinning, to the burn pile) and turns `cards` onto the board. The flop goes the way a casino dealer does it: the
   * three slide face down to the first slot, one on another, turn over as one block about its right edge, and spread to their slots. The
   * turn and river slide face down and flip with a bend and a light across the face; with `squeeze` (an all-in runout) the card first
   * peels up from its near end and holds a moment (not on Low).
   */
  async dealBoard(cards, { squeeze = false } = {}) {
    const burn = this.order.shift();
    this.burned.push(burn);
    const b = this.burned.length - 1;
    const bend = this.quality.bend;
    this.sound?.('flick');
    const burnFlight = this.pitch(burn, { pos: v3(BURN.x + b * 0.004, pileY(b), BURN.z), quat: faceDown(0.1 * b) }, { duration: 0.3 });
    const start = this.board.length;
    const list = cards.map((card, k) => {
      const i = this.order.shift();
      this.board.push(i);
      const slot = start + k;
      this.deck.set(i, { layer: card, close: this.atlas.closeUp(card) });
      return { i, slot, s: boardSpot(slot) };
    });
    if (list.length > 1) {
      // The packet: face down on the first slot, the first card at the bottom, each one off the deck once the one before (the burn
      // first) has gone, and arriving once it's down (sooner, it would come in under one still dropping from its hop)
      const first = list[0].s;
      await Promise.all(list.map(({ i }, k) => this.deck.move(i, { pos: v3(first.x, pileY(k), first.z), quat: faceDown(0), scale: READ_SCALE }, { duration: 0.22, delay: 0.24 + k * 0.2, lift: 0.012, easing: ease.out, leave: true, group: 'deal' })));
      // Over as one block about its right edge (half way up it, so it lies as high as before): it lands a card's width to the right,
      // the first card on top
      const ids = list.map(({ i }) => i);
      const edge = v3(first.x + (CARD_W * READ_SCALE) / 2, pileY((ids.length - 1) / 2), first.z);
      this.sound?.('flip');
      await this.turnBlock(ids, { pivot: edge, axis: v3(0, 0, -1), duration: 0.3, lift: 0.006 });
      // Spread: the top card to the first slot, the others to theirs, each staying on its side of the others until it's clear
      await this.spreadFlat(list.map(({ i, s }) => ({ i, to: { pos: v3(s.x, pileY(0), s.z), quat: faceUp(0), scale: READ_SCALE } })), { duration: 0.28 });
    } else {
      const [{ i, s }] = list;
      const spot = { pos: v3(s.x, pileY(0), s.z), quat: faceDown(0), scale: READ_SCALE };
      await this.deck.move(i, spot, { duration: 0.3, delay: 0.24, lift: 0.012, easing: ease.out, leave: true, group: 'deal' });
      // The squeeze lifts the near end off the carpet (face down, a negative bend), and the flip unbends it from the same peel
      if (squeeze && bend) {
        await this.deck.move(i, { ...spot, axis: 0, peel: 0.6, bend: -0.32 }, { duration: 0.35, lift: 0, group: 'deal' });
        await wait(0.4, { group: 'deal' });
      }
      this.sound?.('flip');
      await this.deck.move(i, { pos: spot.pos, quat: faceUp(0) }, { duration: 0.26, lift: 0.025, bendPeak: bend ? 0.12 : 0, group: 'deal' });
      this.deck.set(i, { peel: 0 });
      // A light across the face
      await tween(0.3, (k) => this.deck.set(i, { glow: Math.sin(Math.PI * k) * 0.55 }), { group: 'deal' });
    }
    await burnFlight;
    this.labels.setBoard(this.boardCards());
    this.changed();
  }

  /** The board's card values, in order */
  boardCards() {
    return this.board.map((i) => this.deck.pose(i).layer);
  }

  /**
   * Turns cards over as one rigid block: half a turn about the line through `pivot` along `axis` (the right-hand rule picks the way),
   * raised `lift` at the middle and never lower than it started, unbent. A block can't pass through itself, so its cards stay apart.
   */
  turnBlock(ids, { pivot, axis, angle = Math.PI, duration = 0.3, lift = 0, group = 'deal' }) {
    const start = ids.map((i) => { const p = this.deck.pose(i); return { i, pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale }; });
    const lowest = (list) => Math.min(...list.map((c) => c.pos.y - this.deck.drop(c.quat, c.scale, 0, 0, 0)));
    const low0 = lowest(start);
    const turn = new Quaternion();
    const now = start.map((c) => ({ ...c, pos: new Vector3(), quat: new Quaternion() }));
    for (const c of start) this.deck.set(c.i, { bend: 0, peel: 0 });
    return tween(duration, (k, t) => {
      turn.setFromAxisAngle(axis, angle * k);
      now.forEach((c, n) => {
        c.pos.copy(start[n].pos).sub(pivot).applyQuaternion(turn).add(pivot);
        c.quat.copy(start[n].quat).premultiply(turn);
      });
      const raise = Math.max(0, low0 - lowest(now)) + Math.sin(Math.PI * t) * lift;
      for (const c of now) this.deck.set(c.i, { pos: c.pos.clone().setY(c.pos.y + raise), quat: c.quat });
    }, { group });
  }

  /**
   * Slides lying cards to where they lie next (`items`: { i, to: { pos, quat, scale } }, every pose flat), each staying above the ones
   * it started above for as long as they overlap (choreo.js's Layers), so none slides through another; they settle to their heights as
   * they come clear.
   */
  spreadFlat(items, { duration = 0.28, group = 'deal' } = {}) {
    const from = items.map(({ i, to }) => { const p = this.deck.pose(i); return { i, to, pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale }; });
    const layers = new Layers([...from].sort((a, b) => a.pos.y - b.pos.y).map((c) => c.i));
    const rank = new Map(layers.order.map((i, k) => [i, k]));
    const cards = new Map();
    const q = new Quaternion();
    return tween(duration, (k) => {
      for (const c of from) {
        const toScale = c.to.scale ?? c.scale;
        q.slerpQuaternions(c.quat, c.to.quat, k);
        cards.set(c.i, { x: c.pos.x + (c.to.pos.x - c.pos.x) * k, z: c.pos.z + (c.to.pos.z - c.pos.z) * k, yaw: this.yawOf(q), scale: c.scale + (toScale - c.scale) * k, y: c.pos.y + (c.to.pos.y - c.pos.y) * k, rank: rank.get(c.i), quat: q.clone() });
      }
      layers.resolve(cards);
      for (const [i, c] of cards) this.deck.set(i, { pos: v3(c.x, c.y, c.z), quat: c.quat, scale: c.scale });
    }, { easing: ease.out, group });
  }

  /**
   * Turns a seat's cards face up: they slide apart, face down, to where they'll be shown (turned to read from your seat, drawn larger),
   * and only then turn over, bending as they turn, each on its own patch of carpet
   */
  async reveal(seat, cards) {
    const instances = this.hole[seat];
    if (!instances) return;
    if (seat === this.me && this.myCards.length) return;
    const shown = instances.map((i, k) => this.shownPose(seat, k));
    await this.spreadFlat(instances.map((i, k) => ({ i, to: { ...shown[k], quat: faceDown(this.yawOf(shown[k].quat)) } })), { duration: 0.18 });
    await Promise.all(instances.map((i, k) => {
      this.deck.set(i, { layer: cards[k], close: this.atlas.closeUp(cards[k]) });
      return this.deck.move(i, shown[k], { duration: 0.3, delay: k * 0.06, lift: 0.03, bendPeak: this.quality.bend ? 0.12 : 0, group: 'deal' });
    }));
    this.sound?.('flip');
    this.changed();
  }

  /** The way a lying card points (its yaw) */
  yawOf(quat) {
    const z = v3(0, 0, 1).applyQuaternion(quat);
    return Math.atan2(z.x, z.z);
  }

  /**
   * A shown hand's card k, face up and 1.25×, turned to read from your seat: side by side across your screen (not along the seat's
   * edge, which runs at a slant at the side seats and would lay one card over the other), a little fanned
   */
  shownPose(seat, k) {
    const s = seatSpot(seat, 0.23);
    return { pos: v3(s.x + (k - 0.5) * SHOWN_DX, pileY(k), s.z), quat: faceUp((k - 0.5) * 0.1), scale: READ_SCALE };
  }

  /** Your cards arrived after the deal (a room: they come sealed from the dealer): turn them up into your hand */
  async receiveMine(cards) {
    const instances = this.hole[this.me];
    if (!instances?.length || this.myCards.length) return;
    this.myCardsMoving = true;
    this.myCards = instances.slice();
    instances.forEach((i, k) => this.deck.set(i, { layer: cards[k], close: this.atlas.closeUp(cards[k]) }));
    await this.takeUp(instances, { duration: 0.42, lift: 0.08 });
    this.myCardsMoving = false;
    this.placeRig();
    this.changed();
  }

  /**
   * Your two cards from where they were dealt (one partly over the other) into your hand: held up, the top one goes first; on the felt
   * (Low), they slide apart face down and then turn up, each on its own patch of carpet
   */
  async takeUp(instances, { duration = 0.38, lift = 0.05 } = {}) {
    if (!this.useRig) {
      const low = instances.map((i, k) => this.lowPose(k));
      await this.spreadFlat(instances.map((i, k) => ({ i, to: { ...low[k], quat: faceDown(this.yawOf(low[k].quat)) } })), { duration: 0.18 });
    }
    const n = instances.length;
    await Promise.all(instances.map((i, k) => this.deck.move(i, { ...this.myPose(k), peel: 0 }, { duration, delay: (n - 1 - k) * 0.12, lift, group: 'deal' })));
  }

  /**
   * The hand as it stands, laid out at once with no moves (joining a room mid-hand, after a reload, catching up). A hand that has ended
   * stays as it ended: the board, shown hands and the winner's cards, until the next shuffle gathers them; a cancelled one is gathered.
   */
  layHand(state, mine, order) {
    this.reset();
    const h = state.hand;
    if (!h || h.voided) { this.stage.request(2); return; }
    for (let round = 0; round < 2; round++) {
      for (const seat of order) {
        const i = this.order.shift();
        (this.hole[seat] ??= []).push(i);
      }
    }
    for (const seat of order) {
      const inst = this.hole[seat];
      if (h.folded[seat] || h.mucked?.[seat]) {
        inst.forEach((i) => { this.mucked.push(i); const n = this.mucked.length; this.deck.set(i, { pos: v3(MUCK.x + Math.sin(n * 2.3) * 0.012, pileY(n), MUCK.z + Math.cos(n * 1.7) * 0.012), quat: faceDown(n * 0.7) }); });
        delete this.hole[seat];
      } else if (seat === this.me && mine) {
        this.myCards = inst.slice();
        inst.forEach((i, k) => this.deck.set(i, { layer: mine[k], close: this.atlas.closeUp(mine[k]), ...this.myPose(k) }));
      } else if (h.shown[seat]) {
        inst.forEach((i, k) => this.deck.set(i, { layer: h.shown[seat][k], close: this.atlas.closeUp(h.shown[seat][k]), ...this.shownPose(seat, k) }));
      } else {
        inst.forEach((i, k) => this.deck.set(i, this.holePose(seat, k)));
      }
    }
    const streets = h.board.length ? (h.board.length - 2) : 0;
    for (let k = 0; k < streets; k++) {
      const i = this.order.shift();
      this.burned.push(i);
      this.deck.set(i, { pos: v3(BURN.x + k * 0.004, pileY(k), BURN.z), quat: faceDown(0.1 * k) });
    }
    h.board.forEach((card, k) => {
      const i = this.order.shift();
      this.board.push(i);
      const s = boardSpot(k);
      this.deck.set(i, { layer: card, close: this.atlas.closeUp(card), pos: v3(s.x, pileY(0), s.z), quat: faceUp(0), scale: READ_SCALE });
    });
    this.labels.setBoard(h.board);
    this.stage.shadowsDirty = true;
    this.stage.request(2);
    this.changed();
  }

  /**
   * What the table shows, for the play scripts: the board's cards, how many cards lie at each seat, your own cards (face up in your
   * hand), the cards shown at each seat, and the chips in each pile. Only what's on screen: a face-down card's value is never read.
   */
  drawn() {
    const shown = {};
    for (const [seat, inst] of Object.entries(this.hole)) {
      if (Number(seat) === this.me) continue;
      const faces = inst.map((i) => this.faceUp(i) ? this.deck.pose(i).layer : null);
      if (faces.some((c) => c !== null)) shown[seat] = faces;
    }
    return {
      board: this.boardCards(),
      seats: Array.from({ length: SEATS }, (_, s) => this.hole[s]?.length ?? 0),
      mine: this.myCards.map((i) => this.deck.pose(i).layer),
      shown,
      stacks: Array.from({ length: SEATS }, (_, s) => this.chips.amount(`stack:${s}`)),
      bets: Array.from({ length: SEATS }, (_, s) => this.chips.amount(`bet:${s}`)),
      pot: this.chips.amount('pot'),
      flying: [...this.chips.piles.keys()].filter((k) => k.startsWith('fly:')).length
    };
  }

  /**
   * Where the cards you need to see are on screen, in CSS px: your cards, the board (the flat HTML board too, where it's drawn), shown
   * hands, fanned outs, and other seats' face-down cards. [{ kind, rect: { x, y, w, h } }], for keeping Pip's bubble clear of them.
   */
  cardRects() {
    const out = [];
    const cam = this.stage.camera, W = this.stage.width, H = this.stage.height;
    const corner = new Vector3();
    const rectOf = (i) => {
      const p = this.deck.pose(i);
      if (!p.visible) return null;
      const hw = (CARD_W * (p.scale ?? 1)) / 2, hh = (CARD_H * (p.scale ?? 1)) / 2;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [cx, cz] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
        corner.set(cx, 0, cz).applyQuaternion(p.quat).add(p.pos).project(cam);
        if (corner.z > 1) return null;
        const x = (corner.x * 0.5 + 0.5) * W, y = (-corner.y * 0.5 + 0.5) * H;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      if (x1 < 0 || y1 < 0 || x0 > W || y0 > H) return null;
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    };
    const add = (kind, i, seat) => { const rect = rectOf(i); if (rect) out.push(seat === undefined ? { kind, rect } : { kind, rect, seat }); };
    for (const i of this.myCards) add('mine', i);
    for (const i of this.board) add('board', i);
    for (const [seat, inst] of Object.entries(this.hole)) {
      if (Number(seat) === this.me && this.myCards.length) continue;
      for (const i of inst) add(this.faceUp(i) && this.deck.pose(i).layer !== BACK_LAYER ? 'shown' : 'hidden', i, Number(seat));
    }
    for (const i of this.fanned ?? []) add('fan', i);
    const flat = this.labels.board;
    if (!flat.hidden) {
      const r = flat.getBoundingClientRect();
      if (r.width) out.push({ kind: 'board', rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
    }
    return out;
  }

  /** Whether a card's face is towards the sky */
  faceUp(i) {
    return new Vector3(0, 1, 0).applyQuaternion(this.deck.pose(i).quat).y > 0;
  }

  /**
   * A still scene laid out at once (a lesson's picture or face-off, shown again when Pip pages back to it): `seats` { seat: [cards] }
   * face up where shown hands lie, and `board` on the board's slots after one burned
   */
  layStill({ board = [], seats = {} }) {
    this.reset();
    for (const [seat, cards] of Object.entries(seats)) {
      this.hole[seat] = cards.map((c, k) => {
        const i = this.order.shift();
        this.deck.set(i, { layer: c, close: this.atlas.closeUp(c), ...this.shownPose(Number(seat), k) });
        return i;
      });
    }
    if (board.length) {
      const b = this.order.shift();
      this.burned.push(b);
      this.deck.set(b, { pos: v3(BURN.x, pileY(0), BURN.z), quat: faceDown(0) });
    }
    board.forEach((c, k) => {
      const i = this.order.shift();
      this.board.push(i);
      const sp = boardSpot(k);
      this.deck.set(i, { layer: c, close: this.atlas.closeUp(c), pos: v3(sp.x, pileY(0), sp.z), quat: faceUp(0), scale: READ_SCALE });
    });
    this.labels.setBoard(board);
    this.stage.shadowsDirty = true;
    this.stage.request(2);
    this.changed();
  }

  /** Folded or mucked cards slide face down to the muck */
  async fold(seat) {
    const instances = this.hole[seat];
    if (!instances?.length) return;
    if (seat === this.me) this.myCards = [];
    delete this.hole[seat];
    // The top card first, so the one under it never rises through it
    await Promise.all([...instances].reverse().map((i, k) => {
      this.mucked.push(i);
      const n = this.mucked.length;
      this.deck.set(i, { close: -1, glow: 0, dim: 0 });
      return this.deck.move(i, { pos: v3(MUCK.x + Math.sin(n * 2.3) * 0.012, pileY(n), MUCK.z + Math.cos(n * 1.7) * 0.012), quat: faceDown(n * 0.7), scale: 1 }, {
        duration: 0.3, delay: k * 0.08, lift: 0.03, group: 'deal'
      });
    }));
    this.changed();
  }

  /** Lights up the cards that made a hand, and lifts them 6 mm: card values from the board and a seat's hole */
  highlight(cards, seat) {
    const want = new Set(cards);
    this.raised ??= new Set();
    const glow = (i) => {
      this.deck.set(i, { glow: 1 });
      if (this.raised.has(i)) return;
      this.raised.add(i);
      const p = this.deck.pose(i);
      this.deck.move(i, { pos: p.pos.clone().setY(p.pos.y + 0.006) }, { duration: 0.25, lift: 0 });
    };
    this.board.forEach((i) => { if (want.has(this.deck.pose(i).layer)) glow(i); });
    (this.hole[seat] ?? []).forEach((i) => { if (want.has(this.deck.pose(i).layer)) glow(i); });
    this.labels.setBoard(this.boardCards(), want);
  }

  /** Glows these card values wherever they lie face up: the board and shown hands (the cards that decided a showdown) */
  glowCards(values) {
    const want = new Set(values);
    for (const i of [...this.board, ...Object.values(this.hole).flat()]) if (want.has(this.deck.pose(i).layer)) this.deck.set(i, { glow: 1, dim: 0 });
    this.labels.setBoard(this.boardCards(), want);
  }

  /** Dims the cards of hands that lost, so the winners stand out */
  dimSeats(seats) {
    for (const s of seats) for (const i of this.hole[s] ?? []) this.deck.set(i, { dim: 1 });
  }

  /** Glows given board slots and your own cards (lessons) */
  glowSlots({ board = [], mine = [] }) {
    board.forEach((k) => this.board[k] !== undefined && this.deck.set(this.board[k], { glow: 1 }));
    mine.forEach((k) => this.myCards[k] !== undefined && this.deck.set(this.myCards[k], { glow: 1 }));
  }

  clearGlow() {
    this.raised?.clear();
    for (let i = 0; i < 52; i++) if (this.deck.pose(i).glow || this.deck.pose(i).dim) this.deck.set(i, { glow: 0, dim: 0 });
    this.labels.setBoard(this.boardCards());
  }

  /**
   * The outs held face up in a glowing fan just above the carpet between the board and you (lessons and drills): the top cards of the
   * deck, lifted off as one packet, turned over as one and spread
   */
  async fanOuts(cards) {
    await this.unfan();
    const n = cards.length;
    if (!n) return;
    const span = Math.min(0.62, 0.045 * n);
    // The top n of the deck, top first: off it as one packet, over to the middle of the fan
    const ids = this.order.slice(0, n);
    this.fanned = ids;
    this.fanHome = ids.map((i) => ({ pos: this.deck.pose(i).pos.clone(), quat: this.deck.pose(i).quat.clone() }));
    ids.forEach((i, k) => this.deck.set(i, { layer: cards[k], glow: 1 }));
    const top = this.fanHome[0].pos;
    this.fanShift = v3(FAN.x - top.x, FAN_Y + (n - 0.5) * CARD_T - top.y, FAN.z - top.z);
    await this.moveBlock(ids, this.fanShift, { duration: 0.3, lift: 0.01 });
    // Over as one block, the top card now at the bottom, and spread: each card stays on its side of the others until it's clear
    this.sound?.('flip');
    await this.turnBlock(ids, { pivot: v3(FAN.x, FAN_Y + (n * CARD_T) / 2, FAN.z), axis: v3(0, 0, 1), duration: 0.26 });
    await this.spreadFlat(ids.map((i, k) => {
      const f = n === 1 ? 0 : k / (n - 1) - 0.5;
      return { i, to: { pos: v3(FAN.x + f * span, FAN_Y + (k + 0.5) * CARD_T, FAN.z + Math.abs(f) * 0.03), quat: faceUp(-f * 0.5) } };
    }), { duration: 0.3 });
    this.changed();
  }

  /** The fan back the way it came: gathered, turned over as one, and down onto the deck where it was */
  async unfan() {
    const ids = this.fanned ?? [];
    this.fanned = null;
    if (!ids.length) return;
    const n = ids.length;
    await this.spreadFlat(ids.map((i, k) => ({ i, to: { pos: v3(FAN.x, FAN_Y + (k + 0.5) * CARD_T, FAN.z), quat: faceUp(0) } })), { duration: 0.22 });
    await this.turnBlock(ids, { pivot: v3(FAN.x, FAN_Y + (n * CARD_T) / 2, FAN.z), axis: v3(0, 0, -1), duration: 0.22 });
    await this.moveBlock(ids, this.fanShift.clone().negate(), { duration: 0.25, lift: 0.01 });
    ids.forEach((i, k) => this.deck.set(i, { ...this.fanHome[k], layer: BACK_LAYER, glow: 0 }));
    this.changed();
  }

  /** Moves cards as one rigid packet by `shift`, raised `lift` at the middle */
  moveBlock(ids, shift, { duration = 0.3, lift = 0, group = 'deal' } = {}) {
    const start = ids.map((i) => this.deck.pose(i).pos.clone());
    const pos = new Vector3();
    return tween(duration, (k, t) => {
      ids.forEach((i, n) => this.deck.set(i, { pos: pos.copy(start[n]).addScaledVector(shift, k).setY(pos.y + Math.sin(Math.PI * t) * lift) }));
    }, { group });
  }

  /**
   * At a showdown the camera frames the board and the hands in it, at your seat's angle (every level), and your own hand, if it's in,
   * stays held up rather than tucking away; off: back home
   */
  async showdownCamera(on, seats = []) {
    const vc = this.stage.viewControl;
    if (!on) { this.lifted = false; vc.home(); return; }
    const holding = this.myCards.length > 0 && seats.includes(this.me);
    if (holding) this.liftMine();
    // Held up, your hand covers the bottom third of the screen (its top edge sits about 0.35 below the middle): the rest stays above it
    vc.frame([...this.boardPoints(), ...seats.filter((s) => s !== this.me || !this.myCards.length).flatMap((s) => this.seatPoints(s))], { margin: 0.12, floor: holding ? -0.3 : -1 });
  }

  /** The corners of the board's five slots, on the carpet */
  boardPoints() {
    const pts = [];
    const hw = (CARD_W * READ_SCALE) / 2, hh = (CARD_H * READ_SCALE) / 2;
    for (const k of [0, 4]) { const s = boardSpot(k); pts.push(v3(s.x - hw, FELT_Y, s.z - hh), v3(s.x + hw, FELT_Y, s.z + hh)); }
    return pts;
  }

  /** Where a seat's shown hand lies, with room round it */
  seatPoints(seat) {
    return [-0.09, 0.09].flatMap((side) => [seatSpot(seat, 0.17, side), seatSpot(seat, 0.29, side)]).map((s) => v3(s.x, FELT_Y, s.z));
  }

  /** What a tap at (x, y) CSS px looks at: points to frame, 'mine' for your tucked cards, or null */
  regionAt(x, y) {
    const vc = this.stage.viewControl;
    if (this.myCards.length && this.tuckAmount() > 0.5) {
      for (const i of this.myCards) {
        const p = this.deck.pose(i).pos.clone().project(this.stage.camera);
        const px = (p.x * 0.5 + 0.5) * this.stage.width, py = (-p.y * 0.5 + 0.5) * this.stage.height;
        if (Math.abs(px - x) < this.stage.width * 0.12 && Math.abs(py - y) < this.stage.height * 0.2) return 'mine';
      }
    }
    const f = vc.floorAt(x, y, vc.z, vc.focus);
    if (!f) return null;
    if (Math.abs(f.x) < 0.27 && Math.abs(f.z - boardSpot(0).z) < 0.1) return this.boardPoints();
    for (const [seat, inst] of Object.entries(this.hole)) {
      if (Number(seat) === this.me || !inst.some((i) => this.deck.pose(i).layer !== BACK_LAYER)) continue;
      const s = seatSpot(Number(seat), 0.23);
      if (Math.hypot(f.x - s.x, f.z - s.z) < 0.14) return this.seatPoints(Number(seat));
    }
    if (this.chips.amount('pot') > 0 && Math.hypot(f.x - POT.x, f.z - POT.z) < 0.12) {
      return [v3(POT.x - 0.1, FELT_Y, POT.z - 0.08), v3(POT.x + 0.1, FELT_Y, POT.z + 0.08)];
    }
    return null;
  }

  /** A tap on your tucked cards lifts them back; zooming home tucks them again next time */
  liftMine() {
    this.lifted = true;
    this.placeRig();
  }

  // --- chips ---
  /** One seat's stack pile, from the state */
  syncStack(s, state) {
    const p = state.seats[s];
    this.chips.setPile(`stack:${s}`, { ...xz(SPOTS.stack(s)), amount: p ? p.stack : 0 });
  }

  syncChips(state) {
    const h = state.hand;
    for (let s = 0; s < SEATS; s++) {
      const p = state.seats[s];
      this.chips.setPile(`stack:${s}`, { ...xz(SPOTS.stack(s)), amount: p ? p.stack : 0 });
      this.chips.setPile(`bet:${s}`, { ...xz(SPOTS.bet(s)), amount: h && h.phase !== 'done' ? h.bets[s] : 0 });
    }
    const pot = h && h.phase !== 'done' ? h.committed.reduce((a, b) => a + b, 0) - h.bets.reduce((a, b) => a + b, 0) : 0;
    this.chips.setPile('pot', { x: POT.x, z: POT.z, amount: pot });
  }

  bet(seat, amount) {
    if (amount <= 0) return Promise.resolve();
    this.sound?.('chip');
    return this.chips.move(`stack:${seat}`, `bet:${seat}`, amount, { duration: 0.32 });
  }

  async collect(bets) {
    const moves = [];
    bets.forEach((b, s) => { if (b > 0) moves.push(this.chips.move(`bet:${s}`, 'pot', b, { duration: 0.4, delay: s * 0.03 })); });
    if (moves.length) this.sound?.('chips');
    await Promise.all(moves);
  }

  returnBet(seat, amount) {
    return this.chips.move(`bet:${seat}`, `stack:${seat}`, amount, { duration: 0.3 });
  }

  async push(won) {
    const moves = [];
    won.forEach((w, s) => { if (w > 0) moves.push(this.chips.move('pot', `stack:${s}`, w, { duration: 0.6, delay: 0.05 * moves.length, lift: 0.06 })); });
    if (moves.length) this.sound?.('chips');
    await Promise.all(moves);
  }

  async moveButton(seat, animate = true) {
    await this.button.moveTo(seat, animate);
  }
}

const xz = (s) => ({ x: s.x, z: s.z });
export { wait, tween, FELT_Y };
