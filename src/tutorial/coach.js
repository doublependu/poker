// Pip the coach: a speech bubble for the lessons, and the "?" hint in play. A hint gives your hand's name, your equity against the players
// still in, the pot odds, the outs after the flop, and a suggestion with the reason for it. It sees what you see: the table and your
// own two cards.

import { h } from '../ui/dom.js';
import { chipsText } from '../ui/labels.js';
import { viewFor } from '../bots/view.js';
import { decide, estimate, preflopEquity } from '../bots/decide.js';
import { COACH } from '../bots/personalities.js';
import { describe, evaluate } from '../poker/evaluate.js';
import { startingHand } from '../poker/cards.js';
import { countOuts, potOdds, ruleOf2And4 } from '../poker/odds.js';
import { cryptoRng } from '../poker/deck.js';
import { loadSettings } from '../save.js';

const pct = (x) => `${Math.round(x * 100)}%`;

// How much a covered thing counts against a spot for Pip's bubble, per share of it covered: cards most, plates a little. The action bar,
// the result card and the status line are never covered.
const WEIGHT = { mine: 1, board: 1, shown: 1, fan: 1, hidden: 0.35, plate: 0.12 };
const NEVER = 1e6;

/** The share of `b` that `a` covers */
function covered(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, b.w * b.h) : 0;
}

/**
 * How much of each thing `box` covers: [{ kind, share }]. A shown hand drawn twice (on the table, and on its seat's plate on a phone)
 * counts as covered only as far as its least covered copy is: the hand is still there to read. The play scripts check Pip the same way.
 */
export function coverage(box, things) {
  const out = [], hands = new Map();
  for (const t of things) {
    const share = covered(box, t.rect);
    if (t.kind === 'shown' && t.seat !== undefined) {
      const copies = hands.get(t.seat) ?? hands.set(t.seat, {}).get(t.seat);
      const copy = t.copy ?? 'table';
      copies[copy] = Math.max(copies[copy] ?? 0, share);
    } else if (share) out.push({ kind: t.kind, share });
  }
  for (const copies of hands.values()) {
    const share = Math.min(...Object.values(copies));
    if (share) out.push({ kind: 'shown', share });
  }
  return out;
}

export class Coach {
  constructor(app) {
    this.app = app;
    this.el = h('aside', { class: 'coach', hidden: true, 'aria-live': 'polite', 'data-coach': '' });
    this.tab = h('button', { class: 'coach-tab', hidden: true, 'data-coach-tab': '', 'aria-label': 'Open Pip’s note', onclick: () => this.restore() }, h('i'), 'Pip');
    this.hintBtn = h('button', { class: 'corner-btn hint-btn', hidden: true, 'aria-label': 'Hint from the coach', 'data-hint': '', onclick: () => this.hint() }, '?');
    app.ui.append(this.el, this.tab, this.hintBtn);
    this.rng = cryptoRng();
    this.pending = null;
    this.game = null;
    this.always = false; // lessons: the hint button stays whatever the setting
    // What Pip has said in this lesson, oldest first; `index` is the entry on show (the newest unless paging back)
    this.history = [];
    this.index = -1;
    // The lesson's still scene (a picture or a face-off) as it stands now, and the one laid on the table; null in a dealt hand
    this.scene = null;
    this.laid = null;
    this.layScene = null;
    this.minimised = false;
    this.spot = null;
    // Placed again when the screen changes (coalesced: the camera moves every frame of a zoom), when the table shows something new (a
    // deal, a reveal, a scene), and now and then as cards move
    let soon = 0;
    const replace = () => { clearTimeout(soon); soon = setTimeout(() => this.place(), 120); };
    app.stage.onResize.add(replace);
    app.stage.onCamera.add(replace);
    app.view.cardsChanged.add(() => { clearTimeout(soon); soon = setTimeout(() => this.place(), 30); });
    setInterval(() => { if (!this.el.hidden) this.place(); }, 700);
    window.addEventListener('keydown', (e) => this.key(e));
  }

