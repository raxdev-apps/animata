import { ChessMove, ChessState, kingSq, legalMoves } from './chessEngine';

/** Katera figura drži matiranega kralja na muhi; prednost ima tista, ki je pravkar igrala. */
export function killer(s: ChessState, last: ChessMove | null): ChessMove | null {
  const k = kingSq(s.b, s.t === 'w');
  const hits = legalMoves({ ...s, t: s.t === 'w' ? 'b' : 'w', ep: -1, fz: undefined, sh: undefined }).filter((m) => m.t === k);
  // vezana figura kralja po pravilih ne bi smela vzeti, mat pa vseeno drži
  return hits.find((m) => m.f === last?.t) ?? hits[0] ?? (last && s.b[last.t] !== '.' ? { f: last.t, t: k, p: s.b[last.t], cap: s.b[k] } : null);
}
