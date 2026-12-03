// The table as you see it: cards, chips, the dealer button and the name plates, and the moves between them. The game controllers
// (offline, lessons, multiplayer) tell it what happened; it never decides anything.

import { Vector3, Quaternion, Euler } from 'three';
import { CardAtlas, BACK_LAYER } from '../cards/atlas.js';
import { DeckView, faceDown, faceUp, pileY } from '../cards/deck-view.js';
import { shuffleShow, SHUFFLE_GROUP } from '../cards/shuffle.js';
import { Chips } from '../table/chips.js';
import { createButton } from '../table/button.js';
import { buildTable } from '../table/table-mesh.js';
import { addLights } from '../render/lights.js';
import { SPOTS, DECK, BURN, MUCK, POT, boardSpot, seatSpot, CARD_H, CARD_W, SEATS, FELT_Y } from '../table/layout.js';
import { wait, finish, resume, tween } from '../render/anim.js';
import { SeatLabels } from '../ui/labels.js';
import { loadSettings } from '../save.js';
import { showdownPose } from '../render/camera.js';

const v3 = (x, y, z) => new Vector3(x, y, z);

export class TableView {
  constructor(stage, quality, { labelsRoot }) {
    this.stage = stage;
    this.quality = quality;
    const settings = loadSettings();
    const maxAniso = stage.renderer.capabilities.getMaxAnisotropy?.() ?? 4;
    this.atlas = new CardAtlas({
      size: quality.cardSize, closeUp: quality.closeUp, fourColor: settings.fourColor, anisotropy: Math.min(8, maxAniso), request: () => stage.request(1)
    });
    this.atlas.ensure([BACK_LAYER]);
    this.deck = new DeckView(stage, this.atlas, quality);
    this.chips = new Chips(stage, quality);
    this.button = createButton(quality);
    this.table = buildTable(quality);
    this.lights = addLights(stage, quality);
    stage.scene.add(this.table, this.deck.mesh, this.chips.group, this.button.mesh);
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
      this.deck.set(i, { pos: v3(DECK.x, pileY(51 - i), DECK.z), quat: faceDown(0), layer: BACK_LAYER, bend: 0, glow: 0, edge: 0, close: -1, visible: true });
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

  /** The shuffle show before a hand. Every 4th hand on Full gets a flourish. */
  async shuffle(rng) {
    const settings = loadSettings();
    let mode = settings.shuffle;
    if (this.quality.shuffle === 'quick' && mode === 'full') mode = 'quick';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches && mode === 'full') mode = 'quick';
    this.handCount++;
    const flourish = this.handCount % 4 === 0 ? (this.handCount % 8 === 0 ? 'fan' : 'spring') : null;
    this.clearGlow();
    this.labels.setBoard([]);
    this.shuffling = true;
    if (mode !== 'off') this.sound?.('riffle', mode === 'full' ? 0.75 : 0.45);
    try {
      // Gather from the far end first: the deck's current order, then the rest
      const cards = [...this.board, ...this.burned, ...this.mucked, ...Object.values(this.hole).flat(), ...this.order];
      const seen = new Set();
      const unique = cards.filter((i) => (seen.has(i) ? false : (seen.add(i), true)));
      for (let i = 0; i < 52; i++) if (!seen.has(i)) unique.push(i);
      this.order = await shuffleShow(this.deck, unique, { mode, flourish, rng, quality: this.quality, glint: this.deck.uniforms.uGlint.value });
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

  /** Your cards held up near the camera, tilted towards you and a little fanned, large at any screen shape */
  rigPose(k) {
    const cam = this.stage.camera;
    const t = Math.tan((cam.fov * Math.PI) / 360);
    const aspect = this.stage.aspect;
    const portrait = aspect < 0.9;
    const share = portrait ? 0.17 : 0.27;
    let d = CARD_H / (share * 2 * t);
    d = Math.max(d, (2 * CARD_W + 0.012) / ((portrait ? 0.48 : 0.3) * 2 * t * aspect));
    const ndcY = portrait ? -0.5 : -0.62;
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

  /** Deals two cards to each seat in `order`, one at a time. `mine`: your two card values (null when watching). */
  async deal(order, mine) {
    const flights = [];
    let n = 0;
    this.myCardsMoving = true;
    for (let round = 0; round < 2; round++) {
      for (const seat of order) {
        const i = this.order.shift();
        (this.hole[seat] ??= []).push(i);
        const delay = n++ * 0.11;
        if (seat === this.me && mine) {
          this.myCards.push(i);
          const card = mine[round];
          this.deck.set(i, { layer: card, close: this.atlas.closeUp(round, card) });
          flights.push(this.deck.move(i, this.myPose(round), { duration: 0.42, delay, lift: 0.08, group: 'deal' }));
        } else {
          flights.push(this.deck.move(i, this.holePose(seat, round), { duration: 0.34, delay, lift: 0.04, bendPeak: this.quality.bend ? 0.05 : 0, group: 'deal' }));
        }
        this.sound?.('deal', delay);
      }
    }
    await Promise.all(flights);
    this.myCardsMoving = false;
    this.placeRig();
  }

  /** Burns one and turns `cards` onto the board */
  async dealBoard(cards) {
    const burn = this.order.shift();
    this.burned.push(burn);
    const b = this.burned.length - 1;
    const burnFlight = this.deck.move(burn, { pos: v3(BURN.x + b * 0.004, pileY(b), BURN.z), quat: faceDown(0.1 * b) }, { duration: 0.25, lift: 0.015, group: 'deal' });
    const start = this.board.length;
    const flights = cards.map((card, k) => {
      const i = this.order.shift();
      this.board.push(i);
      const slot = start + k;
      const s = boardSpot(slot);
      this.deck.set(i, { layer: card, close: this.atlas.closeUp(2 + slot, card) });
      return this.deck.move(i, { pos: v3(s.x, pileY(0), s.z), quat: faceDown(0) }, { duration: 0.28, delay: 0.1 + k * 0.08, lift: 0.03, group: 'deal' })
        .then(() => this.deck.move(i, { pos: v3(s.x, pileY(0), s.z), quat: faceUp(0) }, { duration: 0.22, delay: k * 0.05, lift: 0.025, group: 'deal' }));
    });
    this.sound?.('deal', 0.1);
    await Promise.all([burnFlight, ...flights]);
    this.sound?.('flip');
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
      this.deck.set(i, { layer: cards[k] });
      const p = this.holePose(seat, k);
      const s = seatSpot(seat, 0.22, (k - 0.5) * 0.07);
      // Turned to read from your seat
      return this.deck.move(i, { pos: v3(s.x, pileY(k), s.z), quat: faceUp((k - 0.5) * 0.14) }, { duration: 0.32, delay: k * 0.06, lift: 0.03, group: 'deal' }).then(() => p);
    }));
    this.sound?.('flip');
  }

