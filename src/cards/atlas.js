// The card faces as one texture array: a layer per card plus the back (layer 52). Layers are drawn with Canvas2D on demand and in idle
// time, the back and the cards needed first, and uploaded a few at a time. On High, a second small array holds 512 px versions of the
// cards seen close up: your two and the board.

import { DataArrayTexture, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType, ClampToEdgeWrapping } from 'three';
import { drawFace, drawBack } from './faces.js';

// The back's layer, after the 52 faces (defined with the table's sizes, so code that runs in Node can use it)
import { BACK_LAYER } from '../table/layout.js';

export { BACK_LAYER };
export const CLOSE_LAYERS = 8;

function makeArray(width, layers, anisotropy) {
  const height = Math.round(width * 1.4);
  const data = new Uint8Array(width * height * 4 * layers);
  const texture = new DataArrayTexture(data, width, height, layers);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return { texture, data, width, height };
}

export class CardAtlas {
  constructor({ size, closeUp, anisotropy = 4, fourColor = false, request }) {
    this.main = makeArray(size, 53, anisotropy);
    this.close = closeUp ? makeArray(512, CLOSE_LAYERS, anisotropy) : null;
    this.fourColor = fourColor;
    this.request = request;
    this.drawn = new Uint8Array(53);
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.pending = new Set();
    this.closeCards = new Array(CLOSE_LAYERS).fill(-1);
    this.idle = null;
  }

  get texture() { return this.main.texture; }
  get closeTexture() { return this.close?.texture ?? null; }

  draw(target, layer, card) {
    const { width, height, data } = target;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (card === BACK_LAYER) drawBack(this.ctx, width, height);
    else drawFace(this.ctx, card, width, height, { fourColor: this.fourColor });
    const pixels = this.ctx.getImageData(0, 0, width, height).data;
    data.set(pixels, layer * width * height * 4);
    target.texture.addLayerUpdate(layer);
    target.texture.needsUpdate = true;
  }

  /** Draws these layers now if they aren't yet (the back is 52) */
  ensure(cards) {
    let changed = false;
    for (const c of cards) {
      if (c < 0 || c > 52 || this.drawn[c]) continue;
      this.draw(this.main, c, c);
      this.drawn[c] = 1;
      changed = true;
    }
    if (changed) this.request();
  }

  /** Draws the rest a few at a time when the page is idle */
  fillIdle() {
    if (this.idle) return;
    const next = () => {
      this.idle = null;
      const todo = [];
      for (let c = 0; c < 53 && todo.length < 4; c++) if (!this.drawn[c]) todo.push(c);
      if (!todo.length) return;
      this.ensure(todo);
      this.idle = idle(next);
    };
    this.idle = idle(next);
  }

  /** The close-up layer for `card` in slot 0-7, drawn at 512 px (High). Returns the layer, or -1 without close-ups. */
  closeUp(slot, card) {
    if (!this.close || card < 0) return -1;
    if (this.closeCards[slot] !== card) {
      this.draw(this.close, slot, card);
      this.closeCards[slot] = card;
      this.request();
    }
    return slot;
  }

  setFourColor(on) {
    if (this.fourColor === on) return;
    this.fourColor = on;
    const was = this.drawn;
    this.drawn = new Uint8Array(53);
    this.drawn[BACK_LAYER] = was[BACK_LAYER];
    this.closeCards.fill(-1);
    this.ensure([...was.keys()].filter((c) => was[c] && c !== BACK_LAYER).slice(0, 12));
    this.fillIdle();
  }
}

const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 30));
