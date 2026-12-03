// Pillows in a loose ring round the play area, where the table's rail used to be. A floor cushion at each other seat takes that player's
// colour (the same as their name plate), so the cushions show who sits where; throw pillows, lumbar pillows and round poufs sit between
// them in a warm palette that stands out on cream. The ring opens at your seat, so nothing comes between you and the cards; on the
// table screen, which sees every seat from above, it closes. The arrangement comes from a fixed seed: casual, but the same every time.
// Each kind is one instanced mesh with a colour per instance: four draw calls that never move.

import {
  BufferGeometry, Float32BufferAttribute, LatheGeometry, InstancedMesh, MeshStandardMaterial, MeshPhysicalMaterial, Matrix4, Vector2,
  Vector3, Quaternion, Euler, Color, Group
} from 'three';
import { edge, FELT_Y, SEATS, PERIMETER, tAtLength, toVisual } from './layout.js';
import { linenNormalMap } from '../cards/material.js';

export const OATMEAL = '#cbbd9f';
const PALETTE = ['#c25a32', '#d99a14', '#6f8f5a', '#1f6f78', '#c97f78', '#283a63', '#2f8f4e'];

/**
 * A pillow: two sheets sewn at the edge, puffed in the middle, the corners pinched in. Half sizes hx, hz; thickness t; `tuft` dips the
 * middle of the top for a button; `flat` (0-1) makes the top boxier, as a floor cushion is. Lies on y = 0.
 */
