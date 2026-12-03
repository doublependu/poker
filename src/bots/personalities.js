// The six robots. Personalities are parameters, not separate code: decide.js reads them.
//   tight      0-1, how few hands it plays
//   aggression 0-1, betting and raising rather than checking and calling
//   bluff      0-1, how often it bets with nothing
//   sticky     0-1, calling down with less than the price says
//   sizing     its usual bet as a share of the pot
//   slowplay   0-1, checking and calling a monster to trap
//   tilt       0-1, how much a bad beat loosens it up for a while
// `look` is for the figures: body colour, eye colour, head shape.

export const ROBOTS = [
  { id: 'rivet', name: 'Rivet', style: 'Tight and solid', tight: 0.62, aggression: 0.72, bluff: 0.14, sticky: 0.28, sizing: 0.66, slowplay: 0.1, tilt: 0.1,
    look: { body: '#7c8a99', trim: '#c9d3dc', eyes: '#5ee0ff', head: 'box' } },
  { id: 'sprocket', name: 'Sprocket', style: 'Loose and aggressive', tight: 0.3, aggression: 0.82, bluff: 0.34, sticky: 0.35, sizing: 0.75, slowplay: 0.05, tilt: 0.3,
    look: { body: '#c2572e', trim: '#f0b27a', eyes: '#ffe066', head: 'gear' } },
  { id: 'dialup', name: 'Dial-Up', style: 'Calls almost anything', tight: 0.18, aggression: 0.14, bluff: 0.04, sticky: 0.9, sizing: 0.5, slowplay: 0.1, tilt: 0.2,
    look: { body: '#4f7a5a', trim: '#a9d6b0', eyes: '#9dff7a', head: 'dome' } },
  { id: 'gasket', name: 'Gasket', style: 'A rock: waits for big hands', tight: 0.86, aggression: 0.45, bluff: 0.04, sticky: 0.2, sizing: 0.6, slowplay: 0.15, tilt: 0.05,
    look: { body: '#4b4f6b', trim: '#9ea3c7', eyes: '#ff7a7a', head: 'box' } },
  { id: 'widget', name: 'Widget', style: 'Tricky: slow-plays strong hands', tight: 0.5, aggression: 0.55, bluff: 0.24, sticky: 0.4, sizing: 0.6, slowplay: 0.5, tilt: 0.15,
    look: { body: '#8a5aa8', trim: '#d6b3ea', eyes: '#7affd9', head: 'dome' } },
  { id: 'volt', name: 'Volt', style: 'A maniac: bets and raises a lot', tight: 0.1, aggression: 0.95, bluff: 0.55, sticky: 0.5, sizing: 1, slowplay: 0, tilt: 0.5,
    look: { body: '#d9b51f', trim: '#fff1a6', eyes: '#ff4fd8', head: 'gear' } }
];

/** The coach in the lessons, in the seat next to you */
export const COACH = { id: 'pip', name: 'Pip', style: 'Your coach', tight: 0.55, aggression: 0.55, bluff: 0.1, sticky: 0.3, sizing: 0.6, slowplay: 0, tilt: 0,
  look: { body: '#2f8f4e', trim: '#ffd23f', eyes: '#ffd23f', head: 'dome' } };

export const robotById = (id) => ROBOTS.find((r) => r.id === id) ?? (id === COACH.id ? COACH : null);

/**
 * How many mistakes they make. noise: error added to equity; trials: Monte Carlo deals; respect: how much a bet after the flop is
 * believed (Hard reads ranges; Easy believes too much and gives up to pressure); stab: betting when checked to heads-up; bluffs: a
 * multiplier on the personality's bluffing (Easy bluffs a lot, which a beginner who calls can beat); the rest switch skills on.
 * Tuned with `npm run balance` against the plan's targets.
 */
export const DIFFICULTIES = {
  easy: { label: 'Easy', noise: 0.13, trials: 300, position: false, ranges: false, semiBluff: false, checkRaise: false, potControl: false, sizingNoise: 0.5, loosen: 0.2, respect: 2.4, stab: 0.3, bluffs: 6 },
  normal: { label: 'Normal', noise: 0.05, trials: 800, position: true, ranges: true, semiBluff: false, checkRaise: false, potControl: false, sizingNoise: 0.15, loosen: 0, respect: 1.3, stab: 0.35, bluffs: 1 },
  hard: { label: 'Hard', noise: 0.02, trials: 1500, position: true, ranges: true, semiBluff: true, checkRaise: true, potControl: true, sizingNoise: 0.05, loosen: 0, respect: 2.4, stab: 0.4, bluffs: 1 }
};
