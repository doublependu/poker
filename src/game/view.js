// The table as you see it: the carpet and its pillows, cards, chips, the dealer button and the name plates, and the moves between them. The game controllers
// (offline, lessons, multiplayer) tell it what happened; it never decides anything.

import { Vector3, Quaternion, Euler } from 'three';
import { CardAtlas, BACK_LAYER } from '../cards/atlas.js';
import { DeckView, faceDown, faceUp, pileY } from '../cards/deck-view.js';
import { shuffleShow, SHUFFLE_GROUP, SHOWS } from '../cards/shuffle.js';
import { stageFrame } from '../cards/choreo.js';
import { Trails } from '../cards/trails.js';
import { Sparks } from '../cards/sparks.js';
import { Chips } from '../table/chips.js';
import { createButton } from '../table/button.js';
import { buildCarpet } from '../table/carpet.js';
import { Pillows } from '../table/pillows.js';
import { Blobs } from '../table/blobs.js';
import { addLights } from '../render/lights.js';
import { SPOTS, DECK, BURN, MUCK, POT, boardSpot, seatSpot, CARD_H, CARD_W, SEATS, FELT_Y, READ_SCALE } from '../table/layout.js';
import { wait, finish, resume, tween, ease } from '../render/anim.js';
import { SeatLabels } from '../ui/labels.js';
import { loadSettings } from '../save.js';