  /** Your cards arrived after the deal (a room: they come sealed from the dealer): turn them up into your hand */
  async receiveMine(cards) {
    const instances = this.hole[this.me];
    if (!instances?.length || this.myCards.length) return;
    this.myCardsMoving = true;
    this.myCards = instances.slice();
    await Promise.all(instances.map((i, k) => {
      this.deck.set(i, { layer: cards[k], close: this.atlas.closeUp(k, cards[k]) });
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
        inst.forEach((i, k) => this.deck.set(i, { layer: mine[k], close: this.atlas.closeUp(k, mine[k]), ...this.myPose(k) }));
      } else if (h.shown[seat]) {
        inst.forEach((i, k) => { const s = seatSpot(seat, 0.22, (k - 0.5) * 0.07); this.deck.set(i, { layer: h.shown[seat][k], pos: v3(s.x, pileY(k), s.z), quat: faceUp((k - 0.5) * 0.14) }); });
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
      this.deck.set(i, { layer: card, close: this.atlas.closeUp(2 + k, card), pos: v3(s.x, pileY(0), s.z), quat: faceUp(0) });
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
      this.deck.set(i, { close: -1, glow: 0 });
      return this.deck.move(i, { pos: v3(MUCK.x + Math.sin(n * 2.3) * 0.012, pileY(n), MUCK.z + Math.cos(n * 1.7) * 0.012), quat: faceDown(n * 0.7) }, {
        duration: 0.3, delay: k * 0.05, lift: 0.03, group: 'deal'
      });
    }));
  }

  /** Lights up the cards that made a hand: card values from the board and a seat's hole */
  highlight(cards, seat) {
    const want = new Set(cards);
    const glow = (i) => this.deck.set(i, { glow: 1 });
    this.board.forEach((i) => { if (want.has(this.deck.pose(i).layer)) glow(i); });
    (this.hole[seat] ?? []).forEach((i) => { if (want.has(this.deck.pose(i).layer)) glow(i); });
    this.labels.setBoard(this.boardCards(), want);
  }

  /** Glows given board slots and your own cards (lessons) */
  glowSlots({ board = [], mine = [] }) {
    board.forEach((k) => this.board[k] !== undefined && this.deck.set(this.board[k], { glow: 1 }));
    mine.forEach((k) => this.myCards[k] !== undefined && this.deck.set(this.myCards[k], { glow: 1 }));
  }

  clearGlow() {
    for (let i = 0; i < 52; i++) if (this.deck.pose(i).glow) this.deck.set(i, { glow: 0 });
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

  /** A closer look at the board at showdown (Medium and High); Low stays put */
  async showdownCamera(on) {
    if (!this.quality.bend || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const home = this.stage.homePose();
    this.myCardsMoving = true;
    await this.stage.moveCamera(on ? showdownPose(this.stage, home) : home, 0.7);
    this.myCardsMoving = false;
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
