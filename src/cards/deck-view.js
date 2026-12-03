// The 52 cards as one InstancedMesh: one draw call for the whole deck. Instances are physical cards, not card values: which face an
// instance shows is set only when the card is known (always for your own cards and the board, at showdown for the others), so a page
// in multiplayer never needs another player's cards to draw the table.

import {
  InstancedMesh, InstancedBufferAttribute, Matrix4, Vector3, Quaternion, Euler, DynamicDrawUsage
} from 'three';
import { cardGeometry } from './geometry.js';
import { createCardMaterial } from './material.js';
import { BACK_LAYER } from './atlas.js';
import { tween, ease } from '../render/anim.js';
import { FELT_Y, CARD_T } from '../table/layout.js';

const m4 = new Matrix4();
const ONE = new Vector3(1, 1, 1);
const ZERO = new Vector3(0, 0, 0);
const FLIP = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI));

/** A card lying flat, face up, turned `yaw` about the vertical */
export const faceUp = (yaw = 0) => new Quaternion().setFromEuler(new Euler(0, yaw, 0));
/** Face down: turned over along its length */
export const faceDown = (yaw = 0) => faceUp(yaw).multiply(FLIP);
/** Height of the n-th card in a pile on the felt */
export const pileY = (n) => FELT_Y + CARD_T * (n + 0.5) + 0.0002;

export class DeckView {
  constructor(stage, atlas, quality, count = 52) {
    this.stage = stage;
    this.atlas = atlas;
    this.count = count;
    const geometry = cardGeometry(quality.bend ? {} : { nx: 1, nz: 1 });
    this.layers = new InstancedBufferAttribute(new Float32Array(count).fill(BACK_LAYER), 1);
    this.bends = new InstancedBufferAttribute(new Float32Array(count * 2), 2);
    this.fx = new InstancedBufferAttribute(new Float32Array(count * 3).fill(0), 3);
    for (const a of [this.layers, this.bends, this.fx]) a.setUsage(DynamicDrawUsage);
    for (let i = 0; i < count; i++) this.fx.array[i * 3 + 2] = -1;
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
      pos: new Vector3(), quat: faceDown(), bend: 0, axis: 0, visible: true, layer: BACK_LAYER, glow: 0, edge: 0, close: -1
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
    for (const k of ['bend', 'axis', 'visible', 'layer', 'glow', 'edge', 'close']) if (patch[k] !== undefined) p[k] = patch[k];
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
      m4.compose(p.pos, p.quat, p.visible ? ONE : ZERO);
      this.mesh.setMatrixAt(i, m4);
      this.layers.array[i] = p.layer;
      this.bends.array[i * 2] = p.bend;
      this.bends.array[i * 2 + 1] = p.axis;
      this.fx.array[i * 3] = p.glow;
      this.fx.array[i * 3 + 1] = p.edge;
      this.fx.array[i * 3 + 2] = p.close;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.layers.needsUpdate = true;
    this.bends.needsUpdate = true;
    this.fx.needsUpdate = true;
  }

  /**
   * Moves card i to `to` ({ pos, quat, bend? }) along an arc `lift` metres high. `bendPeak` bends it mid-flight (a card snapped off the
   * deck). Resolves on arrival.
   */
  move(i, to, { duration = 0.35, delay = 0, lift = 0.04, bendPeak = 0, easing = ease.inOut, group = 'cards', edgeGlow = 0 } = {}) {
    const p = this.poses[i];
    const fromPos = p.pos.clone(), fromQuat = p.quat.clone(), fromBend = p.bend;
    const toPos = to.pos.clone(), toQuat = to.quat ? to.quat.clone() : fromQuat.clone();
    const toBend = to.bend ?? 0;
    if (to.axis !== undefined) p.axis = to.axis;
    const pos = new Vector3(), quat = new Quaternion();
    return tween(duration, (k, t) => {
      pos.lerpVectors(fromPos, toPos, k);
      pos.y += Math.sin(Math.PI * t) * lift;
      quat.slerpQuaternions(fromQuat, toQuat, k);
      const bend = fromBend + (toBend - fromBend) * k + Math.sin(Math.PI * t) * bendPeak;
      this.set(i, { pos, quat, bend, edge: edgeGlow ? Math.sin(Math.PI * t) * edgeGlow : p.edge });
    }, { delay, easing, group });
  }

  /** Every instance not in use, out of sight */
  hideAll() {
    for (let i = 0; i < this.count; i++) this.poses[i].visible = false;
    this.dirty = true;
  }
}
