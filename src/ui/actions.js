// The action bar: Fold / Check or Call n / Bet or Raise to n, a slider with ½ pot, ⅔ pot, pot and all-in presets, and while you wait,
// pre-actions (check/fold, call any). Keys: F folds, C checks or calls, R raises, arrows or the wheel adjust, Enter confirms.

import { h } from './dom.js';
import { chipsText } from './labels.js';

export class ActionBar {
  constructor(root) {
    this.el = h('div', { class: 'actions', hidden: true, role: 'group', 'aria-label': 'Your action' });
    root.append(this.el);
    this.resolve = null;
    this.pre = null;
    this.legal = null;
    this.amount = 0;
    window.addEventListener('keydown', (e) => this.key(e));
    this.el.addEventListener('wheel', (e) => {
      if (!this.legal?.canRaise) return;
      e.preventDefault();
      this.nudge(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  hide() {
    this.el.hidden = true;
    this.el.replaceChildren();
    this.legal = null;
    this.mode = null;
  }

  /** Your turn: resolves with { move, to? } */
  ask(legal, { pot, bb, sb, highlight = null, allow = null }) {
    this.legal = legal;
    this.ctx = { pot, bb, sb };
    this.mode = 'turn';
    this.allow = allow;
    this.unit = Math.max(1, sb);
    this.amount = legal.minTo;
    const foldBtn = h('button', { class: 'act-btn fold', onclick: () => this.choose({ move: 'fold' }), 'data-move': 'fold' }, 'Fold', h('small', {}, 'F'));
    const callBtn = legal.check
      ? h('button', { class: 'act-btn call', onclick: () => this.choose({ move: 'check' }), 'data-move': 'check' }, 'Check', h('small', {}, 'C'))
      : h('button', { class: 'act-btn call', onclick: () => this.choose({ move: 'call' }), 'data-move': 'call' }, legal.call >= legal.maxTo - legal.myBet ? 'All in' : 'Call', h('small', {}, chipsText(legal.call)));
    this.raiseBtn = h('button', { class: 'act-btn raise', onclick: () => this.choose(this.raiseMove()), disabled: !legal.canRaise, 'data-move': 'raise' });
    const rows = [h('div', { class: 'main' }, foldBtn, callBtn, this.raiseBtn)];
    if (legal.canRaise && legal.maxTo > legal.minTo) {
      this.slider = h('input', { type: 'range', min: legal.minTo, max: legal.maxTo, step: this.unit, value: legal.minTo, 'aria-label': 'Bet size' });
      this.slider.addEventListener('input', () => this.setAmount(Number(this.slider.value)));
      const presets = [['½ pot', 0.5], ['⅔ pot', 2 / 3], ['Pot', 1], ['All in', Infinity]];
      rows.unshift(
        h('div', { class: 'sizer' }, presets.map(([label, f]) => {
          const to = this.potSize(f);
          return h('button', { onclick: () => this.setAmount(to), disabled: to < legal.minTo && f !== Infinity, 'data-preset': label }, label);
        })),
        h('div', { class: 'slider-row' },
          h('button', { onclick: () => this.nudge(-1), 'aria-label': 'Less' }, '−'), this.slider, h('button', { onclick: () => this.nudge(1), 'aria-label': 'More' }, '+'))
      );
    }
    this.el.replaceChildren(...rows);
    this.el.hidden = false;
    this.setAmount(legal.minTo);
    if (highlight) this.el.querySelector(`[data-move="${highlight}"]`)?.classList.add('pulse');
    if (allow) for (const b of this.el.querySelectorAll('.act-btn')) b.disabled = b.disabled || !allow.includes(b.dataset.move);
    // A pre-action chosen while waiting applies now, if it still can
    const pre = this.pre;
    this.pre = null;
    if (pre === 'checkfold') return Promise.resolve(legal.check ? { move: 'check' } : { move: 'fold' });
    if (pre === 'callany') return Promise.resolve(legal.check ? { move: 'check' } : { move: 'call' });
    return new Promise((resolve) => { this.resolve = resolve; });
  }

  potSize(fraction) {
    const { legal, ctx } = this;
    if (fraction === Infinity) return legal.maxTo;
    const to = legal.bet ? ctx.pot * fraction : legal.currentBet + (ctx.pot + legal.toCall) * fraction;
    return this.clamp(Math.round(to / this.unit) * this.unit);
  }

  clamp(x) {
    return Math.min(this.legal.maxTo, Math.max(this.legal.minTo, x));
  }

  setAmount(to) {
    if (!this.legal) return;
    this.amount = this.clamp(to);
    if (this.slider) this.slider.value = this.amount;
    const allIn = this.amount === this.legal.maxTo;
    this.raiseBtn.replaceChildren(allIn ? 'All in' : this.legal.bet ? 'Bet' : 'Raise to', h('small', {}, chipsText(this.amount)));
  }

  nudge(dir) {
    if (!this.legal?.canRaise) return;
    const big = this.amount > 20 * this.ctx.bb ? this.ctx.bb : this.unit;
    this.setAmount(this.amount + dir * big);
  }

  raiseMove() {
    return { move: this.legal.bet ? 'bet' : 'raise', to: this.amount };
  }

  choose(action) {
    if (!this.resolve) return;
    if (this.allow && !this.allow.includes(action.move === 'bet' ? 'raise' : action.move) && !this.allow.includes(action.move)) return;
    const r = this.resolve;
    this.resolve = null;
    this.hide();
    r(action);
  }

  /** While others act: check/fold and call any, as toggles */
  showPre(canCheckNow) {
    if (this.mode === 'turn') return;
    this.mode = 'pre';
    const toggle = (name, label) => h('button', {
      'aria-pressed': this.pre === name ? 'true' : 'false', 'data-pre': name,
      onclick: (e) => { this.pre = this.pre === name ? null : name; this.showPre(canCheckNow); e.currentTarget.blur(); }
    }, label);
    this.el.replaceChildren(h('div', { class: 'pre' }, toggle('checkfold', canCheckNow ? 'Check / Fold' : 'Fold'), toggle('callany', 'Call any')));
    this.el.hidden = false;
  }

  clearPre() {
    this.pre = null;
    if (this.mode === 'pre') this.hide();
  }

  /** Between hands or when out: a row of buttons */
  showButtons(buttons) {
    this.mode = 'buttons';
    this.el.replaceChildren(h('div', { class: 'between' }, buttons.map(([label, fn, primary]) => h('button', { class: `act-btn ${primary ? 'raise' : 'call'}`, onclick: fn }, label))));
    this.el.hidden = false;
  }

  key(e) {
    if (e.target?.tagName === 'INPUT' && e.target.type === 'text') return;
    if (this.mode !== 'turn' || !this.legal || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'f') this.choose({ move: 'fold' });
    else if (k === 'c' || k === 'k') this.choose(this.legal.check ? { move: 'check' } : { move: 'call' });
    else if (k === 'r' || k === 'b') { if (this.legal.canRaise) this.choose(this.raiseMove()); }
    else if (k === 'arrowup' || k === 'arrowright') { this.nudge(1); e.preventDefault(); }
    else if (k === 'arrowdown' || k === 'arrowleft') { this.nudge(-1); e.preventDefault(); }
    else return;
  }
}
