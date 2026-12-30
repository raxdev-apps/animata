import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Eye, Lightbulb, LayoutGrid, Star } from 'lucide-react';
import { Zn } from '../../components/Zn';
import { Lang } from '../../engine/i18n';
import { MatchReward, Progress } from '../../engine/progression';
import { Snd } from '../../engine/sound';
import { Big, buzz, loadCfg, Round, saveCfg, Sheet, tap } from '../../ui/ui';
import { applyMove, ChessMove, ChessState, GLYPH, inCheck, isW, kingSq, legalMoves } from './chessEngine';
import { ChessCamPreset, ChessScene3D } from './ChessScene3D';
import { engine } from './engineClient';
import { fromFen, MATE } from './fastEngine';
import { loadChess } from './config';
import { factsOf, movesOf, PieceInfo } from './pieceInfo';
import { DAILY, PUZZLES } from './puzzles';

const VIEW_KEY = 'raka-chess-view';
const pid = (i: number) => `p${i + 1}`;
const total = () => PUZZLES.reduce((n, _p, i) => n + Progress.trickStars(pid(i)), 0);
const firstOpen = () => {
  const i = PUZZLES.findIndex((_p, k) => !Progress.trickStars(pid(k)));
  return i < 0 ? 0 : i;
};
/** Dnevna uganka je za vse igralce isti dan ista. */
const dailyIndex = () => {
  const d = new Date();
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) % DAILY.length;
};

const Stars: React.FC<{ n: number; size: number }> = ({ n, size }) => (
  <span className="stars" aria-label={`${n}/3`}>
    {[1, 2, 3].map((k) => <Star key={k} size={size} className={k <= n ? 'on' : ''} style={{ animationDelay: `${k * 0.16}s` }} />)}
  </span>
);

