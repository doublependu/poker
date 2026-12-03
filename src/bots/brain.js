// The robots' thinking for the browser: equity in a Web Worker when there is one, on the main thread otherwise (the single file, which
// opens from disk where workers can't load). The decision itself is quick and runs here.

import { estimate, decide } from './decide.js';
import { cryptoRng, seededRng } from '../poker/deck.js';

export function createBrain({ seed = null } = {}) {
  const rng = seed ? seededRng(`brain-${seed}`) : cryptoRng();
  let worker = null;
  const pending = new Map();
  let next = 1;
  // With a seed (tests, recordings) everything runs here, so the same seed plays the same game
  if (!__SINGLE__ && !seed && typeof Worker !== 'undefined' && location.protocol !== 'file:') {
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        const p = pending.get(data.id);
        if (!p) return;
        pending.delete(data.id);
        if (data.error) p.reject(new Error(data.error)); else p.resolve(data.est);
      };
      worker.onerror = () => {
        worker = null;
        for (const [, p] of pending) p.fallback();
        pending.clear();
      };
    } catch {
      worker = null;
    }
  }
  return {
    estimate(view, level) {
      if (!worker) return Promise.resolve(estimate(view, level, rng));
      return new Promise((resolve, reject) => {
        const id = next++;
        pending.set(id, { resolve, reject, fallback: () => resolve(estimate(view, level, rng)) });
        worker.postMessage({ id, view, level });
      }).catch(() => estimate(view, level, rng));
    },
    decide(view, persona, level, est, extra) {
      return decide(view, persona, level, rng, est, extra);
    },
    rng,
    dispose() {
      worker?.terminate();
    }
  };
}
