import { useUkazi } from './glas/povsod';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { Kocke } from '../../ui/Kocke';
import { Gumb, Ikona, Stone } from '../../ui/kamen/Kamen';
import { ChessMove, ChessState, inCheck, isW, legalMoves } from './chessEngine';
import type { ChessScene3D } from './ChessScene3D';
import { engine } from './engineClient';
import type { Line } from './fastEngine';

const NAME: Record<string, [string, string]> = { p: ['kmet', 'pawn'], n: ['skakač', 'knight'], b: ['lovec', 'bishop'], r: ['trdnjava', 'rook'], q: ['kraljica', 'queen'], k: ['kralj', 'king'] };
const at = (s: number) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
/** ocena položaja kot možnost za zmago belega, 0 do 100 */
const chance = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.0037 * Math.max(-2000, Math.min(2000, cp)))) - 1);

interface Props {
  lang: Lang;
  states: ChessState[];
  uci: string[];
  /** null: v dvoje, gledamo poteze obeh */
  me: 'w' | 'b' | null;
  flip: boolean;
  scene: ChessScene3D;
  onRetry: (s: ChessState) => void;
  onClose: () => void;
}

export const Review: React.FC<Props> = ({ lang, states, uci, me, flip, scene, onRetry, onClose }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const [ev, setEv] = useState<{ w: number; best: Line | null }[]>([]);
  const [i, setI] = useState(states.length - 1);
  const alive = useRef(true);
  const done = ev.length === states.length;

  useEffect(() => {
    alive.current = true;
    scene.setBottom(window.innerWidth > window.innerHeight ? 0 : 270);
    void (async () => {
      const out: { w: number; best: Line | null }[] = [];
      for (const s of states) {
        const sign = s.t === 'w' ? 1 : -1;
        if (!legalMoves(s).length) out.push({ w: inCheck(s) ? (sign > 0 ? 0 : 100) : 50, best: null });
        else {
          const a = await engine.think(s, { ms: 110, depth: 9 });
          const b = a.lines[0];
          out.push({ w: chance(b.s * sign), best: b });
        }
        if (!alive.current) return;
        if (out.length % 4 === 0 || out.length === states.length) setEv([...out]);
      }
    })();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drop = (k: number): number => (states[k].t === 'w' ? ev[k].w - ev[k + 1].w : ev[k + 1].w - ev[k].w);
  const sum = useMemo(() => {
    if (!done) return null;
    const mine = uci.map((_u, k) => k).filter((k) => !me || states[k].t === me);
    const acc = mine.reduce((n, k) => n + Math.max(0, Math.min(100, 103.17 * Math.exp(-0.0435 * Math.max(0, drop(k))) - 3.17)), 0) / Math.max(1, mine.length);
    const key = mine.filter((k) => drop(k) >= 9).sort((a, b) => drop(b) - drop(a)).slice(0, 3).sort((a, b) => a - b);
    return { acc: Math.round(acc), key };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  useEffect(() => {
    if (sum?.key.length) setI(sum.key[0]);
  }, [sum]);

  const u = uci[i];
  const f = u ? (+u[1] - 1) * 8 + u.charCodeAt(0) - 97 : 0;
  const t = u ? (+u[3] - 1) * 8 + u.charCodeAt(2) - 97 : 0;
  const best = done ? ev[i]?.best : null;
  const same = !!best && best.f === f && best.t === t;
  const lost = done && u ? drop(i) : 0;

  useEffect(() => {
    const prev = uci[i - 1];
    const last = prev ? ({ f: (+prev[1] - 1) * 8 + prev.charCodeAt(0) - 97, t: (+prev[3] - 1) * 8 + prev.charCodeAt(2) - 97, p: '' } as ChessMove) : null;
    scene.syncBoard(states[i], -1, [], last, flip);
    scene.setMagic([], []);
    scene.setArrows(u ? [...(best && !same && lost >= 3 ? [{ f: best.f, t: best.t, color: 0x2fd08a }] : []), { f, t, color: lost >= 9 ? 0xee4f3a : 0xffc22e }] : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, done]);

  const say = (a: number, b: number) => `${NAME[states[i].b[a].toLowerCase()][sl ? 0 : 1]} ${at(a)}–${at(b)}`;
  const grade = !u ? '' : lost >= 25 ? L('Huda napaka', 'Blunder') : lost >= 9 ? L('Napaka', 'Mistake') : same || lost < 2 ? L('Odlična poteza', 'Great move') : L('Dobra poteza', 'Good move');
  const go = (n: number) => {
    setI(Math.max(0, Math.min(states.length - 1, n)));
  };
  useUkazi(true, ['next', 'close', 'home'], (c) => (c === 'next' ? go(i + 1) : onClose()));
  const white = done ? ev[i].w : 50;
  /** na potezi je bil igralec, zato lahko od tu poskusi drugače */
  const mineNow = !!u && (!me || isW(states[i].b[f]) === (me === 'w'));

  return (
    <div className="pregled"><Stone r={12} seed={77}>
      {!sum ? (
        <>
          <Kocke size={56} />
          <p className="t">{L('Pregledujem partijo', 'Going over your game')}</p>
          <div className="napredek"><i style={{ width: `${(ev.length / states.length) * 100}%` }} /></div>
          <Gumb onClick={onClose}>{L('Prekini', 'Stop')}</Gumb>
        </>
      ) : (
        <>
          <div className="top">
            <Ikona label={L('Prejšnja poteza', 'Previous move')} onClick={() => go(i - 1)}><ChevronLeft size={24} /></Ikona>
            <div>
              <p className="t">{u ? grade : L('Konec partije', 'End of the game')}</p>
              <p className="s">
                {u
                  ? !same && lost >= 3 && best
                    ? L(`Odigrano: ${say(f, t)}. Boljše: ${say(best.f, best.t)}.`, `Played: ${say(f, t)}. Better: ${say(best.f, best.t)}.`)
                    : say(f, t)
                  : sum.key.length ? L(`Natančnost ${sum.acc} %.`, `Accuracy ${sum.acc}%.`) : L(`Natančnost ${sum.acc} %. Brez resne napake.`, `Accuracy ${sum.acc}%. No serious mistake.`)}
              </p>
            </div>
            <Ikona label={L('Naslednja poteza', 'Next move')} onClick={() => go(i + 1)}><ChevronRight size={24} /></Ikona>
          </div>
          <div className="scale" role="img" aria-label={L(`Možnost belega ${Math.round(white)} %`, `White's chances ${Math.round(white)}%`)}><i style={{ width: `${white}%` }} /></div>
          <div className="keys">
            <span>{L('Natančnost', 'Accuracy')} <b>{sum.acc} %</b></span>
            {sum.key.map((k) => (
              <Gumb key={k} on={k === i} aria-pressed={k === i} onClick={() => go(k)}>{`${Math.floor(k / 2) + 1}. ${L('poteza', 'move')}`}</Gumb>
            ))}
          </div>
          <div className="par" style={mineNow ? undefined : { gridTemplateColumns: '1fr' }}>
            {mineNow && <Gumb on={lost >= 9} onClick={() => onRetry(states[i])}>{L('Poskusi od tu', 'Try from here')}</Gumb>}
            <Gumb onClick={onClose}>{L('Končaj', 'Done')}</Gumb>
          </div>
        </>
      )}
    </Stone></div>
  );
};
