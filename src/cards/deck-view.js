// The 52 cards as one InstancedMesh: one draw call for the whole deck. Instances are physical cards, not card values: which face an
// instance shows is set only when the card is known (always for your own cards and the board, at showdown for the others), so a page
// in multiplayer never needs another player's cards to draw the table. A pose has a scale too: the board and shown hands are drawn
// 1.25× real size, for reading.

import {
  InstancedMesh, InstancedBufferAttribute, Matrix4, Vector3, Quaternion, Euler, DynamicDrawUsage
} from 'three';
import { cardGeometry, GRID, bendHeight } from './geometry.js';

export { bendHeight };
import { createCardMaterial } from './material.js';
import { BACK_LAYER } from './atlas.js';
import { tween, ease } from '../render/anim.js';
import { footprintsOverlap } from './choreo.js';
import { FELT_Y, CARD_T, CARD_W, CARD_H } from '../table/layout.js';

const m4 = new Matrix4();
const SCALE = new Vector3(1, 1, 1);
const ZERO = new Vector3(0, 0, 0);
const FLIP = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI));
const UP = new Vector3(0, 1, 0);
const LEN = new Vector3();

/** A card lying flat, face up, turned `yaw` about the vertical */
export const faceUp = (yaw = 0) => new Quaternion().setFromEuler(new Euler(0, yaw, 0));
/** Face down: turned over along its length */
export const faceDown = (yaw = 0) => faceUp(yaw).multiply(FLIP);
/** Height of the n-th card in a pile on the felt */
export const pileY = (n) => FELT_Y + CARD_T * (n + 0.5) + 0.0002;

// The bent axis's grid lines, along the card and across it: the mesh is flat between them, so its lowest point is on one
const LINES = [GRID.nz, GRID.nx].map((n) => Array.from({ length: n + 1 }, (_, j) => -1 + (2 * j) / n));
/** How far below its centre a card's lowest point is (m), bent as the vertex shader bends it */
export function cardDrop(quat, scale = 1, bend = 0, axis = 0, peel = 0) {
  const { x, y, z, w } = quat;
  // The rotation's row that gives world height
  const rx = 2 * (x * y + w * z), ry = 1 - 2 * (x * x + z * z), rz = 2 * (y * z - w * x);
  const half = axis < 0.5 ? CARD_H / 2 : CARD_W / 2, side = axis < 0.5 ? CARD_W / 2 : CARD_H / 2;
  let low = 0;
  for (const c of LINES[axis < 0.5 ? 0 : 1]) {
    const h = bend ? bendHeight(c, bend, peel) * half : 0;
    for (const a of [-1, 1]) {
      const lx = axis < 0.5 ? a * side : c * half, lz = axis < 0.5 ? c * half : a * side;
      low = Math.min(low, rx * lx + ry * h + rz * lz);
    }
  }
  return -low * scale;
}

export class DeckView {
  constructor(stage, atlas, quality, count = 52) {
    this.stage = stage;
    this.atlas = atlas;
    this.count = count;
    // Without it the shader leaves cards flat, whatever their bend
    this.bendOn = !!quality.bend;
    const geometry = cardGeometry(quality.bend ? {} : { nx: 1, nz: 1 });
    this.layers = new InstancedBufferAttribute(new Float32Array(count).fill(BACK_LAYER), 1);
    // iBend: amount, axis (0 along the card, 1 across), peel (0 bows about the middle; ±0-1 lifts one end, from a pivot that far in)
    this.bends = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
    // iFx: glow, edge light, close-up layer, dim
    this.fx = new InstancedBufferAttribute(new Float32Array(count * 4).fill(0), 4);
    for (const a of [this.layers, this.bends, this.fx]) a.setUsage(DynamicDrawUsage);
    for (let i = 0; i < count; i++) this.fx.array[i * 4 + 2] = -1;
    geometry.setAttribute('iLayer', this.layers);
    geometry.setAttribute('iBend', this.bends);
    geometry.setAttribute('iFx', this.fx);
    const { material, uniforms } = createCardMaterial({ quality, atlas });
    this.uniforms = uniforms;
    this.mesh = new InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = quality.shadows > 0;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'cards';
    this.poses = Array.from({ length: count }, () => ({
      pos: new Vector3(), quat: faceDown(), bend: 0, axis: 0, peel: 0, scale: 1, visible: true, layer: BACK_LAYER, glow: 0, edge: 0, close: -1, dim: 0
    }));
    this.dirty = true;
    stage.beforeFrame.add(() => this.commit());
  }

  pose(i) {
    return this.poses[i];
  }

  set(i, patch) {
    const p = this.poses[i];
    if (patch.pos) p.pos.copy(patch.pos);
    if (patch.quat) p.quat.copy(patch.quat);
    for (const k of ['bend', 'axis', 'peel', 'scale', 'visible', 'layer', 'glow', 'edge', 'close', 'dim']) if (patch[k] !== undefined) p[k] = patch[k];
    if (patch.layer !== undefined && patch.layer !== BACK_LAYER) this.atlas.ensure([patch.layer]);
    this.dirty = true;
    this.stage.request(1);
  }

