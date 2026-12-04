// The card faces as texture arrays. The main array holds a layer per card plus the back (layer 52), drawn with Canvas2D on demand and
// in idle time, the back and the cards needed first, and uploaded a few at a time.
//
// The close-up array holds the cards seen large: your two, the board and the shown hands. Its layers are sized from the screen, about
// twice the widest a card gets on it (held in your hand, or the board at full zoom), so the shader can take four reads a pixel from
// real detail. Every level of every layer is drawn from the vector shapes at its own size, so a card is as sharp small as large, and
// the layers are copied straight from the canvas to the GPU: no copy kept in memory. A window resize redraws them at the new size.

import { DataArrayTexture, Texture, Vector3, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType, ClampToEdgeWrapping } from 'three';
import { drawFace, drawBack } from './faces.js';

// The back's layer, after the 52 faces (defined with the table's sizes, so code that runs in Node can use it)
import { BACK_LAYER, SEATS } from '../table/layout.js';

export { BACK_LAYER };
/** Close-up layers: your two, the board's five and a shown hand at every other seat */
export const CLOSE_LAYERS = 2 + 5 + 2 * (SEATS - 1);
/** The narrowest close-up layer, and the step its width is rounded up to */
const CLOSE_MIN = 256, CLOSE_STEP = 32;
/** Below this width a level is scaled down from the one above instead of drawn: the shapes are too small to gain from it */
const DRAW_MIN = 48;

