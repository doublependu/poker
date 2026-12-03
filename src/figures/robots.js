// The robots round the table, after "Man & Bot": each a figure built from primitives in its personality's colours, sitting in a chair
// with its hands on the rail. LED eyes blink now and then (High), the head dips to look at its cards, and a ring spins over the head
// while it thinks. People in multiplayer get a plain figure in their colour. On Low it's the chairs only (and the name plates).

import {
  Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, MeshStandardMaterial, MeshBasicMaterial, InstancedMesh,
  Object3D, CapsuleGeometry, Vector3
} from 'three';
import { SPOTS, SEATS, FELT_Y, visualSpot, toVisual } from '../table/layout.js';
import { tween, ease } from '../render/anim.js';

const geo = {
  seat: new BoxGeometry(0.46, 0.06, 0.44),
  back: new BoxGeometry(0.46, 0.56, 0.05),
  leg: new CylinderGeometry(0.018, 0.018, 0.45, 8),
  torso: new CapsuleGeometry(0.15, 0.2, 4, 12),
  chest: new BoxGeometry(0.16, 0.12, 0.02),
  neck: new CylinderGeometry(0.04, 0.05, 0.08, 10),
  headBox: new BoxGeometry(0.28, 0.21, 0.23),
  headDome: new SphereGeometry(0.15, 20, 14),
  headGear: new CylinderGeometry(0.14, 0.14, 0.22, 16),
  tooth: new BoxGeometry(0.05, 0.05, 0.05),
  face: new BoxGeometry(0.21, 0.12, 0.01),
  eye: new SphereGeometry(0.022, 12, 8),
  antenna: new CylinderGeometry(0.006, 0.006, 0.1, 6),
  tip: new SphereGeometry(0.018, 10, 8),
  arm: new CapsuleGeometry(0.035, 0.32, 3, 8),
  hand: new SphereGeometry(0.045, 12, 8),
  ring: new TorusGeometry(0.1, 0.012, 8, 32, Math.PI * 1.4)
};
const UP = new Vector3(0, 1, 0);
const faceMat = new MeshStandardMaterial({ color: '#0d1114', roughness: 0.25, metalness: 0.2 });

function robot(look, quality, person = false) {
  const g = new Group();
  const body = new MeshStandardMaterial({ color: look.body, roughness: person ? 0.8 : 0.42, metalness: person ? 0 : 0.35 });
  const trim = new MeshStandardMaterial({ color: look.trim ?? '#dddddd', roughness: 0.5, metalness: 0.2 });
  const eyeMat = new MeshBasicMaterial({ color: look.eyes ?? '#ffffff', toneMapped: false });
  const torso = new Mesh(geo.torso, body);
  torso.position.set(0, 0.76, -0.04);
  torso.scale.set(1.15, 1, 0.8);
  g.add(torso);
  if (!person) {
    const chest = new Mesh(geo.chest, trim);
    chest.position.set(0, 0.8, 0.085);
    g.add(chest);
  }
  const neck = new Mesh(geo.neck, trim);
  neck.position.set(0, 1.0, -0.03);
  g.add(neck);
  const head = new Group();
  head.position.set(0, 1.12, -0.03);
  g.add(head);
  const shape = person ? 'dome' : look.head;
  if (shape === 'box') {
    head.add(new Mesh(geo.headBox, body));
  } else if (shape === 'gear') {
    const c = new Mesh(geo.headGear, body);
    c.rotation.x = Math.PI / 2;
    head.add(c);
    for (let k = 0; k < 8; k++) {
      const t = new Mesh(geo.tooth, trim);
      const a = (k / 8) * Math.PI * 2;
      t.position.set(Math.cos(a) * 0.145, Math.sin(a) * 0.145, -0.02);
      t.rotation.z = a;
      head.add(t);
    }
  } else {
    const d = new Mesh(geo.headDome, body);
    d.scale.set(1, 0.85, 0.9);
    head.add(d);
  }
  const eyes = [];
  if (!person) {
    const face = new Mesh(geo.face, faceMat);
    face.position.set(0, 0.005, shape === 'gear' ? 0.115 : shape === 'dome' ? 0.138 : 0.118);
    if (shape === 'dome') face.scale.set(0.9, 0.9, 1);
    head.add(face);
    for (const x of [-0.05, 0.05]) {
      const e = new Mesh(geo.eye, eyeMat);
      e.position.set(x, 0.01, face.position.z + 0.006);
      e.scale.set(1, 1, 0.4);
      head.add(e);
      eyes.push(e);
    }
    const ant = new Mesh(geo.antenna, trim);
    ant.position.set(0.06, shape === 'box' ? 0.15 : 0.17, 0);
    head.add(ant);
    const tip = new Mesh(geo.tip, eyeMat);
    tip.position.set(0.06, ant.position.y + 0.06, 0);
    head.add(tip);
  }
  // Arms from the shoulders down to the hands resting on the rail
  for (const side of [-1, 1]) {
    const shoulder = new Vector3(side * 0.19, 0.88, -0.03), hand = new Vector3(side * 0.15, FELT_Y + 0.06, 0.29);
    const dir = hand.clone().sub(shoulder);
    const length = dir.length();
    const arm = new Mesh(geo.arm, body);
    arm.position.copy(shoulder).addScaledVector(dir, 0.5);
    arm.quaternion.setFromUnitVectors(UP, dir.normalize());
    arm.scale.set(0.85, (length - 0.06) / 0.32, 0.85);
    g.add(arm);
    const h = new Mesh(geo.hand, trim);
    h.position.copy(hand);
    h.scale.set(1, 0.7, 1.2);
    g.add(h);
  }
  const ring = new Mesh(geo.ring, eyeMat);
  ring.position.set(0, 0.24, 0);
  ring.rotation.x = Math.PI / 2;
  ring.visible = false;
  head.add(ring);
  if (quality.shadows > 0) g.traverse((m) => { if (m.isMesh && m !== ring) m.castShadow = true; });
  return { group: g, head, eyes, ring, materials: [body, trim, eyeMat] };
}

