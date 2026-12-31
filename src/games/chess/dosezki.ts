import type { ClubProfile } from '../../engine/progression';
import { RIVALS, rivalName } from '../../engine/rivals';

/** Dosežki se berejo iz profila igralca, zato veljajo tudi za že odigrane partije. */
export interface Goal {
  id: string;
  sl: string;
  en: string;
  /** koliko je že in koliko je treba */
  at: (p: ClubProfile) => number;
  need: number;
}
const wins = (n: number, sl: string, en: string): Goal => ({ id: `z${n}`, sl, en, at: (p) => p.chessWins, need: n });
const row = (n: number, sl: string, en: string): Goal => ({ id: `n${n}`, sl, en, at: (p) => p.bestStreak, need: n });
const elo = (n: number): Goal => ({ id: `r${n}`, sl: `Rejting ${n}`, en: `Rating ${n}`, at: (p) => p.chessRating ?? 600, need: n });
export const GOALS: Goal[] = [
  wins(1, 'Prva zmaga', 'First win'),
  wins(5, 'Pet zmag', 'Five wins'),
  wins(10, 'Deset zmag', 'Ten wins'),
  wins(25, '25 zmag', '25 wins'),
  wins(50, '50 zmag', '50 wins'),
  wins(100, 'Sto zmag', 'A hundred wins'),
  row(3, 'Tri zmage zapored', 'Three wins in a row'),
  row(5, 'Pet zmag zapored', 'Five wins in a row'),
  row(10, 'Deset zmag zapored', 'Ten wins in a row'),
  ...RIVALS.chess.map((r): Goal => ({ id: `t-${r.id}`, sl: `Zmaga: ${rivalName(r, 'sl')}`, en: `Win: ${rivalName(r, 'en')}`, at: (p) => Math.min(1, p.beaten?.[r.id] || 0), need: 1 })),
  ...[700, 800, 1000, 1200, 1400, 1600, 1800].map(elo),
];
const done = (g: Goal, p: ClubProfile) => g.at(p) >= g.need;
export const freshGoals = (a: ClubProfile, b: ClubProfile): Goal[] => GOALS.filter((g) => done(g, b) && !done(g, a));
/** Cilj, ki je najbliže; tekmeci niso med njimi, ker jih pokaže gumb za naslednjega. */
export function nextGoal(p: ClubProfile): Goal | null {
  const open = GOALS.filter((g) => !done(g, p) && g.need > 1);
  return open.sort((x, y) => y.at(p) / y.need - x.at(p) / x.need)[0] ?? null;
}
