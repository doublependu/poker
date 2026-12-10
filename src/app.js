// Screens and modes: the menu over the carpet, cash tables, sit & go, lessons, friends, settings, pause, stats and the last hands. Builds
// the carpet, pillows, deck and chips behind the loading screen, then the rest of the deck's faces in idle time.

import './ui/style.css';
import { createStage } from './render/stage.js';
import { TableView } from './game/view.js';
import { OfflineGame, loadHistory } from './game/offline.js';
import { ActionBar } from './ui/actions.js';
import { createSound } from './audio/sound.js';
import { h, linkRow, LOGO_SVG, PAUSE_SVG, ZOOM_SVG, FIT_SVG, toast, SINGLE_FILE } from './ui/dom.js';
import { attachInput } from './render/view-control.js';
import { chipsText } from './ui/labels.js';
import { loadSave, storeSave, loadSettings, saveSettings, resetSave, refillIfBroke, TABLES, SNG, REFILL } from './save.js';
import { CHOICES, saveChoice } from './quality.js';
import { DIFFICULTIES, ROBOTS } from './bots/personalities.js';
import { describeRecord } from './poker/history.js';
import { wait } from './render/anim.js';

export const SINGLE = __SINGLE__ || location.protocol === 'file:';

export async function startApp({ quality, progress, started, test, version }) {
  const canvas = document.getElementById('scene');
  const stage = createStage(canvas, quality);
  progress(0.45, 'Drawing the cards…');
  const view = new TableView(stage, quality, { labelsRoot: document.getElementById('labels') });
  progress(0.65, 'Polishing the chips…');
  // Compile every material before the first frame so the first move doesn't stutter
  try {
    await stage.renderer.compileAsync(stage.scene, stage.camera);
  } catch { /* compiles on first draw instead */ }
  stage.request(2);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  progress(1, 'Ready');
  const app = new App(stage, view, quality, { test, version });
  app.menu();
  const loading = document.getElementById('loading');
  loading.classList.add('gone');
  loading.setAttribute('aria-busy', 'false');
  setTimeout(() => loading.remove(), 400);
  app.interactiveMs = performance.now() - started;
  app.readyAt = performance.now();
  app.afterInteractive();
  return app;
}