  /** A new lesson: its history starts empty */
  startLesson() {
    this.history = [];
    this.index = -1;
    this.scene = null;
    this.laid = null;
  }

  /** The lesson laid a still scene ({ board, seats }), or dealt a hand (null) */
  setScene(scene) {
    this.scene = scene;
    this.laid = scene;
  }

  /** Pip says something. buttons: [[label, primary]], resolves with the index pressed. */
  say(text, { buttons = [['Next', true]], facts = null, extra = null } = {}) {
    this.pending?.(-1);
    const paras = Array.isArray(text) ? text : [text];
    return new Promise((resolve) => {
      this.pending = resolve;
      const entry = { kind: 'say', paras, facts, answered: false };
      // Once pressed, the buttons go: Pip's words stay while the lesson moves on, with nothing to press that does nothing
      const done = (i) => {
        if (this.pending === resolve) this.pending = null;
        resolve(i);
        if (entry.answered) return;
        entry.answered = true;
        if (buttons.length && this.index === this.history.length - 1 && this.history[this.index] === entry) this.show(this.index, { keep: true });
      };
      entry.live = () => [
        ...paras.map((t) => h('p', {}, t)),
        factsBox(facts),
        extra,
        entry.answered ? [] : buttons.map(([label, primary], i) => h('button', { class: primary ? 'btn' : 'chip-btn', 'data-coach-btn': i, onclick: () => done(i) }, label))
      ];
      this.push(entry);
      if (!buttons.length) done(0);
    });
  }

  /** A question with several answers: resolves with the index chosen. `right`: the right answer, for paging back to it later */
  ask(text, options, { facts = null, right = null } = {}) {
    this.pending?.(-1);
    const paras = Array.isArray(text) ? text : [text];
    return new Promise((resolve) => {
      this.pending = resolve;
      const entry = { kind: 'ask', paras, facts, options, right, chosen: null };
      entry.live = () => [
        ...paras.map((t) => h('p', {}, t)),
        factsBox(facts),
        h('div', { class: 'quiz' }, options.map((o, i) => h('button', { class: 'chip-btn', 'data-answer': i, onclick: () => { this.pending = null; entry.chosen = i; resolve(i); } }, o)))
      ];
      this.push(entry);
    });
  }

  push(entry) {
    entry.scene = this.scene;
    this.history.push(entry);
    if (this.history.length > 200) this.history.shift();
    this.minimised = false;
    this.show(this.history.length - 1);
  }

  /**
   * Shows history entry k: the newest with its live buttons, an earlier one as it was, headed "Earlier · 3 of 9". `keep`: the same entry
   * again (its buttons pressed), so it stays where it is and as open as it was.
   */
  show(k, { keep = false } = {}) {
    const n = this.history.length;
    const e = this.history[k];
    if (!e) return;
    this.index = k;
    const live = k === n - 1;
    // Flat: an entry's parts may hold a list (its buttons)
    const parts = (live ? e.live() : past(e)).flat(Infinity);
    const buttons = parts.filter((x) => x?.tagName === 'BUTTON');
    const body = parts.filter((x) => x && x.tagName !== 'BUTTON');
    const back = n > 1 && k > 0 ? h('button', { class: 'chip-btn nav', 'data-coach-prev': '', 'aria-label': 'Earlier', onclick: () => this.page(-1) }, '‹') : null;
    const fwd = !live ? h('button', { class: 'chip-btn nav', 'data-coach-next': '', 'aria-label': 'Later', onclick: () => this.page(1) }, '›') : null;
    // Compact, More sits in the header, and a row holding only ‹ folds away (More brings it back): the bubble is as short as it can be
    this.el.replaceChildren(
      h('div', { class: 'who' }, h('i'), 'Pip', live ? null : h('span', { class: 'earlier' }, `Earlier · ${k + 1} of ${n}`),
        h('button', { class: 'more', 'data-coach-more': '', onclick: () => { this.el.classList.remove('compact'); this.expanded = true; this.place(true); } }, 'More'),
        h('button', { class: 'min', 'data-coach-min': '', 'aria-label': 'Minimise Pip', onclick: () => this.minimise() }, '–')),
      ...body,
      back || fwd || buttons.length ? h('div', { class: fwd || buttons.length ? 'row end' : 'row end nav-only' }, back, h('span', { class: 'gap' }), fwd, ...buttons) : null
    );
    this.el.classList.toggle('past', !live);
    if (!keep) this.expanded = false;
    this.el.hidden = this.minimised;
    this.tab.hidden = !this.minimised;
    // A still scene comes back with the words about it; inside a dealt hand the table stays where the hand is
    if (this.scene && this.layScene) {
      const want = live ? this.scene : e.scene ?? this.laid;
      if (want && want !== this.laid) { this.laid = want; this.layScene(want); }
    }
    this.place(!keep);
  }