const v3 = (x, y, z) => new Vector3(x, y, z);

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

  /** Your cards held up near the camera, tilted towards you and a little fanned, large at any screen shape */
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
    const local = v3(ndcX * d * t * aspect + (k - 0.5) * CARD_W * 1.05, ndcY * d * t, -d);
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
   * A card pitched from the deck to a pose: low over the carpet (a 1-1.5 cm hop) with 1 to 1.5 turns of spin, slowing hard, skidding a
   * few millimetres past its place and settling back.
   */
  pitch(i, to, { delay = 0, duration = 0.36 } = {}) {
    const from = this.deck.pose(i).pos;
    const dir = v3(to.pos.x - from.x, 0, to.pos.z - from.z);
    const skid = dir.lengthSq() > 1e-8 ? dir.normalize().multiplyScalar(0.004) : dir;
    const past = { ...to, pos: to.pos.clone().add(skid) };
    const spin = (1 + this.showRand() * 0.5) * (this.showRand() < 0.5 ? -1 : 1);
    return this.deck.move(i, past, { duration, delay, lift: 0.01 + this.showRand() * 0.005, easing: ease.out, spin, group: 'deal' })
      .then(() => this.deck.move(i, to, { duration: 0.1, lift: 0, group: 'deal' }));
  }

  /** Only the look of things (spins, skids) uses this: the deal's order never does */
  showRand() {
    this.randState = (Math.imul(this.randState ?? 0x9e3779b9, 1664525) + 1013904223) >>> 0;
    return this.randState / 4294967296;
  }

  /**
   * Deals two cards to each seat in `order`, one at a time, about 0.09 s apart. Your two land in front of you, peek at a corner (Medium
   * and High), then lift and turn up into your hand in one movement. `mine`: your two card values (null when watching).
   */
  async deal(order, mine) {
    const flights = [];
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
          flights.push(this.pitch(i, land, { delay })
            .then(() => (this.quality.bend ? this.deck.move(i, { ...land, axis: 0, peel: 0.55 }, { duration: 0.22, lift: 0, bendPeak: -0.3, group: 'deal' }) : null))
            .then(() => this.deck.move(i, { ...this.myPose(round), peel: 0 }, { duration: 0.38, lift: 0.05, group: 'deal' })));
        } else {
          flights.push(this.pitch(i, this.holePose(seat, round), { delay }));
        }
        this.sound?.('flick', delay);
      }
    }
    await Promise.all(flights);
    this.trails?.set(false);
    this.myCardsMoving = false;
    this.placeRig();
  }

  /**
   * Burns one (flicked, spinning, to the burn pile) and turns `cards` onto the board. The flop goes the way a casino dealer does it: the
   * three slide together face down to the first slot, turn over as one, bending, and spread to their slots. The turn and river slide
   * face down and flip with a bend and a light across the face; with `squeeze` (an all-in runout) the card first peels up from its near
   * end and holds a moment (not on Low).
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
      // The packet: face down on the first slot, the first card at the bottom; turned over as one it's on top
      const first = list[0].s;
      await Promise.all(list.map(({ i }, k) => this.deck.move(i, { pos: v3(first.x, pileY(k), first.z), quat: faceDown(0), scale: READ_SCALE }, { duration: 0.3, delay: 0.08, lift: 0.012, easing: ease.out, group: 'deal' })));
      const n = list.length;
      await Promise.all(list.map(({ i }, k) => this.deck.move(i, { pos: v3(first.x, pileY(n - 1 - k), first.z), quat: faceUp(0) }, { duration: 0.26, lift: 0.03, bendPeak: bend ? 0.14 : 0, group: 'deal' })));
      this.sound?.('flip');
      await Promise.all(list.map(({ i, s }, k) => this.deck.move(i, { pos: v3(s.x, pileY(0), s.z), quat: faceUp(0) }, { duration: 0.24, delay: k * 0.03, lift: 0.002, easing: ease.out, group: 'deal' })));
    } else {
      const [{ i, s }] = list;
      const spot = { pos: v3(s.x, pileY(0), s.z), quat: faceDown(0), scale: READ_SCALE };
      await this.deck.move(i, spot, { duration: 0.3, delay: 0.08, lift: 0.012, easing: ease.out, group: 'deal' });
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
  }

  /** The board's card values, in order */
  boardCards() {
    return this.board.map((i) => this.deck.pose(i).layer);
  }

  /** Turns a seat's cards face up where they lie */
  async reveal(seat, cards) {
    const instances = this.hole[seat];
    if (!instances) return;
    if (seat === this.me && this.myCards.length) return;
    await Promise.all(instances.map((i, k) => {
      this.deck.set(i, { layer: cards[k], close: this.atlas.closeUp(cards[k]) });
      // Turned to read from your seat, drawn larger, bending as it turns
      return this.deck.move(i, this.shownPose(seat, k), { duration: 0.32, delay: k * 0.06, lift: 0.03, bendPeak: this.quality.bend ? 0.12 : 0, group: 'deal' });
    }));
    this.sound?.('flip');
  }

  /** A shown hand's card k, face up where it lay, 1.25× */
  shownPose(seat, k) {
    const s = seatSpot(seat, 0.23, (k - 0.5) * 0.086);
    return { pos: v3(s.x, pileY(k), s.z), quat: faceUp((k - 0.5) * 0.1), scale: READ_SCALE };
  }

  /** Your cards arrived after the deal (a room: they come sealed from the dealer): turn them up into your hand */
  async receiveMine(cards) {
    const instances = this.hole[this.me];
    if (!instances?.length || this.myCards.length) return;
    this.myCardsMoving = true;
    this.myCards = instances.slice();
    await Promise.all(instances.map((i, k) => {
      this.deck.set(i, { layer: cards[k], close: this.atlas.closeUp(cards[k]) });
      return this.deck.move(i, this.myPose(k), { duration: 0.42, delay: k * 0.08, lift: 0.08, group: 'deal' });
    }));
    this.myCardsMoving = false;
    this.placeRig();
  }

  /** The hand as it stands, laid out at once with no moves (joining a room mid-hand, or after a reload) */
  layHand(state, mine, order) {
    this.reset();
    const h = state.hand;
    if (!h || h.phase === 'done') { this.stage.request(2); return; }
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
  }

  /** Folded or mucked cards slide face down to the muck */
  async fold(seat) {
    const instances = this.hole[seat];
    if (!instances?.length) return;
    if (seat === this.me) this.myCards = [];
    delete this.hole[seat];
    await Promise.all(instances.map((i, k) => {
      this.mucked.push(i);
      const n = this.mucked.length;
      this.deck.set(i, { close: -1, glow: 0, dim: 0 });
      return this.deck.move(i, { pos: v3(MUCK.x + Math.sin(n * 2.3) * 0.012, pileY(n), MUCK.z + Math.cos(n * 1.7) * 0.012), quat: faceDown(n * 0.7), scale: 1 }, {
        duration: 0.3, delay: k * 0.05, lift: 0.03, group: 'deal'
      });
    }));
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

  /** The outs laid face up in a glowing fan between the board and you, taken from the cards still in the deck (lessons and drills) */
  async fanOuts(cards) {
    await this.unfan();
    const n = cards.length;
    if (!n) return;
    const span = Math.min(0.62, 0.045 * n);
    this.fanned = [];
    const flights = cards.map((card, k) => {
      const i = this.order[this.order.length - 1 - k];
      this.fanned.push(i);
      const f = n === 1 ? 0 : k / (n - 1) - 0.5;
      this.deck.set(i, { layer: card, glow: 1 });
      return this.deck.move(i, { pos: v3(f * span, pileY(k), 0.16 + Math.abs(f) * 0.03), quat: faceUp(-f * 0.5) }, { duration: 0.35, delay: k * 0.04, lift: 0.05, group: 'deal' });
    });
    this.sound?.('flip');
    await Promise.all(flights);
  }

  async unfan() {
    const list = this.fanned ?? [];
    this.fanned = null;
    await Promise.all(list.map((i, k) => this.deck.move(i, { pos: v3(DECK.x, pileY(k), DECK.z), quat: faceDown(0) }, { duration: 0.25, delay: k * 0.015, lift: 0.03, group: 'deal' })
      .then(() => this.deck.set(i, { layer: BACK_LAYER, glow: 0 }))));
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