class App {
  constructor(stage, view, quality, { test, version }) {
    this.stage = stage;
    this.view = view;
    this.quality = quality;
    this.version = version;
    this.ui = document.getElementById('ui');
    stage.resize(false);
    this.sound = createSound();
    view.sound = (name, at) => this.sound.play(name, at);
    this.actions = new ActionBar(this.ui);
    this.screen = 'loading';
    this.game = null;
    this.panel = null;
    this.coach = null;
    this.pauseBtn = h('button', { class: 'corner-btn', 'aria-label': 'Pause', html: PAUSE_SVG, hidden: true, onclick: () => this.pause() });
    // The magnifier: frames the board, and turns into "fit" while zoomed, which goes back to your seat's view
    this.zoomBtn = h('button', { class: 'corner-btn zoom-btn', 'aria-label': 'Look closer', html: ZOOM_SVG, hidden: true, 'data-zoom': '', onclick: () => this.toggleZoom() });
    this.ui.append(this.pauseBtn, this.zoomBtn);
    const vc = stage.viewControl;
    stage.onCamera.add(() => {
      const zoomed = vc.goal.z > 1.03;
      if (this.zoomBtn.dataset.zoomed !== String(zoomed)) {
        this.zoomBtn.dataset.zoomed = String(zoomed);
        this.zoomBtn.innerHTML = zoomed ? FIT_SVG : ZOOM_SVG;
        this.zoomBtn.setAttribute('aria-label', zoomed ? 'Back to your seat' : 'Look closer');
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.screen === 'playing') this.pause();
        else if (this.screen === 'paused') this.resume();
        return;
      }
      if (this.screen !== 'playing' || e.target?.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'z' || e.key === 'Z') this.toggleZoom();
      else if (e.key === '+' || e.key === '=') vc.zoomAt(1.35, stage.width / 2, stage.height / 2, 12);
      else if (e.key === '-' || e.key === '_') vc.zoomAt(1 / 1.35, stage.width / 2, stage.height / 2, 12);
      else if (e.key === '0') vc.home();
    });
    // Taps on the table, in order: skip a running shuffle; lift your tucked cards; back from a zoom; look closer at what's under the tap
    attachInput(stage, vc, {
      active: () => this.screen === 'playing',
      onPress: () => { if (!view.shuffling) return false; view.skipShuffle(); return true; },
      onTap: (x, y) => {
        if (this.screen !== 'playing') return;
        const region = view.regionAt(x, y);
        if (region === 'mine') view.liftMine();
        else if (vc.zoomed) vc.home();
        else if (region) vc.frame(region);
      }
    });
    // No pinch or double-tap zoom: iOS Safari ignores user-scalable=no, so block the gestures too
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    let lastTouch = 0;
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      if (now - lastTouch < 300 && e.target === stage.canvas) e.preventDefault();
      lastTouch = now;
    }, { passive: false });
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    stage.onOffer = (level) => {
      toast(`This device has frames to spare: try ${level} graphics in Settings.`, 5);
      stage.watcher?.offerSeen();
    };
    this.terms();
    this.installTestHook(test);
  }

  // --- panels ---
  show(screen, ...children) {
    this.panel?.remove();
    this.screen = screen;
    this.panel = h('div', { class: 'panel', 'data-screen': screen }, ...children);
    this.ui.append(this.panel);
    this.pauseBtn.hidden = !['playing'].includes(screen);
    this.zoomBtn.hidden = this.pauseBtn.hidden;
    const first = this.panel.querySelector('button:not(:disabled), a');
    if (first && matchMedia('(pointer: fine)').matches) first.focus({ preventScroll: true });
    return this.panel;
  }

  hidePanel(screen = 'playing') {
    this.panel?.remove();
    this.panel = null;
    this.screen = screen;
    this.pauseBtn.hidden = screen !== 'playing';
    this.zoomBtn.hidden = this.pauseBtn.hidden;
  }

  /** The magnifier and Z: frame the board (or the table while it's empty), or go back when zoomed */
  toggleZoom() {
    const vc = this.stage.viewControl;
    if (vc.zoomed) { vc.home(); return; }
    vc.frame(this.view.boardPoints(), { margin: 0.12 });
  }

  terms(force = false) {
    const save = loadSave();
    const sheet = document.getElementById('terms');
    if (!sheet) return;
    const ok = sheet.querySelector('[data-terms-ok]');
    const close = (e) => {
      e?.preventDefault();
      sheet.classList.remove('open');
      if (location.hash === '#terms') history.replaceState(null, '', location.pathname + location.search);
      save.termsAccepted = true;
      storeSave();
    };
    ok.onclick = close;
    if (force || !save.termsAccepted) sheet.classList.add('open');
  }

  header(title, sub) {
    return h('div', { class: 'head' }, h('span', { html: LOGO_SVG }), h('div', {}, h('h2', {}, title), sub ? h('div', { class: 'sub' }, sub) : null));
  }

  menu() {
    this.endGame();
    this.view.tidy();
    // The menu sits over the carpet at your seat's view; the cushions take the colours of the robots you'd play
    this.view.pillows.colour(Object.fromEntries(ROBOTS.slice(0, 5).map((r, k) => [k + 1, r.look.body])));
    this.stage.setView('table');
    const save = loadSave();
    if (refillIfBroke(save)) toast(`You were out of chips: the house spots you ${chipsText(REFILL)}. Play money only.`, 4.5);
    const box = h('div', { class: 'box' },
      this.header('Home Poker', h('span', {}, 'Bankroll ', h('span', { class: 'bankroll', 'data-bankroll': save.bankroll }, chipsText(save.bankroll)), ' chips')),
      h('div', { class: 'stack-list' },
        h('button', { class: 'big primary', 'data-go': 'cash', onclick: () => this.cashPicker() },
          h('span', {}, h('b', {}, 'Play'), h('small', {}, 'A cash table with five robots')), h('span', { class: 'right' }, '▶')),
        h('button', { class: 'big', 'data-go': 'sng', onclick: () => this.sngScreen() },
          h('span', {}, h('b', {}, 'Sit & Go'), h('small', {}, `Six players, rising blinds. Pays ${SNG.payouts.map(chipsText).join(' / ')}`)), h('span', { class: 'right' }, chipsText(SNG.entry))),
        h('button', { class: 'big', 'data-go': 'learn', onclick: () => this.learn() },
          h('span', {}, h('b', {}, 'Learn'), h('small', {}, 'The rules, strategy, and counting outs, with a coach')), h('span', { class: 'right' }, '?')),
        SINGLE
          ? h('div', { class: 'big', 'aria-disabled': 'true', style: { cursor: 'default', opacity: 0.6 } },
            h('span', {}, h('b', {}, 'Play with friends'), h('small', {}, 'Not in the offline file: a page opened from disk has no web address, and rooms only accept the game’s site. Play it at its website to deal for friends.')))
          : h('button', { class: 'big', 'data-go': 'friends', onclick: () => this.friends() },
            h('span', {}, h('b', {}, 'Play with friends'), h('small', {}, 'Friends on their phones, through a p3p2 server')), h('span', { class: 'right' }, '👥')),
        h('div', { class: 'row' },
          h('button', { class: 'chip-btn', onclick: () => this.settings(() => this.menu()) }, 'Settings'),
          h('button', { class: 'chip-btn', onclick: () => this.stats() }, 'Stats'),
          h('button', { class: 'chip-btn', onclick: () => this.historyScreen(() => this.menu()) }, 'Last hands'))
      ),
      linkRow({ single: SINGLE, onTerms: () => this.terms(true) })
    );
    this.show('menu', box);
  }

  difficultyRow() {
    const settings = loadSettings();
    const row = h('div', { class: 'row', role: 'group', 'aria-label': 'Robot difficulty' });
    const draw = () => {
      row.replaceChildren(h('span', { class: 'note', style: { marginRight: '6px' } }, 'Robots:'),
        ...Object.entries(DIFFICULTIES).map(([id, d]) => h('button', {
          class: 'chip-btn', 'aria-pressed': String(loadSettings().difficulty === id), 'data-difficulty': id,
          onclick: () => { saveSettings({ difficulty: id }); draw(); }
        }, d.label)));
    };
    draw();
    void settings;
    return row;
  }

  cashPicker() {
    const save = loadSave();
    const list = h('div', { class: 'stack-list' }, TABLES.map((t) => {
      const locked = save.bankroll < t.min;
      return h('button', { class: 'big', disabled: locked, 'data-table': t.id, onclick: () => this.buyIn(t) },
        h('span', {}, h('b', {}, `${t.name} · ${chipsText(t.sb)}/${chipsText(t.bb)}`), h('small', {}, locked ? `Needs ${chipsText(t.min)} in your bankroll` : `Buy in ${chipsText(t.min)} – ${chipsText(t.max)}`)),
        h('span', { class: 'right' }, locked ? '🔒' : '▶'));
    }));
    this.show('cash', h('div', { class: 'box' },
      this.header('Cash tables', h('span', {}, 'Bankroll ', h('span', { class: 'bankroll' }, chipsText(save.bankroll)))),
      this.difficultyRow(), list,
      h('div', { class: 'row end' }, h('button', { class: 'chip-btn', onclick: () => this.menu() }, 'Back'))));
  }

  buyIn(t) {
    const save = loadSave();
    const max = Math.min(t.max, save.bankroll);
    let amount = Math.min(max, Math.round((t.min + t.max) / 2 / t.bb) * t.bb);
    const label = h('b', { class: 'bankroll' }, chipsText(amount));
    const slider = h('input', { type: 'range', min: t.min, max, step: t.bb, value: amount, 'aria-label': 'Buy-in' });
    slider.addEventListener('input', () => { amount = Number(slider.value); label.textContent = chipsText(amount); });
    this.show('buyin', h('div', { class: 'box' },
      this.header(t.name, `Blinds ${chipsText(t.sb)}/${chipsText(t.bb)} · ${DIFFICULTIES[loadSettings().difficulty].label} robots`),
      h('p', {}, 'Bring ', label, ' to the table from your bankroll of ', chipsText(save.bankroll), '.'),
      max > t.min ? slider : null,
      h('div', { class: 'row end' },
        h('button', { class: 'chip-btn', onclick: () => this.cashPicker() }, 'Back'),
        h('button', { class: 'btn', 'data-go': 'sit', onclick: () => this.startCash(t, amount) }, 'Sit down'))));
  }

  sngScreen() {
    const save = loadSave();
    const can = save.bankroll >= SNG.entry;
    this.show('sng', h('div', { class: 'box' },
      this.header('Sit & Go', `Entry ${chipsText(SNG.entry)} from your bankroll of ${chipsText(save.bankroll)}`),
      h('p', {}, `Six players start with ${chipsText(SNG.chips)} tournament chips. Blinds go up every ${SNG.handsPerLevel} hands. The last three standing are paid: ${SNG.payouts.map(chipsText).join(', ')}.`),
      this.difficultyRow(),
      h('div', { class: 'row end' },
        h('button', { class: 'chip-btn', onclick: () => this.menu() }, 'Back'),
        h('button', { class: 'btn', disabled: !can, 'data-go': 'register', onclick: () => this.startSng() }, can ? 'Take a seat' : 'Not enough chips'))));
  }

  // --- games ---
  async startCash(table, amount) {
    const save = loadSave();
    if (save.bankroll < amount) return;
    save.bankroll -= amount;
    save.atTable = amount;
    storeSave();
    await this.play(new OfflineGame(this, { mode: 'cash', table, buyIn: amount, difficulty: loadSettings().difficulty, seed: this.seed() }));
  }

  async startSng() {
    const save = loadSave();
    if (save.bankroll < SNG.entry) return;
    save.bankroll -= SNG.entry;
    storeSave();
    await this.play(new OfflineGame(this, { mode: 'sng', difficulty: loadSettings().difficulty, seed: this.seed() }));
  }

  seed() {
    return new URLSearchParams(location.search).get('seed');
  }

  async play(game) {
    this.endGame();
    this.game = game;
    this.hidePanel('playing');
    await this.stage.setView('table');
    if (loadSettings().hints) await this.loadCoach();
    await game.run();
    if (this.game === game) this.game = null;
    if (this.screen === 'playing' || this.screen === 'paused') this.menu();
  }

  endGame() {
    if (this.game) {
      this.game.leave?.();
      this.game = null;
    }
    this.actions.hide();
    this.coach?.hide();
  }

  onSngEnd({ place, prize }) {
    const save = loadSave();
    const word = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'][place];
    this.sound.play(prize ? 'win' : 'lose');
    this.show('results', h('div', { class: 'box', 'data-place': place },
      this.header(prize ? `You finished ${word}!` : `Out in ${word} place`, prize ? `+${chipsText(prize)} to your bankroll` : 'The top three are paid'),
      h('p', {}, `Bankroll: ${chipsText(save.bankroll)}`),
      h('div', { class: 'row end' },
        h('button', { class: 'chip-btn', onclick: () => this.menu() }, 'Menu'),
        h('button', { class: 'btn', onclick: () => this.sngScreen() }, 'Play again'))));
  }

  // --- pause and friends ---
  pause() {
    if (this.screen !== 'playing') return;
    const online = !!this.game?.online;
    this.game?.pause?.();
    this.view.skipShuffle();
    const leaveText = this.game?.mode === 'sng' ? 'Leave (forfeit)' : this.game?.mode === 'lesson' || this.game?.practice ? 'Leave the lesson' : 'Leave table';
    // A room's own items: Deal from my page, Take a seat, This screen is the table
    const extra = (this.game?.pauseItems?.() ?? []).map(([label, fn, note, go]) => h('button', { class: 'big', 'data-go': go, onclick: () => { fn(); this.resume(); } },
      h('span', {}, h('b', {}, label), note ? h('small', {}, note) : null)));
    this.show('paused', h('div', { class: 'box' },
      this.header('Paused', online ? 'The table keeps playing while you’re here: your clock still runs.' : 'The robots will wait.'),
      h('div', { class: 'stack-list' },
        h('button', { class: 'big primary', 'data-go': 'resume', onclick: () => this.resume() }, h('b', {}, 'Resume'), h('span', { class: 'right' }, 'Esc')),
        ...extra,
        h('button', { class: 'big', onclick: () => this.settings(() => this.pauseAgain()) }, h('b', {}, 'Settings')),
        h('button', { class: 'big', onclick: () => this.howToPlay(() => this.pauseAgain()) }, h('b', {}, 'How to play')),
        h('button', { class: 'big', onclick: () => this.historyScreen(() => this.pauseAgain()) }, h('b', {}, 'Last hands')),
        h('button', { class: 'big', 'data-go': 'leave', onclick: () => this.leaveTable() }, h('b', {}, leaveText))),
      linkRow({ single: SINGLE, onTerms: () => this.terms(true) })));
  }

  pauseAgain() {
    this.screen = 'playing';
    this.pause();
  }

  resume() {
    this.hidePanel('playing');
    this.game?.resume?.();
  }

  leaveTable() {
    const g = this.game;
    this.endGame();
    if (g?.mode === 'lesson' || g?.practice) {
      this.view.tidy();
      this.learn();
      return;
    }
    if (g?.mode === 'cash') toast(`Back to your bankroll: ${chipsText(loadSave().bankroll)}`);
    this.menu();
  }

  howToPlay(back) {
    this.show('rules', h('div', { class: 'box wide' },
      this.header('How to play', 'No-Limit Texas Hold’em'),
      h('p', {}, 'Everyone gets two cards of their own. Five shared cards come face up in the middle: three (the flop), one (the turn), one (the river). Your hand is the best five of your two and the five shared.'),
      h('p', {}, 'There’s a round of betting before the flop and after each new card. On your turn: fold (give up), check (pass, if nobody bet), call (match the bet), or bet/raise. The two players left of the dealer button post blinds to start the pot.'),
      h('p', {}, 'Win by having the best hand at the end, or by betting so everyone else folds. Hands, best first: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card.'),
      h('p', {}, 'Keys: F fold, C check/call, R bet/raise, arrows change the size, Esc pauses. Tap the table to skip the shuffle.'),
      h('div', { class: 'row end' }, h('button', { class: 'chip-btn', onclick: () => this.learn() }, 'Lessons'), h('button', { class: 'btn', onclick: back }, 'Back'))));
  }

  settings(back) {
    const s = loadSettings();
    const choice = (key, options, after) => h('div', { class: 'row' }, options.map(([value, label]) => h('button', {
      class: 'chip-btn', 'aria-pressed': String(loadSettings()[key] === value), 'data-setting': `${key}=${value}`,
      onclick: (e) => {
        saveSettings({ [key]: value });
        for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        after?.(value);
      }
    }, label)));
    const level = this.quality.choice;
    const levelRow = h('div', { class: 'row' }, CHOICES.map((c) => h('button', {
      class: 'chip-btn', 'aria-pressed': String(level === c), 'data-quality': c,
      onclick: () => { saveChoice(c); if (c !== level) reloadNote.hidden = false; for (const b of levelRow.children) b.setAttribute('aria-pressed', String(b.dataset.quality === c)); }
    }, c[0].toUpperCase() + c.slice(1))));
    const reloadNote = h('p', { class: 'note', hidden: true }, 'Applies when the page reloads. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); location.reload(); } }, 'Reload now'));
    const res = h('input', { type: 'range', min: 0.6, max: 1, step: 0.05, value: s.resolution, 'aria-label': 'Resolution' });
    res.addEventListener('input', () => {
      saveSettings({ resolution: Number(res.value) });
      this.stage.renderer.setPixelRatio(this.quality.basePixelRatio * Number(res.value));
      this.stage.resize(false);
    });
    this.show('settings', h('div', { class: 'box wide' },
      this.header('Settings', `Graphics now: ${this.quality.level}${this.quality.choice === 'auto' ? ' (chosen for this device)' : ''}`),
      h('div', { class: 'setting' }, h('label', {}, 'Graphics'), levelRow), reloadNote,
      h('div', { class: 'setting' }, h('label', {}, 'Resolution'), res),
      h('div', { class: 'setting' }, h('label', {}, 'Shuffle'), choice('shuffle', [['full', 'Full'], ['quick', 'Quick'], ['off', 'Off']])),
      h('div', { class: 'setting' }, h('label', {}, 'Speed'), choice('speed', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']])),
      h('div', { class: 'setting' }, h('label', {}, 'Four-colour deck'), choice('fourColor', [[false, 'Off'], [true, 'On']], (on) => this.view.atlas.setFourColor(on))),
      h('div', { class: 'setting' }, h('label', {}, 'Sound'), choice('sound', [[true, 'On'], [false, 'Off']], (on) => this.sound.setEnabled(on))),
      h('div', { class: 'setting' }, h('label', {}, 'Hints from the coach'), choice('hints', [[false, 'Off'], [true, 'On']], (on) => { if (on) this.loadCoach(); else this.coach?.hide(); })),
      h('div', { class: 'setting' }, h('label', {}, 'Show my losing hands'), choice('showLosing', [[false, 'Muck'], [true, 'Show']])),
      h('div', { class: 'setting' }, h('label', {}, 'After a showdown'), choice('afterShowdown', [['wait', 'Wait for me'], ['carry', 'Carry on']])),
      h('p', { class: 'note' }, `v.${this.version} · ${this.quality.seen.renderer || 'unknown GPU'}`),
      h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: back }, 'Done'))));
  }

  stats() {
    const save = loadSave();
    const s = save.stats;
    const row = (k, v) => [h('span', {}, k), h('b', {}, v)];
    this.show('stats', h('div', { class: 'box' },
      this.header('Your stats', 'Play money, kept in this browser'),
      h('div', { class: 'coach-facts', style: { display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 12px' } },
        ...row('Bankroll', chipsText(save.bankroll)), ...row('Hands played', s.hands), ...row('Hands won', s.won),
        ...row('Net', `${s.net >= 0 ? '+' : ''}${chipsText(s.net)}`), ...row('Biggest pot won', chipsText(s.biggestPot)),
        ...row('Showdowns', s.showdowns), ...row('Sit & Gos played / paid / won', `${s.sngPlayed} / ${s.sngCashes} / ${s.sngWins}`),
        ...row('Spotted by the house', `${s.refills} × ${chipsText(REFILL)}`), ...row('Lessons done', Object.keys(save.lessons).length)),
      h('div', { class: 'row end', style: { marginTop: '12px' } },
        h('button', { class: 'chip-btn', onclick: () => { if (confirm('Start again with 10,000 chips? Stats and lessons are cleared.')) { resetSave(); this.menu(); } } }, 'Start over'),
        h('button', { class: 'btn', onclick: () => this.menu() }, 'Back'))));
  }

  historyScreen(back) {
    const list = (this.game?.history ?? loadHistory()).slice().reverse();
    const items = list.length ? list.map((r) => {
      const me = r.players.find((p) => p.seat === 0);
      const delta = me && me.end !== undefined ? me.end - me.stack : null;
      return h('details', { class: 'hand-item' },
        h('summary', {}, h('span', {}, `Hand ${r.no}${me?.hole ? ` · ${me.hole.join(' ')}` : ''}${r.board.length ? ` · ${r.board.join(' ')}` : ''}`),
          delta === null ? h('span', {}, '') : h('span', { class: delta >= 0 ? 'win' : 'loss' }, `${delta >= 0 ? '+' : ''}${chipsText(delta)}`)),
        h('ol', {}, describeRecord(r).map((line) => h('li', {}, line))));
    }) : [h('p', {}, 'No hands yet.')];
    this.show('history', h('div', { class: 'box wide' }, this.header('Last hands', 'The last 50, newest first'), ...items,
      h('div', { class: 'row end', style: { marginTop: '10px' } }, h('button', { class: 'btn', onclick: back }, 'Back'))));
  }

  async learn() {
    this.show('learn-loading', h('div', { class: 'box' }, h('p', {}, 'Opening the lessons…')));
    try {
      const { openLessons } = await import('./tutorial/index.js');
      openLessons(this);
    } catch (error) {
      console.error(error);
      toast('The lessons couldn’t load. Reload the page to try again.');
      this.menu();
    }
  }

  async friends() {
    this.show('friends-loading', h('div', { class: 'box' }, h('p', {}, 'Opening multiplayer…')));
    try {
      const { openFriends } = await import('./net/friends.js');
      openFriends(this);
    } catch (error) {
      console.error(error);
      toast('Multiplayer couldn’t load. Reload the page to try again.');
      this.menu();
    }
  }

  async loadCoach() {
    if (this.coach) return this.coach;
    const { Coach } = await import('./tutorial/coach.js');
    this.coach = new Coach(this);
    return this.coach;
  }

  // --- after the first interaction: the rest of the deck, then multiplayer ---
  afterInteractive() {
    this.view.atlas.fillIdle();
    const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200));
    idle(async () => {
      // Back into a room after a reload, or "Join?" for a page opened from an invite link
      if (!SINGLE) {
        try {
          const { bootNet } = await import('./net/friends.js');
          await bootNet(this);
        } catch (error) { console.warn('net', error); }
      }
    });
  }

  // --- for the play scripts: what's on screen, never the deck ---
  installTestHook(test) {
    if (!test) return;
    const app = this;
    window.__poker = {
      state: () => ({
        screen: app.screen,
        quality: app.quality.level,
        view: app.stage.view,
        version: app.version,
        interactiveMs: app.interactiveMs,
        frames: app.stage.frames,
        lastFrameMs: app.stage.lastFrameMs,
        auto: app.stage.watcher ? { pixelScale: app.stage.watcher.pixelScale, level: app.stage.watcher.level, warm: app.stage.watcher.warm, frames: app.stage.watcher.frames } : null,
        idleReady: app.view.atlas.drawn.every(Boolean),
        zoom: { ...app.stage.viewControl.visible(), tucked: app.view.tuckAmount() > 0.5 },
        // How tall a board card's corner index is on screen (CSS px), and where the camera and the cards are (a sum: nothing about faces)
        indexPx: +(app.view.labels.indexPx ?? 0).toFixed(1),
        // The close-up layers' width (0 before the first card needs one) and the width the screen asks for
        closeWidth: app.view.atlas.close?.width ?? 0,
        closeWanted: app.view.atlas.closeWanted,
        // How many cards on the table show from a close-up layer (your hand, the board, shown hands)
        closeShown: app.view.deck.poses.filter((p) => p.close >= 0).length,
        smallBoard: app.view.labels.smallBoard,
        camera: app.stage.camera.position.toArray().map((n) => +n.toFixed(4)),
        poseSum: +app.view.deck.poses.reduce((a, p) => a + p.pos.x + p.pos.y * 3 + p.pos.z * 7, 0).toFixed(5),
        actionBar: app.actions.el.hidden ? null : app.actions.mode,
        // What the table shows (view.js drawn(): the board, card counts, your own cards, shown hands, chip piles), and the status line
        drawn: app.view.drawn(),
        statusLine: app.actions.statusEl.hidden ? null : app.actions.statusEl.textContent,
        game: app.game?.visible?.() ?? null,
        // In a lesson (a lesson table, or a practice game): Pip's words, his box and the cards he must not cover, his history and page
        lesson: app.coach?.always ? {
          lesson: app.game?.lessonId ?? null,
          coach: app.coach.el.hidden ? null : app.coach.el.textContent.slice(0, 400),
          ...app.coach.boxes(),
          history: app.coach.history.length, page: app.coach.index
        } : null,
        net: app.net?.visible?.() ?? null,
        bankroll: loadSave().bankroll
      }),
      // What the GPU holds (counts, from three) and the JS heap (Chrome only), for npm run perf
      memory: () => {
        const info = app.stage.renderer.info;
        const textures = [];
        app.stage.scene.traverse((o) => {
          for (const m of [o.material].flat()) for (const v of Object.values(m ?? {})) if (v?.isTexture && v.image) textures.push(v);
        });
        // The cards' arrays are shader uniforms, not material maps
        for (const t of [app.view.atlas.texture, app.view.atlas.closeTexture]) if (t) textures.push(t);
        const bytes = [...new Set(textures)].reduce((a, t) => {
          const img = t.image;
          const w = img.width ?? img.data?.width ?? 0, h = img.height ?? img.data?.height ?? 0, d = img.depth ?? 1;
          return a + w * h * d * 4 * (t.generateMipmaps ? 1.33 : 1);
        }, 0);
        return { textures: info.memory.textures, geometries: info.memory.geometries, calls: info.render.calls, triangles: info.render.triangles,
          textureMB: +(bytes / 1048576).toFixed(1), heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
      },
      grab: () => {
        app.stage.renderer.render(app.stage.scene, app.stage.camera);
        return app.stage.canvas.toDataURL('image/jpeg', 0.7);
      },
      fast: (on = true) => { if (app.game) app.game.fast = on; },
      // A shuffle show by name, played at the menu (tools/play/reel.mjs)
      show: (name) => (app.game ? null : app.view.shuffle(() => (Math.random() * 4294967296) >>> 0, { show: name }).then(() => true)),
      zoom: (z, x, zz) => app.stage.viewControl.jump(z, x === undefined ? null : new app.stage.home.target.constructor(x, app.stage.home.target.y, zz)),
      // For looking at the table from elsewhere in the play scripts: a camera position and target, or nothing to go back
      look: (p, t) => {
        const cam = app.stage.camera;
        if (p) { cam.position.set(...p); cam.lookAt(...t); } else app.stage.resize(false);
        cam.updateMatrixWorld();
        app.stage.request(2);
      },
      single: SINGLE_FILE
    };
  }
}

export { wait, ROBOTS };
