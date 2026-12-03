// Name plates, bets and the pot as DOM elements placed from 3D anchors, reprojected only when the camera moves. Text in the DOM stays
// sharp at any resolution scale, and screen readers can reach it.

import { Vector3 } from 'three';
import { SPOTS, POT, FELT_Y, SEATS, BOARD, CARD_W } from '../table/layout.js';
import { RANKS, SUIT_SYMBOLS, rankOf, suitOf, cardWords } from '../poker/cards.js';
import { loadSettings } from '../save.js';

// Below this many CSS pixels wide, the board's cards are drawn again as flat cards over the table (an upright phone)
const SMALL_CARD_PX = 36;

const v = new Vector3();

export const chipsText = (n) => (n >= 100000 ? `${Math.round(n / 1000)}k` : n.toLocaleString('en-US'));

/** A card as a small flat card (rank over suit) */
function miniCard(c, lit = false) {
  const el = document.createElement('span');
  el.className = `mini s${suitOf(c)}${lit ? ' lit' : ''}`;
  const rank = document.createElement('b');
  rank.textContent = RANKS[rankOf(c)] === 'T' ? '10' : RANKS[rankOf(c)];
  const suit = document.createElement('i');
  suit.textContent = SUIT_SYMBOLS[suitOf(c)];
  el.append(rank, suit);
  return el;
}

export class SeatLabels {
  constructor(root, stage) {
    this.root = root;
    this.stage = stage;
    this.seats = [];
    this.bets = [];
    for (let s = 0; s < SEATS; s++) {
      const el = document.createElement('div');
      el.className = 'plate';
      el.dataset.seat = s;
      el.innerHTML = '<div class="who"><span class="name"></span><span class="tag"></span></div><div class="stack"></div><div class="act"></div><div class="cards"></div><div class="clock"><i></i></div>';
      el.hidden = true;
      root.appendChild(el);
      this.seats.push(el);
      const bet = document.createElement('div');
      bet.className = 'bet-tag';
      bet.hidden = true;
      root.appendChild(bet);
      this.bets.push(bet);
    }
    this.pot = document.createElement('div');
    this.pot.className = 'pot-tag';
    this.pot.hidden = true;
    root.appendChild(this.pot);
    this.board = document.createElement('div');
    this.board.className = 'board-tag';
    this.board.hidden = true;
    this.board.setAttribute('role', 'img');
    root.appendChild(this.board);
    this.boardCards = [];
    this.smallBoard = false;
    this.me = 0;
    stage.onCamera.add(() => this.place());
    stage.onResize.add(() => this.place());
    this.place();
  }

  setSeat(seat, info) {
    const el = this.seats[seat];
    if (!info) { el.hidden = true; return; }
    el.hidden = false;
    el.querySelector('.name').textContent = info.name;
    el.querySelector('.tag').textContent = info.tag ?? '';
    el.querySelector('.stack').textContent = info.stack === undefined ? '' : chipsText(info.stack);
    el.querySelector('.act').textContent = info.action ?? '';
    // A shown hand, as flat cards, for screens where the table's cards are too small to read
    const cards = el.querySelector('.cards');
    const key = info.shown?.join(',') ?? '';
    if (cards.dataset.key !== key) {
      cards.dataset.key = key;
      cards.replaceChildren(...(info.shown ?? []).map((c) => miniCard(c)));
    }
    el.classList.toggle('me', seat === this.me);
    for (const k of ['acting', 'folded', 'out', 'away', 'winner', 'allin', 'thinking']) el.classList.toggle(k, !!info[k]);
    if (info.color) el.style.setProperty('--seat', info.color);
  }

  /** The action clock: a bar that empties over `seconds` */
  setClock(seat, seconds) {
    for (const el of this.seats) el.querySelector('.clock i').style.transition = 'none';
    this.seats.forEach((el, s) => {
      const bar = el.querySelector('.clock i');
      el.classList.toggle('timed', s === seat && seconds > 0);
      bar.style.transform = 'scaleX(1)';
    });
    if (seat < 0 || !seconds) return;
    const bar = this.seats[seat].querySelector('.clock i');
    void bar.offsetWidth;
    bar.style.transition = `transform ${seconds}s linear`;
    bar.style.transform = 'scaleX(0)';
  }

  setBet(seat, amount) {
    const el = this.bets[seat];
    el.hidden = !(amount > 0);
    el.textContent = amount > 0 ? chipsText(amount) : '';
  }

  setPot(amount, extra = '') {
    this.pot.hidden = !(amount > 0);
    this.pot.textContent = amount > 0 ? `Pot ${chipsText(amount)}${extra}` : '';
  }

  /** The board as flat cards, shown only where the table's own are too small to read. `marked`: cards that made the winning hand. */
  setBoard(cards, marked = null) {
    this.boardCards = cards.slice();
    this.root.classList.toggle('four', !!loadSettings().fourColor);
    this.board.replaceChildren(...cards.map((c) => miniCard(c, marked?.has(c))));
    this.board.setAttribute('aria-label', `Board: ${cards.map(cardWords).join(', ')}`);
    this.board.hidden = !(cards.length && this.smallBoard);
  }

  place() {
    const { camera, width, height } = this.stage;
    const put = (el, x, y, z) => {
      v.set(x, y, z).project(camera);
      const px = (v.x * 0.5 + 0.5) * width, py = (-v.y * 0.5 + 0.5) * height;
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
      return { px, py };
    };
    for (let s = 0; s < SEATS; s++) {
      if (s === this.me) {
        // Your own plate sits at the bottom, by your cards
        this.seats[s].style.transform = '';
        this.seats[s].classList.add('mine');
      } else {
        const a = SPOTS.label(s);
        this.seats[s].classList.remove('mine');
        const { px, py } = put(this.seats[s], a.x, a.y, a.z);
        // Keep plates on screen
        const el = this.seats[s];
        const cx = Math.min(width - 60, Math.max(60, px)), cy = Math.min(height - 30, Math.max(34, py));
        el.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) translate(-50%, -50%)`;
      }
      const b = SPOTS.bet(s);
      put(this.bets[s], b.x, FELT_Y + 0.02, b.z + (s === this.me ? 0 : 0));
    }
    put(this.pot, POT.x, FELT_Y + 0.03, POT.z - 0.06);
    // How wide a board card is on screen
    v.set(BOARD.x0, FELT_Y, BOARD.z).project(camera);
    const x1 = v.x;
    v.set(BOARD.x0 + BOARD.dx, FELT_Y, BOARD.z).project(camera);
    this.smallBoard = Math.abs(v.x - x1) * 0.5 * width * (CARD_W / BOARD.dx) < SMALL_CARD_PX;
    put(this.board, BOARD.x0 + BOARD.dx * 2, FELT_Y, BOARD.z);
    this.root.classList.toggle('small-board', this.smallBoard);
    this.board.hidden = !(this.boardCards.length && this.smallBoard);
  }
}