function pillowGeometry({ hx, hz, t, n, tuft = 0, flat = 0, pinch = 0.06 }) {
  const pos = [], uv = [], index = [], ao = [];
  const seam = t * 0.36;
  const power = 0.42 - flat * 0.27;
  for (const top of [true, false]) {
    const base = pos.length / 3;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
        const puff = ((1 - u * u) * (1 - v * v)) ** power;
        // The square's corners rounded (a superellipse), the sides pulled in a little by the stuffing
        const m = Math.max(Math.abs(u), Math.abs(v));
        const round = m > 0 ? m / (Math.abs(u / m) ** 5 + Math.abs(v / m) ** 5) ** 0.2 / m : 1;
        const x = u * round * hx * (1 - pinch * v * v), z = v * round * hz * (1 - pinch * u * u);
        let y;
        if (top) {
          const r2 = (u * u + v * v) / 0.05;
          y = seam + (t - seam) * puff * (1 - tuft * Math.exp(-r2));
        } else {
          y = seam * (1 - puff ** 0.5);
        }
        pos.push(x, y, z);
        uv.push(i / n, j / n);
        // Baked shade: darker towards the seam and underneath, so the shape reads under flat light
        const shade = top ? 0.62 + 0.38 * puff ** 0.6 : 0.5 + 0.12 * (1 - puff);
        ao.push(shade, shade, shade);
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
        if (top) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(ao, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A round pouf: a short drum with a bulging side and a domed top */
function poufGeometry({ r, t, n }) {
  const pts = [new Vector2(0, 0)];
  const steps = Math.max(4, Math.round(n / 2));
  for (let k = 0; k <= steps; k++) {
    const a = k / steps;
    pts.push(new Vector2(r * (0.92 + Math.sin(a * Math.PI) * 0.08), a * t * 0.82));
  }
  for (let k = 1; k <= steps; k++) {
    const a = k / steps;
    pts.push(new Vector2(r * Math.cos((a * Math.PI) / 2) * 0.98, t * 0.82 + Math.sin((a * Math.PI) / 2) * t * 0.18));
  }
  const g = new LatheGeometry(pts, n * 2);
  const y = g.attributes.position;
  const ao = [];
  for (let i = 0; i < y.count; i++) {
    const h = y.getY(i) / t;
    const shade = 0.55 + 0.45 * Math.min(1, h * 1.3);
    ao.push(shade, shade, shade);
  }
  g.setAttribute('color', new Float32BufferAttribute(ao, 3));
  return g;
}

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A place round the ring: `place` is a visual seat position (0 = yours, then clockwise) and may be fractional */
function ringSpot(place, out) {
  const t = tAtLength((place / SEATS) * PERIMETER);
  const e = edge(t);
  return { x: e.x - e.nx * out, z: e.z - e.nz * out, facing: Math.atan2(-e.nx, -e.nz), nx: e.nx, nz: e.nz };
}

/**
 * The arrangement, from a fixed seed. Kinds: 0 floor cushion, 1 throw pillow, 2 lumbar, 3 pouf. `seat`: the visual place a floor cushion
 * marks. `closedOnly`: only when the ring closes (the table screen).
 */
export function arrangement(low = false) {
  const rand = rng(1717);
  const jitter = (k) => (rand() - 0.5) * 2 * k;
  const items = [];
  for (let place = 0; place < SEATS; place++) {
    const s = ringSpot(place + jitter(0.03), 0.29 + jitter(0.02));
    items.push({ kind: 0, seat: place, closedOnly: place === 0, ...s, yaw: s.facing + jitter(0.12), scale: 1 + jitter(0.05), lean: 0 });
  }
  // Between seats. Beside you the ring is open (a throw pillow each side only when it closes); along the sides a throw pillow leans
  // outwards behind a lumbar; at the far corners, the ends of the long sides, a pouf sits behind a throw pillow.
  for (let place = 0; place < SEATS; place++) {
    const mid = place + 0.5;
    if (place === 0 || place === SEATS - 1) {
      const t = ringSpot(mid + (place === 0 ? -0.12 : 0.12), 0.22 + jitter(0.02));
      items.push({ kind: 1, ...t, yaw: t.facing + jitter(0.5), scale: 0.95 + jitter(0.07), lean: 0, closedOnly: true });
      continue;
    }
    const far = place === 2 || place === 3;
    const back = ringSpot(mid + jitter(0.06), (far ? 0.42 : 0.38) + jitter(0.03));
    if (far) items.push({ kind: 3, ...back, yaw: rand() * Math.PI, scale: 1 + jitter(0.08), lean: 0, closedOnly: false });
    else items.push({ kind: 1, ...back, yaw: back.facing + jitter(0.2), scale: 1 + jitter(0.1), lean: 0.6 + jitter(0.15), closedOnly: false });
    if (low && place % 2) continue;
    const front = ringSpot(mid + jitter(0.1), 0.2 + jitter(0.02));
    items.push({ kind: far ? 1 : 2, ...front, yaw: front.facing + (far ? jitter(0.6) : Math.PI / 2 + jitter(0.3)), scale: 0.95 + jitter(0.1), lean: 0, closedOnly: false });
  }
  // Colours for everything that isn't a floor cushion
  let c = Math.floor(rand() * PALETTE.length);
  for (const it of items) if (it.kind !== 0) it.color = PALETTE[c++ % PALETTE.length];
  return items;
}

const SIZES = [
  { hx: 0.23, hz: 0.23, t: 0.12, tuft: 0.3, flat: 0.8 },
  { hx: 0.17, hz: 0.17, t: 0.12 },
  { hx: 0.2, hz: 0.115, t: 0.1 },
  { r: 0.17, t: 0.17 }
];

const m4 = new Matrix4();
const q = new Quaternion();
const scale = new Vector3();
const posv = new Vector3();

export class Pillows {
  constructor(stage, quality) {
    this.stage = stage;
    this.quality = quality;
    const low = quality.pillows !== 'full';
    const n = low ? 7 : 13;
    this.items = arrangement(low);
    this.closed = false;
    this.colors = {};
    const geos = [
      pillowGeometry({ ...SIZES[0], n }),
      pillowGeometry({ ...SIZES[1], n }),
      pillowGeometry({ ...SIZES[2], n }),
      poufGeometry({ ...SIZES[3], n })
    ];
    const params = { color: 0xffffff, roughness: 0.92, metalness: 0, vertexColors: true };
    if (quality.normalMap) {
      const weave = linenNormalMap(64);
      weave.repeat.set(9, 9);
      Object.assign(params, { normalMap: weave, normalScale: new Vector2(0.35, 0.35) });
    }
    const material = quality.sheen
      ? new MeshPhysicalMaterial({ ...params, sheen: 0.45, sheenRoughness: 0.55, sheenColor: new Color('#ffffff') })
      : new MeshStandardMaterial(params);
    this.group = new Group();
    this.group.name = 'pillows';
    this.meshes = geos.map((g, kind) => {
      const count = this.items.filter((it) => it.kind === kind).length;
      const mesh = new InstancedMesh(g, material, Math.max(1, count));
      mesh.castShadow = quality.shadows > 0;
      mesh.receiveShadow = quality.shadows > 0;
      mesh.name = `pillows-${kind}`;
      this.group.add(mesh);
      return mesh;
    });
    this.layout();
  }

  /** Recolours the floor cushions: { seat: colour } for the seats taken; the rest are oatmeal */
  colour(bySeat = {}) {
    this.colors = {};
    for (const [seat, color] of Object.entries(bySeat)) if (color) this.colors[toVisual(Number(seat))] = color;
    this.layout();
  }

  /** The table screen sees every seat: the ring closes */
  setClosed(on) {
    if (this.closed === !!on) return;
    this.closed = !!on;
    this.layout();
  }

  /** The pillows as the blob shadows see them: { x, z, r } */
  footprints() {
    return this.visible().map((it) => ({ x: it.x, z: it.z, r: (it.kind === 3 ? SIZES[3].r : Math.max(SIZES[it.kind].hx, SIZES[it.kind].hz)) * it.scale, kind: it.kind, yaw: it.yaw }));
  }

  visible() {
    return this.items.filter((it) => !it.closedOnly || this.closed);
  }

  layout() {
    const counts = [0, 0, 0, 0];
    const color = new Color();
    for (const it of this.visible()) {
      const mesh = this.meshes[it.kind];
      const k = counts[it.kind]++;
      // Leaning pillows tip outwards about the ring's tangent, raised so they rest on the carpet
      const size = SIZES[it.kind];
      const half = size.hz ?? size.r;
      q.setFromEuler(new Euler(0, it.yaw, 0));
      if (it.lean) {
        const tilt = new Quaternion().setFromAxisAngle(new Vector3(-it.nz, 0, it.nx).normalize(), it.lean);
        q.premultiply(tilt);
      }
      posv.set(it.x, FELT_Y + (it.lean ? Math.sin(it.lean) * half * it.scale * 0.85 : 0) - 0.002, it.z);
      scale.setScalar(it.scale);
      m4.compose(posv, q, scale);
      mesh.setMatrixAt(k, m4);
      color.set(it.kind === 0 ? this.colors[it.seat] ?? OATMEAL : it.color);
      mesh.setColorAt(k, color);
    }
    this.meshes.forEach((mesh, kind) => {
      mesh.count = counts[kind];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
    this.stage.shadowsDirty = true;
    this.stage.request(1);
    this.onChange?.();
  }
}
