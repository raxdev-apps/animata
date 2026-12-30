import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Eye, Lightbulb, MoveUpRight, Shield, Snowflake, Undo2 } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { Progress } from '../../engine/progression';
import { FaceSpec, RIVALS, rivalShort } from '../../engine/rivals';
import { Snd } from '../../engine/sound';
import { Big, buzz, EndInfo, EndSheet, Field, firstUnbeaten, loadCfg, MatchSheet, RivalPick, Round, saveCfg, Seg, Sheet, Side, tap, TopBar, useHint } from '../../ui/ui';
import { YOU } from '../../ui/Face';
import { Level, RATING, uciStr } from './brain';
import { applyMove, attacked, ChessMove, ChessState, GLYPH, inCheck, initialChess, insufficientMaterial, isW, kingSq, legalMoves, posKey } from './chessEngine';
import { ChessCamPreset, ChessScene3D } from './ChessScene3D';
import { chessTalk } from './chessTalk';
import { CHESS_KEY, CHESS_SAVE, ChessConfig, KIND_NAME, KIND_SAY, loadChess, MAGIC_SAY, tidy } from './config';
import { engine } from './engineClient';
import { Card, CARD_TEXT, CARDS, canSwap, doSwap, enchant, leaps, MagicTurn } from './magic';
import { PieceFacts, PieceInfo } from './pieceInfo';
import { Review } from './Review';

type Col = 'w' | 'b';
interface Snap {
  s: ChessState;
  last: ChessMove | null;
  w: number;
  b: number;
  cards: Record<Col, Card[]>;
  clk: Record<Col, number>;
}
interface Game {
  s: ChessState;
  last: ChessMove | null;
  caps: Record<Col, string[]>;
  cards: Record<Col, Card[]>;
  clk: Record<Col, number>;
  hist: Snap[];
  uci: string[];
  hints: number;
  /** namig ali vrnjena poteza: partija ne šteje za rejting */
  helped: boolean;
  /** vaja iz analize: brez nagrade */
  practice: boolean;
}
const NO = { ice: -1, shield: -1, leap: false, a: -1 };
const ICON: Record<Card, React.ReactNode> = { ice: <Snowflake size={22} />, shield: <Shield size={22} />, leap: <MoveUpRight size={22} />, swap: <ArrowLeftRight size={22} /> };
const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const BLACK: FaceSpec = { ...YOU, bg: '#7fb0e8', hair: '#c9571e', style: 'curly' };
const VIEW_KEY = 'raka-chess-view';

/** koliko prostora spodaj vzamejo karte in gumbi */
const bottom = (c: ChessConfig) => (!c.magic ? 0 : c.kind === 'clock' ? 150 : 205);

const fresh = (c: ChessConfig, s = initialChess()): Game => ({
  s,
  last: null,
  caps: { w: [], b: [] },
  cards: c.magic ? { w: [...CARDS], b: [...CARDS] } : { w: [], b: [] },
  clk: { w: c.mins * 60000, b: c.mins * 60000 },
  hist: [],
  uci: [],
  hints: 3,
  helped: false,
  practice: false,
});