export const ChessPuzzles: React.FC<{ lang: Lang; onHome: () => void }> = ({ lang, onHome }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const mount = useRef<HTMLDivElement>(null);
  const scene = useRef<ChessScene3D | null>(null);
  /** -1 pomeni dnevno uganko */
  const [idx, setIdx] = useState(() => (Progress.dailyDone() ? firstOpen() : -1));
  const [grid, setGrid] = useState(false);
  const [left, setLeft] = useState(0);
  const [errs, setErrs] = useState(0);
  const [helped, setHelped] = useState(0);
  const [note, setNote] = useState('');
  const [win, setWin] = useState<{ stars: number; reward: MatchReward } | null>(null);
  const [promo, setPromo] = useState<ChessMove[] | null>(null);
  const [view, setView] = useState<ChessCamPreset>(() => loadCfg(VIEW_KEY, { v: 'classic' as ChessCamPreset }).v);

  const s = useRef<ChessState>(fromFen(PUZZLES[0].f));
  const start = useRef<ChessState>(s.current);
  const last = useRef<ChessMove | null>(null);
  const sel = useRef(-1);
  const mv = useRef<ChessMove[]>([]);
  /** figura, katere podatki so odprti */
  const [who, setWho] = useState(-1);
  const [info] = useState(() => loadChess().info !== false);
  const busy = useRef(false);
  const token = useRef(0);
  const live = useRef({ left, errs, helped });
  live.current = { left, errs, helped };

  const daily = idx < 0;
  const puzzle = useMemo(() => (daily ? DAILY[dailyIndex()] : PUZZLES[idx]), [idx, daily]);
  const white = start.current.t === 'w';

  const marks = () => scene.current?.updateMarkers(s.current, sel.current, mv.current, last.current);
  const sync = () => {
    scene.current?.syncBoard(s.current, sel.current, mv.current, last.current, start.current.t === 'b');
  };

  const load = (i: number) => {
    token.current++;
    engine.reset();
    const p = i < 0 ? DAILY[dailyIndex()] : PUZZLES[i];
    s.current = fromFen(p.f);
    start.current = s.current;
    last.current = null;
    sel.current = -1;
    mv.current = [];
    setWho(-1);
    busy.current = false;
    setIdx(i);
    setLeft(p.n);
    setErrs(0);
    setHelped(0);
    setNote('');
    setWin(null);
    setGrid(false);
    setPromo(null);
    scene.current?.setArrows([]);
    sync();
  };

  const solved = () => {
    const stars = live.current.helped > 1 ? 1 : live.current.errs + live.current.helped === 0 ? 3 : live.current.errs + live.current.helped === 1 ? 2 : 1;
    const reward = daily ? Progress.recordDaily() : Progress.recordTrick(pid(idx), stars);
    scene.current?.toppleKing(kingSq(s.current.b, s.current.t === 'w'));
    Snd.gong();
    buzz([30, 50, 30, 50, 90]);
    const my = token.current;
    window.setTimeout(() => {
      if (my !== token.current) return;
      Snd.fanfare();
      setWin({ stars, reward });
    }, 1300);
  };

  const wrong = (back: ChessState, backLast: ChessMove | null, text: string) => {
    Snd.foul();
    buzz([40, 60, 40]);
    setErrs((n) => n + 1);
    setNote(text);
    const my = token.current;
    window.setTimeout(() => {
      if (my !== token.current) return;
      s.current = back;
      last.current = backLast;
      sync();
      busy.current = false;
    }, 850);
  };

  const animate = (m: ChessMove) =>
    new Promise<void>((ok) => {
      scene.current?.animateMove(s.current, m, (x) => {
        s.current = applyMove(s.current, x);
        last.current = x;
        sync();
        ok();
      });
    });

  const play = async (m: ChessMove) => {
    const my = token.current;
    const back = s.current;
    const backLast = last.current;
    busy.current = true;
    sel.current = -1;
    mv.current = [];
    setWho(-1);
    scene.current?.setArrows([]);
    setNote('');
    marks();
    await animate(m);
    if (my !== token.current) return;
    const n = live.current.left - 1;
    const replies = legalMoves(s.current);
    if (!replies.length) return inCheck(s.current) ? solved() : wrong(back, backLast, L('To je pat. Poskusi drugače.', 'That is stalemate. Try something else.'));
    if (n < 1) return wrong(back, backLast, L('Kralj se še reši. Poskusi znova.', 'The king still gets away. Try again.'));
    const a = await engine.think(s.current, { exact: true, depth: 2 * n, ms: 6000 });
    if (my !== token.current) return;
    if (!a.lines[0] || a.lines[0].s > -(MATE - 2 * n)) return wrong(back, backLast, L('Tako kralj uide. Poskusi znova.', 'The king escapes this way. Try again.'));
    const r = a.lines[0];
    await new Promise((ok) => setTimeout(ok, 250));
    if (my !== token.current) return;
    setLeft(n);
    await animate(replies.find((x) => x.f === r.f && x.t === r.t && (x.promo || '').toLowerCase() === (r.promo || ''))!);
    if (my !== token.current) return;
    if (inCheck(s.current)) Snd.chessCheck();
    setNote(L('Prav! Naprej.', 'Right! Keep going.'));
    busy.current = false;
  };

  const click = (sq: number) => {
    Snd.init();
    if (busy.current || win || grid || promo) return;
    const to = mv.current.filter((m) => m.t === sq);
    if (sel.current >= 0 && to.length) {
      if (to[0].promo) return setPromo(to);
      return void play(to[0]);
    }
    const p = s.current.b[sq];
    if (p !== '.' && isW(p) === (s.current.t === 'w')) {
      sel.current = sq;
      mv.current = legalMoves(s.current).filter((m) => m.f === sq);
      Snd.select();
      setNote('');
      setWho(sq);
    } else {
      sel.current = -1;
      mv.current = [];
      // nasprotnikova figura: pokaži, kaj zna in kam lahko gre
      if (p !== '.' && who !== sq && info) {
        Snd.select();
        setNote('');
        setWho(sq);
        scene.current?.updateMarkers(s.current, sq, movesOf(s.current, sq), last.current, [], [], true);
        return;
      }
      setWho(-1);
    }
    marks();
  };
  const clickRef = useRef(click);
  clickRef.current = click;

  useEffect(() => {
    if (!mount.current) return;
    const sc = new ChessScene3D(mount.current, (sq) => clickRef.current(sq));
    scene.current = sc;
    sc.canGrab = (sq) => !busy.current && s.current.b[sq] !== '.' && isW(s.current.b[sq]) === (s.current.t === 'w');
    sc.canMove = (sq) => sc.canGrab(sq) && legalMoves(s.current).some((m) => m.f === sq);
    if (location.hostname === 'localhost') Object.assign(window, { __rakaXY: (sq: number) => sc.screenOf(sq) });
    sc.isTarget = (sq) => mv.current.some((m) => m.t === sq);
    sc.applyCameraPreset(view, false);
    load(idx);
    return () => {
      token.current++;
      engine.reset();
      sc.dispose();
      scene.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Prvi namig pokaže figuro, drugi potezo. */
  const askHint = async () => {
    if (busy.current) return;
    tap();
    const my = token.current;
    busy.current = true;
    const a = await engine.think(s.current, { exact: true, depth: 2 * left - 1, ms: 6000 });
    busy.current = false;
    if (my !== token.current || !a.lines[0]) return;
    setWho(-1);
    if (!helped) {
      sel.current = a.lines[0].f;
      mv.current = legalMoves(s.current).filter((m) => m.f === sel.current);
      marks();
      setNote(L('Začni s to figuro.', 'Start with this piece.'));
    } else scene.current?.setArrows([{ f: a.lines[0].f, t: a.lines[0].t, color: 0x2fd08a }]);
    setHelped((n) => n + 1);
  };

  const row = Progress.getProfile().dailyRow || 0;
  const next = () => {
    const i = daily ? firstOpen() : PUZZLES.findIndex((_p, k) => k > idx && !Progress.trickStars(pid(k)));
    load(i < 0 ? firstOpen() : i);
  };
  const word = (n: number) => (sl ? `Mat v ${n === 1 ? 'eni potezi' : n === 2 ? 'dveh potezah' : 'treh potezah'}` : `Mate in ${n}`);

  const card = who >= 0 && info ? factsOf(s.current, who) : null;

  return (
    <div className="stage side-ui" style={{ background: '#3a2522' }}>
      <div ref={mount} className="gl" style={{ touchAction: 'none' }} />
      <header className="bar">
        <Round label={L('Vse uganke', 'All puzzles')} onClick={() => { tap(); setGrid(true); }}><LayoutGrid size={22} /></Round>
        <div className="ttl">
          <b>{daily ? L('Dnevna uganka', 'Daily puzzle') : `${L('Uganka', 'Puzzle')} ${idx + 1}`}</b>
          <span>{white ? L('Beli na potezi', 'White to move') : L('Črni na potezi', 'Black to move')}</span>
        </div>
        <Round
          label={L('Zamenjaj pogled', 'Change view')}
          onClick={() => {
            tap();
            const o: ChessCamPreset[] = ['classic', 'overhead'];
            const v = o[(o.indexOf(view) + 1) % 2];
            setView(v);
            saveCfg(VIEW_KEY, { v });
            scene.current?.applyCameraPreset(v, true);
            sync();
          }}
        >
          <Eye size={22} />
        </Round>
      </header>

      {!win && (
        <div className="foot" style={{ pointerEvents: 'none' }}>
          {card && !note ? <PieceInfo lang={lang} f={card} /> : <p className="hint" key={note}>{note || `${word(left)}.`}</p>}
          <div className="acts" style={{ pointerEvents: 'auto' }}>
            <button className="pill" disabled={helped > 1} onClick={() => void askHint()}><Lightbulb size={19} /> {helped ? L('Pokaži potezo', 'Show the move') : L('Namig', 'Hint')}</button>
          </div>
        </div>
      )}

      {grid && (
        <Sheet label={L('Uganke', 'Puzzles')} onClose={() => setGrid(false)}>
          <h2>{L('Uganke', 'Puzzles')}</h2>
          <button className="daily" onClick={() => { tap(); load(-1); }}>
            <CalendarDays size={26} />
            <span><b>{L('Dnevna uganka', 'Daily puzzle')}</b>{Progress.dailyDone() ? L(`Rešena. Dni zapored: ${row}`, `Solved. Days in a row: ${row}`) : L('Danes te še čaka.', 'Still waiting for you today.')}</span>
          </button>
          {[1, 2, 3].map((n) => (
            <div key={n}>
              <p className="soft-t l">{word(n)}</p>
              <div className="grid-t">
                {PUZZLES.map((p, i) => p.n === n && (
                  <button key={i} aria-pressed={i === idx} aria-label={`${L('Uganka', 'Puzzle')} ${i + 1}`} onClick={() => { tap(); load(i); }}>
                    <b>{i + 1}</b>
                    <Stars n={Progress.trickStars(pid(i))} size={12} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="soft-t">{L(`${total()} od ${PUZZLES.length * 3} zvezdic`, `${total()} of ${PUZZLES.length * 3} stars`)}</p>
          <div className="row">
            <Big kind="soft" onClick={() => { tap(); setGrid(false); }}>{L('Zapri', 'Close')}</Big>
            <Big kind="soft" onClick={() => { tap(); onHome(); }}>{L('V klub', 'To the club')}</Big>
          </div>
        </Sheet>
      )}

      {promo && (
        <Sheet label={L('Nova figura', 'New piece')}>
          <h2>{L('V kaj se spremeni kmet?', 'What does the pawn become?')}</h2>
          <div className="promo">
            {promo.map((m) => (
              <button key={m.promo} aria-label={m.promo} onClick={() => { setPromo(null); void play(m); }}>{GLYPH[m.promo!.toLowerCase()] + '\uFE0E'}</button>
            ))}
          </div>
        </Sheet>
      )}

      {win && (
        <Sheet label={L('Rešeno', 'Solved')}>
          <div className="end">
            <Stars n={win.stars} size={54} />
            <h2>{L('Šah mat!', 'Checkmate!')}</h2>
            <p>
              {daily
                ? L(`Dnevna uganka je rešena. Dni zapored: ${row}.`, `Daily puzzle solved. Days in a row: ${row}.`)
                : win.stars === 3 ? L('V prvo in brez pomoči.', 'First try, no help.') : L('Brez napake in namiga dobiš tri zvezdice.', 'Solve it with no mistake or hint for three stars.')}
            </p>
            {(win.reward.xp > 0 || win.reward.mrx > 0) && (
              <div className="got">
                {win.reward.xp > 0 && <b>+{win.reward.xp} XP</b>}
                {win.reward.mrx > 0 && <b><Zn t={`+${win.reward.mrx} mRX`} /></b>}
              </div>
            )}
            <Big onClick={() => { tap(); next(); }}>{L('Naslednja uganka', 'Next puzzle')}</Big>
            <div className="row">
              <Big kind="soft" onClick={() => { tap(); load(idx); }}>{L('Še enkrat', 'Again')}</Big>
              <Big kind="soft" onClick={() => { tap(); onHome(); }}>{L('V klub', 'To the club')}</Big>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
};
