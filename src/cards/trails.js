// Trails behind moving cards: one ribbon mesh for all 52. Each card keeps its last N centres; each segment is a strip turned to face the
// camera, narrowing and fading with age and with how slowly the card moves. Ordinary blending in maize gold, so it shows on cream. Off
// (and hidden, costing nothing) unless a show or the deal turns it on and something is moving.

import { BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, Vector3, Color, DynamicDrawUsage } from 'three';

const GOLD = new Color('#e0a800');
const a = new Vector3(), b = new Vector3(), dir = new Vector3(), side = new Vector3(), toCam = new Vector3();

export class Trails {
  constructor(stage, deck, points) {
    this.stage = stage;
    this.deck = deck;
    this.n = Math.max(2, points);
    const cards = deck.count;
    this.history = new Float32Array(cards * this.n * 3);
    this.filled = new Uint8Array(cards);
    const verts = cards * this.n * 2;
    this.positions = new BufferAttribute(new Float32Array(verts * 3), 3);
    this.colors = new BufferAttribute(new Float32Array(verts * 4), 4);
    this.positions.setUsage(DynamicDrawUsage);
    this.colors.setUsage(DynamicDrawUsage);
    const index = [];
    for (let c = 0; c < cards; c++) {
      const base = c * this.n * 2;
      for (let j = 0; j < this.n - 1; j++) {
        const v = base + j * 2;
        index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('color', this.colors);
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'trails';
    this.on = false;
    this.width = 0.012;
    stage.beforeFrame.add(() => this.update());
  }

  /** Starts or stops recording. Stopping lets what's drawn fade out. */
  set(on, { width = 0.012 } = {}) {
    if (on && !this.on) this.filled.fill(0);
    this.on = on;
    this.width = width;
    if (on) this.stage.request(1);
  }

  update() {
    if (!this.on && !this.mesh.visible) return;
    const { n, history, deck } = this;
    const cam = this.stage.camera.position;
    let moving = 0;
    for (let c = 0; c < deck.count; c++) {
      const p = deck.pose(c);
      const h = c * n * 3;
      // Shift the history one place along and put the card's centre first (or let it decay towards the head when stopped)
      if (!this.filled[c] || !p.visible) {
        for (let j = 0; j < n; j++) { history[h + j * 3] = p.pos.x; history[h + j * 3 + 1] = p.pos.y; history[h + j * 3 + 2] = p.pos.z; }
        this.filled[c] = 1;
      } else {
        history.copyWithin(h + 3, h, h + (n - 1) * 3);
        if (this.on) { history[h] = p.pos.x; history[h + 1] = p.pos.y; history[h + 2] = p.pos.z; }
      }
      const v0 = c * n * 2;
      for (let j = 0; j < n; j++) {
        a.fromArray(history, h + j * 3);
        b.fromArray(history, h + Math.min(n - 1, j + 1) * 3);
        dir.subVectors(a, b);
        const len = dir.length();
        const age = j / (n - 1);
        // Faster cards leave brighter, wider trails; a card at rest leaves none
        const speed = Math.min(1, len / 0.012);
        if (len > 1e-5) dir.divideScalar(len); else dir.set(1, 0, 0);
        toCam.subVectors(cam, a).normalize();
        side.crossVectors(dir, toCam).normalize().multiplyScalar(this.width * (1 - age) * (0.35 + 0.65 * speed) * 0.5);
        const k = (v0 + j * 2) * 3;
        this.positions.array[k] = a.x + side.x; this.positions.array[k + 1] = a.y + side.y; this.positions.array[k + 2] = a.z + side.z;
        this.positions.array[k + 3] = a.x - side.x; this.positions.array[k + 4] = a.y - side.y; this.positions.array[k + 5] = a.z - side.z;
        const alpha = (1 - age) ** 1.5 * speed * 0.6;
        const ci = (v0 + j * 2) * 4;
        for (const o of [0, 4]) {
          this.colors.array[ci + o] = GOLD.r; this.colors.array[ci + o + 1] = GOLD.g; this.colors.array[ci + o + 2] = GOLD.b;
          this.colors.array[ci + o + 3] = alpha;
        }
        if (j === 0) moving += speed;
      }
    }
    this.positions.needsUpdate = true;
    this.colors.needsUpdate = true;
    this.mesh.visible = moving > 0.01 || this.on;
    if (this.mesh.visible) this.stage.request(1);
  }
}
