import { AiLevelId } from './dartsLogic';

/** Kratki odzivi rivalov: good = njihov dober met, miss = njihov slab met, you = tvoj odličen met. */
type Mood = 'good' | 'miss' | 'you';
const T: Record<AiLevelId, Record<Mood, [string, string][]>> = {
  rookie: {
    good: [['Ha! Si videl?', 'Ha! Did you see that?'], ['Sreča? Ne, talent!', 'Luck? No, talent!'], ['To je bil načrt. Res.', 'That was the plan. Really.']],
    miss: [['Kolo me je zavedlo.', 'The wheel tricked me.'], ['Ups.', 'Oops.'], ['Skoraj!', 'Almost!']],
    you: [['Kako si to naredil?', 'How did you do that?'], ['Hej, to ni pošteno!', 'Hey, not fair!'], ['Uau.', 'Wow.']],
  },
  club: {
    good: [['Dih. Met. Zadetek.', 'Breathe. Throw. Hit.'], ['Mirno in počasi.', 'Slow and steady.'], ['Tako.', 'Like that.']],
    miss: [['Nič hudega.', 'No worries.'], ['Še en dih.', 'One more breath.'], ['Tudi to se zgodi.', 'It happens.']],
    you: [['Lepa roka.', 'Lovely hand.'], ['To je bilo mirno.', 'That was calm.'], ['Bravo.', 'Well done.']],
  },
  pro: {
    good: [['Baron pobira trojke.', 'The Baron collects trebles.'], ['Zapiši si to.', 'Write that down.'], ['Pričakovano.', 'As expected.']],
    miss: [['Tarča je kriva.', 'Blame the board.'], ['Hm. Nemogoče.', 'Hm. Impossible.'], ['Prah na očalih.', 'Dust on my glasses.']],
    you: [['Začetniška sreča.', 'Beginner’s luck.'], ['Zanimivo ...', 'Interesting ...'], ['Tega ne ponoviš.', 'You won’t do that twice.']],
  },
  champion: {
    good: [['Rjovem!', 'Hear me roar!'], ['Krona ostane tu.', 'The crown stays here.'], ['Kraljevski met.', 'A royal throw.']],
    miss: [['Še kralji zgrešijo.', 'Even kings miss.'], ['Tega nisi videl.', 'You didn’t see that.'], ['Grr.', 'Grr.']],
    you: [['Vreden nasprotnik!', 'A worthy rival!'], ['Krona se je zamajala.', 'My crown just wobbled.'], ['Odlično!', 'Splendid!']],
  },
};
let n = 0;
export const talk = (lv: AiLevelId, mood: Mood, sl: boolean): string => T[lv][mood][n++ % 3][sl ? 0 : 1];
