import type { Level } from './brain';

/** take = rival je vzel figuro, lose = rival je izgubil figuro, check = rival je dal šah */
type Mood = 'take' | 'lose' | 'check';
const T: Record<Level, Record<Mood, [string, string][]>> = {
  1: { take: [['Tole vzamem s sabo.', 'I’ll take that along.'], ['Dobra menjava!', 'Good trade!']], lose: [['Joj, tega nisem videl.', 'Oh, I missed that.'], ['Saj imam še druge.', 'I have others.']], check: [['Šah! Prav, kajne?', 'Check! Right?'], ['Hopla, šah.', 'Whoops, check.']] },
  2: { take: [['Hop, pa je ni!', 'Hop, gone!'], ['Od zadaj!', 'From behind!']], lose: [['Hej, to je bila moja!', 'Hey, that was mine!'], ['Ni panike, skočim drugam.', 'No panic, I’ll hop elsewhere.']], check: [['Šah! Beži!', 'Check! Run!'], ['Kam boš zdaj?', 'Where to now?']] },
  3: { take: [['Po diagonali, kot vedno.', 'On the diagonal, as always.'], ['Pustil si odprto črto.', 'You left the line open.']], lose: [['Lepo opaženo.', 'Nicely spotted.'], ['Tega kota nisem preverila.', 'I missed that angle.']], check: [['Šah. Poglej diagonalo.', 'Check. Mind the diagonal.'], ['Vidim tvojega kralja.', 'I can see your king.']] },
  4: { take: [['Kamen na kamen.', 'Stone on stone.'], ['Pričakovano.', 'As expected.']], lose: [['Hm. Močno.', 'Hm. Strong.'], ['Razpoka v zidu.', 'A crack in the wall.']], check: [['Šah.', 'Check.'], ['Zid se zapira.', 'The wall is closing.']] },
  5: { take: [['Kralj pobira davek.', 'The king collects his tax.'], ['Rjovem!', 'Hear me roar!']], lose: [['Drzno!', 'Bold!'], ['To boš še obžaloval.', 'You will regret that.']], check: [['Šah. Pokloni se.', 'Check. Take a bow.'], ['Krona ostane moja.', 'The crown stays mine.']] },
};
let n = 0;
export const chessTalk = (lv: Level, mood: Mood, sl: boolean): string => T[lv][mood][n++ % 2][sl ? 0 : 1];
