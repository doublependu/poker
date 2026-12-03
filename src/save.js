// What the game keeps in this browser: the bankroll and stats, lessons done, and settings. Versioned, so a later format can migrate.
// The chips are play money: nothing here can be bought or cashed out (src/ui/terms.js).

const SAVE_KEY = 'poker-save';
const SETTINGS_KEY = 'poker-settings';
const VERSION = 1;

export const STARTING_BANKROLL = 10000;
export const REFILL = 2000;

export const TABLES = [
  { id: 'low', name: 'Kitchen table', sb: 5, bb: 10, min: 400, max: 1000 },
  { id: 'mid', name: 'Den', sb: 25, bb: 50, min: 2000, max: 5000 },
  { id: 'high', name: 'Library', sb: 100, bb: 200, min: 8000, max: 20000 }
];

export const SNG = {
  entry: 1000, chips: 1500, handsPerLevel: 10, payouts: [3000, 1800, 1200],
  levels: [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600], [500, 1000], [750, 1500], [1000, 2000]]
};

const DEFAULT_SETTINGS = {
  shuffle: 'full', // full | quick | off
  speed: 'normal', // slow | normal | fast
  fourColor: false,
  sound: true,
  hints: false,
  difficulty: 'normal',
  showLosing: false,
  // After a showdown: wait for Next hand, or carry on after a short pause
  afterShowdown: 'wait',
  resolution: 1
};

function freshSave() {
  return {
    v: VERSION, bankroll: STARTING_BANKROLL, atTable: 0,
    stats: { hands: 0, won: 0, net: 0, biggestPot: 0, refills: 0, sngPlayed: 0, sngCashes: 0, sngWins: 0, showdowns: 0 },
    lessons: {}, drills: { best: 0, played: 0 }, termsAccepted: false
  };
}

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* Storage may be disabled or full: the game still plays, it just won't remember. */ }
}

function migrate(save) {
  if (!save || typeof save !== 'object' || !Number.isFinite(save.bankroll)) return freshSave();
  const fresh = freshSave();
  return { ...fresh, ...save, stats: { ...fresh.stats, ...save.stats }, drills: { ...fresh.drills, ...save.drills }, v: VERSION };
}

let current = null;

/** The save, loaded once. Chips left at a table when the page closed go back to the bankroll. */
export function loadSave() {
  if (current) return current;
  current = migrate(read(SAVE_KEY));
  if (current.atTable > 0) {
    current.bankroll += current.atTable;
    current.atTable = 0;
    write(SAVE_KEY, current);
  }
  return current;
}

export function storeSave() {
  if (current) write(SAVE_KEY, current);
}

export function resetSave() {
  current = freshSave();
  current.termsAccepted = true;
  storeSave();
  return current;
}

/** When the bankroll can't cover the smallest buy-in or a sit & go, the house spots you REFILL. Counted in the stats. */
export function refillIfBroke(save = loadSave()) {
  if (save.bankroll + save.atTable >= Math.min(TABLES[0].min, SNG.entry)) return false;
  save.bankroll += REFILL;
  save.stats.refills += 1;
  storeSave();
  return true;
}

let settings = null;
export function loadSettings() {
  if (!settings) settings = { ...DEFAULT_SETTINGS, ...(read(SETTINGS_KEY) ?? {}) };
  return settings;
}

export function saveSettings(patch) {
  settings = { ...loadSettings(), ...patch };
  write(SETTINGS_KEY, settings);
  return settings;
}

/** Seconds scale for animations and robot thinking */
export function speedScale() {
  const s = loadSettings().speed;
  return s === 'fast' ? 0.5 : s === 'slow' ? 1.4 : 1;
}
