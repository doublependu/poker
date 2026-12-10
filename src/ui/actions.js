// The action bar: Fold / Check or Call n / Bet or Raise to n, a slider with ½ pot, ⅔ pot, pot and all-in presets, and while you wait,
// pre-actions (check/fold, call any). Keys: F folds, C checks or calls, R raises, arrows or the wheel adjust, Enter confirms. After a
// showdown the same place holds the result card: who won what, your result, Next hand (Enter, Space or N) and, with hints, Why?. In a room
// the status line sits on top of the bar, at its width, and in its place when the bar is empty.

import { h } from './dom.js';
import { chipsText } from './labels.js';

export class ActionBar {
  constructor(root) {
    this.dock = h('div', { class: 'dock' });
    this.statusEl = h('div', { class: 'status-line', hidden: true, 'data-status': '' });
    this.el = h('div', { class: 'actions', hidden: true, role: 'group', 'aria-label': 'Your action' });
    this.dock.append(this.statusEl, this.el);
    root.append(this.dock);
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

  get mode() { return this._mode; }

  set mode(m) {
    this._mode = m;
    this.dock.dataset.mode = m ?? '';
  }

  /** The room's status line (null hides it); `screen`: larger, at the bottom centre, for the table screen */
  setStatus(text, { screen = false } = {}) {
    this.statusEl.hidden = !text;
    if (text && this.statusEl.textContent !== text) this.statusEl.textContent = text;
    this.dock.classList.toggle('table-screen', !!text && screen);
  }

  hide() {
    // A result card taken away (leaving the table) lets its game go on to stop
    if (this.resolveResult) { const r = this.resolveResult; this.resolveResult = null; r('hidden'); }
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

  /**
   * The result card. `lines`: one per pot; `delta`: your result for the hand (null if you weren't in it); `why`: the explanation's
   * sentences (a Why? button shows them, or they show at once with `whyOpen`); `buttons`: [label, value, primary] in place of Next hand;
   * `note`: a line under the outcome. Resolves with 'next' or a button's value.
   */
  showResult({ lines, delta = null, why = null, whyOpen = false, buttons = null, note = null }) {
    this.mode = 'result';
    const whyBox = why?.length ? h('div', { class: 'why', hidden: !whyOpen, 'aria-live': 'polite' }, h('b', {}, 'Why'), ...why.map((l) => h('p', {}, l))) : null;
    const done = new Promise((resolve) => { this.resolveResult = resolve; });
    const pick = (value) => { const r = this.resolveResult; this.resolveResult = null; this.hide(); r?.(value); };
    const row = (buttons ?? [['Next hand', 'next', true]]).map(([label, value, primary]) => h('button', {
      class: `act-btn ${primary ? 'raise' : 'call'}`, onclick: () => pick(value), 'data-result': value, ...(value === 'next' ? { 'data-next': '' } : {})
    }, label, value === 'next' ? h('small', {}, 'Enter') : null));
    if (whyBox && !whyOpen) row.unshift(h('button', { class: 'act-btn call why-btn', 'data-why': '', onclick: (e) => { whyBox.hidden = !whyBox.hidden; e.currentTarget.setAttribute('aria-expanded', String(!whyBox.hidden)); } }, 'Why?'));
    this.el.replaceChildren(h('div', { class: 'result' },
      h('div', { class: 'outcome' }, ...lines.map((l) => h('p', {}, l)),
        delta === null ? null : h('p', { class: `delta ${delta >= 0 ? 'win' : 'loss'}` }, `You ${delta >= 0 ? '+' : '−'}${chipsText(Math.abs(delta))}`),
        note ? h('p', { class: 'note' }, note) : null),
      whyBox,
      h('div', { class: 'between' }, row)));
    this.el.hidden = false;
    this.resultPick = pick;
    if (matchMedia('(pointer: fine)').matches) this.el.querySelector('[data-next]')?.focus({ preventScroll: true });
    return done;
  }

  /** Changes the result card's note line (the room's 'Waiting for …') */
  setNote(text) {
    if (this.mode !== 'result') return;
    const outcome = this.el.querySelector('.outcome');
    let note = outcome?.querySelector('.note');
    if (!text) { note?.remove(); return; }
    if (!note && outcome) { note = h('p', { class: 'note' }); outcome.append(note); }
    if (note && note.textContent !== text) note.textContent = text;
  }

  /** Between hands or when out: a row of buttons */
  showButtons(buttons) {
    this.mode = 'buttons';
    this.el.replaceChildren(h('div', { class: 'between' }, buttons.map(([label, fn, primary]) => h('button', { class: `act-btn ${primary ? 'raise' : 'call'}`, onclick: fn }, label))));
    this.el.hidden = false;
  }

  key(e) {
    if (e.target?.tagName === 'INPUT' && e.target.type === 'text') return;
    if (this.mode === 'result' && !e.ctrlKey && !e.metaKey && !e.altKey && this.el.querySelector('[data-next]')) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        this.resultPick?.('next');
      }
      return;
    }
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