export class Figures {
  constructor(stage, quality) {
    this.stage = stage;
    this.quality = quality;
    this.group = new Group();
    this.group.name = 'figures';
    stage.scene.add(this.group);
    this.chairs = this.buildChairs();
    this.bots = {};
    this.thinkingSet = new Set();
    stage.beforeFrame.add((dt) => {
      for (const seat of this.thinkingSet) {
        const b = this.bots[seat];
        if (b) b.ring.rotation.z -= dt * 5;
      }
    });
    if (quality.eyes) this.blinkTimer = setInterval(() => this.blink(), 2200);
  }

  /** Chairs at every seat but yours, as one draw call per part */
  buildChairs() {
    const wood = new MeshStandardMaterial({ color: '#4a2c18', roughness: 0.55 });
    const cushion = new MeshStandardMaterial({ color: '#6e2730', roughness: 0.9 });
    const n = SEATS - 1;
    const seats = new InstancedMesh(geo.seat, cushion, n);
    const backs = new InstancedMesh(geo.back, wood, n);
    const legs = new InstancedMesh(geo.leg, wood, n * 4);
    const o = new Object3D(), part = new Object3D();
    o.add(part);
    let k = 0;
    for (let s = 1; s < SEATS; s++) {
      const c = visualSpot(s, -0.42);
      o.position.set(c.x, 0, c.z);
      o.rotation.set(0, Math.atan2(-c.x, -c.z), 0);
      o.updateMatrixWorld(true);
      const put = (mesh, index, x, y, z) => {
        part.position.set(x, y, z);
        part.updateMatrixWorld(true);
        mesh.setMatrixAt(index, part.matrixWorld);
      };
      put(seats, s - 1, 0, 0.46, 0);
      put(backs, s - 1, 0, 0.76, -0.21);
      for (const [x, z] of [[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]]) put(legs, k++, x, 0.225, z);
    }
    const group = new Group();
    for (const m of [seats, backs, legs]) {
      m.castShadow = this.quality.shadows > 0;
      m.receiveShadow = this.quality.shadows > 0;
      group.add(m);
    }
    this.group.add(group);
    this.stage.shadowsDirty = true;
    this.stage.request(1);
    return group;
  }

  /** Seats the robots: { seat: persona }, and people: { seat: { color } } */
  seat(robots = {}, people = {}) {
    for (const b of Object.values(this.bots)) {
      this.group.remove(b.group);
      for (const m of b.materials) m.dispose();
    }
    this.bots = {};
    this.thinkingSet.clear();
    if (!this.quality.figures) return;
    const place = (seat, figure) => {
      const c = SPOTS.chair(Number(seat));
      figure.group.position.set(c.x, 0, c.z);
      figure.group.rotation.y = Math.atan2(-c.x, -c.z);
      this.group.add(figure.group);
      this.bots[seat] = figure;
    };
    // Nobody is drawn in the chair nearest the camera: that's yours
    for (const [seat, r] of Object.entries(robots)) if (toVisual(Number(seat)) !== 0) place(seat, robot(r.look, this.quality));
    for (const [seat, p] of Object.entries(people)) if (toVisual(Number(seat)) !== 0) place(seat, robot({ body: p.color ?? '#8a8f98', trim: '#e6e1d6' }, this.quality, true));
    this.stage.shadowsDirty = true;
    this.stage.request(1);
  }

  /** The thinking ring and a look down at the cards */
  thinking(seat, on) {
    const b = this.bots[seat];
    if (!b) return;
    if (on === this.thinkingSet.has(seat)) return;
    if (on) {
      this.thinkingSet.add(seat);
      this.stage.hold++;
    } else {
      this.thinkingSet.delete(seat);
      this.stage.hold = Math.max(0, this.stage.hold - 1);
    }
    b.ring.visible = on;
    const from = b.head.rotation.x, to = on ? 0.32 : 0;
    tween(0.35, (k) => { b.head.rotation.x = from + (to - from) * k; }, { easing: ease.inOut });
    this.stage.request(1);
  }

  /** Someone's eyes close for a moment (High only) */
  blink() {
    if (document.hidden) return;
    const list = Object.values(this.bots).filter((b) => b.eyes.length);
    if (!list.length || Math.random() < 0.4) return;
    const b = list[Math.floor(Math.random() * list.length)];
    tween(0.16, (k) => { const y = 1 - Math.sin(k * Math.PI) * 0.9; for (const e of b.eyes) e.scale.y = y; });
  }

  dispose() {
    clearInterval(this.blinkTimer);
    this.stage.scene.remove(this.group);
  }
}