  /** ‹ and ›: back through what Pip said in this lesson, and forward to now */
  page(dir) {
    const k = Math.max(0, Math.min(this.history.length - 1, this.index + dir));
    if (k !== this.index) this.show(k);
  }

  minimise() {
    this.minimised = true;
    this.el.hidden = true;
    this.tab.hidden = false;
  }

  restore() {
    this.minimised = false;
    this.tab.hidden = true;
    if (this.history.length) this.show(this.index >= 0 ? this.index : this.history.length - 1);
  }

  /** ← and → page through Pip's words, except on your move, when they change the bet */
  key(e) {
    if (this.el.hidden || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea')) return;
    if (this.app.actions.mode === 'turn') return;
    if (e.key === 'ArrowLeft') { this.page(-1); e.preventDefault(); } else if (e.key === 'ArrowRight') { this.page(1); e.preventDefault(); }
  }

  hide() {
    this.el.hidden = true;
    this.tab.hidden = true;
    this.hintBtn.hidden = true;
    this.pending?.(-1);
    this.pending = null;
  }

  hideBubble() {
    this.el.hidden = true;
    this.tab.hidden = true;
  }

  /** What Pip's bubble must keep clear of, in CSS px: [{ kind, rect }] */
  /**
   * The cards on screen Pip must not cover: the table's (yours, the board, shown hands, fanned outs, and those face down), and a shown
   * hand drawn flat on its plate (phones, where the table's cards are too small to read)
   */
  seenCards() {
    const list = this.app.view.cardRects();
    for (const el of document.querySelectorAll('#labels .plate:not([hidden]) .cards')) {
      if (!el.children.length) continue;
      const r = el.getBoundingClientRect();
      const seat = Number(el.closest('.plate')?.dataset.seat);
      if (r.width) list.push({ kind: 'shown', rect: { x: r.left, y: r.top, w: r.width, h: r.height }, ...(Number.isFinite(seat) ? { seat, copy: 'plate' } : {}) });
    }
    return list;
  }

  obstacles() {
    const list = this.seenCards();
    for (const el of document.querySelectorAll('#labels .plate:not([hidden])')) {
      const r = el.getBoundingClientRect();
      if (r.width) list.push({ kind: 'plate', rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
    }
    for (const el of [this.app.actions.el, this.app.actions.statusEl]) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width) list.push({ kind: 'bar', rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
    }
    return list;
  }

  /** The spots for this screen's shape, in order of preference: { name, x, y | bottom, w } */
  spots() {
    const W = innerWidth, H = innerHeight;
    const bar = this.app.actions.dock.getBoundingClientRect();
    const barTop = bar.height ? bar.top : H;
    if (W / H < 0.9 && W <= 600) {
      const w = W - 16;
      return [
        { name: 'top', x: 8, y: 62, w: W - 16 - 58 },
        { name: 'above-bar', x: 8, bottom: barTop - 8, w },
        { name: 'middle-left', x: 8, y: H * 0.36, w: Math.min(300, W * 0.78) }
      ];
    }
    if (H <= 480 && W > H) {
      const w = Math.min(300, W * 0.4);
      return [
        { name: 'left', x: 10, bottom: H - 10, w },
        { name: 'top-left', x: 10, y: 10, w },
        { name: 'top-right', x: Math.max(10, W - 66 - w), y: 10, w }
      ];
    }
    const w = Math.min(340, W - 20);
    return [
      { name: 'top-left', x: 10, y: 70, w },
      { name: 'top-right', x: Math.max(10, W - 68 - w), y: 10, w },
      { name: 'bottom-left', x: 10, bottom: H - 10, w }
    ];
  }

  /**
   * Puts the bubble where it covers the least: cards most of all. It goes compact (the first sentence, and More) only when every spot
   * would cover a card. `fresh`: a new message or a new screen shape, so it may move anywhere; otherwise it moves only off a card.
   */
  place(fresh = false) {
    if (this.el.hidden) return;
    const things = this.obstacles();
    const H = innerHeight;
    const style = this.el.style;
    const rectAt = (spot) => {
      style.left = `${spot.x}px`;
      style.width = `${spot.w}px`;
      style.right = 'auto';
      style.bottom = 'auto';
      style.top = '0px';
      const hgt = Math.min(this.el.offsetHeight, H - 20);
      const y = spot.y ?? Math.max(10, spot.bottom - hgt);
      return { x: spot.x, y, w: spot.w, h: hgt };
    };
    const score = (r) => {
      let cards = 0, total = 0;
      for (const { kind, share } of coverage(r, things)) {
        if (kind === 'bar') return { cards: NEVER, total: NEVER };
        total += share * (WEIGHT[kind] ?? 0.2);
        if (WEIGHT[kind] >= 1) cards = Math.max(cards, share);
      }
      if (r.y + r.h > H - 4) total += 5;
      return { cards, total };
    };
    const choose = (compact) => {
      this.el.classList.toggle('compact', compact);
      return this.spots().map((spot, order) => { const r = rectAt(spot); return { spot, r, ...score(r), order }; })
        .sort((a, b) => (a.cards > 0) - (b.cards > 0) || a.total - b.total || a.order - b.order);
    };
    const best = choose(false);
    // The spot it's in still covers no card: it stays, unless this is a fresh look
    const current = !fresh && this.spot ? best.find((b) => b.spot.name === this.spot) : null;
    let pick = current && current.cards === 0 ? current : best[0];
    let compact = false;
    // Compact if that covers less: less of the card it covers most, or as much of it (every spot covers some card whole) but less in all
    if (pick.cards > 0 && !this.expanded) {
      const small = choose(true);
      if (small[0].cards < pick.cards || (small[0].cards === pick.cards && small[0].total < pick.total)) { pick = small[0]; compact = true; }
    }
    this.el.classList.toggle('compact', compact);
    rectAt(pick.spot);
    style.top = `${pick.r.y}px`;
    this.spot = pick.spot.name;
    this.el.dataset.spot = pick.spot.name;
  }

  /** For the play scripts: the bubble's box, and the boxes of the cards on screen (never their faces) */
  boxes() {
    const r = this.el.hidden ? null : this.el.getBoundingClientRect();
    return {
      coachRect: r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null,
      compact: this.el.classList.contains('compact'),
      cardsOnScreen: this.seenCards()
    };
  }

  /** Your turn in play: the hint button appears when hints are on (always in lessons) */
  update(game) {
    this.game = game;
    this.hintBtn.hidden = !(this.always || loadSettings().hints);
  }

  /** The advice for your turn now, from what you can see */
  advice(game = this.game) {
    const state = game?.state;
    const h0 = state?.hand;
    const hole = game?.myHole?.();
    if (!h0 || !hole || h0.toAct !== game.me) return null;
    const view = viewFor(state, game.me, hole);
    const n = Math.max(1, view.opponents);
    const est = view.street === 0 ? { equity: preflopEquity(hole[0], hole[1], n), outs: 0 } : estimate(view, 'hard', this.rng);
    const d = decide(view, COACH, 'hard', this.rng, est);
    const odds = potOdds(view.toCall, view.pot);
    const facts = [];
    facts.push(['Your hand', view.board.length >= 3 ? describe(evaluate([...hole, ...view.board])) : startingHand(hole[0], hole[1])]);
    facts.push([`Equity vs ${n}`, pct(est.equity)]);
    if (view.toCall > 0) facts.push(['Pot odds', `${pct(odds)} (call ${chipsText(view.toCall)} to win ${chipsText(view.pot + view.toCall)})`]);
    let outs = [];
    if (view.board.length === 3 || view.board.length === 4) {
      outs = countOuts(hole, view.board);
      const clean = outs.filter((o) => !o.tainted).length;
      if (outs.length) facts.push(['Outs', `${outs.length}${clean !== outs.length ? ` (${clean} clean)` : ''} ≈ ${ruleOf2And4(outs.length, view.board.length === 3 ? 2 : 1)}% by the river`]);
    }
    const fair = 1 / (n + 1);
    let move = d.move;
    if (move === 'allin') move = view.legal.bet ? 'bet' : 'raise';
    const text = {
      fold: view.toCall > 0
        ? `Fold: calling needs ${pct(odds)} and you have about ${pct(est.equity)}.`
        : 'Fold.',
      check: est.equity > fair * 1.3
        ? 'Check: you’re doing well, but betting here mostly gets better hands to continue. Let them bet.'
        : 'Check: it’s free to see the next card.',
      call: view.street === 0
        ? `Call: ${startingHand(hole[0], hole[1])} is worth seeing a flop for ${chipsText(view.toCall)}.`
        : `Call: you need ${pct(odds)} to break even, and you have about ${pct(est.equity)}.`,
      bet: `Bet ${chipsText(d.to ?? 0)}: you’re likely ahead (about ${pct(est.equity)} against ${n}), so make worse hands pay.`,
      raise: est.equity > fair * 1.4
        ? `Raise to ${chipsText(d.to ?? 0)}: you’re likely ahead (about ${pct(est.equity)} against ${n}). Make them pay to draw.`
        : `Raise to ${chipsText(d.to ?? 0)}: a raise can win the pot right now, and you have outs if called.`
    }[move] ?? '';
    return { move, to: d.to, facts, text, outs, equity: est.equity, odds };
  }

  async hint() {
    // In a lesson that wants a particular move, the hint is the lesson's
    const a = this.override ?? this.advice();
    if (!a) {
      await this.say('I’ll have a hint when it’s your turn.');
      this.hideBubble();
      return;
    }
    this.app.actions.el.querySelector(`[data-move="${a.move === 'bet' ? 'raise' : a.move}"]`)?.classList.add('pulse');
    if ((a.move === 'bet' || a.move === 'raise') && a.to) this.app.actions.setAmount(a.to);
    await this.say(a.text, { facts: a.facts, buttons: [['Got it', true]] });
    this.hideBubble();
  }
}

const factsBox = (facts) => (facts ? h('div', { class: 'facts' }, ...facts.flatMap(([k, v]) => [h('span', {}, k), h('b', {}, v)])) : null);

/** An earlier entry as it was: its words and facts; a quiz with the right answer marked and the one you chose */
function past(e) {
  const out = [...e.paras.map((t) => h('p', {}, t)), factsBox(e.facts)];
  if (e.kind === 'ask') {
    out.push(h('ul', { class: 'answers' }, e.options.map((o, i) => h('li', { class: i === e.right ? 'right' : i === e.chosen ? 'chosen' : '' },
      o, i === e.right ? ' ✓' : '', i === e.chosen && i !== e.right ? ' (your answer)' : i === e.chosen ? ' (yours)' : ''))));
  }
  return out;
}
