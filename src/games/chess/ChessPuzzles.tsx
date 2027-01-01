import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Eye, House, LayoutGrid, Lightbulb, RotateCcw, Star, X } from 'lucide-react';
import { Zn } from '../../components/Zn';
import { Lang } from '../../engine/i18n';
import { MatchReward, Progress } from '../../engine/progression';
import { rxSpoken } from '../../engine/rxCloud';
import { Snd } from '../../engine/sound';
import { Kocke } from '../../ui/Kocke';
import { buzz, loadCfg, saveCfg, tap } from '../../ui/ui';
import { Gumb, Ikona, Medaljon, Naslov, Okno, Stone } from '../../ui/kamen/Kamen';
import { applyMove, ChessMove, ChessState, inCheck, isW, legalMoves } from './chessEngine';
import { ChessCamPreset, ChessScene3D } from './ChessScene3D';
import { engine } from './engineClient';
import { fromFen, MATE } from './fastEngine';
import { loadChess } from './config';
import { understand } from './glas/govor';
import { useUkazi } from './glas/povsod';
import { killer } from './mat';
import { sayMate } from './zvoki';
import { MalaPlosca } from './MalaPlosca';
import { BIO, factsOf, movesOf, PieceInfo } from './pieceInfo';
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
  const [map] = useState(() => loadChess().mini !== false);
  const dock = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  /** računalnik išče potezo: na gumbu za namig so kocke */
  const [misli, setMisli] = useState(false);
  const isci = async (s: ChessState, depth: number) => {
    setMisli(true);
    const a = await engine.think(s, { exact: true, depth, ms: 6000 });
    setMisli(false);
    return a;
  };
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
    sayMate();
    buzz([30, 50, 30, 50, 90]);
    const my = token.current;
    const hit = killer(s.current, last.current);
    const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
    void (async () => {
      await wait(1500);
      if (my !== token.current) return;
      if (hit) await new Promise<void>((ok) => scene.current?.assault(s.current, hit, ok));
      await wait(1100);
      if (my !== token.current) return;
      Snd.fanfare();
      scene.current?.wide();
      setWin({ stars, reward });
    })();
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
    const a = await isci(s.current, 2 * n);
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
  useUkazi(!win && !grid, ['close', 'home', 'puzzles'], (k) => (k === 'puzzles' ? setGrid(true) : onHome()), () => (busy.current || promo ? null : legalMoves(s.current)), (texts, unsure) => {
    if (busy.current || promo) return;
    const a = texts.length ? understand(texts, { s: s.current, legal: legalMoves(s.current) }, lang) : ({ do: 'what' } as const);
    if (a.do === 'cmd' && a.cmd === 'hint') return void askHint();
    if (a.do === 'promo') return setPromo(a.moves);
    if (a.do === 'play' && !unsure) {
      rxSpoken();
      return void play(a.move);
    }
    Snd.foul();
    setNote(a.do === 'no' && !unsure ? L('Ta poteza ni mogoča.', 'That move is not possible.') : a.do === 'none' ? '' : L('Povej še enkrat, na primer: trdnjava na E8.', 'Say it again, for example: rook to E8.'));
  });
  useUkazi(grid, ['close', 'home'], (k) => (k === 'home' ? onHome() : setGrid(false)));
  useUkazi(!!win, ['next', 'again', 'home', 'close'], (k) => (k === 'next' ? next() : k === 'again' ? load(idx) : onHome()));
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

  const mini = map && view !== 'overhead';
  useEffect(() => {
    const fit = () => dock.current && scene.current?.setBottom(window.innerWidth > window.innerHeight ? 0 : dock.current.offsetHeight + 6, 0, mini && window.innerWidth <= window.innerHeight);
    const o = new ResizeObserver(fit);
    if (dock.current) o.observe(dock.current);
    fit();
    return () => o.disconnect();
  }, [win, mini]);

  /** Prvi namig pokaže figuro, drugi potezo. */
  const askHint = async () => {
    if (busy.current) return;
    tap();
    const my = token.current;
    busy.current = true;
    const a = await isci(s.current, 2 * left - 1);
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

  const own = who >= 0 && isW(s.current.b[who]) === (s.current.t === 'w');
  const foe = who >= 0 && !own;

  return (
    <div className="stage kamen" style={{ background: '#15100d' }}>
      <div ref={mount} className="gl" style={{ touchAction: 'none' }} />
      <header className="zgoraj">
        <Ikona label={L('Vse uganke', 'All puzzles')} onClick={() => setGrid(true)}><LayoutGrid size={24} /></Ikona>
        <div className="ime">
          <b>{daily ? L('Dnevna uganka', 'Daily puzzle') : `${L('Uganka', 'Puzzle')} ${idx + 1}`}</b>
          {white ? L('Beli na potezi', 'White to move') : L('Črni na potezi', 'Black to move')}
        </div>
        <Ikona
          label={L('Zamenjaj pogled', 'Change view')}
          onClick={() => {
            const o: ChessCamPreset[] = ['classic', 'overhead'];
            const v = o[(o.indexOf(view) + 1) % 2];
            setView(v);
            saveCfg(VIEW_KEY, { v });
            scene.current?.applyCameraPreset(v, true);
            sync();
          }}
        >
          <Eye size={25} />
        </Ikona>
      </header>

      {!win && (
        <div ref={dock} className={`pult ${mini ? '' : 'brez'}`}>
          {mini && (
            <MalaPlosca
              label={L('Mala šahovnica', 'Mini board')}
              s={s.current}
              flip={start.current.t === 'b'}
              sel={foe ? who : sel.current}
              foe={foe}
              moves={foe ? movesOf(s.current, who) : mv.current}
              last={last.current}
              danger={[]}
              pick={[]}
              ice={[]}
              shield={[]}
              canMove={(sq) => !!scene.current?.canMove(sq)}
              onPick={(sq) => clickRef.current(sq)}
            />
          )}
          <div className="desno">
            <Stone className="podatki" r={9} seed={41}>
              {card && !note ? <PieceInfo lang={lang} f={card} /> : <><h2>{word(left)}</h2>{note && <p>{note}</p>}</>}
            </Stone>
            <div className="dejanja">
              <Gumb icon={misli ? <Kocke size={24} /> : <Lightbulb size={20} />} title={L('Namig', 'Hint')} disabled={helped > 1} onClick={() => void askHint()}>{helped ? L('Pokaži potezo', 'Show the move') : L('Namig', 'Hint')}</Gumb>
            </div>
          </div>
        </div>
      )}

      {grid && (
        <Okno label={L('Uganke', 'Puzzles')} onClose={() => setGrid(false)}>
          <div className="glava">
            <h2>{L('Uganke', 'Puzzles')}</h2>
            <Ikona label={L('Zapri', 'Close')} onClick={() => setGrid(false)}><X size={24} /></Ikona>
          </div>
          <Gumb on icon={<CalendarDays size={22} />} onClick={() => load(-1)}>{L('Dnevna uganka', 'Daily puzzle')}</Gumb>
          <p className="opis">{Progress.dailyDone() ? L(`Rešena. Dni zapored: ${row}`, `Solved. Days in a row: ${row}`) : L('Danes te še čaka.', 'Still waiting for you today.')}</p>
          <div className="mreza-ovoj">
            {[1, 2, 3].map((n) => (
              <div key={n} className="niz">
                <h3>{word(n)}</h3>
                <div className="mreza">
                  {PUZZLES.map((p, i) => p.n === n && (
                    <button type="button" key={i} aria-pressed={i === idx} aria-label={`${L('Uganka', 'Puzzle')} ${i + 1}`} onClick={() => { tap(); load(i); }}>
                      <b>{i + 1}</b>
                      <Stars n={Progress.trickStars(pid(i))} size={12} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="mali">{L(`${total()} od ${PUZZLES.length * 3} zvezdic`, `${total()} of ${PUZZLES.length * 3} stars`)}</p>
          <Gumb icon={<House size={20} />} onClick={onHome}>{L('Domov', 'Home')}</Gumb>
        </Okno>
      )}

      {promo && (
        <Okno label={L('Nova figura', 'New piece')}>
          <h2>{L('V kaj se spremeni kmet?', 'What does the pawn become?')}</h2>
          <div className="nova">
            {promo.map((m) => {
              const k = m.promo!.toLowerCase() as 'q' | 'r' | 'b' | 'n';
              return (
                <button type="button" key={k} onClick={() => { tap(); setPromo(null); void play(m); }}>
                  <Medaljon who={`${s.current.t === 'w' ? 'w' : 'k'}${k}`} size={72} />
                  {BIO[k].name[sl ? 0 : 1]}
                </button>
              );
            })}
          </div>
        </Okno>
      )}

      {win && (
        <Okno label={L('Rešeno', 'Solved')} className="konec" top={<Naslov>{L('Šah mat!', 'Checkmate!')}</Naslov>}>
          <p className="c"><Stars n={win.stars} size={52} /></p>
          <p className="c">
            {daily
              ? L(`Dnevna uganka je rešena. Dni zapored: ${row}.`, `Daily puzzle solved. Days in a row: ${row}.`)
              : win.stars === 3 ? L('V prvo in brez pomoči.', 'First try, no help.') : L('Brez napake in namiga dobiš tri zvezdice.', 'Solve it with no mistake or hint for three stars.')}
          </p>
          {(win.reward.xp > 0 || win.reward.mrx > 0) && (
            <div className="dobil">
              {win.reward.mrx > 0 && <b className="rx"><Zn t={`+${win.reward.mrx} mRX`} /></b>}
              {win.reward.xp > 0 && <b>+{win.reward.xp} XP</b>}
            </div>
          )}
          <Gumb pri onClick={next}>{L('Naslednja', 'Next')}</Gumb>
          <div className="par">
            <Gumb icon={<RotateCcw size={19} />} onClick={() => load(idx)}>{L('Še enkrat', 'Again')}</Gumb>
            <Gumb icon={<House size={20} />} onClick={onHome}>{L('Domov', 'Home')}</Gumb>
          </div>
        </Okno>
      )}
    </div>
  );
};