  /** Shows `card`'s face on instance i (-1 or the back for unknown) */
  setFace(i, card) {
    this.set(i, { layer: card == null || card < 0 ? BACK_LAYER : card });
  }

  commit() {
    if (!this.dirty) return;
    this.dirty = false;
    for (let i = 0; i < this.count; i++) {
      const p = this.poses[i];
      m4.compose(p.pos, p.quat, p.visible ? SCALE.setScalar(p.scale) : ZERO);
      this.mesh.setMatrixAt(i, m4);
      this.layers.array[i] = p.layer;
      this.bends.array[i * 3] = p.bend;
      this.bends.array[i * 3 + 1] = p.axis;
      this.bends.array[i * 3 + 2] = p.peel;
      this.fx.array[i * 4] = p.glow;
      this.fx.array[i * 4 + 1] = p.edge;
      this.fx.array[i * 4 + 2] = p.close;
      this.fx.array[i * 4 + 3] = p.dim;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.layers.needsUpdate = true;
    this.bends.needsUpdate = true;
    this.fx.needsUpdate = true;
  }

  /** How far below its centre a pose's lowest point is, as drawn at this level */
  drop(quat, scale, bend, axis, peel) {
    return cardDrop(quat, scale, this.bendOn ? bend : 0, axis, peel);
  }

  /**
   * Moves card i to `to` ({ pos, quat, bend? }) along an arc `lift` metres high. `bendPeak` bends it mid-flight (a card snapped off the
   * deck). Resolves on arrival.
   *
   * No part of the card goes lower than the line between its lowest points where it starts and where it ends, so a card turning over
   * on the carpet rolls on its edge as a real one does, rather than sinking a strip of itself into the carpet. `leave`: it comes off the
   * top of a pile (the deck), so while it's over where it started it goes no lower than it started (a card pitched from the deck would
   * otherwise dip into it on its way down to the carpet), and it comes down to its path over the next 2 cm. `spin`: whole turns about
   * the vertical on the way (rounded, so it starts and ends as it would without).
   */
  move(i, to, { duration = 0.35, delay = 0, lift = 0.04, bendPeak = 0, easing = ease.inOut, group = 'cards', edgeGlow = 0, spin = 0, leave = false } = {}) {
    const p = this.poses[i];
    const fromPos = p.pos.clone(), fromQuat = p.quat.clone(), fromBend = p.bend, fromScale = p.scale;
    const toPos = to.pos.clone(), toQuat = to.quat ? to.quat.clone() : fromQuat.clone();
    const toBend = to.bend ?? 0;
    const toScale = to.scale ?? fromScale;
    const lowFrom = fromPos.y - this.drop(fromQuat, fromScale, fromBend, p.axis, p.peel);
    if (to.axis !== undefined) p.axis = to.axis;
    if (to.peel !== undefined) p.peel = to.peel;
    const lowTo = toPos.y - this.drop(toQuat, toScale, toBend, p.axis, p.peel);
    const turns = Math.round(spin);
    const yawOf = (q) => { const z = LEN.set(0, 0, 1).applyQuaternion(q); return Math.atan2(z.x, z.z); };
    const fromYaw = yawOf(fromQuat);
    let freed = null;
    const pos = new Vector3(), quat = new Quaternion(), turn = new Quaternion();
    return tween(duration, (k, t) => {
      pos.lerpVectors(fromPos, toPos, k);
      pos.y += Math.sin(Math.PI * t) * lift;
      quat.slerpQuaternions(fromQuat, toQuat, k);
      // Spin: turns about the vertical on the way, unwinding to nothing on arrival
      if (turns) quat.premultiply(turn.setFromAxisAngle(UP, turns * Math.PI * 2 * (1 - k)));
      const bend = fromBend + (toBend - fromBend) * k + Math.sin(Math.PI * t) * bendPeak;
      const scale = fromScale + (toScale - fromScale) * k;
      const low = pos.y - this.drop(quat, scale, bend, p.axis, p.peel);
      let under = lowFrom + (lowTo - lowFrom) * k - low;
      if (leave && t < 1) {
        const d = Math.hypot(pos.x - fromPos.x, pos.z - fromPos.z);
        if (freed === null && !footprintsOverlap(pos.x, pos.z, yawOf(quat), scale, fromPos.x, fromPos.z, fromYaw, fromScale, 0.002)) freed = d;
        const hold = freed === null ? 1 : 1 - Math.min(1, (d - freed) / 0.02);
        under = Math.max(under, (lowFrom - low) * hold * hold * (3 - 2 * hold));
      }
      if (under > 0) pos.y += under;
      this.set(i, { pos, quat, bend, scale: to.scale !== undefined ? scale : undefined, edge: edgeGlow ? Math.sin(Math.PI * t) * edgeGlow : p.edge });
    }, { delay, easing, group });
  }

  /** Every instance not in use, out of sight */
  hideAll() {
    for (let i = 0; i < this.count; i++) this.poses[i].visible = false;
    this.dirty = true;
  }
}
