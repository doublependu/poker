// Why a hand won, in words, from the evaluator's packed scores. For each pot it compares the winner with the best hand that lost: different
// kinds of hand rank by kind; the same kind is decided by the first rank that differs, named for what it means in that kind (the pair, the
// kicker, the top of a straight, the fifth card). It also covers the board playing, ties (suits never break one; the odd chip), side pots
// and hands that weren't shown. Pure, for the lessons, practice hands and the result card's Why?.

import { evaluate, bestFive, HIGH_CARD, PAIR, TWO_PAIR, TRIPS, STRAIGHT, FLUSH, FULL_HOUSE, QUADS, STRAIGHT_FLUSH, describe } from './evaluate.js';
import { RANK_NAMES, RANK_PLURALS } from './cards.js';

const rankAt = (score, i) => (score >> (16 - 4 * i)) & 15;
const cat = (score) => score >> 20;
const one = (r) => RANK_NAMES[r].toLowerCase();
const many = (r) => RANK_PLURALS[r].toLowerCase();
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth'];
const KIND = ['no pair', 'a pair', 'two pair', 'three of a kind', 'a straight', 'a flush', 'a full house', 'four of a kind', 'a straight flush'];
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

/** A hand's short name: 'ace high', 'pair of kings', 'flush' */
function short(score) {
  const r0 = rankAt(score, 0);
  switch (cat(score)) {
    case HIGH_CARD: return `${one(r0)} high`;
    case PAIR: return `pair of ${many(r0)}`;
    case TWO_PAIR: return 'two pair';
    case TRIPS: return `three ${many(r0)}`;
    case STRAIGHT: return 'straight';
    case FLUSH: return 'flush';
    case FULL_HOUSE: return 'full house';
    case QUADS: return `four ${many(r0)}`;
    default: return r0 === 12 ? 'royal flush' : 'straight flush';
  }
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** The first rank position at which two scores of the same kind differ, or -1 */
function firstDiff(a, b) {
  for (let i = 0; i < 5; i++) if (rankAt(a, i) !== rankAt(b, i)) return i;
  return -1;
}

/**
 * Explains one comparison: winner w beats loser l (both seats with scores). `who(seat)` → { name: 'Rivet' | 'you', poss: "Rivet's" |
 * 'your', alone: "Rivet's" | 'yours' }.
 */
function compare(w, l, scores, who) {
  const a = scores[w], b = scores[l];
  const W = who(w), L = who(l);
  const ca = cat(a), cb = cat(b);
  if (ca !== cb) return { text: `${cap(W.poss)} ${short(a)} beats ${L.poss} ${short(b)}: ${KIND[ca]} ranks above ${KIND[cb]}.`, rank: -1 };
  const i = firstDiff(a, b);
  const ra = rankAt(a, i), rb = rankAt(b, i);
  const both = `${cap(W.name)} and ${L.name} both have`;
  const beat = (x, y, plural = false) => `${W.poss} ${plural ? many(x) : one(x)} beat${plural ? '' : 's'} ${L.poss} ${plural ? many(y) : one(y)}`;
  const kicker = (lead) => `${lead}. Next comes the best other card${i > 1 ? 's, and the first that differs decides' : ''}: ${beat(ra, rb)}.`;
  let text;
  switch (ca) {
    case STRAIGHT:
    case STRAIGHT_FLUSH:
      text = `${both} ${KIND[ca]}; ${W.alone} runs to the ${one(ra)}, ${L.alone} to the ${one(rb)}.`;
      break;
    case FLUSH:
      text = i === 0 ? `${both} a flush; ${W.alone} is ${one(ra)} high, ${L.alone} ${one(rb)} high.`
        : `${both} ${a0(one(rankAt(a, 0)))}-high flush; the ${ORDINAL[i]} card decides: ${beat(ra, rb)}.`;
      break;
    case HIGH_CARD:
      text = i === 0 ? `Neither hand has a pair, so the highest card decides: ${beat(ra, rb)}.`
        : `Neither hand has a pair, and both are ${one(rankAt(a, 0))} high; the ${ORDINAL[i]} card decides: ${beat(ra, rb)}.`;
      break;
    case PAIR:
      text = i === 0 ? `${both} a pair; ${beat(ra, rb, true)}.` : kicker(`${both} a pair of ${many(rankAt(a, 0))}`);
      break;
    case TWO_PAIR:
      text = i === 0 ? `${both} two pair; the top pair counts first: ${beat(ra, rb, true)}.`
        : i === 1 ? `${both} ${many(rankAt(a, 0))} up; the second pair decides: ${beat(ra, rb, true)}.`
          : `${both} ${many(rankAt(a, 0))} and ${many(rankAt(a, 1))}; the fifth card decides: ${beat(ra, rb)}.`;
      break;
    case TRIPS:
      text = i === 0 ? `${both} three of a kind; ${beat(ra, rb, true)}.` : kicker(`${both} three ${many(rankAt(a, 0))}`);
      break;
    case FULL_HOUSE:
      text = i === 0 ? `${both} a full house; the three of a kind counts first: ${many(ra)} beat ${many(rb)}.`
        : `${both} a full house, ${many(rankAt(a, 0))} full; the pair decides: ${beat(ra, rb, true)}.`;
      break;
    case QUADS:
      text = i === 0 ? `${both} four of a kind; ${beat(ra, rb, true)}.` : `${both} four ${many(rankAt(a, 0))}; the fifth card decides: ${beat(ra, rb)}.`;
      break;
    default:
      text = '';
  }
  return { text, rank: ra };
}

const a0 = (word) => (/^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`);

/** 'you and Volt', 'Rivet, Volt and you' */
function list(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * hand: { board, shown: { seat: [two cards] } or an array, mucked: seats (array or booleans), pots: [{ amount, eligible, winners }],
 * button, size }. Options: name(seat) → a display name; me: your seat (-1 when watching); mine: your two cards, which only your page knows:
 * when you mucked, the explanation still compares your hand with the winner's (you lost to it, whatever the table saw).
 * Returns { hands: { seat: { five, score, name } }, lines: [sentences], deciding: [cards to glow] }.
 */
export function explainShowdown(hand, { name = (s) => `Seat ${s + 1}`, me = -1, mine = null } = {}) {
  const { board, pots = [], button = 0, size = 6 } = hand;
  const shown = {};
  for (const [s, c] of Object.entries(hand.shown ?? {})) if (c) shown[s] = c;
  const myMuck = me >= 0 && mine?.length === 2 && !shown[me] && pots.some((p) => p.eligible.includes(me));
  if (myMuck) shown[me] = mine;
  const mucked = new Set(Array.isArray(hand.mucked) ? hand.mucked.flatMap((m, s) => (m === true ? [s] : typeof m === 'number' ? [m] : [])) : []);
  const who = (s) => (Number(s) === me
    ? { name: 'you', poss: 'your', alone: 'yours' }
    : { name: name(Number(s)), poss: `${name(Number(s))}'s`, alone: `${name(Number(s))}'s` });
  const scores = {}, hands = {};
  for (const [s, cards] of Object.entries(shown)) {
    if (board.length + cards.length < 5) continue;
    const all = [...cards, ...board];
    scores[s] = evaluate(all);
    hands[s] = { five: bestFive(all), score: scores[s], name: describe(scores[s]) };
  }
  const lines = [];
  const deciding = new Set();
  const boardScore = board.length >= 5 ? evaluate(board) : null;
  const seen = new Set();
  const add = (line) => { if (line && !seen.has(line)) { seen.add(line); lines.push(line); } };
  const split = pots.length > 1;
  let youCompared = false;
  pots.forEach((pot, k) => {
    const contenders = pot.eligible.filter((s) => scores[s] !== undefined);
    const winners = pot.winners.filter((s) => scores[s] !== undefined);
    const label = !split ? '' : k === 0 ? 'Main pot' : pots.length > 2 ? `Side pot ${k}` : 'Side pot';
    if (split) {
      const players = k === 0 && pot.eligible.length >= 3 ? `all ${WORDS[pot.eligible.length]} players` : list(pot.eligible.map((s) => who(s).name));
      const left = k > 0 ? pots[k - 1].eligible.filter((s) => !pot.eligible.includes(s)) : [];
      const why = left.length ? `, because ${list(left.map((s) => who(s).name))} ${left.length > 1 ? 'were' : 'was'} all in for less` : '';
      add(`${label} (${players}${why}): ${list(pot.winners.map((s) => who(s).name)) || 'nobody'}.`.replace(/^(\w)/, (c) => c.toUpperCase()));
    }
    if (!winners.length) return;
    const losers = contenders.filter((s) => !winners.includes(s)).sort((x, y) => scores[y] - scores[x]);
    if (winners.length > 1) {
      // A tie: the board plays, or the same five ranks
      const all = winners.length === 2 ? 'both of you' : `all ${WORDS[winners.length]} of you`;
      if (boardScore !== null && scores[winners[0]] === boardScore) add(`The best five for ${winners.includes(me) ? all : list(winners.map((s) => who(s).name))} are the five on the board: the pot is split.`);
      else add(`${list(winners.map((s) => cap(who(s).name)))} have the same five ranks (${short(scores[winners[0]])}), and suits never break a tie: split pot.`);
      const odd = pot.amount % winners.length;
      if (odd) {
        const order = winners.slice().sort((x, y) => ((x - button - 1 + size) % size) - ((y - button - 1 + size) % size));
        add(`The odd chip${odd > 1 ? 's go' : ' goes'} to ${who(order[0]).name}, first to the left of the button.`);
      }
      for (const w of winners) for (const c of hands[w].five) deciding.add(c);
    } else if (losers.length) {
      // Against the best hand that lost, and against yours too (once) when that was someone else's
      const w = winners[0];
      const against = losers.includes(me) && losers[0] !== me && !youCompared ? [losers[0], me] : [losers[0]];
      if (against.includes(me)) youCompared = true;
      for (const l of against) {
        const { text, rank } = compare(w, l, scores, who);
        add(l === me && myMuck ? `${text} You mucked, so nobody else saw your cards.` : text);
        for (const c of hands[w].five) if (rank < 0 || c >> 2 === rank) deciding.add(c);
      }
    } else {
      for (const c of hands[winners[0]].five) deciding.add(c);
    }
    for (const s of pot.eligible) {
      if (scores[s] !== undefined || !mucked.has(Number(s))) continue;
      const W = who(s);
      add(W.name === 'you' ? 'You didn’t show, so your cards couldn’t win.' : `${W.name} didn’t show, so their cards couldn’t win.`);
    }
  });
  return { hands, lines, deciding: [...deciding] };
}
