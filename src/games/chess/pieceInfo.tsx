import React from 'react';
import { Lang } from '../../engine/i18n';
import { attacked, ChessMove, ChessState, isW, legalMoves } from './chessEngine';

interface Bio {
  name: [string, string];
  worth: [string, string];
  move: [string, string];
  hit: [string, string];
}
export const BIO: Record<string, Bio> = {
  p: { name: ['Kmet', 'Pawn'], worth: ['1 točka', '1 point'], move: ['Eno polje naprej, prvič lahko dve. Jemlje poševno.', 'One square forward, two on its first move. Captures diagonally.'], hit: ['udari z mečem čez glavo', 'strikes with an overhead sword'] },
  n: { name: ['Skakač', 'Knight'], worth: ['3 točke', '3 points'], move: ['Skoči v obliki črke L, tudi čez druge figure.', 'Jumps in an L shape, even over other pieces.'], hit: ['pristane na nasprotniku', 'lands on its enemy'] },
  b: { name: ['Lovec', 'Bishop'], worth: ['3 točke', '3 points'], move: ['Gre poševno, kolikor daleč je prosto.', 'Moves diagonally as far as the way is clear.'], hit: ['zamahne s palico', 'swings its staff'] },
  r: { name: ['Trdnjava', 'Rook'], worth: ['5 točk', '5 points'], move: ['Gre naravnost, kolikor daleč je prosto.', 'Moves in straight lines as far as the way is clear.'], hit: ['udari z obema pestema', 'smashes with both fists'] },
  q: { name: ['Kraljica', 'Queen'], worth: ['9 točk', '9 points'], move: ['Gre v vse smeri, kolikor daleč je prosto.', 'Moves in every direction as far as the way is clear.'], hit: ['sune s sulico', 'thrusts her spear'] },
  k: { name: ['Kralj', 'King'], worth: ['Neprecenljiv', 'Priceless'], move: ['Eno polje v vsako smer. Brez izhoda je partije konec.', 'One square in any direction. With no way out, the game is over.'], hit: ['zamahne počasi, a z velikim mečem', 'slow, but with a great sword'] },
};

export interface PieceFacts {
  piece: string;
  foe: boolean;
  moves: number;
  danger: boolean;
  castle: boolean;
  spell?: 'ice' | 'shield';
}

/** Kam bi šla figura, če bi bila na potezi njena stran. */
export function movesOf(s: ChessState, sq: number): ChessMove[] {
  const w = isW(s.b[sq]);
  if (w === (s.t === 'w')) return legalMoves(s).filter((m) => m.f === sq);
  return legalMoves({ ...s, t: w ? 'w' : 'b', ep: -1, fz: undefined, sh: undefined }).filter((m) => m.f === sq && !m.castle && m.cap?.toLowerCase() !== 'k');
}
export function factsOf(s: ChessState, sq: number, ms = movesOf(s, sq)): PieceFacts | null {
  const piece = s.b[sq];
  if (!piece || piece === '.') return null;
  const w = isW(piece);
  const foe = w !== (s.t === 'w');
  return {
    piece,
    foe,
    moves: new Set(ms.map((m) => m.t)).size,
    danger: foe ? legalMoves(s).some((m) => m.t === sq && m.cap) : attacked(s.b, sq, !w),
    castle: ms.some((m) => m.castle),
    spell: sq === s.fz ? 'ice' : sq === s.sh ? 'shield' : undefined,
  };
}

/** Podatki o figuri, ki se je igralec dotakne. */
export const PieceInfo: React.FC<{ lang: Lang; f: PieceFacts }> = ({ lang, f }) => {
  const i = lang === 'sl' ? 0 : 1;
  const L = (a: string, b: string) => (i ? b : a);
  const b = BIO[f.piece.toLowerCase()];
  const n = f.moves;
  const count = i ? `${n} ${n === 1 ? 'move' : 'moves'} now` : `Zdaj ima ${n} ${n % 100 === 1 ? 'potezo' : n % 100 === 2 ? 'potezi' : n % 100 === 3 || n % 100 === 4 ? 'poteze' : 'potez'}`;
  return (
    <>
      <div className="h">
        <h2>{b.name[i]}</h2>
        <span>{b.worth[i]}</span>
      </div>
      <p>{f.castle ? L('Rokada: izberi polje dva koraka stran, kralj preskoči trdnjavo.', 'Castling: pick the square two steps away, the king vaults the rook.') : b.move[i]}</p>
      <p className="zdaj">
        {f.spell === 'ice' ? L('Zaledenela', 'Frozen') : n ? count : L('Zdaj se ne more premakniti', 'Cannot move right now')}
        {f.spell === 'shield' && <span className="ok"> {L('Pod ščitom', 'Shielded')}</span>}
        {f.danger && f.spell !== 'shield' && <span className={f.foe ? 'ok' : 'bad'}> {f.foe ? L('Lahko jo vzameš', 'You can take it') : L('Napadena', 'Under attack')}</span>}
      </p>
    </>
  );
};
