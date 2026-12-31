import React, { useEffect, useRef } from 'react';
import { Stone } from '../../ui/kamen/Kamen';
import kamen from '../../ui/kamen/assets/kamen.webp';
import { ChessMove, ChessState, inCheck, kingSq } from './chessEngine';
import { drawPiece } from './pieceArt';

const art = new Map<string, HTMLCanvasElement>();
const piece = (p: string, q: number) => {
  const k = `${p}${q}`;
  if (!art.has(k)) art.set(k, drawPiece(p, q));
  return art.get(k)!;
};
const grain = new Image();
grain.src = kamen;

interface Props {
  label: string;
  s: ChessState;
  flip: boolean;
  sel: number;
  /** oranžne oznake, kadar gledamo nasprotnikovo figuro */
  foe: boolean;
  moves: ChessMove[];
  last: ChessMove | null;
  danger: number[];
  pick: number[];
  ice: number[];
  shield: number[];
  /** ali ima figura na polju kakšno potezo */
  canMove: (sq: number) => boolean;
  onPick: (sq: number) => void;
}

/** Mala šahovnica: zemljevid partije ob 3D pogledu. Na njej se lahko tudi igra. */
export const MalaPlosca: React.FC<Props> = (p) => {
  const cv = useRef<HTMLCanvasElement>(null);
  const live = useRef(p);
  const side = useRef(p.flip);
  live.current = p;

  const draw = () => {
    const c = cv.current;
    if (!c?.offsetWidth) return;
    const { s, flip, sel, foe, moves, last, danger, pick, ice, shield } = live.current;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const q = Math.floor((c.offsetWidth * dpr) / 8);
    if (c.width !== q * 8) c.width = c.height = q * 8;
    const x = c.getContext('2d')!;
    const at = (sq: number): [number, number] => {
      const f = sq & 7;
      const r = sq >> 3;
      return flip ? [(7 - f) * q, r * q] : [f * q, (7 - r) * q];
    };
    for (let sq = 0; sq < 64; sq++) {
      const [a, b] = at(sq);
      x.fillStyle = ((sq & 7) + (sq >> 3)) % 2 ? '#dcc69c' : '#6b543f';
      x.fillRect(a, b, q, q);
    }
    if (grain.naturalWidth) {
      x.globalCompositeOperation = 'soft-light';
      x.globalAlpha = 0.6;
      x.drawImage(grain, 0, 0, grain.naturalHeight, grain.naturalHeight, 0, 0, q * 8, q * 8);
      x.globalCompositeOperation = 'source-over';
      x.globalAlpha = 1;
    }
    x.strokeStyle = 'rgba(0,0,0,.5)';
    x.lineWidth = Math.max(1, dpr * 0.6);
    x.beginPath();
    for (let i = 1; i < 8; i++) {
      x.moveTo(i * q, 0);
      x.lineTo(i * q, q * 8);
      x.moveTo(0, i * q);
      x.lineTo(q * 8, i * q);
    }
    x.stroke();
    const fill = (sq: number, col: string) => {
      const [a, b] = at(sq);
      x.fillStyle = col;
      x.fillRect(a, b, q, q);
    };
    const ring = (sq: number, col: string) => {
      const [a, b] = at(sq);
      x.strokeStyle = col;
      x.lineWidth = q * 0.1;
      x.beginPath();
      x.arc(a + q / 2, b + q / 2, q * 0.42, 0, 7);
      x.stroke();
    };
    if (last) {
      fill(last.f, 'rgba(240,184,40,.42)');
      fill(last.t, 'rgba(240,184,40,.62)');
    }
    if (inCheck(s)) fill(kingSq(s.b, s.t === 'w'), 'rgba(238,47,58,.8)');
    for (const sq of pick) fill(sq, 'rgba(111,210,255,.45)');
    for (const sq of ice) fill(sq, 'rgba(70,190,245,.75)');
    for (const sq of shield) fill(sq, 'rgba(255,200,60,.8)');
    const act = foe ? '#ff8a3c' : '#35d391';
    if (sel >= 0) fill(sel, act);
    for (let sq = 0; sq < 64; sq++) {
      if (s.b[sq] === '.') continue;
      const [a, b] = at(sq);
      x.drawImage(piece(s.b[sq], q), a, b, q, q);
    }
    for (const sq of danger) ring(sq, '#ff6a2a');
    for (const m of moves) {
      if (m.cap) ring(m.t, '#ff3b34');
      else {
        const [a, b] = at(m.t);
        x.fillStyle = act;
        x.beginPath();
        x.arc(a + q / 2, b + q / 2, q * 0.17, 0, 7);
        x.fill();
      }
    }
  };
  useEffect(draw);
  // tabla se zavrti k tistemu, ki je na potezi
  useEffect(() => {
    if (side.current === p.flip) return;
    side.current = p.flip;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    cv.current?.animate([{ transform: 'rotate(180deg)' }, { transform: 'rotate(0)' }], { duration: 480, easing: 'cubic-bezier(.3, 0, .2, 1)' });
  }, [p.flip]);
  useEffect(() => {
    const o = new ResizeObserver(draw);
    o.observe(cv.current!);
    if (!grain.complete) grain.addEventListener('load', draw, { once: true });
    return () => o.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Polja so majhna, zato dotik poišče najbližje smiselno: cilj izbrane figure ali figuro, ki se lahko premakne. */
  const touch = (e: React.PointerEvent) => {
    const r = cv.current!.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * 8;
    const fy = ((e.clientY - r.top) / r.height) * 8;
    const c = Math.max(0, Math.min(7, Math.floor(fx)));
    const w = Math.max(0, Math.min(7, Math.floor(fy)));
    const { flip, moves, foe, canMove, onPick } = live.current;
    const hit = flip ? w * 8 + 7 - c : (7 - w) * 8 + c;
    const good = (sq: number) => (!foe && moves.some((m) => m.t === sq)) || canMove(sq);
    if (good(hit) || live.current.s.b[hit] !== '.') return onPick(hit);
    let best = hit;
    let near = 0.95;
    for (let sq = 0; sq < 64; sq++) {
      if (!good(sq)) continue;
      const f = flip ? 7 - (sq & 7) : sq & 7;
      const k = flip ? sq >> 3 : 7 - (sq >> 3);
      const d = Math.hypot(fx - f - 0.5, fy - k - 0.5);
      if (d < near) {
        near = d;
        best = sq;
      }
    }
    onPick(best);
  };
  return (
    <Stone className="mini" r={9} seed={12} role="img" aria-label={p.label} onPointerDown={touch}>
      <span className="os stevilke" aria-hidden="true">{Array.from('87654321', (_, i) => <i key={i}>{p.flip ? i + 1 : 8 - i}</i>)}</span>
      <span className="os crke" aria-hidden="true">{Array.from('ABCDEFGH', (_, i) => <i key={i}>{'ABCDEFGH'[p.flip ? 7 - i : i]}</i>)}</span>
      <canvas ref={cv} />
    </Stone>
  );
};
