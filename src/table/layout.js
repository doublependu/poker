// Where everything sits, in metres, with the felt's centre at the origin and its surface at FELT_Y. You sit at seat 0, on the near
// long side (+z, towards the camera). Seats go clockwise seen from above, which is the way the action moves: seat 1 is on your left.

export const FELT_Y = 0.76;
export const FELT = { a: 0.86, b: 0.5, power: 2.5 }; // a superellipse: half-length, half-width, squareness
export const RAIL_WIDTH = 0.11;
export const SEATS = 6;

export const CARD_W = 0.0635;
export const CARD_H = 0.0889;
export const CARD_T = 0.0003;
export const CHIP_R = 0.0195;
export const CHIP_H = 0.0033;

/** A point on the felt's edge at parameter t (0-1, clockwise from seat 0's place), and the inward normal there */
export function edge(t) {
  const theta = t * Math.PI * 2;
  const s = Math.sin(theta), c = Math.cos(theta);
  const e = 2 / FELT.power;
  const x = -FELT.a * Math.sign(s) * Math.abs(s) ** e;
  const z = FELT.b * Math.sign(c) * Math.abs(c) ** e;
  // The normal from the gradient of |x/a|^p + |z/b|^p
  const p = FELT.power;
  let nx = (Math.sign(x) * p * Math.abs(x / FELT.a) ** (p - 1)) / FELT.a;
  let nz = (Math.sign(z) * p * Math.abs(z / FELT.b) ** (p - 1)) / FELT.b;
  const len = Math.hypot(nx, nz) || 1;
  nx /= len; nz /= len;
  return { x, z, nx: -nx, nz: -nz };
}

// Seats spaced evenly by length round the edge
const SAMPLES = 720;
const lengths = [0];
{
  let prev = edge(0);
  for (let i = 1; i <= SAMPLES; i++) {
    const p = edge(i / SAMPLES);
    lengths.push(lengths[i - 1] + Math.hypot(p.x - prev.x, p.z - prev.z));
    prev = p;
  }
}
export const PERIMETER = lengths[SAMPLES];
export function tAtLength(l) {
  const target = ((l % PERIMETER) + PERIMETER) % PERIMETER;
  let lo = 0, hi = SAMPLES;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lengths[mid] < target) lo = mid; else hi = mid; }
  const f = (target - lengths[lo]) / Math.max(1e-9, lengths[hi] - lengths[lo]);
  return (lo + f) / SAMPLES;
}

// Whose seat is drawn nearest the camera. Offline it's seat 0; in a room it's yours, so every player sees the table from their own chair.
let viewSeat = 0;
export const setViewSeat = (seat) => { viewSeat = seat >= 0 ? seat : 0; };
export const getViewSeat = () => viewSeat;
/** A seat's place round the table on screen: 0 nearest you, then clockwise */
export const toVisual = (seat, size = SEATS) => (((seat - viewSeat) % size) + size) % size;

export const seatT = (seat, size = SEATS) => tAtLength((toVisual(seat, size) / size) * PERIMETER);
/** A place by its position on screen (0 = nearest you), whoever sits there */
export const visualSpot = (place, inset, side = 0) => seatSpot((place + viewSeat) % SEATS, inset, side);

/** A spot `inset` metres in from the edge at seat `seat`, moved `side` metres along the edge (to the player's right is +) */
export function seatSpot(seat, inset, side = 0, size = SEATS) {
  const t = seatT(seat, size);
  const e = edge(t);
  // The edge's tangent this way round is the player's right as they face the middle
  const tx = -e.nz, tz = e.nx;
  return { x: e.x + e.nx * inset + tx * side, y: FELT_Y, z: e.z + e.nz * inset + tz * side, facing: Math.atan2(-e.nx, -e.nz) };
}

export const SPOTS = {
  hole: (seat) => seatSpot(seat, 0.2),
  stack: (seat) => seatSpot(seat, 0.12, 0.13),
  bet: (seat) => seatSpot(seat, 0.3),
  button: (seat) => seatSpot(seat, 0.24, -0.12),
  chair: (seat) => seatSpot(seat, -0.42),
  label: (seat) => { const s = seatSpot(seat, -0.16); return { ...s, y: FELT_Y + 0.2 }; }
};

// The board and shown hands are drawn 1.25× real size, for reading; the board's slots are spaced to suit
export const READ_SCALE = 1.25;
/** The texture layer of the card back, after the 52 faces */
export const BACK_LAYER = 52;
export const BOARD = { x0: -0.176, dx: 0.088, z: 0.0 };
export const POT = { x: 0, z: -0.15 };
export const DECK = { x: -0.3, z: 0.12 };
export const BURN = { x: -0.22, z: 0.13 };
export const MUCK = { x: 0.28, z: 0.12 };
export const TARGET = { x: 0, y: FELT_Y, z: 0 };

export const boardSpot = (i) => ({ x: BOARD.x0 + BOARD.dx * i, y: FELT_Y, z: BOARD.z });