function setParams(texture, anisotropy) {
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

function makeArray(width, layers, anisotropy) {
  const height = Math.round(width * 1.4);
  const data = new Uint8Array(width * height * 4 * layers);
  const texture = setParams(new DataArrayTexture(data, width, height, layers), anisotropy);
  texture.needsUpdate = true;
  return { texture, data, width, height };
}

/** The close-up layer width (px) for a card `wanted` px wide on screen at most, within the level's cap */
export function closeWidth(wanted, max) {
  return Math.min(max, Math.max(CLOSE_MIN, Math.ceil((wanted * 2) / CLOSE_STEP) * CLOSE_STEP));
}

/** The width and height of each mip level, as three allocates them: floor(log2(largest side)) + 1 levels, the last 1 × 1 at its end */
function levelSizes(width, height) {
  const count = Math.floor(Math.log2(Math.max(width, height))) + 1;
  return Array.from({ length: count }, (_, k) => [Math.max(1, width >> k), Math.max(1, height >> k)]);
}

export class CardAtlas {
  /**
   * size: the main layers' width; closeMax: the widest a close-up layer may be (0: none); renderer: three's, for the close-ups' uploads;
   * onClose(texture): the close-up array was made or remade; inUse(): the close-up layers a card on the table shows now
   */
  constructor({ size, closeMax = 0, renderer = null, anisotropy = 4, fourColor = false, request, onClose = null, inUse = () => [] }) {
    this.main = makeArray(size, 53, anisotropy);
    this.anisotropy = anisotropy;
    this.fourColor = fourColor;
    this.request = request;
    this.drawn = new Uint8Array(53);
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.pending = new Set();
    this.idle = null;
    // Close-ups: made at the first card that needs one, at the width last asked for
    this.renderer = renderer;
    this.closeMax = renderer ? closeMax : 0;
    this.onClose = onClose;
    this.inUse = inUse;
    this.close = null;
    this.closeWanted = CLOSE_MIN;
    this.closeCards = new Int16Array(CLOSE_LAYERS).fill(-1);
    this.closeStamp = new Float64Array(CLOSE_LAYERS);
    this.clock = 0;
    this.source = new Texture();
    this.at = new Vector3();
    // A lost GPU context comes back with the close-ups empty (they have no copy in memory): draw them again
    renderer?.domElement.addEventListener('webglcontextrestored', () => {
      if (this.close) this.close = this.makeClose(this.close.width, this.close.texture);
    });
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

  /**
   * Draws the rest a few at a time when the page is idle, then makes the close-up array and draws one card into it: the GPU sets the
   * memory up at the first write, which takes a software renderer about 0.4 s, better spent at the menu than at the first deal
   */
  fillIdle() {
    if (this.idle) return;
    const next = () => {
      this.idle = null;
      const todo = [];
      for (let c = 0; c < 53 && todo.length < 4; c++) if (!this.drawn[c]) todo.push(c);
      if (!todo.length) {
        if (this.closeMax && !this.close) {
          this.makeClose(this.closeWanted);
          this.drawClose(0, 0);
        }
        return;
      }
      this.ensure(todo);
      this.idle = idle(next);
    };
    this.idle = idle(next);
  }

  // --- close-ups ---

  /**
   * The close-up array at `width`: allocated on the GPU (three does that, with no data), the cards still in use drawn into it. `old`:
   * the array it replaces, let go once the new one is ready, so no frame shows an empty card.
   */
  makeClose(width, old = null) {
    const height = Math.round(width * 1.4);
    const texture = setParams(new DataArrayTexture(null, width, height, CLOSE_LAYERS), this.anisotropy);
    // Every level is drawn and uploaded here, so three only allocates: no data to send, no mipmaps to make
    texture.source.dataReady = false;
    texture.mipmapsAutoUpdate = false;
    texture.needsUpdate = true;
    this.renderer.initTexture(texture);
    const close = { texture, width, height, levels: levelSizes(width, height) };
    close.canvases = close.levels.map(([w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      return { canvas, ctx: canvas.getContext('2d', { alpha: false }) };
    });
    this.close = close;
    this.redrawClose();
    if (old && old !== texture) old.dispose();
    this.onClose?.(texture);
    this.request();
    return close;
  }

  /** Draws `card` into close-up layer `slot`, every level from the vector shapes (the smallest scaled from the one above) */
  drawClose(slot, card) {
    const { texture, levels, canvases } = this.close;
    levels.forEach(([w, h], k) => {
      const { canvas, ctx } = canvases[k];
      if (w >= DRAW_MIN) {
        drawFace(ctx, card, w, h, { fourColor: this.fourColor });
      } else {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(canvases[k - 1].canvas, 0, 0, w, h);
      }
      this.source.image = canvas;
      this.renderer.copyTextureToTexture(this.source, texture, null, this.at.set(0, 0, slot), 0, k);
    });
    this.closeCards[slot] = card;
  }

  /** Asks for close-ups for a card `wanted` px wide on screen at most (device px). Remakes the array if it's made and the width changed. */
  sizeClose(wanted) {
    if (!this.closeMax) return;
    this.closeWanted = closeWidth(wanted, this.closeMax);
    if (this.close && this.close.width !== this.closeWanted) this.makeClose(this.closeWanted, this.close.texture);
  }

  /**
   * The close-up layer for `card` (0-51), drawn if it isn't in one already, or -1 without close-ups or with every layer shown (the card
   * then shows from the main array). A new card takes the layer least recently asked for among those no card on the table shows, so a
   * card that comes back soon may still be drawn.
   */
  closeUp(card) {
    if (!this.closeMax || card < 0 || card > 51) return -1;
    if (!this.close) this.makeClose(this.closeWanted);
    let slot = this.closeCards.indexOf(card);
    if (slot < 0) {
      const shown = new Set(this.inUse());
      let oldest = Infinity;
      for (let s = 0; s < CLOSE_LAYERS; s++) {
        if (!shown.has(s) && this.closeStamp[s] < oldest) { oldest = this.closeStamp[s]; slot = s; }
      }
      if (slot < 0) return -1;
      this.drawClose(slot, card);
      this.request();
    }
    this.closeStamp[slot] = ++this.clock;
    return slot;
  }

  /** Draws again the layers a card on the table shows (a new size, a new deck); the others are forgotten */
  redrawClose() {
    const shown = new Set(this.inUse());
    for (let slot = 0; slot < CLOSE_LAYERS; slot++) {
      if (shown.has(slot) && this.closeCards[slot] >= 0) this.drawClose(slot, this.closeCards[slot]);
      else this.closeCards[slot] = -1;
    }
    this.request();
  }

  setFourColor(on) {
    if (this.fourColor === on) return;
    this.fourColor = on;
    const was = this.drawn;
    this.drawn = new Uint8Array(53);
    this.drawn[BACK_LAYER] = was[BACK_LAYER];
    this.ensure([...was.keys()].filter((c) => was[c] && c !== BACK_LAYER).slice(0, 12));
    this.fillIdle();
    if (this.close) this.redrawClose();
  }
}

const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 30));
