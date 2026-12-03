// Auto graphics: the frame watcher steps the resolution down, further at once when frames are far over budget, and never up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameWatcher, LEVELS } from '../src/quality.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };
const watcher = (level, scales) => new FrameWatcher({ ...LEVELS[level], choice: 'auto', level, guess: level, pixelScale: 1 }, { storage: memory(), onPixelScale: (s) => scales.push(s) });
const run = (w, dt, seconds) => { for (let t = 0; t < seconds; t += dt) w.update(dt); };

test('a fast device keeps its resolution', () => {
  const scales = [];
  run(watcher('medium', scales), 1 / 60, 30);
  assert.deepEqual(scales, []);
});

test('a little over budget steps down 15%', () => {
  const scales = [];
  run(watcher('medium', scales), 1 / 26, 3);
  assert.equal(scales.length, 1);
  assert.ok(Math.abs(scales[0] - 0.85) < 1e-9);
});

test('far over budget (10 fps) goes most of the way at once, then settles at the floor', () => {
  const scales = [];
  const w = watcher('low', scales);
  run(w, 0.1, 3);
  assert.equal(scales.length, 1);
  assert.ok(scales[0] < 0.65 && scales[0] >= 0.6, `${scales[0]}`);
  run(w, 0.1, 20);
  assert.ok(scales.at(-1) >= 0.6);
  assert.equal(w.level, 'low');
  assert.ok(w.settled);
});
