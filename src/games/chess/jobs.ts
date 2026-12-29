import type { ChessState } from './chessEngine';
import { rivalMove, Turn } from './brain';
import { Answer, Ask, Line, think } from './fastEngine';
import { Card, magicMove, MagicTurn } from './magic';

export type Job = { kind: 'move'; q: Turn } | { kind: 'magic'; q: Turn; cards: Card[] } | { kind: 'think'; s: ChessState; ask: Ask };
export type Res = Line | MagicTurn | Answer | null;
export const answer = (j: Job): Res => (j.kind === 'move' ? rivalMove(j.q) : j.kind === 'magic' ? magicMove(j.q, j.cards) : think(j.s, j.ask));