/** Moje figure, ki jih nasprotnik lahko vzame poceni. */
function inDanger(s: ChessState, me: Col): number[] {
  const w = me === 'w';
  const foe = legalMoves({ ...s, t: w ? 'b' : 'w', ep: -1, fz: undefined, sh: undefined });
  const out = new Set<number>();
  for (const m of foe) {
    if (!m.cap || m.ep || m.cap.toLowerCase() === 'k') continue;
    if (WORTH[m.p.toLowerCase()] < WORTH[m.cap.toLowerCase()] || !attacked(s.b, m.t, w)) out.add(m.t);
  }
  return [...out];
}
const time = (ms: number): string => {
  const t = Math.max(0, ms);
  const s = Math.ceil(t / 1000);
  return t < 10000 ? (t / 1000).toFixed(1).replace('.', ',') : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

interface Props {
  lang: Lang;
  friends?: boolean;
  onHome: () => void;
}

export const ChessGame: React.FC<Props> = ({ lang, friends = false, onHome }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const mount = useRef<HTMLDivElement>(null);
  const scene = useRef<ChessScene3D | null>(null);

  const [cfg, setCfg] = useState<ChessConfig>(() => ({ ...loadChess(), lvl: (firstUnbeaten(RIVALS.chess) + 1) as Level, vs: friends ? 'friends' : 'ai' }));
  const c = useRef(cfg);
  c.current = cfg;
  const g = useRef<Game>(fresh(cfg));
  const sel = useRef(-1);
  const selMoves = useRef<ChessMove[]>([]);
  /** figura, katere podatki so odprti */
  const who = useRef(-1);
  const busy = useRef(false);
  const over = useRef(false);
  const token = useRef(0);
  const act = useRef<Card | null>(null);
  const pend = useRef({ ...NO });
  const [, draw] = useState(0);
  const render = () => draw((n) => n + 1);

  const [menu, setMenu] = useState(false);
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const [draft, setDraft] = useState(cfg);
  const [hint, hintDone] = useHint('chess-2');
  const [promo, setPromo] = useState<ChessMove[] | null>(null);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [review, setReview] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [shout, setShout] = useState<{ t: string; sub?: string; tone: string; k: number } | null>(null);
  const [say, setSay] = useState('');
  const [view, setView] = useState<ChessCamPreset>(() => loadCfg(VIEW_KEY, { v: 'classic' as ChessCamPreset }).v);

  const flash = (t: string, tone = 'gold', sub?: string, ms = 1200) => {
    const k = Date.now();
    setShout({ t, tone, sub, k });
    window.setTimeout(() => setShout((x) => (x?.k === k ? null : x)), ms);
  };
  const speak = (mood: 'take' | 'lose' | 'check') => {
    if (c.current.vs !== 'ai' || Math.random() > 0.7) return;
    const t = chessTalk(c.current.lvl, mood, sl);
    setSay(t);
    window.setTimeout(() => setSay((x) => (x === t ? '' : x)), 2500);
  };

  const human = (t: Col) => c.current.vs === 'friends' || t === c.current.side;
  const flip = () => c.current.vs === 'ai' && c.current.side === 'b';

  /** poteze izbrane figure, s kartami vred */
  const options = (): ChessMove[] => [...legalMoves(g.current.s), ...(pend.current.leap ? leaps(g.current.s) : [])];

  /** kam bi šla figura, če bi bila na potezi njena stran */
  const movesOf = (sq: number): ChessMove[] => {
    const { s } = g.current;
    const w = isW(s.b[sq]);
    if (w === (s.t === 'w')) return options().filter((m) => m.f === sq);
    return legalMoves({ ...s, t: w ? 'w' : 'b', ep: -1, fz: undefined, sh: undefined }).filter((m) => m.f === sq && !m.castle && m.cap?.toLowerCase() !== 'k');
  };
  const facts = (sq: number): PieceFacts | null => {
    const { s } = g.current;
    const piece = s.b[sq];
    if (!piece || piece === '.') return null;
    const w = isW(piece);
    const foe = w !== (s.t === 'w');
    const ms = movesOf(sq);
    return {
      piece,
      foe,
      moves: new Set(ms.map((m) => m.t)).size,
      danger: foe ? legalMoves(s).some((m) => m.t === sq && m.cap) : attacked(s.b, sq, !w),
      castle: ms.some((m) => m.castle),
      spell: sq === s.fz ? 'ice' : sq === s.sh ? 'shield' : undefined,
    };
  };

  const marks = () => {
    const { s, last } = g.current;
    const p = pend.current;
    const danger = c.current.help && c.current.vs === 'ai' && c.current.kind !== 'clock' && !over.current ? inDanger(s, c.current.side) : [];
    let pick: number[] = [];
    if (act.current && human(s.t)) {
      const w = s.t === 'w';
      const own = (x: number) => s.b[x] !== '.' && isW(s.b[x]) === w && s.b[x].toLowerCase() !== 'k';
      const all = Array.from({ length: 64 }, (_, i) => i);
      if (act.current === 'ice' && p.ice < 0) pick = all.filter((x) => s.b[x] !== '.' && isW(s.b[x]) !== w && s.b[x].toLowerCase() !== 'k');
      if (act.current === 'shield' && p.shield < 0) pick = all.filter(own);
      if (act.current === 'leap' && sel.current < 0) pick = [...new Set(leaps(s).map((m) => m.f))];
      if (act.current === 'swap') pick = p.a < 0 ? all.filter((x) => own(x) && all.some((y) => canSwap(s, x, y))) : all.filter((y) => canSwap(s, p.a, y));
    }
    const foe = who.current >= 0 && s.b[who.current] !== '.' && isW(s.b[who.current]) !== (s.t === 'w');
    if (foe && sel.current < 0 && !act.current) scene.current?.updateMarkers(s, who.current, movesOf(who.current), last, danger, pick, true);
    else scene.current?.updateMarkers(s, act.current === 'swap' ? p.a : sel.current, selMoves.current, last, danger, pick);
    scene.current?.setMagic([s.fz ?? -1, p.ice].filter((x) => x >= 0), [s.sh ?? -1, p.shield].filter((x) => x >= 0));
  };
  const sync = () => {
    scene.current?.syncBoard(g.current.s, sel.current, selMoves.current, g.current.last, flip());
    marks();
  };
  const clearSel = () => {
    sel.current = -1;
    who.current = -1;
    selMoves.current = [];
  };
  const store = () => {
    try {
      if (over.current || g.current.practice || !g.current.hist.length) localStorage.removeItem(CHESS_SAVE);
      else localStorage.setItem(CHESS_SAVE, JSON.stringify({ cfg: c.current, g: g.current }));
    } catch {
      // brez shrambe se partija pač ne nadaljuje
    }
  };

  const push = (uci: string) => {
    const x = g.current;
    x.hist.push({ s: x.s, last: x.last, w: x.caps.w.length, b: x.caps.b.length, cards: { w: [...x.cards.w], b: [...x.cards.b] }, clk: { ...x.clk } });
    x.uci.push(uci);
  };
  const spendCard = (by: Col, card: Card) => {
    g.current.cards[by] = g.current.cards[by].filter((x) => x !== card);
  };

  const play = (m: ChessMove, fx: { card?: Card; ice?: number; shield?: number } = {}) => {
    const x = g.current;
    const by = x.s.t;
    const my = token.current;
    busy.current = true;
    clearSel();
    scene.current?.setArrows([]);
    scene.current?.updateMarkers(x.s, -1, [], x.last);
    render();
    scene.current!.pace = c.current.kind === 'clock' || c.current.film === false ? 0.45 : 1;
    scene.current?.animateMove(x.s, m, (mv) => {
      if (my !== token.current) return;
      push(uciStr({ f: mv.f, t: mv.t, promo: mv.promo }));
      if (mv.cap) x.caps[by].push(mv.cap);
      if (fx.card) spendCard(by, fx.card);
      const sh = fx.shield === mv.f ? mv.t : fx.shield;
      x.s = enchant(applyMove(x.s, mv), fx.ice ?? -1, sh ?? -1);
      x.last = mv;
      if (c.current.kind === 'clock') x.clk[by] += 2000;
      if (mv.cap && WORTH[mv.cap.toLowerCase()] >= 3) speak(human(by) ? 'lose' : 'take');
      after();
    });
  };

  const swap = (a: number, b: number) => {
    const x = g.current;
    push('swap');
    spendCard(x.s.t, 'swap');
    x.s = doSwap(x.s, a, b);
    x.last = { f: a, t: b, p: x.s.b[b] };
    Snd.fanfare();
    after();
  };

  const after = () => {
    act.current = null;
    pend.current = { ...NO };
    busy.current = false;
    clearSel();
    sync();
    const { s, hist } = g.current;
    const chk = inCheck(s);
    const none = !legalMoves(s).length;
    const same = hist.filter((h) => posKey(h.s) === posKey(s)).length;
    if (none && chk) {
      scene.current?.toppleKing(kingSq(s.b, s.t === 'w'));
      finish(s.t === 'w' ? 'b' : 'w', L('Kralj nima več kam.', 'The king has nowhere to go.'));
    } else if (none) finish(null, L('Pat: na potezi, a brez dovoljene poteze.', 'Stalemate: no legal move left.'));
    else if (s.hm >= 100) finish(null, L('Petdeset potez brez jemanja.', 'Fifty moves without a capture.'));
    else if (insufficientMaterial(s.b)) finish(null, L('Za mat je ostalo premalo figur.', 'Too few pieces left for a mate.'));
    else if (same >= 2) finish(null, L('Isti položaj se je ponovil trikrat.', 'The same position came up three times.'));
    else if (chk) {
      Snd.chessCheck();
      buzz([20, 40, 20]);
      flash(L('Šah!', 'Check!'));
      if (human(s.t)) speak('check');
    }
    store();
    render();
    if (!over.current && !human(s.t)) void rivalTurn();
  };

  const rivalTurn = async () => {
    const my = token.current;
    const { s, hist, uci, cards } = g.current;
    busy.current = true;
    setThinking(true);
    render();
    const t0 = performance.now();
    const q = { s, past: hist.map((h) => h.s), moves: g.current.practice ? null : uci, level: c.current.lvl };
    let r: MagicTurn | null;
    if (c.current.magic) r = await engine.magic(q, cards[s.t]);
    else {
      const l = await engine.move(q);
      r = l && { move: l };
    }
    const wait = (c.current.kind === 'clock' ? 350 : 520) - (performance.now() - t0);
    if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
    while (menuRef.current && my === token.current) await new Promise((ok) => setTimeout(ok, 200));
    if (my !== token.current || over.current) return;
    setThinking(false);
    if (!r) {
      busy.current = false;
      return;
    }
    if (r.card) {
      flash(`${CARD_TEXT[r.card][lang]}!`, 'green', L(`Karto igra ${rivalShort(RIVALS.chess[c.current.lvl - 1], lang)}`, `${rivalShort(RIVALS.chess[c.current.lvl - 1], lang)} plays a card`), 1700);
      Snd.focusIn();
      await new Promise((ok) => setTimeout(ok, 900));
      if (my !== token.current) return;
    }
    if (r.swap) return swap(...r.swap);
    const u = r.move!;
    const m = [...legalMoves(s), ...(r.card === 'leap' ? leaps(s) : [])].find((x) => x.f === u.f && x.t === u.t && (x.promo || '').toLowerCase() === (u.promo || '').toLowerCase());
    if (m) play(m, { card: r.card, ice: r.card === 'ice' ? r.at : -1, shield: r.card === 'shield' ? r.at : -1 });
  };

  const finish = (winner: Col | null, text: string) => {
    if (over.current) return;
    over.current = true;
    const k = c.current;
    const x = g.current;
    const ai = k.vs === 'ai';
    const rv = RIVALS.chess[k.lvl - 1];
    const outcome = !winner ? 'draw' : winner === k.side ? 'win' : 'loss';
    const none = { xp: 0, mrx: 0, streak: 0, levelUp: false, firstWin: false };
    // predaja ali izguba na čas v prvih potezah ni partija
    const real = x.hist.length >= 6;
    const reward = x.practice || !real ? none : ai ? Progress.recordResult('chess', outcome, { rival: rv.id }) : Progress.recordLocal();
    const rated = ai && real && !x.practice && !x.helped && !k.magic;
    const elo = rated ? Progress.rateChess(RATING[k.lvl], outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0) : null;
    if (winner) Snd.gong();
    buzz(outcome === 'win' ? [30, 50, 30, 50, 90] : 60);
    store();
    const my = token.current;
    window.setTimeout(() => {
      if (my !== token.current) return;
      if (ai && outcome === 'win') {
        Snd.fanfare();
        Snd.cheer(true);
      }
      const mine = Math.ceil(x.hist.length / 2);
      const stats: EndInfo['stats'] = [[L('potez', 'moves'), mine]];
      if (elo) stats.push([L('rejting', 'rating'), elo.now], [L('sprememba', 'change'), `${elo.diff >= 0 ? '+' : '−'}${Math.abs(elo.diff)}`]);
      setEnd({
        outcome: ai ? outcome : 'local',
        title: !winner ? L('Remi', 'Draw') : ai ? (outcome === 'win' ? L('Zmaga!', 'You win!') : L(`${rv.slS} zmaga`, `${rv.enS} wins`)) : winner === 'w' ? L('Beli zmaga', 'White wins') : L('Črni zmaga', 'Black wins'),
        text,
        reward,
        stats: ai ? stats : undefined,
      });
    }, 1500);
  };

  const click = (sq: number) => {
    Snd.init();
    hintDone();
    const x = g.current;
    const { s } = x;
    if (menuRef.current || over.current || busy.current || promo || !human(s.t)) return;
    const w = s.t === 'w';
    const own = s.b[sq] !== '.' && isW(s.b[sq]) === w;
    const p = pend.current;
    const king = s.b[sq].toLowerCase() === 'k';

    if (act.current === 'ice' && p.ice < 0) {
      if (s.b[sq] !== '.' && !own && !king) {
        p.ice = sq;
        Snd.focusIn();
        buzz(14);
      }
      marks();
      return render();
    }
    if (act.current === 'shield' && p.shield < 0) {
      if (own && !king) {
        p.shield = sq;
        Snd.focusIn();
        buzz(14);
      }
      marks();
      return render();
    }
    if (act.current === 'swap') {
      if (p.a >= 0 && canSwap(s, p.a, sq)) {
        buzz([14, 40, 14]);
        return swap(p.a, sq);
      }
      p.a = own && !king && p.a !== sq ? sq : -1;
      Snd.select();
      marks();
      return render();
    }

    if (sel.current >= 0) {
      const to = selMoves.current.filter((m) => m.t === sq);
      if (to.length) {
        if (to[0].promo) return setPromo(to);
        buzz(8);
        return play(to[0], fxOf(to[0]));
      }
    }
    if (own) {
      sel.current = who.current = sq;
      selMoves.current = options().filter((m) => m.f === sq);
      Snd.select();
      if (sq === s.fz) flash(L('Zaledenela', 'Frozen'), 'green', L('To potezo se ne more premakniti', 'It cannot move this turn'));
    } else {
      // nasprotnikova figura: samo pokaži, kaj zna in kam lahko gre
      const same = who.current === sq;
      clearSel();
      if (s.b[sq] !== '.' && !same && c.current.info !== false) {
        who.current = sq;
        Snd.select();
      }
    }
    marks();
    render();
  };
  /** karta se porabi šele s potezo; skok samo, če je bila poteza res skok */
  const fxOf = (m: ChessMove) => {
    const p = pend.current;
    const jump = p.leap && !legalMoves(g.current.s).some((x) => x.f === m.f && x.t === m.t);
    return { card: jump ? ('leap' as Card) : act.current && act.current !== 'leap' ? act.current : undefined, ice: p.ice, shield: p.shield };
  };
  const clickRef = useRef(click);
  clickRef.current = click;

  const begin = (next: ChessConfig, game?: Game) => {
    token.current++;
    engine.reset();
    Snd.init();
    Snd.warmChord();
    c.current = next;
    setCfg(next);
    saveCfg(CHESS_KEY, next);
    g.current = game ?? fresh(next);
    busy.current = false;
    over.current = false;
    act.current = null;
    pend.current = { ...NO };
    clearSel();
    setPromo(null);
    setEnd(null);
    setReview(false);
    setMenu(false);
    setThinking(false);
    setSay('');
    scene.current?.setArrows([]);
    scene.current?.setBottom(bottom(next));
    sync();
    store();
    render();
    if (!human(g.current.s.t)) void rivalTurn();
  };

  useEffect(() => {
    if (!mount.current) return;
    const sc = new ChessScene3D(mount.current, (sq) => clickRef.current(sq));
    scene.current = sc;
    sc.canGrab = (sq) => {
      const { s } = g.current;
      return !busy.current && !over.current && !act.current && human(s.t) && s.b[sq] !== '.' && isW(s.b[sq]) === (s.t === 'w') && s.fz !== sq;
    };
    // samo za samodejne preizkuse na lokalnem strežniku
    if (location.hostname === 'localhost') Object.assign(window, { __raka: (f: number, t: number) => { clickRef.current(f); clickRef.current(t); }, __rakaXY: (sq: number) => sc.screenOf(sq) });
    sc.canMove = (sq) => sc.canGrab(sq) && options().some((m) => m.f === sq);
    sc.isTarget = (sq) => selMoves.current.some((m) => m.t === sq);
    sc.applyCameraPreset(view, false);
    let saved: { cfg: ChessConfig; g: Game } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(CHESS_SAVE) || 'null');
      if (saved?.cfg) saved.cfg = tidy(saved.cfg);
    } catch {
      saved = null;
    }
    if (saved?.g?.hist?.length && saved.cfg.kind === cfg.kind && saved.cfg.vs === cfg.vs && !!saved.cfg.magic === !!cfg.magic) {
      begin(saved.cfg, saved.g);
      flash(L('Nadaljujeva', 'Welcome back'), 'gold', L('Partija je tam, kjer si jo pustil', 'Your game is where you left it'), 1700);
    } else begin(cfg);
    return () => {
      token.current++;
      engine.reset();
      sc.dispose();
      scene.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ura teče samo med igro; meni jo proti rivalu ustavi
  useEffect(() => {
    if (cfg.kind !== 'clock') return;
    let t = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(1000, now - t);
      t = now;
      const x = g.current;
      if (over.current || !x.hist.length || menuRef.current) return;
      const side = x.s.t;
      const was = x.clk[side];
      x.clk[side] = Math.max(0, was - dt);
      if (was > 10000 && x.clk[side] <= 10000 && human(side)) {
        Snd.heartbeat();
        buzz(20);
      }
      if (!x.clk[side]) {
        const win: Col = side === 'w' ? 'b' : 'w';
        const bare = x.s.b.filter((p) => p !== '.' && isW(p) === (win === 'w')).length === 1;
        finish(bare ? null : win, bare ? L('Čas je potekel, a za mat ni figur.', 'Time ran out, but there is nothing to mate with.') : L('Čas je potekel.', 'Time ran out.'));
      }
      render();
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.kind]);

  const undo = () => {
    const x = g.current;
    if (busy.current || over.current || !x.hist.length) return;
    tap();
    let n = c.current.vs === 'ai' ? 2 : 1;
    if (x.hist.length < n) return;
    while (n--) {
      const h = x.hist.pop()!;
      x.uci.pop();
      x.s = h.s;
      x.last = h.last;
      x.caps.w.length = h.w;
      x.caps.b.length = h.b;
      x.cards = h.cards;
    }
    x.helped = true;
    act.current = null;
    pend.current = { ...NO };
    clearSel();
    scene.current?.setArrows([]);
    sync();
    store();
    render();
  };

  const askHint = async () => {
    const x = g.current;
    if (busy.current || over.current || x.hints < 1 || !human(x.s.t)) return;
    tap();
    const my = token.current;
    const at = x.hist.length;
    x.hints--;
    x.helped = true;
    render();
    const only = legalMoves(x.s).map((m) => ({ f: m.f, t: m.t, promo: m.promo }));
    const a = await engine.think(x.s, { past: x.hist.map((h) => h.s), ms: 700, depth: 9, only });
    if (my !== token.current || g.current.hist.length !== at || !a.lines[0]) return;
    scene.current?.setArrows([{ f: a.lines[0].f, t: a.lines[0].t, color: 0x2fd08a }]);
    Snd.xpToast();
  };

  const pickCard = (card: Card) => {
    if (busy.current || over.current || !human(g.current.s.t)) return;
    tap();
    buzz(10);
    const off = act.current === card;
    act.current = off ? null : card;
    pend.current = { ...NO, leap: !off && card === 'leap' };
    clearSel();
    marks();
    render();
  };

  const nextView = () => {
    tap();
    const order: ChessCamPreset[] = ['classic', 'overhead'];
    const v = order[(order.indexOf(view) + 1) % 2];
    setView(v);
    saveCfg(VIEW_KEY, { v });
    scene.current?.applyCameraPreset(v, true);
    sync();
  };

  const x = g.current;
  const ai = cfg.vs === 'ai';
  const rival = RIVALS.chess[cfg.lvl - 1];
  const me: Col = ai ? cfg.side : 'w';
  const foe: Col = me === 'w' ? 'b' : 'w';
  const turn = x.s.t;
  const lead = (['w', 'b'] as Col[]).reduce((n, k) => n + (k === 'w' ? 1 : -1) * x.caps[k].reduce((a, p) => a + WORTH[p.toLowerCase()], 0), 0);
  const strip = (k: Col) => {
    const d = k === 'w' ? lead : -lead;
    return (
      <div className="caps">
        {cfg.kind === 'clock' && <b className={`clk ${x.clk[k] < 20000 ? 'low' : ''}`}>{time(x.clk[k])}</b>}
        {cfg.kind !== 'clock' && x.caps[k].slice().sort((a, b) => WORTH[b.toLowerCase()] - WORTH[a.toLowerCase()]).map((p) => GLYPH[p.toLowerCase()] + '\uFE0E').join('')}
        {d > 0 && <i> +{d}</i>}
      </div>
    );
  };
  const live = !end && !review && !over.current;
  const myTurn = live && human(turn);
  const a = act.current;
  const p = pend.current;
  const aimed = (a === 'ice' && p.ice >= 0) || (a === 'shield' && p.shield >= 0);
  const card = who.current >= 0 && cfg.info !== false && myTurn && !busy.current ? facts(who.current) : null;
  // odigrana karta ni običajna poteza, zato takšne partije analiza ne zna brati
  const spent = cfg.magic && x.cards.w.length + x.cards.b.length < CARDS.length * 2;
  const canGiveUp = live && ai && x.hist.length >= 2 && !x.practice;

  return (
    <div className="stage side-ui" style={{ background: '#3a2522' }}>
      <div ref={mount} className="gl" style={{ touchAction: 'none' }} />

      <TopBar
        lang={lang}
        onMenu={() => {
          setDraft(cfg);
          setMenu(true);
        }}
        right={
          <Round label={L('Zamenjaj pogled', 'Change view')} onClick={nextView}>
            <Eye size={22} />
          </Round>
        }
      >
        <Side name={ai ? L('Ti', 'You') : L('Beli', 'White')} on={turn === me}>{strip(me)}</Side>
        <Side name={ai ? (thinking ? L('Razmišlja …', 'Thinking …') : rivalShort(rival, lang)) : L('Črni', 'Black')} face={ai ? rival.face : BLACK} on={turn === foe}>{strip(foe)}</Side>
      </TopBar>
      {say && !end && <p className="say" key={say}>{say}</p>}
      {shout && <div className={`shout small-s ${shout.tone}`} key={shout.k}>{shout.t}{shout.sub && <small>{shout.sub}</small>}</div>}

      {live && (
        <div className="foot" style={{ pointerEvents: 'none' }}>
          {hint && !a && !card && <p className="hint">{L('Povleci figuro ali se je dotakni in nato izberi polje.', 'Drag a piece, or tap it and then tap a square.')}</p>}
          {a && <p className="hint">{aimed ? L('Pripravljeno. Zdaj odigraj svojo potezo.', 'Ready. Now make your move.') : a === 'swap' && p.a >= 0 ? L('Zdaj izberi še drugo figuro.', 'Now pick the second piece.') : CARD_TEXT[a][sl ? 'doSl' : 'doEn']}</p>}
          {card && !a && <PieceInfo lang={lang} f={card} />}
          {cfg.magic && (
            <div className="cards" style={{ pointerEvents: 'auto' }}>
              {CARDS.map((k) => {
                const side = ai ? me : turn;
                const has = x.cards[side].includes(k);
                return (
                  <button key={k} disabled={!has || !myTurn} aria-pressed={a === k} className={`card-${k}`} onClick={() => pickCard(k)}>
                    {ICON[k]}
                    {CARD_TEXT[k][lang]}
                  </button>
                );
              })}
            </div>
          )}
          {cfg.kind !== 'clock' && (
            <div className="acts" style={{ pointerEvents: 'auto' }}>
              <button className="pill" disabled={!myTurn || x.hist.length < (ai ? 2 : 1)} onClick={undo}>
                <Undo2 size={19} /> {L('Nazaj', 'Undo')}
              </button>
              {ai && (
                <button className="pill" disabled={!myTurn || x.hints < 1} onClick={() => void askHint()}>
                  <Lightbulb size={19} /> {L('Namig', 'Hint')} {x.hints}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {menu && (
        <MatchSheet lang={lang} title={sl ? 'Šah' : 'Chess'} changed={JSON.stringify({ ...draft, help: 0, film: 0, info: 0 }) !== JSON.stringify({ ...cfg, help: 0, film: 0, info: 0 })} onClose={() => { if (draft.help !== cfg.help || draft.film !== cfg.film || draft.info !== cfg.info) { const n = { ...cfg, help: draft.help, film: draft.film, info: draft.info }; c.current = n; setCfg(n); saveCfg(CHESS_KEY, n); marks(); } setMenu(false); }} onStart={() => begin(draft)} onHome={onHome}>
          <Seg label={L('S kom', 'With whom')} value={draft.vs} options={[['ai', L('Proti rivalu', 'Versus rival')], ['friends', L('V dvoje', 'Two players')]]} onChange={(vs) => setDraft({ ...draft, vs })} />
          {draft.vs === 'ai' && <RivalPick lang={lang} list={RIVALS.chess} value={draft.lvl - 1} onChange={(i) => setDraft({ ...draft, lvl: (i + 1) as Level })} />}
          <div>
            <Seg<ChessConfig['kind']> label={L('Način', 'Mode')} value={draft.kind} options={(['game', 'clock'] as const).map((k) => [k, KIND_NAME[k][sl ? 0 : 1]])} onChange={(kind) => setDraft({ ...draft, kind })} />
            <p className="says">{KIND_SAY[draft.kind][sl ? 0 : 1]}</p>
          </div>
          <div>
            <Seg label={L('Dodatki', 'Extras')} value={draft.magic ? 1 : 0} options={[[0, L('Brez dodatkov', 'No extras')], [1, L('Z dodatki', 'With extras')]]} onChange={(v) => setDraft({ ...draft, magic: !!v })} />
            {draft.magic && <p className="says">{MAGIC_SAY[sl ? 0 : 1]}</p>}
          </div>
          {draft.kind === 'clock' && <Seg label={L('Čas', 'Time')} value={draft.mins} options={[[3, '3 min'], [5, '5 min'], [10, '10 min']]} onChange={(mins) => setDraft({ ...draft, mins })} />}
          {(
            <details className="more">
              <summary>{L('Več nastavitev', 'More settings')}</summary>
              <div>
                {draft.kind !== 'clock' && (
                  <Field label={L('Dvoboji', 'Duels')}>
                    <Seg label={L('Dvoboji', 'Duels')} value={draft.film === false ? 0 : 1} options={[[1, L('Filmski', 'Cinematic')], [0, L('Hitri', 'Quick')]]} onChange={(v) => setDraft({ ...draft, film: !!v })} />
                  </Field>
                )}
                <Field label={L('Podatki o figuri ob dotiku', 'Piece details on tap')}>
                  <Seg label={L('Podatki o figuri', 'Piece details')} value={draft.info === false ? 0 : 1} options={[[1, L('Pokaži', 'Show')], [0, L('Skrij', 'Hide')]]} onChange={(v) => setDraft({ ...draft, info: !!v })} />
                </Field>
                {draft.vs === 'ai' && <><Field label={L('Tvoje figure', 'Your pieces')}>
                  <Seg label={L('Figure', 'Pieces')} value={draft.side} options={[['w', L('Bele', 'White')], ['b', L('Črne', 'Black')]]} onChange={(side) => setDraft({ ...draft, side })} />
                </Field>
                <Field label={L('Ogrožene figure', 'Pieces in danger')}>
                  <Seg label={L('Ogrožene figure', 'Pieces in danger')} value={draft.help ? 1 : 0} options={[[1, L('Označi', 'Show')], [0, L('Ne označi', 'Hide')]]} onChange={(v) => setDraft({ ...draft, help: !!v })} />
                </Field></>}
              </div>
            </details>
          )}
          {canGiveUp && (
            <button className="link" onClick={() => { tap(); setMenu(false); menuRef.current = false; finish(foe, L('Partijo si predal.', 'You resigned.')); }}>
              {L('Predaj partijo', 'Resign')}
            </button>
          )}
        </MatchSheet>
      )}

      {promo && (
        <Sheet label={L('Nova figura', 'New piece')}>
          <h2>{L('V kaj se spremeni kmet?', 'What does the pawn become?')}</h2>
          <div className="promo">
            {(['q', 'r', 'b', 'n'] as const).map((k) => {
              const m = promo.find((y) => y.promo?.toLowerCase() === k);
              return m ? (
                <button key={k} aria-label={{ q: L('Kraljica', 'Queen'), r: L('Trdnjava', 'Rook'), b: L('Lovec', 'Bishop'), n: L('Skakač', 'Knight') }[k]} onClick={() => { setPromo(null); play(m, fxOf(m)); }}>
                  {GLYPH[k] + '\uFE0E'}
                </button>
              ) : null;
            })}
          </div>
        </Sheet>
      )}

      {end && !review && (
        <EndSheet
          lang={lang}
          game="chess"
          info={end}
          rival={ai ? rival : undefined}
          next={ai && !x.practice ? RIVALS.chess[cfg.lvl] : undefined}
          onAgain={() => begin(cfg)}
          onNext={() => begin({ ...cfg, lvl: (cfg.lvl + 1) as Level })}
          onHome={onHome}
        >
          {!spent && x.hist.length >= 6 && (
            <Big kind="soft" onClick={() => { tap(); setReview(true); }}>{L('Poglej ključne trenutke', 'See the key moments')}</Big>
          )}
        </EndSheet>
      )}
      {review && (
        <Review
          lang={lang}
          states={[...x.hist.map((h) => h.s), x.s]}
          uci={x.uci}
          me={ai ? cfg.side : null}
          flip={flip()}
          scene={scene.current!}
          onRetry={(s) => begin({ ...cfg, vs: 'ai', kind: 'game', magic: false, side: s.t }, { ...fresh(cfg, s), practice: true })}
          onClose={() => { scene.current?.setBottom(bottom(cfg)); scene.current?.setArrows([]); sync(); setReview(false); }}
        />
      )}
    </div>
  );
};
