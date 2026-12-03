// Every sound is synthesized with WebAudio, so there are no files to fetch: the snap of a dealt card, the riffle's flutter, chips
// clacking, a soft chime for your turn. Sound starts after the first tap, as browsers require, and the pause menu mutes it.

import { loadSettings } from '../save.js';

export function createSound() {
  let ctx = null;
  let master = null;
  let noise = null;

  function ensure() {
    if (ctx || !loadSettings().sound) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    // One second of white noise, reused by every percussive sound
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  const unlock = () => {
    ensure();
    if (ctx?.state === 'suspended') ctx.resume();
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);

  function burst({ at = 0, duration = 0.05, freq = 2000, q = 1, gain = 0.4, type = 'bandpass', decay = 0.04 }) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5, duration);
  }

  function tone({ at = 0, freq = 660, duration = 0.25, gain = 0.15, type = 'sine' }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + duration + 0.02);
  }

  const SOUNDS = {
    flip: (at) => burst({ at, freq: 2400, q: 0.7, gain: 0.2, decay: 0.07 }),
    // The shows: a grain per riffle clump, a whoosh for the wash and the spring, a snap when the deck squares, a flick per card
    grain: (at) => { for (let i = 0; i < 3; i++) burst({ at: at + i * 0.012, freq: 2500 + Math.random() * 1600, q: 1.6, gain: 0.09, decay: 0.018 }); },
    whoosh: (at) => burst({ at, duration: 0.6, freq: 700, q: 0.5, gain: 0.16, decay: 0.5 }),
    snap: (at) => { burst({ at, freq: 1700, q: 1.1, gain: 0.32, decay: 0.035 }); burst({ at, freq: 260, q: 0.8, gain: 0.3, type: 'lowpass', decay: 0.06 }); },
    flick: (at) => burst({ at, freq: 3800, q: 1, gain: 0.16, decay: 0.03 }),
    riffle: (at) => { for (let i = 0; i < 40; i++) burst({ at: at + i * 0.02 + Math.random() * 0.008, freq: 2600 + Math.random() * 1400, q: 1.5, gain: 0.1, decay: 0.02 }); },
    chip: () => { burst({ freq: 4200, q: 6, gain: 0.35, decay: 0.03 }); burst({ at: 0.05, freq: 3600, q: 6, gain: 0.25, decay: 0.03 }); },
    chips: () => { for (let i = 0; i < 6; i++) burst({ at: i * 0.035 + Math.random() * 0.02, freq: 3400 + Math.random() * 1500, q: 5, gain: 0.25, decay: 0.03 }); },
    check: () => { burst({ freq: 300, q: 1, gain: 0.5, type: 'lowpass', decay: 0.06 }); burst({ at: 0.12, freq: 300, q: 1, gain: 0.4, type: 'lowpass', decay: 0.06 }); },
    fold: () => burst({ freq: 1800, q: 0.5, gain: 0.15, decay: 0.12 }),
    turn: () => { tone({ freq: 880, duration: 0.18, gain: 0.07 }); tone({ at: 0.09, freq: 1320, duration: 0.25, gain: 0.05 }); },
    win: () => { [523, 659, 784, 1046].forEach((f, i) => tone({ at: i * 0.08, freq: f, duration: 0.35, gain: 0.06, type: 'triangle' })); },
    chime: () => tone({ freq: 740, duration: 0.4, gain: 0.07, type: 'triangle' }),
    lose: () => tone({ freq: 220, duration: 0.4, gain: 0.05, type: 'triangle' })
  };

  return {
    play(name, at = 0) {
      if (!loadSettings().sound) return;
      if (!ensure() || ctx.state !== 'running') return;
      try { SOUNDS[name]?.(at); } catch { /* never let sound break the game */ }
    },
    setEnabled(on) {
      if (!on && ctx) ctx.suspend();
      if (on) unlock();
    }
  };
}
