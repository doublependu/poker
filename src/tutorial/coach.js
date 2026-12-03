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

export class Coach {
  constructor(app) {
    this.app = app;
    this.el = h('aside', { class: 'coach', hidden: true, 'aria-live': 'polite', 'data-coach': '' });
    this.hintBtn = h('button', { class: 'corner-btn hint-btn', hidden: true, 'aria-label': 'Hint from the coach', 'data-hint': '', onclick: () => this.hint() }, '?');
    app.ui.append(this.el, this.hintBtn);
    this.rng = cryptoRng();
    this.pending = null;
    this.game = null;
    this.always = false; // lessons: the hint button stays whatever the setting
  }

  /** Pip says something. buttons: [[label, primary]], resolves with the index pressed. */
  say(text, { buttons = [['Next', true]], facts = null, extra = null } = {}) {
    this.pending?.(-1);
    const paras = (Array.isArray(text) ? text : [text]).map((t) => h('p', {}, t));
    return new Promise((resolve) => {
      this.pending = resolve;
      const done = (i) => { if (this.pending === resolve) this.pending = null; resolve(i); };
      this.el.replaceChildren(...[
        h('div', { class: 'who' }, h('i'), 'Pip'),
        ...paras,
        facts ? h('div', { class: 'facts' }, ...facts.flatMap(([k, v]) => [h('span', {}, k), h('b', {}, v)])) : null,
        extra,
        buttons.length ? h('div', { class: 'row end' }, buttons.map(([label, primary], i) => h('button', {
          class: primary ? 'btn' : 'chip-btn', 'data-coach-btn': i, onclick: () => done(i)
        }, label))) : null
      ].filter(Boolean));
      this.el.hidden = false;
      if (!buttons.length) done(0);
    });
  }

  /** A question with several answers: resolves with the index chosen */
  ask(text, options, { facts = null } = {}) {
    this.pending?.(-1);
    return new Promise((resolve) => {
      this.pending = resolve;
      this.el.replaceChildren(...[
        h('div', { class: 'who' }, h('i'), 'Pip'),
        ...(Array.isArray(text) ? text : [text]).map((t) => h('p', {}, t)),
        facts ? h('div', { class: 'facts' }, ...facts.flatMap(([k, v]) => [h('span', {}, k), h('b', {}, v)])) : null,
        h('div', { class: 'quiz' }, options.map((o, i) => h('button', { class: 'chip-btn', 'data-answer': i, onclick: () => { this.pending = null; resolve(i); } }, o)))
      ].filter(Boolean));
      this.el.hidden = false;
    });
  }

  hide() {
    this.el.hidden = true;
    this.hintBtn.hidden = true;
    this.pending?.(-1);
    this.pending = null;
  }

  hideBubble() {
    this.el.hidden = true;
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
