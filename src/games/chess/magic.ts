import { applyMove, attacked, ChessMove, ChessState, inCheck, isW, kingSq, legalMoves } from './chessEngine';
import { Level, rivalMove, Turn } from './brain';
import { MATE, think } from './fastEngine';

/** Čarobni šah: vsak igralec ima štiri karte, vsako za enkrat. */
export type Card = 'ice' | 'shield' | 'leap' | 'swap';
export const CARDS: Card[] = ['ice', 'shield', 'leap', 'swap'];
export const CARD_TEXT: Record<Card, { sl: string; en: string; doSl: string; doEn: string }> = {
  ice: { sl: 'Led', en: 'Ice', doSl: 'Izberi nasprotnikovo figuro. V naslednji potezi se ne bo premaknila. Nato igraj.', doEn: 'Pick an enemy piece. It cannot move next turn. Then make your move.' },
  shield: { sl: 'Ščit', en: 'Shield', doSl: 'Izberi svojo figuro. V naslednji potezi je ni mogoče vzeti. Nato igraj.', doEn: 'Pick your own piece. It cannot be captured next turn. Then make your move.' },
  leap: { sl: 'Skok', en: 'Leap', doSl: 'To potezo lahko vsaka tvoja figura skoči kot skakač na prazno polje.', doEn: 'This turn any of your pieces may jump like a knight to an empty square.' },
  swap: { sl: 'Menjava', en: 'Swap', doSl: 'Izberi dve svoji figuri. Zamenjata mesti in to je tvoja poteza.', doEn: 'Pick two of your own pieces. They trade places, and that is your move.' },
};

const HOP = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const last = (sq: number) => sq < 8 || sq > 55;

/** Skoki za karto Skok: samo na prazna polja, brez kralja, kmet ne na zadnjo vrsto. */
export function leaps(s: ChessState): ChessMove[] {
  const w = s.t === 'w';
  const out: ChessMove[] = [];
  for (let f = 0; f < 64; f++) {
    const p = s.b[f];
    if (p === '.' || isW(p) !== w || 'nk'.includes(p.toLowerCase()) || f === s.fz) continue;
    for (const [dr, dc] of HOP) {
      const r = (f >> 3) + dr;
      const c = (f & 7) + dc;
      const t = r * 8 + c;
      if (r < 0 || r > 7 || c < 0 || c > 7 || s.b[t] !== '.' || (p.toLowerCase() === 'p' && last(t))) continue;
      const m = { f, t, p };
      const n = applyMove(s, m);
      if (!attacked(n.b, kingSq(n.b, w), !w)) out.push(m);
    }
  }
  return out;
}

export function canSwap(s: ChessState, a: number, b: number): boolean {
  const w = s.t === 'w';
  const pa = s.b[a];
  const pb = s.b[b];
  if (a === b || pa === '.' || pb === '.' || isW(pa) !== w || isW(pb) !== w || pa === pb) return false;
  const la = pa.toLowerCase();
  const lb = pb.toLowerCase();
  if (la === 'k' || lb === 'k' || (la === 'p' && last(b)) || (lb === 'p' && last(a)) || a === s.fz || b === s.fz) return false;
  const n = doSwap(s, a, b);
  return !attacked(n.b, kingSq(n.b, w), !w);
}
export function doSwap(s: ChessState, a: number, b: number): ChessState {
  const bd = s.b.slice();
  bd[a] = s.b[b];
  bd[b] = s.b[a];
  let cr = s.cr;
  for (const x of [a, b]) cr &= x === 0 ? ~2 : x === 7 ? ~1 : x === 56 ? ~8 : x === 63 ? ~4 : ~0;
  return { b: bd, t: s.t === 'w' ? 'b' : 'w', cr, ep: -1, hm: s.hm + 1, fm: s.fm + (s.t === 'b' ? 1 : 0) };
}

/** Doda led in ščit novemu položaju. Čarovnija sama nikoli ne povzroči mata ali pata, takrat se stopi. */
export function enchant(n: ChessState, fz = -1, sh = -1): ChessState {
  const foe = n.t === 'w';
  const ok = (sq: number, w: boolean) => sq >= 0 && n.b[sq] !== '.' && isW(n.b[sq]) === w && n.b[sq].toLowerCase() !== 'k';
  const e: ChessState = { ...n, fz: ok(fz, foe) ? fz : undefined, sh: ok(sh, !foe) ? sh : undefined };
  if (e.fz === undefined && e.sh === undefined) return n;
  return legalMoves(e).length || !legalMoves(n).length ? e : n;
}

export interface MagicTurn {
  card?: Card;
  /** cilj leda ali ščita, pri menjavi obe polji */
  at?: number;
  swap?: [number, number];
  move?: { f: number; t: number; promo?: string };
}

const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Rival izbere potezo in presodi, ali se karta splača. */
export function magicMove(q: Turn, cards: Card[], rnd: () => number = Math.random): MagicTurn | null {
  const { s, past, level } = q;
  const legal = legalMoves(s);
  const only = legal.map((m) => ({ f: m.f, t: m.t, promo: m.promo }));
  const m = rivalMove({ ...q, only, moves: null }, rnd);
  if (!m) return null;
  const move = { f: m.f, t: m.t, promo: m.promo };
  if (!cards.length || m.s > MATE - 200 || rnd() > 0.35 + level * 0.13 || past.length < 5) return { move };
  const value = (n: ChessState): number => {
    const l = think(n, { past: [], depth: 2, ms: 160, only: legalMoves(n).map((x) => ({ f: x.f, t: x.t, promo: x.promo })) }).lines[0];
    return l ? -l.s : inCheck(n) ? MATE : 0;
  };
  const lm = legal.find((x) => x.f === m.f && x.t === m.t && (x.promo || '').toLowerCase() === (m.promo || ''))!;
  const after = applyMove(s, lm);
  const base = value(after);

  if (cards.includes('leap')) {
    const js = leaps(s);
    const best = js.length ? think(s, { past, depth: 2, ms: 250, only: js }).lines[0] : null;
    if (best && value(applyMove(s, { f: best.f, t: best.t, p: s.b[best.f] })) > base + 170) return { card: 'leap', move: { f: best.f, t: best.t } };
  }
  if (cards.includes('swap') && !inCheck(s)) {
    let top = base + 200;
    let pair: [number, number] | null = null;
    for (let a = 0; a < 64; a++) for (let b = a + 1; b < 64; b++) if (canSwap(s, a, b)) {
      const n = doSwap(s, a, b);
      const l = think(n, { depth: 1, ms: 20 }).lines[0];
      const v = l ? -l.s : -Infinity;
      if (v > top) {
        top = v;
        pair = [a, b];
      }
    }
    if (pair && value(doSwap(s, ...pair)) > base + 170) return { card: 'swap', swap: pair };
  }
  // kaj nasprotnik grozi vzeti
  const threat = think(after, { depth: 2, ms: 160 }).lines[0];
  if (threat && after.b[threat.t] !== '.' && WORTH[after.b[threat.t].toLowerCase()] >= 3) {
    if (cards.includes('shield') && value(enchant(after, -1, threat.t)) > base + 180) return { card: 'shield', at: threat.t, move };
    if (cards.includes('ice') && after.b[threat.f].toLowerCase() !== 'k' && value(enchant(after, threat.f)) > base + 180) return { card: 'ice', at: threat.f, move };
  }
  return { move };
}
export type { Level };
