// Chips: 39 × 3.3 mm, edge spots and an inlay, one InstancedMesh per denomination. Each pile (a seat's stack, its bet, the pot) is an
// amount broken down greedily into denominations, in columns of at most 20. Moving chips (a bet, collecting into the pot, pushing the
// pot to the winner) flies a temporary pile from one place to the other.

import {
  CylinderGeometry, InstancedMesh, MeshStandardMaterial, CanvasTexture, SRGBColorSpace, Matrix4, Vector3, Quaternion, Euler,
  DynamicDrawUsage, Group
} from 'three';
import { CHIP_R, CHIP_H, FELT_Y } from './layout.js';
import { drawLogo, FONT } from '../cards/faces.js';
import { tween, ease } from '../render/anim.js';

export const DENOMS = [
  { value: 5000, color: '#e5731c', spot: '#fff3e0', text: '5K' },
  { value: 1000, color: '#f2c230', spot: '#06190b', text: '1K', logo: true },
  { value: 500, color: '#6a2c91', spot: '#f3e8ff', text: '500' },
  { value: 100, color: '#1e1e1e', spot: '#f2f2f2', text: '100' },
  { value: 25, color: '#2e7d3a', spot: '#f2fff2', text: '25' },
  { value: 5, color: '#b3262c', spot: '#fff1f1', text: '5' }
];
const CAPACITY = 320;
const COLUMN = 20;

/** The chips for an amount: greedy, biggest first. Amounts under 5 (odd chips from splits) round up into a 5 for display. */
export function breakdown(amount) {
  const out = [];
  let left = Math.max(0, Math.round(amount));
  for (let d = 0; d < DENOMS.length; d++) {
    const v = DENOMS[d].value;
    let n = Math.floor(left / v);
    // Keep piles readable: no more than 3 columns of the small ones
    if (d === DENOMS.length - 1 && left % v) n += 1;
    left -= Math.min(left, n * v);
    for (let k = 0; k < n; k++) out.push(d);
  }
  return out;
}

