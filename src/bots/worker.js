// The bots' Monte Carlo runs here, off the main thread, so a robot thinking never costs an animation frame.
import { estimate } from './decide.js';
import { cryptoRng } from '../poker/deck.js';

const rng = cryptoRng();
self.onmessage = ({ data }) => {
  const { id, view, level } = data;
  try {
    self.postMessage({ id, est: estimate(view, level, rng) });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
