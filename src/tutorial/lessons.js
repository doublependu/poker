// The lessons, three tracks of short scripts. Each runs on the lesson table (engine.js): stacked hands, scripted robots, and Pip
// explaining as it goes. Intermediate was left open by the prompt, so its contents are proposed (plan 0, Decision 4). "Counting cards"
// is taught as counting outs and odds (Decision 3).

import { parseCards } from '../poker/cards.js';
import { countOuts } from '../poker/odds.js';
import { CATEGORIES } from '../poker/evaluate.js';

/** Asks until the right answer; `why` is said after */
async function quiz(L, question, options, right, why, wrongText = 'Not that one. Have another look.') {
  for (;;) {
    const i = await L.ask(question, options);
    if (i === right) {
      await L.say(['Right!', ...(Array.isArray(why) ? why : [why])]);
      return;
    }
    await L.say(wrongText, { buttons: [['Try again', true]] });
  }
}

const outsList = (outs) => {
  const by = {};
  for (const o of outs) (by[o.makes] ??= []).push(o);
  return Object.entries(by).map(([k, list]) => [k, `${list.length}${list.some((o) => o.tainted) ? ` (${list.filter((o) => o.tainted).length} tainted)` : ''}`]);
};

export const TRACKS = [
  { id: 'beginner', title: 'Learn the rules', sub: 'Beginner · how a hand of Hold’em works' },
  { id: 'intermediate', title: 'Play better', sub: 'Intermediate · position, odds, sizing, reading the table' },
  { id: 'advanced', title: 'Counting cards', sub: 'Advanced · outs, odds, blockers, then count drills' }
];

