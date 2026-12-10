// Name plates, bets and the pot as DOM elements placed from 3D anchors, reprojected only when the camera moves. Text in the DOM stays
// sharp at any resolution scale, and screen readers can reach it. While zoomed, a seat whose plate would fall off screen gets a small chip
// at the screen's edge instead, with its name, stack and an arrow towards it.

import { Vector3 } from 'three';
import { SPOTS, POT, FELT_Y, SEATS, BOARD, CARD_H, READ_SCALE } from '../table/layout.js';
import { INDEX_SHARE } from '../cards/faces.js';
import { RANKS, SUIT_SYMBOLS, rankOf, suitOf, cardWords } from '../poker/cards.js';
import { loadSettings } from '../save.js';

// When a board card's corner index would be under this many CSS pixels tall, the board is drawn again as flat cards over the table (an
// upright phone, the table screen's wide view)
const SMALL_INDEX_PX = 10;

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
      el.innerHTML = '<i class="arrow"></i><div class="who"><span class="name"></span><span class="tag"></span></div><div class="stack"></div><div class="act"></div><div class="cards"></div><div class="clock"><i></i></div>';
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

  /** The action clock: a bar that stays full for `delay` seconds, then empties over `seconds` */
  setClock(seat, seconds, delay = 0) {
    for (const el of this.seats) el.querySelector('.clock i').style.transition = 'none';
    this.seats.forEach((el, s) => {
      const bar = el.querySelector('.clock i');
      el.classList.toggle('timed', s === seat && seconds > 0);
      bar.style.transform = 'scaleX(1)';
    });
    if (seat < 0 || !seconds) return;
    const bar = this.seats[seat].querySelector('.clock i');
    void bar.offsetWidth;
    bar.style.transition = `transform ${seconds}s linear ${Math.max(0, delay)}s`;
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
    this.placeBoard();
  }

  /**
   * The flat board over the table's, moved as far as it takes to stay on screen and off your plate. It's wider than the cards it stands
   * for, and when the camera frames a showdown the board's middle can sit near an edge, or just above your cards, by your plate.
   */
  placeBoard() {
    const at = this.boardAt;
    if (!at || this.board.hidden) return;
    const hw = this.board.offsetWidth / 2, hh = this.board.offsetHeight / 2, pad = 6, width = this.stage.width;
    const fit = width > 2 * (hw + pad);
    let x = fit ? Math.min(width - pad - hw, Math.max(pad + hw, at.px)) : at.px;
    let y = at.py;
    // Your plate (fixed at the bottom left on a phone): the board goes right of it, or above it where there's no room
    const mine = this.seats[this.me];
    if (mine?.classList.contains('mine') && !mine.hidden) {
      const o = this.root.getBoundingClientRect(), m = mine.getBoundingClientRect();
      const top = m.top - o.top, bottom = m.bottom - o.top, right = m.right - o.left;
      if (m.width && y + hh > top - pad && y - hh < bottom + pad && x - hw < right + pad) {
        if (right + pad + 2 * hw + pad <= width) x = right + pad + hw;
        else y = top - pad - hh;
      }
    }
    this.board.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  /**
   * What plates keep clear of, in the labels' coordinates: the p3p2 badge in a room (while it's the small pill in the corner, not its
   * open panel), which pushes a plate down, and the dock (the status line and the action bar), which pushes it up
   */
  keepOut() {
    const o = this.root.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    const box = (r, push) => ({ left: r.left - o.left, top: r.top - o.top, right: r.right - o.left, bottom: r.bottom - o.top, push });
    const out = [];
    const badge = document.querySelector('p3p2-panel')?.getBoundingClientRect();
    if (badge?.width && badge.height < 90 && badge.width < 240) out.push(box(badge, 'down'));
    for (const el of document.querySelectorAll('.dock > :not([hidden])')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) out.push(box(r, 'up'));
    }
    return out;
  }

  place() {
    const { camera, width, height } = this.stage;
    // The dock grows and shrinks as the status line and the action bar come and go: plates move with it
    const dock = !this.dockSeen && typeof ResizeObserver === 'function' && document.querySelector('.dock');
    if (dock) { this.dockSeen = true; new ResizeObserver(() => this.place()).observe(dock); }
    const keepOut = this.keepOut();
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
        // Keep plates on screen; while zoomed, one whose seat is off screen becomes an edge chip pointing at it
        const el = this.seats[s];
        const zoomed = (this.stage.viewControl?.z ?? 1) > 1.03;
        const off = px < 0 || px > width || py < 0 || py > height;
        el.classList.toggle('edge', zoomed && off);
        const mx = zoomed && off ? 46 : 60, my = zoomed && off ? 24 : 30;
        const cx = Math.min(width - mx, Math.max(mx, px));
        let cy = Math.min(height - my, Math.max(my + 4, py));
        if (zoomed && off) {
          // Clear of the corner buttons (pause and zoom on the right, p3p2 on the left) and of your own plate
          if (cx > width - 130) cy = Math.max(cy, 140);
          else if (cx < 130) cy = Math.max(cy, 84);
          const mine = this.seats[this.me]?.getBoundingClientRect?.();
          if (mine?.width && cx < mine.right + 46 && cy > mine.top - 26) cy = mine.top - 28;
        }
        // Every plate clear of the p3p2 badge (moved down below it) and of the dock (moved up above it)
        if (keepOut.length && !el.hidden) {
          const hw = el.offsetWidth / 2, hh = el.offsetHeight / 2, pad = 6;
          for (const k of keepOut) {
            if (cx - hw < k.right + pad && cx + hw > k.left - pad && cy - hh < k.bottom + pad && cy + hh > k.top - pad) cy = k.push === 'down' ? k.bottom + pad + hh : k.top - pad - hh;
          }
        }
        el.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) translate(-50%, -50%)`;
        if (zoomed && off) el.style.setProperty('--arrow', `${Math.atan2(py - cy, px - cx).toFixed(3)}rad`);
      }
      const b = SPOTS.bet(s);
      const bp = put(this.bets[s], b.x, FELT_Y + 0.02, b.z);
      this.bets[s].classList.toggle('off', bp.px < 0 || bp.px > width || bp.py < 0 || bp.py > height);
    }
    put(this.pot, POT.x, FELT_Y + 0.03, POT.z - 0.06);
    // How tall a board card's corner index is on screen
    const mid = BOARD.x0 + BOARD.dx * 2, half = (CARD_H * READ_SCALE) / 2;
    v.set(mid, FELT_Y, BOARD.z - half).project(camera);
    const y1 = v.y;
    v.set(mid, FELT_Y, BOARD.z + half).project(camera);
    this.indexPx = Math.abs(v.y - y1) * 0.5 * height * INDEX_SHARE;
    this.smallBoard = this.indexPx < SMALL_INDEX_PX;
    this.boardAt = put(this.board, BOARD.x0 + BOARD.dx * 2, FELT_Y, BOARD.z);
    this.root.classList.toggle('small-board', this.smallBoard);
    this.board.hidden = !(this.boardCards.length && this.smallBoard);
    this.placeBoard();
  }
}
