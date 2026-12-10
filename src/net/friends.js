// "Play with friends": what a room needs, the table's settings for a new room, and the way into p3p2's panel.

import { h } from '../ui/dom.js';
import { chipsText } from '../ui/labels.js';
import { loadSettings, saveSettings } from '../save.js';
import { getP3P2 } from './boot.js';
import { sanitize } from './state.js';

export { bootNet } from './boot.js';

const HUB = 'https://hub.p3p2.me';
const SETUP = 'https://maize.live/setup-p3p2.html';

export function openFriends(app) {
  const secure = window.isSecureContext && !!crypto?.subtle;
  const s = sanitize(loadSettings().room ?? {});
  const set = (patch) => { const next = sanitize({ ...sanitize(loadSettings().room ?? {}), ...patch }); saveSettings({ room: next }); return next; };
  const choice = (key, options, current) => h('div', { class: 'row' }, options.map(([value, label]) => h('button', {
    class: 'chip-btn', 'aria-pressed': String(current === value), 'data-room': `${key}=${value}`,
    onclick: (e) => { set({ [key]: value }); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); }
  }, label)));
  app.show('friends', h('div', { class: 'box wide' },
    app.header('Play with friends', 'Each player on their own phone, tablet or computer'),
    h('p', {}, 'Rooms go through a p3p2 server: a small relay that you and your friends share. Whoever runs it makes a room for this game and sends everyone the invite link, or shows its QR code. Open the link and you’re at the table.'),
    h('p', {}, h('a', { href: HUB, target: '_blank', rel: 'noopener' }, 'A free temporary server'), ' (one room, up to 5 people, an hour at most) · ',
      h('a', { href: SETUP, target: '_blank', rel: 'noopener' }, 'Set up your own')),
    h('h3', {}, 'The table, for a new room'),
    h('p', { class: 'note' }, 'Whoever opens a room first sets these. Chips in a room are play money, separate from your bankroll.'),
    h('div', { class: 'setting' }, h('label', {}, 'Blinds'), choice('bb', [[10, '5/10'], [50, '25/50'], [200, '100/200']], s.bb)),
    h('div', { class: 'setting' }, h('label', {}, 'Buy-in'), choice('buyIn', [[s.bb * 50, chipsText(s.bb * 50)], [s.bb * 100, chipsText(s.bb * 100)], [s.bb * 200, chipsText(s.bb * 200)]], s.buyIn)),
    h('div', { class: 'setting' }, h('label', {}, 'Seconds to act'), choice('seconds', [[20, '20'], [30, '30'], [60, '60']], s.seconds)),
    h('div', { class: 'setting' }, h('label', {}, 'Robots in empty seats'), choice('robots', [[0, 'None'], [1, '1'], [2, '2'], [3, '3']], s.robots)),
    h('div', { class: 'setting' }, h('label', {}, 'Rebuy when broke'), choice('rebuy', [[true, 'Yes'], [false, 'No']], s.rebuy)),
    h('h3', {}, 'Who deals'),
    h('p', { class: 'note' }, 'Whoever opens the room deals from their own page while they play: nobody needs a second screen. Any player can take over with Deal from my page, and a TV or tablet can be the table instead (This screen is the table, in the pause menu). The game never shows the deck on the dealing page, but a browser’s developer tools could, so use a table screen if that matters. Every card is promised in advance with a hash that the other pages check, and each player’s cards are sealed so only they can read them, even on the server.'),
    secure ? null : h('p', { class: 'note' }, 'This page isn’t on a secure (https) address, so it can’t seal cards: open the game’s https site to play in a room.'),
    h('div', { class: 'row end', style: { marginTop: '10px' } },
      h('button', { class: 'chip-btn', onclick: () => app.terms(true) }, 'Terms'),
      h('button', { class: 'chip-btn', onclick: () => app.menu() }, 'Back'),
      h('button', { class: 'btn', disabled: !secure, 'data-go': 'panel', onclick: () => getP3P2(app).open() }, 'Open multiplayer'))));
}