function chipTextures(d, size) {
  const side = document.createElement('canvas');
  side.width = size * 2; side.height = Math.max(8, size / 8);
  let ctx = side.getContext('2d');
  ctx.fillStyle = d.color;
  ctx.fillRect(0, 0, side.width, side.height);
  ctx.fillStyle = d.spot;
  for (let i = 0; i < 6; i++) ctx.fillRect(((i + 0.25) / 6) * side.width, 0, side.width / 6 / 2.4, side.height);
  const top = document.createElement('canvas');
  top.width = top.height = size;
  ctx = top.getContext('2d');
  const c = size / 2;
  ctx.fillStyle = d.color;
  ctx.fillRect(0, 0, size, size);
  // Edge spots continue onto the face
  ctx.fillStyle = d.spot;
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / 6) * Math.PI * 2);
    ctx.fillRect(-size * 0.05, -size * 0.5, size * 0.1, size * 0.11);
    ctx.restore();
  }
  // The inlay
  ctx.beginPath();
  ctx.arc(c, c, size * 0.31, 0, Math.PI * 2);
  ctx.fillStyle = '#f3efe2';
  ctx.fill();
  ctx.lineWidth = size * 0.02;
  ctx.strokeStyle = d.color;
  ctx.stroke();
  if (d.logo) drawLogo(ctx, c, c, size * 0.36);
  else {
    ctx.fillStyle = d.color === '#1e1e1e' ? '#1e1e1e' : d.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${size * (d.text.length > 2 ? 0.17 : 0.22)}px ${FONT}`;
    ctx.fillText(d.text, c, c + size * 0.02);
  }
  const mk = (canvas) => { const t = new CanvasTexture(canvas); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; };
  return { side: mk(side), top: mk(top) };
}

const m4 = new Matrix4();
const q = new Quaternion();
const ONE = new Vector3(1, 1, 1);

export class Chips {
  constructor(stage, quality) {
    this.stage = stage;
    this.group = new Group();
    this.group.name = 'chips';
    const geo = new CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, quality.pillows === 'full' ? 28 : 16, 1);
    this.meshes = DENOMS.map((d) => {
      const tex = chipTextures(d, quality.cardSize >= 256 ? 128 : 64);
      const sideMat = new MeshStandardMaterial({ map: tex.side, roughness: 0.42, metalness: 0 });
      const topMat = new MeshStandardMaterial({ map: tex.top, roughness: 0.38, metalness: 0 });
      const mesh = new InstancedMesh(geo, [sideMat, topMat, topMat], CAPACITY);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = quality.shadows > 0;
      mesh.receiveShadow = quality.shadows > 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    });
    // name → { x, z, amount, yaw, offset: Vector3 (while flying), seed }
    this.piles = new Map();
    this.dirty = true;
    stage.beforeFrame.add(() => this.commit());
  }

  /** Sets a pile's place and amount at once */
  setPile(name, { x, z, amount, yaw = 0 }) {
    const p = this.piles.get(name) ?? { x: 0, z: 0, amount: 0, yaw: 0, lift: new Vector3(), seed: hash(name) };
    if (x !== undefined) p.x = x;
    if (z !== undefined) p.z = z;
    if (amount !== undefined) p.amount = amount;
    p.yaw = yaw;
    this.piles.set(name, p);
    this.dirty = true;
    this.stage.request(1);
  }

  amount(name) {
    return this.piles.get(name)?.amount ?? 0;
  }

  remove(name) {
    this.piles.delete(name);
    this.dirty = true;
    this.stage.request(1);
  }

  clear(prefix) {
    for (const name of [...this.piles.keys()]) if (name.startsWith(prefix)) this.piles.delete(name);
    this.dirty = true;
    this.stage.request(1);
  }

  /** Flies `amount` from one pile to another (each { name } with its place set). Resolves on arrival. */
  async move(fromName, toName, amount, { duration = 0.45, delay = 0, lift = 0.05, group = 'chips' } = {}) {
    const from = this.piles.get(fromName), to = this.piles.get(toName);
    if (!from || !to || amount <= 0) return;
    from.amount = Math.max(0, from.amount - amount);
    const flyName = `fly:${fromName}>${toName}:${Math.random()}`;
    this.setPile(flyName, { x: from.x, z: from.z, amount });
    const fly = this.piles.get(flyName);
    const sx = from.x, sz = from.z, tx = to.x, tz = to.z;
    await tween(duration, (k, t) => {
      fly.x = sx + (tx - sx) * k;
      fly.z = sz + (tz - sz) * k;
      fly.lift.y = Math.sin(Math.PI * t) * lift;
      this.dirty = true;
    }, { delay, easing: ease.inOut, group });
    this.piles.delete(flyName);
    to.amount += amount;
    this.dirty = true;
    this.stage.request(1);
  }

  commit() {
    if (!this.dirty) return;
    this.dirty = false;
    const counts = new Array(DENOMS.length).fill(0);
    for (const pile of this.piles.values()) {
      const chips = breakdown(pile.amount);
      // Columns: one denomination per column, at most COLUMN high, laid out in a tight cluster
      const columns = [];
      for (const d of chips) {
        let col = columns.find((c) => c.d === d && c.n < COLUMN);
        if (!col) { col = { d, n: 0 }; columns.push(col); }
        col.n++;
      }
      const cos = Math.cos(pile.yaw), sin = Math.sin(pile.yaw);
      columns.forEach((col, ci) => {
        // Rows of three columns, the cluster centred on the pile's place
        const row = Math.floor(ci / 3), place = ci % 3;
        const perRow = Math.min(3, columns.length - row * 3);
        let lx = (place - (perRow - 1) / 2) * CHIP_R * 2.08;
        let lz = (row - (Math.ceil(columns.length / 3) - 1) / 2) * CHIP_R * 2.08;
        const x = pile.x + lx * cos + lz * sin, z = pile.z - lx * sin + lz * cos;
        for (let k = 0; k < col.n; k++) {
          const mesh = this.meshes[col.d];
          const i = counts[col.d];
          if (i >= CAPACITY) break;
          // A little untidiness so nothing looks machined
          const j = jitter(pile.seed + ci * 31 + k * 7);
          q.setFromEuler(new Euler(0, j * 3, 0));
          m4.compose(new Vector3(x + j * 0.0012, FELT_Y + CHIP_H * (k + 0.5) + 0.0003 + pile.lift.y, z + jitter(pile.seed + k) * 0.0012), q, ONE);
          mesh.setMatrixAt(i, m4);
          counts[col.d]++;
        }
      });
    }
    this.meshes.forEach((mesh, d) => {
      mesh.count = counts[d];
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
function jitter(n) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}
