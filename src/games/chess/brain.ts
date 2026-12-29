import type { ChessState } from './chessEngine';
import { Ask, Line, MATE, think, Uci } from './fastEngine';

export type Level = 1 | 2 | 3 | 4 | 5;
/** rejting rivalov, za izračun igralčevega */
export const RATING = [0, 500, 850, 1200, 1550, 1900];

interface Style {
  depth: number;
  ms: number;
  /** oceni vse poteze in izbiraj po občutku */
  all: boolean;
  noise: number;
  /** verjetnost, da rival spregleda najboljšo potezo, in koliko sme pri tem izgubiti */
  slip: number;
  slipMax: number;
  /** dodatek za jemanje in za poteze proti kralju */
  trade: number;
  attack: number;
  book: number;
}
const STYLE: Style[] = [
  {} as Style,
  { depth: 1, ms: 400, all: true, noise: 90, slip: 0.34, slipMax: 420, trade: 45, attack: 0, book: 2 },
  { depth: 2, ms: 500, all: true, noise: 90, slip: 0.36, slipMax: 380, trade: 0, attack: 14, book: 4 },
  { depth: 2, ms: 500, all: true, noise: 34, slip: 0.16, slipMax: 230, trade: 0, attack: 4, book: 6 },
  { depth: 3, ms: 700, all: true, noise: 30, slip: 0.11, slipMax: 200, trade: 0, attack: 0, book: 8 },
  { depth: 5, ms: 900, all: false, noise: 0, slip: 0, slipMax: 0, trade: 0, attack: 0, book: 10 },
];

/** Znane otvoritve, da se vsaka partija začne drugače. */
const BOOK = `e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7
e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6
e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 b1c3 f8b4
e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5
e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6
e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g7g6 b1c3 f8g7
e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7
e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6
e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c7c6
d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8
d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5
d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8
d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5
d2d4 d7d5 g1f3 g8f6 c1f4 e7e6 e2e3 f8d6 f4g3 e8g8
c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5
g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d3 e8g8`
  .split('\n')
  .map((l) => l.trim().split(' '));

const name = (s: number) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
export const uciStr = (m: Uci): string => name(m.f) + name(m.t) + (m.promo ? m.promo.toLowerCase() : '');
const num = (u: string) => (+u[1] - 1) * 8 + u.charCodeAt(0) - 97;

export interface Turn {
  s: ChessState;
  past: ChessState[];
  /** doslej odigrane poteze (za otvoritve); null, kadar partija ne teče po običajnih pravilih */
  moves: string[] | null;
  level: Level;
  only?: Uci[];
}

const near = (s: ChessState, t: number): number => {
  const k = s.b.indexOf(s.t === 'w' ? 'k' : 'K');
  const d = Math.max(Math.abs((k >> 3) - (t >> 3)), Math.abs((k & 7) - (t & 7)));
  return Math.max(0, 5 - d);
};

/** Poteza rivala. Teče v delavcu ali v testu. */
export function rivalMove(q: Turn, rnd: () => number = Math.random): Line | null {
  const st = STYLE[q.level];
  const mv = q.moves;
  if (mv && mv.length < st.book) {
    const next = BOOK.filter((l) => l.length > mv.length && mv.every((m, i) => l[i] === m)).map((l) => l[mv.length]);
    if (next.length) {
      const u = next[Math.floor(rnd() * next.length)];
      return { f: num(u), t: num(u.slice(2)), s: 0 };
    }
  }
  const ask: Ask = { past: q.past, ms: st.ms, depth: st.depth, all: st.all, only: q.only };
  const { lines } = think(q.s, ask);
  if (!lines.length) return null;
  if (!st.all) return lines[0];
  const top = lines[0].s;
  if (top > MATE - 200 && (q.level > 1 || rnd() < 0.7)) return lines[0];
  if (rnd() < st.slip) {
    // zmota je človeška: slabša poteza, a ne podarjena partija
    const pool = lines.filter((l) => l.s < top - 30 && l.s > top - st.slipMax);
    if (pool.length) return pool[Math.floor(rnd() * pool.length)];
  }
  let best = lines[0];
  let bv = -Infinity;
  for (const l of lines) {
    const v = l.s + rnd() * st.noise + (q.s.b[l.t] !== '.' ? st.trade : 0) + near(q.s, l.t) * st.attack * 0.5;
    if (v > bv) {
      bv = v;
      best = l;
    }
  }
  return best;
}

