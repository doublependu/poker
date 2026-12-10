// Poker in a p3p2 room. The room's log is the game: every page applies every op through state.js and draws what happened. A page that
// falls behind (in the background, or drawing slower than the table plays) skips to now and lays the table out from the state at once.
// One page deals each hand (designated()): the table screen if there is one, else the player who pressed Deal from my page, else the p3p2
// host, which is usually whoever opened the room, and who plays as well. It shuffles, logs a commitment for every card, seals each
// player's two cards to that player alone (sendEach, AES-GCM), turns the board, shows hands at showdown, and runs the robots. Anyone may
// log a timeout once a player's clock has run out by the server's time, or void a hand whose dealer has gone quiet. A status line on
// every page says what the table is doing and who it waits for (status.js).

import { netApply, createNet, sanitize, places, seatOf, waitingOnDealer, waitingFor, nextHandAt, VOID_MS } from './state.js';
import { statusLine } from './status.js';
import { commitDeck, opens } from './commit.js';
import { myKeys, sharedKey, seal, unseal } from './seal.js';
import { legalMoves, potTotal, canMuck } from '../poker/table.js';
import { couldWin } from '../poker/dealer.js';
import { shuffledDeck, cryptoRng } from '../poker/deck.js';
import { viewFor } from '../bots/view.js';
import { robotById, ROBOTS } from '../bots/personalities.js';
import { createBrain } from '../bots/brain.js';
import { Presenter } from '../game/presenter.js';
import { setViewSeat } from '../table/layout.js';
import { toast, announce } from '../ui/dom.js';
import { finish, resume } from '../render/anim.js';
import { SHUFFLE_GROUP } from '../cards/shuffle.js';
import { chipsText } from '../ui/labels.js';
import { loadSettings } from '../save.js';

const DEAL_STORE = 'poker-net-deal';
// The tween groups a catch-up ends at once
const GROUPS = ['deal', 'cards', 'chips', SHUFFLE_GROUP];
// A batch that waited this long to be drawn means the page is behind
const LAG_MS = 8000;

