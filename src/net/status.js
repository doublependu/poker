// The room's status line: one sentence saying what the table is doing now and who it waits for, on every page in a room. Pure, so the
// tests run it in Node: room-game.js gathers what it needs from the room and the page.
//
// `x`:
//   net          the room's state (state.js)
//   me           this page's seat, or -1
//   screen       this page is the table screen
//   presence     (pid) → 'here' | 'away' | 'lost' | null (null: not in the room)
//   dealer       { pid, label } of the page that deals: this hand's dealer while a hand is in play, else the one that would deal next.
//                `label` is "your page", "the table screen" or "Ada's page"; null when no page can deal
//   now          the server's time, ms
//   connected    false while the connection is being restored
//   catching     this page is skipping to now
//   dealing      this page is still drawing the shuffle and the deal
//   hasCards     your two cards have arrived (this hand)
//
// → { text, key }. `key` is the text without its countdown, so a screen reader hears the line when who or what changes, not every second.

import { nextHandAt, waitingFor, VOID_MS } from './state.js';
import { STREETS } from '../poker/table.js';

const LATE_MS = 3000;
const CARDS_LATE_MS = 2500;

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const secs = (ms) => `${Math.max(0, Math.ceil(ms / 1000))} s`;

/** Why a page isn't answering, as a clause: "it's in the background" */
function trouble(state) {
  return state === 'away' ? 'it’s in the background' : state === 'lost' ? 'its connection dropped' : state ? null : 'it has left';
}

export function statusLine(x) {
  const line = (text) => ({ text, key: text.replace(/\d+ s\b/g, '#') });
  const { net, me, screen, presence, dealer, now } = x;
  const t = net.table, h = t.hand;
  const live = !!h && h.phase !== 'done';
  const name = (s) => (s === me ? 'you' : t.seats[s]?.name ?? `Seat ${s + 1}`);
  const ownerState = (s) => (net.owners[s] ? presence(net.owners[s]) : 'here');
  const dealerState = dealer ? presence(dealer.pid) : null;
  const dl = dealer?.label ?? null;

  if (x.connected === false) return line('Reconnecting to the server…');
  if (x.catching) return line('Catching up…');

  if (!live) {
    const free = t.seats.some((p) => !p);
    if (me < 0 && !screen) return line(free ? 'Take a seat to play, or watch from here' : 'Watching: every seat is taken');
    const seated = t.seats.filter(Boolean).length;
    const robotsToCome = Math.max(0, net.settings.robots - Object.keys(net.bots).length);
    if (!net.running) {
      if (seated + robotsToCome < 2) return line('Waiting for another player: send them the invite link (top-left)');
      return line(`Press Deal when everyone’s in${dl ? ` · ${dl} deals` : ''}`);
    }
    const withChips = t.seats.filter((p) => p && p.stack > 0 && !p.out).length;
    if (withChips + robotsToCome < 2) return line('Waiting for another player with chips');
    if (!dealer) return line('Waiting for a page that can deal: a player’s, or the table screen');
    const at = nextHandAt(net, new Set(Object.values(net.owners).filter((pid) => presence(pid) === 'here')));
    // Late: the hand is due and its dealer hasn't started it
    if (now > at + LATE_MS) {
      const why = trouble(dealerState);
      return line(`Waiting for ${dl} to deal${why ? `: ${why}` : ''}`);
    }
    if (net.hand?.done && h?.voided) return line(`Hand cancelled: the dealing page went quiet, so every bet went back · next hand in ${secs(at - now)}`);
    if (net.hand?.done && net.hand.showdown) {
      const seats = waitingFor(net, null).filter((s) => ownerState(s) === 'here');
      if (seats.length) {
        const names = seats.map(name).sort((a, b) => (a === 'you' ? -1 : b === 'you' ? 1 : 0));
        return line(`Waiting for ${list(names)} to press Next hand · ${secs(at - now)}`);
      }
    }
    if (net.hand?.done && h?.result?.byFolds) {
      const w = h.result.won.findIndex((n) => n > 0);
      if (w >= 0) {
        const who = w === me ? 'You win' : `${name(w)} wins`;
        return line(`${who} ${h.result.won[w]} · next hand in ${secs(at - now)}`);
      }
    }
    return line(`Next hand in ${secs(at - now)} · ${dl} deals`);
  }

  // A hand in play
  if (x.dealing) return line(`Hand ${h.no} · ${dl ?? 'the dealing page'} is dealing`);
  const late = now > net.lastTs + LATE_MS;
  const cancelIn = secs(net.lastTs + VOID_MS - now);
  // `verb` and `rest`: "turns" and "the flop", for "Ada's page turns the flop" and "Waiting for Ada's page to turn the flop"
  const dealerWait = (verb, rest, lead = '') => {
    if (!late) return line(lead ? `${lead}: ${dl} ${verb} ${rest}` : cap(`${dl} ${verb} ${rest}`));
    const why = trouble(dealerState);
    return line(`Waiting for ${dl} to ${verb.replace(/s$/, '')} ${rest}${why ? `: ${why}` : ''} · the hand is cancelled in ${cancelIn} if it doesn’t`);
  };
  if (h.phase === 'board') return dealerWait('turns', `the ${STREETS[h.street + 1] ?? 'next card'}`);
  if (h.phase === 'reveal') return dealerWait('turns', 'the hands up', 'All in');
  if (h.phase === 'showdown') return dealerWait('turns', 'the hands up', 'Showdown');
  // Betting
  const inHand = me >= 0 && h.inHand[me];
  if (inHand && !x.hasCards && now > net.lastTs + CARDS_LATE_MS && !h.folded[me]) {
    const why = trouble(dealerState);
    return line(`Waiting for your cards from ${dl}${why ? `: ${why}` : '…'}`);
  }
  const s = h.toAct;
  if (net.bots[s] !== undefined) {
    if (late && dealerState !== 'here') return line(`${name(s)} (robot) waits for ${dl}: ${trouble(dealerState)} · the hand is cancelled in ${cancelIn} if it doesn’t come back`);
    return line(`${name(s)} (robot) is thinking`);
  }
  const left = secs(Math.min(net.settings.seconds * 1000, net.turnTs + net.settings.seconds * 1000 - now));
  if (s === me) return line(`Your turn · ${left}`);
  const why = ownerState(s) === 'here' ? null : trouble(ownerState(s));
  return line(`${name(s)} to act · ${left}${why ? ` · ${name(s)}’s page: ${why}` : ''}`);
}
