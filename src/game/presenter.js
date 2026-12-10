// Turns the rules engine's events into what you see and hear: chips sliding, cards dealt and turned, name plates, the announcements for
// screen readers. Every mode (offline, lessons, multiplayer) presents through this, so they look the same.

import { describe, evaluate, bestFive } from '../poker/evaluate.js';
import { explainShowdown } from '../poker/explain.js';
import { cardWords } from '../poker/cards.js';
import { STREETS } from '../poker/table.js';
import { announce } from '../ui/dom.js';
import { chipsText } from '../ui/labels.js';
import { wait } from '../render/anim.js';
import { dealOrder } from '../poker/dealer.js';

const MOVE_TEXT = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise' };

export class Presenter {
  constructor({ view, sound = () => {}, me = 0, rng, onEvent = null }) {
    this.view = view;
    this.labels = view.labels;
    this.sound = sound;
    this.me = me;
    this.rng = rng;
    this.lastAction = {};
    this.names = {};
    this.colors = {};
    this.tags = {};
    this.onEvent = onEvent;
    this.winners = new Set();
    this.labels.me = me;
  }

  name(seat) {
    return seat === this.me ? 'You' : this.names[seat] ?? `Seat ${seat + 1}`;
  }

  /** The plates from the state */
  refresh(state, { thinking = -1, away = new Set() } = {}) {
    const h = state.hand;
    const live = h && h.phase !== 'done';
    for (let s = 0; s < state.size; s++) {
      const p = state.seats[s];
      if (!p) { this.labels.setSeat(s, null); this.labels.setBet(s, 0); continue; }
      this.names[s] ??= p.name;
      this.labels.setSeat(s, {
        name: s === this.me ? 'You' : p.name,
        tag: this.tags[s] ?? '',
        stack: p.stack,
        action: this.lastAction[s] ?? (p.out ? (p.stack > 0 ? 'Sitting out' : 'Out') : ''),
        acting: live && h.phase === 'bet' && h.toAct === s,
        thinking: thinking === s,
        folded: live && h.inHand[s] && h.folded[s],
        out: p.out || (live && !h.inHand[s]),
        allin: live && h.allIn[s],
        winner: this.winners.has(s),
        away: away.has(s),
        color: this.colors[s],
        shown: h && s !== this.me ? h.shown[s] : null
      });
      this.labels.setBet(s, live ? h.bets[s] : 0);
    }
    const pot = live ? h.committed.reduce((a, b) => a + b, 0) - h.bets.reduce((a, b) => a + b, 0) : 0;
    this.labels.setPot(pot);
  }