/** A colour for a person, from their player id */
export function colorFor(pid) {
  let x = 0;
  for (const c of String(pid)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${x % 360} 45% 55%)`;
}

export class RoomGame {
  constructor(app, room, { settings = {} } = {}) {
    this.app = app;
    this.room = room;
    this.view = app.view;
    this.mode = 'room';
    this.online = true;
    this.wanted = sanitize(settings);
    this.net = createNet(this.wanted);
    this.ready = false;
    this.mySeat = -1;
    this.holes = {}; // hand no → your two cards
    this.salts = {}; // hand no → your two salts
    this.dealing = null; // { no, deck, salts } on the dealer's page
    this.sent = new Set(); // what this page has already submitted, by state seq
    this.chain = Promise.resolve();
    this.queued = 0;
    this.brain = createBrain();
    this.rng = cryptoRng();
    this.offs = [];
    this.stopped = false;
    this.presenter = new Presenter({ view: this.view, sound: (n) => app.sound.play(n), me: -1, rng: this.rng });
    this.frames = 0;
    this.catching = false; // skipping to now
    this.missed = false; // an op came while the page was in the background
    this.dealingDrawn = false; // drawing a hand's shuffle and deal
    this.opened = false;
  }

  get pid() { return this.room.self.pid; }

  async open() {
    const room = this.room;
    const keys = await myKeys();
    room.send('key', keys.pub, { retain: 'player' });
    // The first page in an empty room sets the table; everyone else takes what's there
    const table = await room.offer('table', this.wanted);
    this.net = createNet(table ?? this.wanted);
    try {
      const saved = JSON.parse(sessionStorage.getItem(DEAL_STORE));
      if (saved?.server === room.server && saved?.room === room.name) this.dealing = saved;
    } catch { /* none */ }
    this.offs.push(
      room.on('hole', (data, from) => this.onHole(data, from)),
      room.on('hole-ask', (data, from) => this.onHoleAsked(data, from)),
      room.on('member-state', () => this.changed()),
      room.on('member-join', () => this.changed()),
      room.on('member-leave', () => this.changed()),
      room.on('host-change', () => this.changed()),
      room.on('status', () => this.changed()),
      room.on('close', (reason) => this.closed(reason))
    );
    const visible = () => { if (!document.hidden) this.changed(); };
    document.addEventListener('visibilitychange', visible);
    this.offs.push(() => document.removeEventListener('visibilitychange', visible));
    await room.log.open({
      load: (state) => { if (state?.v === 1 && state.table) this.net = state; },
      apply: (op, entry) => this.onOp(op, entry),
      save: () => this.net
    });
    this.ready = true;
    this.relayout();
    this.opened = true;
    this.timer = setInterval(() => this.tick(), 400);
    this.tick();
  }

  // --- the log ---
  onOp(op, entry) {
    const r = netApply(this.net, op, { pid: entry.pid, ts: entry.ts });
    if (r.error) return;
    const before = this.net;
    this.net = r.net;
    if (!this.ready || entry.replayed) return;
    if (op.t === 'start') this.startedAt = { no: op.no, at: Date.now() };
    const seat = seatOf(this.net, this.pid);
    if (seat !== this.mySeat || (op.t === 'screen' && entry.pid === this.pid)) { this.relayout(); return; }
    // Someone else sat down or left, or a robot joined: the cushions' colours
    if (op.t === 'seat' || op.t === 'leave' || op.t === 'bot') this.names();
    // Sitting down has no event of its own: one for the presenter, which draws the newcomer's chips
    const sat = op.t === 'seat' || op.t === 'bot';
    this.present(sat ? [...r.events, { type: 'sit', seat: op.seat }] : r.events, before.table, this.net.table);
    this.changed();
  }

  /**
   * Plays one op's events, after any still playing. A page that's behind skips to now instead: ops that came while it was in the
   * background, a new hand while two batches still wait, more than six waiting, or one that waited LAG_MS.
   */
  present(events, before, state) {
    if (!events.length) return;
    const arrived = performance.now();
    const starts = events.some((e) => e.type === 'handStart');
    if (document.hidden) this.missed = true;
    if (!this.catching && (this.missed || this.queued > 6 || (starts && this.queued >= 2))) this.beginCatchUp();
    this.queued++;
    this.chain = this.chain.then(async () => {
      if (this.stopped) return;
      if (!this.catching && performance.now() - arrived > LAG_MS) this.beginCatchUp();
      if (this.catching) {
        if (this.queued === 1) this.catchUp();
        return;
      }
      const no = state.hand?.no;
      if (starts && this.app.actions.mode === 'result') this.app.actions.hide();
      this.dealingDrawn = starts;
      try {
        await this.presenter.present(events, { state, before, myHole: no ? this.holes[no] ?? null : null, noShuffle: loadSettings().shuffle === 'off' });
      } finally { this.dealingDrawn = false; }
      if (starts && this.holes[no]) await this.view.receiveMine(this.holes[no]);
      if (events.some((e) => e.type === 'handEnd')) this.afterShowdown(state);
    }).catch((error) => console.warn('present', error)).finally(() => { this.queued--; this.tick(); });
  }

  /** Behind: what's moving ends at once, and the batches still waiting are skipped */
  beginCatchUp() {
    this.catching = true;
    for (const g of GROUPS) finish(g);
    this.status();
  }

  /** The last batch of a catch-up: the table laid out from the state, as on joining */
  catchUp() {
    this.catchUps = (this.catchUps ?? 0) + 1;
    for (const g of GROUPS) resume(g);
    this.catching = false;
    this.missed = false;
    this.presenter.lastAction = {};
    this.presenter.winners.clear();
    this.view.clearGlow();
    this.relayout();
    const h = this.net.table.hand;
    if (this.app.actions.mode === 'result' && this.resultNo !== h?.no) this.app.actions.hide();
    if (h?.phase === 'done' && this.net.hand?.showdown && this.resultNo !== h.no) this.afterShowdown(this.net.table);
  }

  /** Everything drawn again from the state, at once: on opening, whenever your seat changes, and catching up */
  relayout() {
    this.mySeat = seatOf(this.net, this.pid);
    const screen = this.net.screen === this.pid;
    const me = screen ? -1 : this.mySeat;
    setViewSeat(me);
    this.view.me = me;
    this.presenter.me = me;
    this.view.labels.me = me;
    this.presenter.labels.me = me;
    // Only a new room opens a new pack
    const count = this.view.handCount;
    this.view.tidy();
    if (this.opened) this.view.handCount = count;
    const t = this.net.table;
    this.view.syncChips(t);
    if (t.button >= 0) this.view.moveButton(t.button, false);
    const h = t.hand;
    if (h && this.net.hand?.no === h.no) this.view.layHand(t, this.holes[h.no] ?? null, this.net.hand.order);
    this.names();
    this.presenter.refresh(t);
    this.view.pillows.setClosed(screen);
    this.app.stage.setView(screen ? 'top' : 'table');
    this.view.labels.place();
    this.changed();
  }

  names() {
    const colors = {};
    this.presenter.names = {};
    for (const [seat, id] of Object.entries(this.net.bots)) {
      const r = robotById(id);
      if (r) { colors[seat] = r.look.body; this.presenter.colors[seat] = r.look.body; }
    }
    for (const [seat, pid] of Object.entries(this.net.owners)) {
      colors[seat] = colorFor(pid);
      this.presenter.colors[seat] = colors[seat];
    }
    this.app.view.pillows.colour(colors);
  }

  /** The player ids with a page here */
  herePids() {
    return new Set(this.room.members.filter((m) => m.state === 'here').map((m) => m.pid));
  }

  /**
   * After a showdown: the result card. A player with chips gets Next hand, which logs `ready`; the table screen and anyone watching see
   * who the table is waiting for. With "Carry on" set, ready goes by itself after a moment.
   */
  afterShowdown(state) {
    const h = state.hand;
    if (!h?.result || h.result.byFolds || h.voided || this.stopped || this.net.table.hand?.no !== h.no) return;
    const { lines, why } = this.presenter.outcome(state, this.holes[h.no] ?? null);
    const me = this.mySeat >= 0 ? state.seats[this.mySeat] : null;
    const canReady = !!me && me.stack > 0 && !me.out && this.net.screen !== this.pid;
    const delta = this.mySeat >= 0 && h.inHand[this.mySeat] ? (me?.stack ?? 0) - h.start[this.mySeat] : null;
    this.resultNo = h.no;
    const settings = loadSettings();
    if (canReady && settings.afterShowdown === 'carry') setTimeout(() => this.sendReady(h.no), 3000);
    // Busted: Rebuy in place of Next hand (the hand after goes on without you)
    const rebuy = !!me && me.stack === 0 && this.net.settings.rebuy && this.net.screen !== this.pid;
    const buttons = canReady ? null : rebuy ? [[`Rebuy ${chipsText(this.net.settings.buyIn)}`, 'rebuy', true]] : [];
    const pending = this.app.actions.showResult({ lines, delta, why: settings.hints ? why : null, buttons, note: this.waitText() });
    pending.then((v) => {
      if (v === 'rebuy') {
        // Rebuy stands in for Next hand: the next hand waits for those who have chips and haven't pressed it
        this.room.log.submit({ t: 'rebuy', seat: this.mySeat });
        this.sendReady(h.no);
        this.changed();
        return;
      }
      if (v !== 'next') return;
      // The card goes; the status line says who the table still waits for
      this.sendReady(h.no);
      this.changed();
    });
  }

  sendReady(no) {
    const hand = this.net.hand;
    if (this.stopped || this.mySeat < 0 || hand?.no !== no || !hand.done || hand.ready?.includes(this.mySeat)) return;
    this.submit({ t: 'ready', no, seat: this.mySeat }, `ready${no}`);
  }

  /** 'Waiting for Bo and Cy · 14 s', leaving yourself out */
  waitText() {
    const seats = waitingFor(this.net, this.herePids()).filter((s) => s !== this.mySeat);
    if (!seats.length || !this.net.running) return null;
    const names = seats.map((s) => this.net.table.seats[s]?.name ?? `Seat ${s + 1}`);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    const left = Math.max(0, Math.ceil((nextHandAt(this.net, this.herePids()) - this.room.now()) / 1000));
    return `Waiting for ${list} · ${left} s`;
  }

  away(pid) {
    const members = this.room.members.filter((m) => m.pid === pid);
    return !members.length || members.every((m) => m.state !== 'here');
  }

  changed() {
    if (!this.ready || this.stopped) return;
    const h = this.net.table.hand;
    const away = new Set(Object.entries(this.net.owners).filter(([, pid]) => this.away(pid)).map(([s]) => Number(s)));
    // The page that deals has "deals" on its plate
    const dealer = this.dealerPid();
    for (let s = 0; s < this.net.table.size; s++) this.presenter.tags[s] = dealer && this.net.owners[s] === dealer ? 'deals' : '';
    if (!this.queued) this.presenter.refresh(this.net.table, { away });
    // The clock on whoever is to act: full until the shuffle and the deal (or a street's cards) have been drawn, then emptying
    const key = `${h?.no}:${this.net.seq}`;
    if (key !== this.clockKey) {
      this.clockKey = key;
      const live = h && h.phase === 'bet' && this.net.bots[h.toAct] === undefined;
      const now = this.room.now(), total = this.net.settings.seconds;
      const left = live ? Math.min(total, (this.net.turnTs + total * 1000 - now) / 1000) : 0;
      const delay = live ? Math.max(0, (this.net.turnTs - now) / 1000) : 0;
      this.view.labels.setClock(live ? h.toAct : -1, Math.max(0, left), delay);
    }
    this.controls();
    this.tick();
  }

  /** The page that deals: this hand's dealer while a hand is in play, else the one that would deal the next */
  dealerPid() {
    const h = this.net.table.hand;
    if (h && h.phase !== 'done') return this.net.hand?.dealerPid ?? null;
    return this.designated()?.pid ?? null;
  }

  /** How the status line names a page: "your page", "the table screen", "Ada’s page" */
  pageLabel(pid) {
    if (pid === this.pid) return this.net.screen === this.pid ? 'this screen' : 'your page';
    if (pid === this.net.screen) return 'the table screen';
    const seat = seatOf(this.net, pid);
    const name = seat >= 0 ? this.net.table.seats[seat]?.name : this.room.members.find((m) => m.pid === pid)?.name;
    return `${name ?? 'another player'}’s page`;
  }

  /** 'here', 'away' or 'lost' for a player's best page, or null when none is in the room */
  presence(pid) {
    const ms = this.room.members.filter((m) => m.pid === pid);
    if (!ms.length) return null;
    return ms.some((m) => m.state === 'here') ? 'here' : ms.some((m) => m.state === 'away') ? 'away' : 'lost';
  }

  /** The status line, recomputed on every change and tick; a screen reader hears it when who or what changes */
  status() {
    if (!this.ready || this.stopped) return;
    const h = this.net.table.hand;
    const pid = this.dealerPid();
    const line = statusLine({
      net: this.net, me: this.mySeat, screen: this.net.screen === this.pid, presence: (p) => this.presence(p),
      dealer: pid ? { pid, label: this.pageLabel(pid) } : null, now: this.room.now(), connected: this.room.status !== 'reconnecting',
      catching: this.catching, dealing: this.dealingDrawn, hasCards: !!(h && this.holes[h.no])
    });
    this.statusText = line.text;
    this.app.actions.setStatus(line.text, { screen: this.net.screen === this.pid });
    if (line.key !== this.statusKey) {
      const first = this.statusKey === undefined;
      this.statusKey = line.key;
      if (!first) announce(line.text);
    }
  }

  submit(op, once) {
    if (once) {
      const k = `${once}@${this.net.seq}`;
      if (this.sent.has(k)) return false;
      this.sent.add(k);
      if (this.sent.size > 200) this.sent = new Set([...this.sent].slice(-100));
    }
    return this.room.log.submit(op);
  }

  // --- who deals ---
  /**
   * The page that deals the next hand: the table screen, if it's here; else the player who pressed Deal from my page, if they're here;
   * else the p3p2 host; else, while the host is away, the earliest page here. Pages may disagree for a moment as presence changes: the
   * room takes only the first `start` for a hand.
   */
  designated() {
    const here = (pid) => (pid ? this.room.members.find((m) => m.pid === pid && m.state === 'here') : null);
    const host = this.room.host;
    return here(this.net.screen) ?? here(this.net.dealer) ?? (host?.state === 'here' ? host : null) ?? this.room.members.find((m) => m.state === 'here') ?? host;
  }

  amDesignated() {
    return this.designated()?.id === this.room.self.id;
  }

  /** Runs often: your turn, the dealer's jobs, clocks that ran out, the status line */
  tick() {
    if (!this.ready || this.stopped) return;
    this.status();
    const t = this.net.table, h = t.hand;
    const live = h && h.phase !== 'done';
    const now = this.room.now();
    if (this.app.actions.mode === 'result' && this.resultNo === h?.no) this.app.actions.setNote(this.waitText());
    // Your turn
    if (live && h.phase === 'bet' && h.toAct === this.mySeat && this.mySeat >= 0 && !this.queued) this.myTurn();
    else if (this.asking && (!live || h.toAct !== this.mySeat || h.no !== this.asking.no)) this.cancelAsk();
    else if (live && this.mySeat >= 0 && h.inHand[this.mySeat] && !h.folded[this.mySeat] && !h.allIn[this.mySeat] && h.phase === 'bet' && !this.asking) {
      this.app.actions.showPre(h.bets[this.mySeat] >= h.currentBet);
    }
    // Cards you haven't got: ask the dealer again
    if (live && this.mySeat >= 0 && h.inHand[this.mySeat] && !this.holes[h.no] && now - this.net.lastTs > 2500) {
      const dealer = this.room.members.filter((m) => m.pid === this.net.hand?.dealerPid);
      if (dealer.length && !this.sent.has(`ask:${h.no}:${Math.floor(now / 4000)}`)) {
        this.sent.add(`ask:${h.no}:${Math.floor(now / 4000)}`);
        this.room.send('hole-ask', { no: h.no }, { to: dealer.map((m) => m.id) });
      }
    }
    // A clock that ran out, or a dealer gone quiet
    if (live && h.phase === 'bet' && this.net.bots[h.toAct] === undefined && now >= this.net.turnTs + this.net.settings.seconds * 1000 + 300) {
      this.submit({ t: 'timeout', no: h.no, seat: h.toAct }, 'timeout');
    }
    if (live && waitingOnDealer(this.net) && now >= this.net.lastTs + VOID_MS + 300 && this.net.hand?.dealerPid !== this.pid) {
      this.submit({ t: 'void', no: h.no }, 'void');
    }
    this.dealerJobs(now);
  }

  dealerJobs(now) {
    const t = this.net.table, h = t.hand;
    const live = h && h.phase !== 'done';
    if (!live) {
      if (!this.amDesignated() || !this.net.running || this.queued) return;
      // Robots into empty seats, up to the room's number
      const bots = Object.keys(this.net.bots).length;
      if (bots < this.net.settings.robots) {
        const empty = t.seats.findIndex((p) => !p);
        const robot = ROBOTS.find((r) => !Object.values(this.net.bots).includes(r.id));
        if (empty >= 0 && robot) { this.submit({ t: 'bot', seat: empty, robot: robot.id }, `bot${empty}`); return; }
      }
      const ready = t.seats.filter((p) => p && p.stack > 0 && !p.out).length;
      if (ready < 2 || now < nextHandAt(this.net, this.herePids())) return;
      const no = t.handNo + 1;
      if (this.dealing?.no !== no) {
        const deck = shuffledDeck(this.rng);
        const { salts, commits } = commitDeck(deck);
        this.dealing = { no, deck, salts, commits, server: this.room.server, room: this.room.name, sentTo: [] };
        try { sessionStorage.setItem(DEAL_STORE, JSON.stringify(this.dealing)); } catch { /* fine */ }
      }
      this.submit({ t: 'start', no, commits: this.dealing.commits }, `start${no}`);
      return;
    }
    if (this.net.hand?.dealerPid !== this.pid || this.dealing?.no !== h.no) return;
    const d = this.dealing;
    const pl = places(this.net.hand.order);
    if (!d.holesSent) { d.holesSent = true; this.sendHoles(); }
    if (h.phase === 'board') {
      const want = pl.board[h.board.length === 0 ? 0 : h.board.length - 2];
      this.submit({ t: 'board', no: h.no, cards: want.map((p) => d.deck[p]), salts: want.map((p) => d.salts[p]) }, 'board');
    } else if (h.phase === 'reveal' || h.phase === 'showdown') {
      const seat = h.phase === 'reveal' ? h.inHand.findIndex((x, i) => x && !h.folded[i] && !h.shown[i]) : h.showOrder[0];
      if (seat < 0) return;
      const pos = pl.holes[seat];
      const cards = pos.map((p) => d.deck[p]);
      if (h.phase === 'showdown' && canMuck(h, seat) && !couldWin(h, seat, cards)) this.submit({ t: 'muck', no: h.no, seat }, 'muck');
      else this.submit({ t: 'show', no: h.no, seat, cards, salts: pos.map((p) => d.salts[p]) }, 'show');
    } else if (h.phase === 'bet' && this.net.bots[h.toAct] !== undefined && !this.queued) {
      this.robotMove(h.toAct);
    }
  }

  async robotMove(seat) {
    const key = `robot@${this.net.seq}`;
    if (this.sent.has(key)) return;
    this.sent.add(key);
    const h = this.net.table.hand;
    const persona = robotById(this.net.bots[seat]);
    const cards = places(this.net.hand.order).holes[seat].map((p) => this.dealing.deck[p]);
    const view = viewFor(this.net.table, seat, cards);
    this.presenter.refresh(this.net.table, { thinking: seat });
    const est = await this.brain.estimate(view, 'normal');
    const d = this.brain.decide(view, persona, 'normal', est, {});
    await new Promise((r) => setTimeout(r, Math.min(2500, d.think * 1000)));
    if (this.stopped || this.net.table.hand?.no !== h.no || this.net.table.hand.toAct !== seat) return;
    this.room.log.submit({ t: 'act', no: h.no, seat, move: d.move, to: d.to });
  }

  // --- hole cards, sealed ---
  async sendHoles(only = null) {
    const d = this.dealing, h = this.net.table.hand;
    if (!d || !h) return;
    const pl = places(this.net.hand.order);
    const parts = [];
    for (const [seat, pid] of Object.entries(this.net.owners)) {
      const s = Number(seat);
      if (!h.inHand[s]) continue;
      const pos = pl.holes[s];
      const msg = { no: h.no, seat: s, cards: pos.map((p) => d.deck[p]), salts: pos.map((p) => d.salts[p]) };
      if (pid === this.pid) { this.takeHole(msg); continue; }
      const pub = this.room.retained('key', { player: pid });
      if (typeof pub !== 'string') continue;
      const members = this.room.members.filter((m) => m.pid === pid && (!only || only.includes(m.id)));
      if (!members.length) continue;
      const bytes = await seal(await sharedKey(pub), msg);
      for (const m of members) parts.push([m, bytes]);
    }
    if (parts.length) this.room.sendEach('hole', parts);
  }

  async onHole(data, from) {
    if (!(data instanceof Uint8Array) || !from) return;
    const pub = this.room.retained('key', { player: from.pid });
    if (typeof pub !== 'string') return;
    const msg = await unseal(await sharedKey(pub), data);
    if (!msg) return;
    const h = this.net.table.hand;
    if (!h || msg.no !== h.no || msg.seat !== this.mySeat || this.net.hand?.dealerPid !== from.pid) return;
    const pos = places(this.net.hand.order).holes[msg.seat];
    if (!pos.every((p, k) => opens(this.net.hand.commits, p, msg.cards[k], msg.salts[k]))) {
      toast('The dealer’s cards didn’t match what was promised.');
      return;
    }
    this.takeHole(msg);
  }

  takeHole(msg) {
    if (this.holes[msg.no]) return;
    this.holes[msg.no] = msg.cards;
    this.salts[msg.no] = msg.salts;
    for (const k of Object.keys(this.holes)) if (Number(k) < msg.no - 3) { delete this.holes[k]; delete this.salts[k]; }
    // The deal may have been drawn already: turn them up
    if (!this.queued) this.view.receiveMine(msg.cards);
    else this.chain = this.chain.then(() => this.view.receiveMine(msg.cards));
    this.tick();
  }

  onHoleAsked(data, from) {
    if (!from || this.dealing?.no !== data?.no || this.net.hand?.dealerPid !== this.pid) return;
    this.sendHoles([from.id]);
  }

  // --- you ---
  async myTurn() {
    const h = this.net.table.hand;
    if (this.asking?.no === h.no && this.asking.seq === this.net.seq) return;
    if (!this.holes[h.no]) return;
    const ask = { no: h.no, seq: this.net.seq };
    this.asking = ask;
    const legal = legalMoves(this.net.table, this.mySeat);
    this.app.sound.play('turn');
    this.app.coach?.update(this);
    const action = await this.app.actions.ask(legal, { pot: potTotal(this.net.table), bb: h.bb, sb: h.sb });
    if (this.asking !== ask) return;
    this.asking = null;
    this.app.coach?.hide();
    if (!action || this.stopped) return;
    this.room.log.submit({ t: 'act', no: h.no, seat: this.mySeat, ...action });
  }

  cancelAsk() {
    this.asking = null;
    const r = this.app.actions.resolve;
    this.app.actions.resolve = null;
    this.app.actions.hide();
    r?.(null);
  }

  myHole() {
    const h = this.net.table.hand;
    return h ? this.holes[h.no] ?? null : null;
  }

  get state() { return this.net.table; }
  get me() { return this.mySeat; }

  /** The buttons between hands: a seat, deal, rebuy, back. Becoming the table screen is in the pause menu. */
  controls() {
    const a = this.app.actions;
    const t = this.net.table, h = t.hand, live = h && h.phase !== 'done';
    const inHand = live && this.mySeat >= 0 && h.inHand[this.mySeat] && !h.folded[this.mySeat];
    if (a.mode === 'pre' && !inHand) a.clearPre();
    if (a.mode === 'turn' || a.mode === 'pre' || a.mode === 'result') return;
    const me = this.mySeat >= 0 ? t.seats[this.mySeat] : null;
    const free = t.seats.some((p) => !p);
    const buttons = [];
    if (this.net.screen === this.pid) {
      // The table can sit down too (also in the pause menu, while hands are being dealt)
      if (!this.net.running) {
        buttons.push(['Deal', () => this.room.log.submit({ t: 'go' }), true]);
        if (free) buttons.push(['Take a seat', () => this.sit(), false]);
      }
    } else if (this.mySeat < 0) {
      if (free) buttons.push(['Take a seat', () => this.sit(), true]);
    } else if (me && me.stack === 0 && !(live && h.inHand[this.mySeat])) {
      if (this.net.settings.rebuy) buttons.push([`Rebuy ${chipsText(this.net.settings.buyIn)}`, () => this.room.log.submit({ t: 'rebuy', seat: this.mySeat }), true]);
    } else if (me?.out) {
      buttons.push(['I’m back', () => this.room.log.submit({ t: 'back', seat: this.mySeat }), true]);
    } else if (!this.net.running) {
      const seated = t.seats.filter(Boolean).length;
      buttons.push([seated + Math.max(0, this.net.settings.robots - Object.keys(this.net.bots).length) >= 2 ? 'Deal' : 'Waiting for players…', () => this.room.log.submit({ t: 'go' }), true]);
      if (this.canDealHere()) buttons.push(['Deal from my page', () => this.dealHere(), false]);
      buttons.push(['Leave seat', () => this.room.log.submit({ t: 'leave', seat: this.mySeat }), false]);
    }
    const key = buttons.map((b) => b[0]).join('|');
    if (key === this.controlsKey && !a.el.hidden === buttons.length > 0) return;
    this.controlsKey = key;
    if (buttons.length) a.showButtons(buttons);
    else if (a.mode === 'buttons') a.hide();
  }

  /** Sit in the first empty seat. The table screen that sits stops being the table, and plays from the next hand. */
  sit() {
    const seat = this.net.table.seats.findIndex((p) => !p);
    if (seat < 0 || this.mySeat >= 0) return;
    this.room.log.submit({ t: 'seat', seat, name: this.room.self.name });
  }

  /** Deal from my page: offered to a seated player (or the table screen) while another page deals */
  canDealHere() {
    if (this.mySeat < 0 && this.net.screen !== this.pid) return false;
    return !this.amDesignated() && this.net.dealer !== this.pid;
  }

  dealHere() {
    if (!this.canDealHere()) return;
    this.room.log.submit({ t: 'dealer' });
    toast('Your page deals from the next hand. The game never shows you the deck, though your browser’s developer tools could.', 5);
  }

  /** Extra buttons for the pause menu: [label, action, note, data-go] */
  pauseItems() {
    const items = [];
    const free = this.net.table.seats.some((p) => !p);
    if (this.canDealHere()) {
      items.push(['Deal from my page', () => this.dealHere(), 'Your page holds the deck for each hand: the game never shows it, though your browser’s developer tools could.', 'deal-here']);
    }
    if (this.net.screen === this.pid && free) {
      items.push(['Take a seat', () => this.sit(), 'This screen stops being the table and plays from the next hand.', 'sit']);
    }
    if (this.mySeat < 0 && !this.net.screen) {
      items.push(['This screen is the table', () => this.room.log.submit({ t: 'screen' }),
        'For a TV or tablet everyone can see: it deals every hand and doesn’t play. Nobody needs one: whoever opened the room deals while they play.', 'screen']);
    }
    return items;
  }

  closed(reason) {
    if (this.stopped) return;
    toast(reason === 'kicked' ? 'You were removed from the room.' : reason === 'ended' ? 'The room was closed.' : 'You left the room.');
    this.app.leaveTable();
  }

  pause() {}
  resume() {}

  /** Leaving the table: your seat goes back, and the room is left */
  leave() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    if (this.mySeat >= 0) this.room.log.submit({ t: 'leave', seat: this.mySeat });
    for (const off of this.offs) off?.();
    this.cancelAsk();
    this.app.actions.setStatus(null);
    this.brain.dispose();
    setViewSeat(0);
    this.view.me = 0;
    this.view.labels.me = 0;
    this.view.pillows.setClosed(false);
    try { this.room.leave(); } catch { /* already gone */ }
  }

  /** For the play scripts: the public table, your cards, and nothing of anyone else's */
  visible() {
    const t = this.net.table, h = t.hand;
    return {
      mode: 'room', me: this.mySeat, screen: this.net.screen === this.pid, running: this.net.running, dealer: this.amDesignated(), dealing: this.net.hand?.dealerPid === this.pid,
      queued: this.queued, catching: this.catching, status: this.statusText ?? null, connection: this.room.status,
      nextAt: nextHandAt(this.net, this.herePids()) - this.room.now(), dealerPage: this.designated()?.name ?? null, startedAt: this.startedAt ?? null,
      seats: t.seats.map((p) => (p ? { name: p.name, stack: p.stack, out: p.out } : null)),
      hand: h ? {
        no: h.no, phase: h.phase, street: h.street, toAct: h.toAct, board: h.board.slice(), pot: potTotal(t), mine: this.myHole(), mySalts: h ? this.salts[h.no] ?? null : null,
        shown: h.shown.map((x) => x?.slice() ?? null), inHand: h.inHand.slice(), folded: h.folded.slice(), mucked: h.mucked.slice(), bets: h.bets.slice(),
        middle: h.committed.reduce((a, b) => a + b, 0) - h.bets.reduce((a, b) => a + b, 0), voided: !!h.voided, showdown: !!this.net.hand?.showdown,
        result: h.result ? { won: h.result.won.slice(), byFolds: !!h.result.byFolds } : null
      } : null,
      catchUps: this.catchUps ?? 0,
      legal: h && h.toAct === this.mySeat ? legalMoves(t, this.mySeat) : null,
      chips: t.seats.reduce((a, p) => a + (p?.stack ?? 0), 0) + (h && h.phase !== 'done' ? potTotal(t) : 0),
      seq: this.net.seq
    };
  }
}

export { announce };