export const LESSONS = [
  // ---------------- Beginner ----------------
  {
    id: 'b1', track: 'beginner', title: 'Hand rankings', blurb: 'The nine kinds of hand, best first, and a “which wins?” quiz',
    async run(L) {
      await L.table({ players: [] });
      await L.say(['Hi, I’m Pip. I’ll sit next to you while you learn.', 'Poker hands are made of five cards. Here are the kinds of hand, from the best down.']);
      const pics = [
        ['Ah Kh Qh Jh Th', 'A straight flush: five in a row, all one suit. Ace-high is a royal flush, the best hand there is.'],
        ['9c 9d 9h 9s Kd', 'Four of a kind: four cards of the same rank.'],
        ['Qs Qd Qc 7h 7s', 'A full house: three of a kind and a pair. Here, queens full of sevens.'],
        ['Ad Jd 8d 5d 2d', 'A flush: five cards of one suit, in any order.'],
        ['8s 7d 6c 5h 4s', 'A straight: five in a row, any suits. An ace can be high (A-K-Q-J-T) or low (5-4-3-2-A).'],
        ['Jc Jh Js 9d 3c', 'Three of a kind: three of one rank.'],
        ['Kc Kd 6h 6s Ac', 'Two pair: two different pairs, and a fifth card, the kicker.'],
        ['Td Th Ac 8s 4d', 'A pair: two of one rank.'],
        ['As Qd 9c 6h 3s', 'High card: nothing else. The highest card decides, then the next, and so on.']
      ];
      for (const [cards, text] of pics) {
        await L.picture(cards);
        await L.say(text);
      }
      await L.say('When two hands are the same kind, the higher ranks win: a pair of kings beats a pair of tens. If those match too, the next highest cards (the kickers) decide. Let’s try a few.');
      await L.faceOff({ a: 'Ah Kd', b: 'Qs Qc', board: 'Qh 9c 4d 7s 2h' });
      await quiz(L, 'Two players and five shared cards. Each makes the best five of seven. Who wins?', ['Left hand (A K)', 'Right hand (Q Q)', 'It’s a split'], 1,
        'The queens make three of a kind with the queen on the board. Ace-king has only ace high.');
      await L.faceOff({ a: 'Ah 5h', b: 'Ks Kc', board: 'Kh 9h 2h 7c 3d' });
      await quiz(L, 'And this one?', ['Left hand (A♥ 5♥)', 'Right hand (K K)', 'It’s a split'], 0,
        'Five hearts: a flush beats three kings. The order matters, so learn it well!');
    }
  },
  {
    id: 'b2', track: 'beginner', title: 'The deal and four betting rounds', blurb: 'Preflop, flop, turn and river',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'rivet' }, { seat: 4, robot: 'gasket' }] });
      await L.say(['Let’s play a hand with Rivet and Gasket. I’ll tell you what to do this time.', 'Each player gets two cards of their own, face down. Then there are up to four rounds of betting.']);
      await L.deal({ holes: { 0: 'Ah Qh', 3: '9c 9d', 4: 'Jc Tc' }, board: 'Qs 8h 3c 2d Kh', button: 0 });
      await L.play();
      L.glow({ mine: [0, 1] });
      await L.say(['These are your cards: the ace and queen of hearts. Only you can see them.', 'This first round is the preflop. The blinds have put chips in already, so you can fold, call 10 to stay in, or raise.']);
      L.clearGlow();
      await L.you({ allow: ['call'], say: 'Call 10 to see the flop.' });
      await L.play();
      L.glow({ board: [0, 1, 2] });
      await L.say(['The flop: three shared cards, face up. Everyone uses them.', 'You paired your queen! Nobody has bet in this round, so you can check: stay in without putting chips in.']);
      L.clearGlow();
      await L.you({ allow: ['check'], say: 'Check.' });
      await L.play();
      L.glow({ board: [3] });
      await L.say('The turn: a fourth shared card, and another round of betting.');
      L.clearGlow();
      await L.you({ allow: ['check'], say: 'Check again.' });
      await L.play();
      L.glow({ board: [4] });
      await L.say('The river: the fifth and last card, and the last round of betting.');
      L.clearGlow();
      await L.you({ allow: ['check'], say: 'Check once more, and we’ll see who wins.' });
      await L.play();
      await L.say(['The showdown: everyone left shows their cards, and the best five-card hand wins the pot.', 'Your pair of queens beat Rivet’s pair of nines. Well done!']);
    }
  },
  {
    id: 'b3', track: 'beginner', title: 'The blinds and the button', blurb: 'Who bets first, and why',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'dialup' }, { seat: 4, robot: 'widget' }] });
      await L.deal({ holes: { 0: 'Kd 7c', 3: 'Jh 4s', 4: '8d 8c' }, board: '7h 2c Ts 3s Qd', button: 3 });
      await L.play();
      await L.say(['See the white disc? That’s the dealer button. It moves one seat to the left every hand.', 'The two players to its left post blinds before any cards: a small blind (5 here) and a big blind (10). That gives everyone something to play for.']);
      await L.say(['You’re the big blind this hand, so you’ve already put in 10.', 'Betting starts left of the big blind and goes round. Dial-Up called, and Widget completed the small blind to 10.']);
      await L.say('Nobody raised, so you have the option: check and see the flop for free, or raise.');
      await L.you({ allow: ['check'], say: 'Check to see the flop.' });
      await L.play();
      await L.say('After the flop, betting starts with the first player still in left of the button. The button acts last, which is an advantage: you see what everyone else does first.');
      await L.playOut('check');
      await L.say('Next hand the button moves on, and someone else pays the blinds. Over a round, everyone pays the same.');
    }
  },
  {
    id: 'b4', track: 'beginner', title: 'Check, bet, call, raise, fold', blurb: 'Every move you can make',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'sprocket' }] });
      await L.say(['Just you and Sprocket this time. On your turn you can:', 'Fold (give up the hand), check (pass, if nobody has bet), bet (put chips in first), call (match a bet), or raise (bet more than someone else).']);
      await L.deal({
        holes: { 0: 'Ah Jd', 3: '9s 8s' }, board: 'Jc 7h 3s 8d Ts', button: 0,
        bots: [{ seat: 3, move: 'call' }, { seat: 3, move: 'check' }, { seat: 3, move: 'call' }, { seat: 3, move: 'bet', to: 60 }, { seat: 3, move: 'bet', to: 180 }]
      });
      await L.play();
      await L.say('Ace-jack is a good hand. Let’s raise: use the yellow button. The slider and the ½ pot, ⅔ pot and pot buttons choose how much.');
      await L.you({ allow: ['raise'], say: 'Raise.' });
      await L.play();
      await L.say('Sprocket called and then checked to you. You made top pair, jacks with an ace kicker. Bet, so worse hands pay you.');
      await L.you({ allow: ['raise'], say: 'Bet.' });
      await L.play();
      await L.say('Sprocket called, and now bets 60 into you. You’re probably still ahead, so call.');
      await L.you({ allow: ['call'], say: 'Call.' });
      await L.play();
      await L.say(['The river put a straight on the board: 7, 8, 9 (if someone has it), 10, jack. Sprocket bets big.', 'Your pair of jacks can’t beat a straight. When you’re beaten, the best move is to fold: you lose only what you’ve already put in.']);
      await L.you({ expect: 'fold', wrong: 'Here, fold. Pairs lose to straights.', say: 'Fold.' });
      await L.say('Sprocket had 9-8: a straight. Folding saved you 180 chips. Knowing when to let go is half of poker.');
    }
  },
  {
    id: 'b5', track: 'beginner', title: 'The best five of seven', blurb: 'Your two, the board’s five, any mix',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'rivet' }] });
      await L.say('You make the best five-card hand you can from seven cards: your two and the five on the board. You can use both of yours, one, or none.');
      await L.deal({ holes: { 0: 'As 2c', 3: 'Kd Jh' }, board: 'Ks Qs 9s 4s 3d', button: 0 });
      await L.playOut('check');
      await quiz(L, 'What’s your best hand?', ['A pair of kings', 'A flush, ace high', 'Ace high'], 1,
        'Your ace of spades and the four spades on the board make an ace-high flush. The 2 of clubs doesn’t play.');
      await L.deal({ holes: { 0: '2c 3d', 3: '4h 5h' }, board: 'Ah Ad Kc Ks Qh', button: 3 });
      await L.playOut('check');
      await quiz(L, 'This time: which of your cards play?', ['Both', 'One', 'Neither: the board plays'], 2,
        'Aces and kings with a queen kicker are all on the board. Both players play the board, so they split the pot.');
    }
  },
  {
    id: 'b6', track: 'beginner', title: 'Showdowns and split pots', blurb: 'Who shows first, mucking, ties',
    async run(L) {
      await L.table({ players: [{ seat: 2, robot: 'gasket' }, { seat: 4, robot: 'widget' }] });
      await L.say(['If more than one player is left after the river, there’s a showdown.', 'The last player to bet or raise on the river shows first. If nobody bet, the first player left of the button shows first.']);
      await L.deal({ holes: { 0: 'Tc Td', 2: 'Ac 4c', 4: 'Kh Qs' }, board: '9h 6c 2s 5d Jd', button: 4 });
      await L.playOut('check');
      await L.say(['A player who can see they’ve lost may muck: throw their cards away unseen. The winner always shows.', 'Your tens won.']);
      await L.say('When hands tie exactly, the pot is split. Let’s see that.');
      await L.deal({ holes: { 0: 'Ad 3c', 2: 'Ah 2d', 4: 'Kc Kd' }, board: '5h 6d 7c 8s 9h', button: 0 });
      await L.playOut('check');
      await L.say('The board is a straight, 5 to 9, and nobody can beat it, so everyone left shares the pot. Suits never break ties.');
    }
  },
  {
    id: 'b7', track: 'beginner', title: 'All-in and side pots', blurb: 'When someone runs out of chips',
    async run(L) {
      await L.table({ players: [{ seat: 2, robot: 'volt', stack: 200 }, { seat: 4, robot: 'rivet' }] });
      await L.say(['You can never be forced out of a hand for lack of chips. If you can’t match a bet, you go all-in with what you have.', 'You can then only win what you matched from each player. Anything more makes a side pot for the others.']);
      await L.deal({
        holes: { 0: 'Kh Kd', 2: 'Ac Ad', 4: 'Qs Qc' }, board: '2c 7h 9s 3d 4c', button: 4,
        bots: [{ seat: 4, move: 'call' }, { seat: 2, move: 'allin' }, { seat: 4, move: 'call' }, { seat: 4, move: 'bet', to: 300 }, { seat: 4, move: 'check' }, { seat: 4, move: 'check' }]
      });
      await L.play();
      await L.you({ allow: ['call'], say: 'Call to complete the small blind.' });
      await L.play();
      await L.say('Volt went all-in for 200, and Rivet called. Volt has only 200, so that’s all Volt can win from each of you.');
      await L.you({ allow: ['call'], say: 'Call.' });
      await L.play();
      await L.say('The main pot holds 200 from each of you: 600. Volt is in it. Anything you and Rivet bet now goes into a side pot that Volt can’t win.');
      await L.you({ allow: ['check'], say: 'Check.' });
      await L.play();
      await L.you({ allow: ['call'], say: 'Rivet bets 300 into the side pot. Call.' });
      await L.playOut('check');
      const r = L.state.hand?.result;
      const lines = (r?.pots ?? []).map((p, k) => `${k ? 'Side pot' : 'Main pot'} (${p.amount}): ${p.winners.map((s) => (s === 0 ? 'you' : L.state.seats[s]?.name)).join(' and ')}`);
      await L.say(['Volt’s aces won the main pot, but Volt couldn’t win the side pot: your kings beat Rivet’s queens for that.', ...lines]);
    }
  },
  {
    id: 'b8', track: 'beginner', title: 'Your first real hands', blurb: 'Three hands against Easy robots, with hints', practice: { hands: 3 },
    intro: ['Now play three hands for real against Easy robots. The chips here are just for practice.', 'Tap the ? button any time it’s your turn, and I’ll tell you what I’d do and why.']
  },

  // ---------------- Intermediate ----------------
  {
    id: 'i1', track: 'intermediate', title: 'Starting hands by position', blurb: 'Play fewer hands early, more on the button',
    async run(L) {
      await L.table({ players: [] });
      await L.say(['Where you sit matters. Early position (just left of the blinds) acts first after the flop, with everyone still to act behind you. The button acts last.', 'So play only strong hands early, and open up as you get closer to the button.']);
      await L.picture('Ks Jd');
      await quiz(L, 'Six players. You’re first to act, with king-jack offsuit. What do you do?', ['Raise', 'Call', 'Fold'], 2,
        'King-jack offsuit is often dominated by better kings and better jacks, and five players are still to act. Fold it early.');
      await quiz(L, 'Same hand, but everyone folds to you on the button.', ['Raise', 'Call', 'Fold'], 0,
        'On the button only the blinds are left, and you’ll act last all hand. King-jack is a good raise here.');
      await L.picture('7h 6h');
      await quiz(L, 'You’re in the big blind with 7-6 suited, and the button raises to 3 big blinds.', ['Fold', 'Call', 'Re-raise all-in'], 1,
        'You already have a big blind in, so the price is good, and suited connectors make straights and flushes that win big pots.');
      await L.say('A rough guide: from early seats play pairs 77+, AJ+, KQ. From the button add any pair, any ace, suited connectors and most broadway cards.');
    }
  },
  {
    id: 'i2', track: 'intermediate', title: 'Pot odds: when a call pays', blurb: 'The price against your chance',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'gasket' }] });
      await L.say(['Pot odds compare the price of a call with what you can win.', 'If you must call 50 to win a pot of 150 (after your call: 200), you need to win more than 50 ÷ 200 = 25% of the time to profit.']);
      await L.deal({
        holes: { 0: 'Ah 5h', 3: 'Kd Kc' }, board: 'Kh 9h 2c 7s 3d', button: 0,
        bots: [{ seat: 3, move: 'raise', to: 30 }, { seat: 3, move: 'bet', to: 30 }, { seat: 3, move: 'bet', to: 120 }]
      });
      await L.play();
      await L.you({ allow: ['call'], say: 'You’re the small blind and act first. Call to see a flop with your suited ace.' });
      await L.play();
      await L.you({ allow: ['call'], say: 'Gasket raised to 30. Call.' });
      await L.play();
      await L.say(['You have a flush draw: four hearts. Nine hearts are left, and two cards to come: you’ll make the flush about 35% of the time.', 'Gasket bets 30 into 60. You must call 30 to win 120: you need 25%. 35% is more: call.']);
      await L.you({ expect: 'call', wrong: 'Your chance (about 35%) beats the price (25%). Call.', say: 'Call or fold?' });
      await L.play();
      await L.say(['The turn missed. Now there’s one card to come: 9 outs of 46 cards, about 20%.', 'Gasket bets 120 into 120. You must call 120 to win 360: you need 33%.']);
      await L.you({ expect: 'fold', wrong: '20% is less than the 33% you need. Fold.', say: 'Call or fold?' });
      await L.say('Right: calling a pot-sized bet with one card to come and a flush draw loses money in the long run, even though you’ll sometimes hit.');
    }
  },
  {
    id: 'i3', track: 'intermediate', title: 'Bet sizing', blurb: 'For value and for bluffs',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'dialup' }] });
      await L.say(['Bet sizes are usually a share of the pot. Half pot to pot is the normal range.', 'Bet for value with strong hands: as much as worse hands will call. Bet bigger on boards with many draws, so they pay the wrong price.']);
      await L.deal({ holes: { 0: '9d 9c', 3: 'Jh Th' }, board: '9h 8h 2s Ks 4c', button: 0, bots: [{ seat: 3, move: 'check' }, { seat: 3, move: 'check' }, { seat: 3, move: 'call' }] });
      await L.play();
      await L.you({ allow: ['call'], say: 'Call to see a flop.' });
      await L.play();
      await L.say(['You flopped three nines, but the board has a flush draw and straight draws. Dial-Up calls almost anything.', 'Use the Pot button to bet the size of the pot: draws must pay to chase.']);
      await L.you({ allow: ['raise'], highlight: 'raise', say: 'Tap “Pot”, then Bet.' });
      await L.playOut('check');
      await L.say(['Bluffs work the other way: a bluff only needs to work as often as the bet is a share of the pot plus the bet.', 'A half-pot bluff needs folds a third of the time; a pot-sized bluff half the time. So keep bluffs smaller, and bluff the players who fold.']);
    }
  },
  {
    id: 'i4', track: 'intermediate', title: 'Board texture and draws', blurb: 'Dry boards and wet boards',
    async run(L) {
      await L.table({ players: [] });
      await L.picture('Kd 7c 2h');
      await L.say('This flop is dry: no two cards of a suit, nothing close to a straight. Whoever has a king is happy, and few hands can improve much.');
      await L.picture('Jh Th 9c');
      await L.say('This one is wet: two hearts, and three cards in a row. Many hands have a straight already, or a draw to one, or to a flush.');
      await quiz(L, 'You have a pair of aces on which board are you safer?', ['K♦ 7♣ 2♥', 'J♥ 10♥ 9♣'], 0,
        'On the wet board, any queen-eight or king-queen has a straight, and many hands draw. Bet more there, or slow down when the action gets heavy.');
      await L.picture('8s 8d 3c');
      await quiz(L, 'A paired board, 8-8-3: how likely is an opponent to have three eights?', ['Likely', 'Unlikely'], 1,
        'Only two eights are left, so it’s unlikely. Paired boards are good for bluffing: they hit few hands.');
    }
  },
  {
    id: 'i5', track: 'intermediate', title: 'Reading bet patterns', blurb: 'Each robot has a style',
    async run(L) {
      await L.table({ players: [] });
      await L.say(['Players have habits, and so do the robots. Watch what they do before the showdown, then what they show.', 'Gasket is a rock: plays few hands, and raises only with strong ones. Volt is a maniac: bets and raises with almost anything. Dial-Up calls almost everything and rarely bluffs.']);
      await quiz(L, 'Gasket, who hasn’t played a hand in twenty, raises big on the river. You have one pair. What now?', ['Call', 'Fold', 'Raise'], 1,
        'A rock’s big river raise is nearly always a strong hand. Fold one pair.');
      await quiz(L, 'Volt bets every street again. You have top pair, good kicker.', ['Call it down', 'Fold'], 0,
        'Against a maniac, top pair is often best. Let Volt keep betting.');
      await quiz(L, 'You have nothing. Who is the worst player to bluff?', ['Gasket', 'Dial-Up', 'Widget'], 1,
        'Dial-Up calls almost anything. Bluff the players who can fold; value-bet the ones who can’t.');
    }
  },
  {
    id: 'i6', track: 'intermediate', title: 'Playing out of position', blurb: 'When you act first',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'sprocket' }] });
      await L.say('Out of position, you act first and give information away. Keep pots smaller with medium hands, and check more.');
      await L.deal({
        holes: { 0: 'Qc Tc', 3: 'Ad 4s' }, board: 'Qh 6s 3d 8c 2h', button: 3,
        bots: [{ seat: 3, move: 'raise', to: 30 }, { seat: 3, move: 'bet', to: 30 }, { seat: 3, move: 'check' }, { seat: 3, move: 'bet', to: 50 }]
      });
      await L.play();
      await L.you({ allow: ['call'], say: 'Sprocket raised from the button. Call.' });
      await L.play();
      await L.say('You have top pair, medium kicker, and act first. Check: Sprocket bets with lots of hands, so let it bet into you.');
      await L.you({ allow: ['check'], say: 'Check.' });
      await L.play();
      await L.you({ allow: ['call'], say: 'Call: you’re likely ahead of Sprocket’s range, and calling keeps its bluffs in.' });
      await L.playOut('check');
      await L.say('This check-call line kept the pot medium with a medium hand, and won more from a bluffer than betting would have.');
    }
  },

  // ---------------- Advanced: counting ----------------
  {
    id: 'a1', track: 'advanced', title: 'Why blackjack counting doesn’t apply', blurb: 'Every hand starts from a full deck',
    async run(L) {
      await L.table({ players: [] });
      await L.say(['In blackjack the cards dealt aren’t shuffled back at once, so counting them tells you what’s left in the shoe.', 'In Hold’em every hand starts with all 52 cards, freshly shuffled. Nothing carries over from one hand to the next.']);
      await quiz(L, 'Four aces came out last hand. How likely is an ace this hand?', ['Less likely than usual', 'Just as likely', 'More likely'], 1,
        'The deck is reshuffled every hand. Counting in poker means counting the cards you can see in this hand: your outs.');
      await L.say('From here on, “counting” means counting outs: the cards still in the deck that improve your hand, and turning them into odds.');
    }
  },
  {
    id: 'a2', track: 'advanced', title: 'Counting outs, clean and tainted', blurb: 'The cards that help you, and the ones that half-help',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'rivet' }] });
      await L.deal({ holes: { 0: '8h 9h', 3: 'Ac Jd' }, board: 'Th Jc 2h 4s Qd', button: 3, bots: [{ seat: 3, move: 'call' }, { seat: 3, move: 'check' }] });
      await L.play();
      await L.you({ allow: ['check'], say: 'Check to see the flop.' });
      await L.play();
      const hole = parseCards('8h 9h'), board = parseCards('Th Jc 2h');
      const outs = countOuts(hole, board);
      await quiz(L, 'You have 8-9 of hearts on 10♥ J♣ 2♥. How many cards make you a straight or better?', ['8', '9', '15', '17'], 2,
        ['Nine hearts make a flush. A 7 or a queen makes a straight: eight cards, but 7♥ and Q♥ are already counted as hearts. 9 + 6 = 15.']);
      await L.fan(outs.map((o) => o.card), { facts: outsList(outs) });
      await L.say('Those are your outs, glowing. An out is tainted if it could also give someone a better hand: a heart that pairs the board can make a full house for someone else, for example.');
      await L.unfan();
      await L.playOut('check');
    }
  },
  {
    id: 'a3', track: 'advanced', title: 'The rule of 2 and 4', blurb: 'Outs into a percentage, in your head',
    async run(L) {
      await L.table({ players: [] });
      await L.say(['Multiply your outs by 4 on the flop (two cards to come) or by 2 on the turn (one card to come). That’s your chance in percent, near enough.', 'Past 8 outs on the flop, take off one for each out over 8.']);
      await quiz(L, 'A flush draw on the flop: 9 outs. Your chance by the river?', ['About 18%', 'About 35%', 'About 50%'], 1, '9 × 4 = 36, less one: about 35%. The exact figure is 35%.');
      await quiz(L, 'An open-ended straight draw on the turn: 8 outs, one card to come.', ['About 16%', 'About 32%', 'About 8%'], 0, '8 × 2 = 16%. The exact figure is 17%.');
      await quiz(L, 'A gutshot (one card fills a straight) on the flop: 4 outs.', ['About 4%', 'About 8%', 'About 16%'], 2, '4 × 4 = 16%. The exact figure is 16.5%.');
    }
  },
  {
    id: 'a4', track: 'advanced', title: 'Outs against pot odds', blurb: 'Putting it together: call or fold',
    async run(L) {
      await L.table({ players: [{ seat: 3, robot: 'gasket' }] });
      await L.deal({ holes: { 0: '9s 8d', 3: 'Ah Ac' }, board: 'Tc 7h 2s Kd 3c', button: 0, bots: [{ seat: 3, move: 'raise', to: 20 }, { seat: 3, move: 'check' }, { seat: 3, move: 'bet', to: 40 }] });
      await L.play();
      await L.you({ allow: ['call'], say: 'Call.' });
      await L.play();
      await L.you({ allow: ['call'], say: 'Gasket raises to 20. Call.' });
      await L.play();
      await L.you({ allow: ['check'], say: 'An open-ended straight draw: any 6 or jack. Check.' });
      await L.play();
      await L.say(['The turn missed. Gasket bets 40 into 40.', 'Outs: 8 (four sixes, four jacks). One card to come: 8 × 2 = about 16%.', 'Price: call 40 to win 120 = 33%.']);
      await L.you({ expect: 'fold', wrong: '16% is well short of 33%. Fold.', say: 'Call or fold?' });
      await L.say('Folded. If Gasket had bet 10 instead, you’d call 10 to win 60, needing only 17%, and calling would be fine.');
    }
  },
  {
    id: 'a5', track: 'advanced', title: 'Dead cards and blockers', blurb: 'What you can see removes outs',
    async run(L) {
      await L.table({ players: [] });
      await L.say('Any card you can see isn’t in the deck. When cards are shown (an all-in), take them off your outs.');
      await L.faceOff({ a: '9h 8h', b: 'Ah Kd', board: 'Kh 6h 2c' });
      const hole = parseCards('9h 8h'), board = parseCards('Kh 6h 2c'), dead = parseCards('Ah Kd');
      await quiz(L, 'The left hand (yours) has a flush draw; your opponent, all-in, shows A♥ K♦. How many hearts are still in the deck?', ['9', '8', '7'], 1,
        'Thirteen hearts, less the four you can see (yours and the board’s) and the ace in their hand: 8.');
      const outs = countOuts(hole, board, dead).filter((o) => o.category === 5);
      await L.fan(outs.map((o) => o.card), { facts: [['Flush outs', String(outs.length)]] });
      await L.say('Blockers work the same way in your head: holding the ace of hearts yourself makes it less likely an opponent has the nut flush.');
      await L.unfan();
    }
  },
  {
    id: 'a6', track: 'advanced', title: 'Implied odds', blurb: 'Counting what you’ll win later',
    async run(L) {
      await L.table({ players: [] });
      await L.say(['Pot odds count only what’s in the pot now. Implied odds add what you expect to win on later streets when you hit.', 'They matter most with deep stacks, a well-hidden draw, and an opponent who will pay you off.']);
      await quiz(L, 'A gutshot (about 9% on the turn). Call 10 to win 50 (17% needed). Your opponent has 2,000 behind and never folds a pair. Call?', ['Call', 'Fold'], 0,
        'You’re short on pot odds, but when you hit you can win much more on the river. Implied odds make this a call.');
      await quiz(L, 'Same draw, but your opponent is all-in for this bet.', ['Call', 'Fold'], 1,
        'Nothing more to win later: only pot odds count, and 9% is short of 17%. Fold.');
      await L.say('That’s the counting track. Try the count drills to get quick at it.');
    }
  }
];

export const lessonById = (id) => LESSONS.find((l) => l.id === id);
export { CATEGORIES };