  /**
   * Plays a batch of events from one action. `ctx`: { state (after), myHole (your two cards or null), skipShuffle }.
   * The deal happens after the blinds of a hand's first batch.
   */
  async present(events, ctx) {
    const { state } = ctx;
    let dealPending = false;
    for (const e of events) {
      if (dealPending && e.type !== 'blind') { dealPending = false; await this.deal(ctx); }
      this.onEvent?.(e);
      switch (e.type) {
        case 'handStart': {
          this.lastAction = {};
          this.winners.clear();
          this.view.clearGlow();
          // The start of a hand brings the camera home, so you see the shuffle and the deal
          this.view.showdownCamera(false);
          this.labels.setBoard([]);
          this.labels.setPot(0);
          this.refresh(ctx.before ?? state);
          const button = this.view.moveButton(e.button, true);
          if (!ctx.noShuffle) await this.view.shuffle(this.rng);
          await button;
          dealPending = true;
          break;
        }
        case 'blind':
          this.lastAction[e.seat] = e.blind === 'sb' ? `Small blind ${chipsText(e.amount)}` : `Big blind ${chipsText(e.amount)}`;
          await this.view.bet(e.seat, e.amount);
          break;
        case 'turn':
          break;
        case 'act': {
          const allIn = e.allIn && e.move !== 'fold' && e.move !== 'check';
          const amount = e.move === 'call' ? e.amount : e.move === 'bet' || e.move === 'raise' ? e.bet : 0;
          this.lastAction[e.seat] = allIn ? `All in ${chipsText(e.bet)}` : `${MOVE_TEXT[e.move]}${amount ? ` ${chipsText(amount)}` : ''}`;
          const verb = e.move === 'raise' ? `raises to ${e.bet}` : e.move === 'bet' ? `bets ${e.bet}` : e.move === 'call' ? `calls ${e.amount}` : `${e.move}s`;
          announce(`${this.name(e.seat)} ${verb}${allIn ? ', all in' : ''}`);
          this.sound(e.move === 'fold' ? 'fold' : e.move === 'check' ? 'check' : 'chip');
          this.refresh(state);
          if (e.move === 'fold') await this.view.fold(e.seat);
          else if (e.put > 0) await this.view.bet(e.seat, e.put);
          break;
        }
        case 'return':
          await this.view.returnBet(e.seat, e.amount);
          break;
        case 'collect':
          await wait(0.15);
          await this.view.collect(e.bets);
          for (const k of Object.keys(this.lastAction)) if (!/^(Fold|All in)/.test(this.lastAction[k])) delete this.lastAction[k];
          break;
        case 'street': {
          // An all-in runout (nobody left to bet): the turn and river are squeezed
          const h = state.hand;
          const alive = h ? h.inHand.filter((x, s) => x && !h.folded[s]) : [];
          const free = h ? h.inHand.filter((x, s) => x && !h.folded[s] && !h.allIn[s]).length : 2;
          await this.view.dealBoard(e.cards, { squeeze: e.cards.length === 1 && alive.length >= 2 && free <= 1 });
          announce(`${STREETS[e.street]}: ${e.cards.map(cardWords).join(', ')}`);
          break;
        }
        case 'show': {
          await this.view.reveal(e.seat, e.cards);
          const board = state.hand?.board ?? [];
          const all = [...e.cards, ...board];
          if (all.length >= 5) this.lastAction[e.seat] = describe(evaluate(all));
          announce(`${this.name(e.seat)} shows ${e.cards.map(cardWords).join(' and ')}`);
          break;
        }
        case 'muck':
          this.lastAction[e.seat] = 'Mucks';
          await this.view.fold(e.seat);
          break;
        case 'showdown': {
          // Every hand still in: the event's order lists only those yet to show, and an all-in turned the others up already
          const h = state.hand;
          await this.view.showdownCamera(true, h ? h.inHand.map((x, s) => (x && !h.folded[s] ? s : -1)).filter((s) => s >= 0) : e.order);
          break;
        }
        case 'win': {
          const h = state.hand;
          for (let s = 0; s < e.won.length; s++) if (e.won[s] > 0) this.winners.add(s);
          if (!e.byFolds) {
            for (const pot of e.pots) for (const w of pot.winners) {
              const cards = h.shown[w];
              if (cards) this.view.highlight(bestFive([...cards, ...h.board]), w);
            }
            // Hands that won nothing dim, so the winners stand out
            this.view.dimSeats(Object.keys(e.scores).map(Number).filter((s) => !(e.won[s] > 0)));
          }
          const lines = [];
          e.won.forEach((w, s) => {
            if (w <= 0) return;
            const score = e.scores?.[s];
            this.lastAction[s] = `Wins ${chipsText(w)}`;
            lines.push(`${this.name(s)} win${s === this.me ? '' : 's'} ${w}${score !== undefined ? ` with ${describe(score).toLowerCase()}` : ''}`);
          });
          announce(lines.join('. '));
          this.ctxWinText = lines.join(' · ');
          this.refresh(state);
          this.sound(e.won[this.me] > 0 ? 'win' : 'chips');
          await this.view.push(e.won);
          break;
        }
        case 'handEnd':
          this.view.syncChips(state);
          if (state.hand && !state.hand.result?.byFolds && !state.hand.voided) await wait(0.6);
          break;
        case 'void':
          this.lastAction = {};
          announce('Hand cancelled: every bet goes back');
          break;
        case 'sit':
        case 'leave':
        case 'rebuy':
          // Someone sat down, left or bought in again: their pile, which nothing else sets until a hand ends
          this.view.syncStack(e.seat, state);
          break;
        default:
          break;
      }
    }
    if (dealPending) await this.deal(ctx);
    this.refresh(state);
  }

  async deal(ctx) {
    const order = dealOrder(ctx.state);
    await this.view.deal(order, ctx.myHole ?? null);
    this.refresh(ctx.state);
  }

  /** After a showdown: a line per pot for the result card, and why it went that way. `mine`: your two cards, if you mucked them */
  outcome(state, mine = null) {
    const h = state.hand;
    const r = h?.result;
    if (!r || r.byFolds) return { lines: [], why: [], deciding: [], hands: {} };
    const who = (s) => this.name(s);
    const winsWord = (ws) => (ws.length === 1 && ws[0] !== this.me ? 'wins' : 'win');
    const lines = r.pots.map((pot, k) => {
      const names = pot.winners.map(who);
      const hand = pot.score !== null && pot.score !== undefined ? ` with ${describe(pot.score).toLowerCase()}` : '';
      const label = r.pots.length === 1 ? '' : k === 0 ? 'Main pot: ' : r.pots.length > 2 ? `Side pot ${k}: ` : 'Side pot: ';
      if (pot.winners.length > 1) return `${label}${names.join(' and ')} split ${chipsText(pot.amount)}${hand}`;
      return `${label}${names[0]} ${winsWord(pot.winners)} ${chipsText(pot.amount)}${hand}`;
    });
    const { lines: why, deciding, hands } = explainShowdown({
      board: h.board, shown: Object.fromEntries(h.shown.map((c, s) => [s, c]).filter(([, c]) => c)), mucked: h.mucked,
      pots: r.pots, button: h.button, size: state.size
    }, { name: who, me: this.me, mine });
    return { lines, why, deciding, hands };
  }

  async endHandCamera() {
    await this.view.showdownCamera(false);
  }
}
