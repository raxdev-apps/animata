import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Award, Eye, Flame, Gem, House, Lightbulb, Menu, MoveUpRight, RotateCcw, Shield, Snowflake, Swords, Undo2, X } from 'lucide-react';
import { Zn } from '../../components/Zn';
import { COPY, Lang } from '../../engine/i18n';
import { Kljuci } from '../../engine/kljuci';
import { KljuciOkno } from './KljuciOkno';
import { odkleni } from './Odklep';
import { rxProgress, rxSpoken } from '../../engine/rxCloud';
import { Progress } from '../../engine/progression';
import { RIVALS, rivalName, rivalShort } from '../../engine/rivals';
import { Snd } from '../../engine/sound';
import { Glasba } from '../../engine/glasba';
import { openRxShop, rxReady } from '../../engine/rxShop';
import { freshGoals, nextGoal } from './dosezki';
import { sayMate } from './zvoki';
import { killer } from './mat';
import { Povsod, useGlas, useGost, useUkazi } from './glas/povsod';
import { Kocke } from '../../ui/Kocke';
import { buzz, Confetti, EndInfo, loadCfg, saveCfg, tap, useHint } from '../../ui/ui';
import { Gumb, Ikona, Izbira, Medaljon, Naslov, Okno, Portrait, RIVAL_FACE, Stikalo, Stone, Tekmeci } from '../../ui/kamen/Kamen';
import { Level, RATING, uciStr } from './brain';
import { applyMove, attacked, ChessMove, ChessState, GLYPH, inCheck, initialChess, insufficientMaterial, isW, kingSq, legalMoves, posKey } from './chessEngine';
import { ChessCamPreset, ChessScene3D } from './ChessScene3D';
import { chessTalk } from './chessTalk';
import { CHESS_KEY, CHESS_SAVE, ChessConfig, KIND_NAME, loadChess, MODE_NAME, tidy } from './config';
import { engine } from './engineClient';
import { EAR_TEXT, Slisano, StikaloGlasu } from './glas/Glas';
import { Answer, Kind, squareName, teach, understand, whole } from './glas/govor';
import type { EarState } from './glas/poslusaj';
import { apart, hearMore, known, loadDuo, saveDuo, sounds } from './glas/igralca';
import { OwnEar } from './uho/posluh';
import { AnyEar, canListen, makeEar } from './glas/uho';
import { hush, loadVoice, say as tell } from './glas/povej';
import { Card, CARD_TEXT, CARDS, canSwap, doSwap, enchant, leaps, MagicTurn } from './magic';
import { MalaPlosca } from './MalaPlosca';
import { BIO, factsOf, movesOf, PieceInfo } from './pieceInfo';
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
  /** ključ za to partijo je že porabljen */
  paid?: boolean;
}
const NO = { ice: -1, shield: -1, leap: false, a: -1 };
const ICON: Record<Card, React.ReactNode> = { ice: <Snowflake size={20} />, shield: <Shield size={20} />, leap: <MoveUpRight size={20} />, swap: <ArrowLeftRight size={20} /> };
const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const VIEW_KEY = 'raka-chess-view';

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
  /** nadaljuj shranjeno partijo namesto nove */
  resume?: boolean;
  onHome: () => void;
}

export const ChessGame: React.FC<Props> = ({ lang, friends = false, resume = false, onHome }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const mount = useRef<HTMLDivElement>(null);
  const scene = useRef<ChessScene3D | null>(null);

  const [cfg, setCfg] = useState<ChessConfig>(() => ({ ...loadChess(), vs: friends ? 'friends' : 'ai' }));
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
  const [tab, setTab] = useState<'game' | 'view' | 'sound'>('game');
  const [snd, setSnd] = useState(() => Snd.isEnabled());
  const [draft, setDraft] = useState(cfg);
  /** oznake za malo šahovnico, enake kot na veliki */
  const signs = useRef({ danger: [] as number[], pick: [] as number[], ice: [] as number[], shield: [] as number[] });
  const dock = useRef<HTMLDivElement>(null);
  const [hint, hintDone] = useHint('chess-2');
  const [promo, setPromo] = useState<ChessMove[] | null>(null);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [review, setReview] = useState(false);
  const [thinking, setThinking] = useState(false);
  /** namig se računa */
  const [misli, setMisli] = useState(false);
  const [shout, setShout] = useState<{ t: string; sub?: string; tone: string; k: number } | null>(null);
  const [say, setSay] = useState('');
  const [view, setView] = useState<ChessCamPreset>(() => loadCfg(VIEW_KEY, { v: 'classic' as ChessCamPreset }).v);

  // glasovna igra
  const ear = useRef<AnyEar | null>(null);
  const [earState, setEarState] = useState<EarState>('off');
  const [heard, setHeard] = useState('');
  const [ask, setAsk] = useState<{ moves: ChessMove[]; sure?: boolean } | null>(null);
  const askRef = useRef(ask);
  askRef.current = ask;
  const [note, setNote] = useState<{ h: string; t: string; go?: () => void } | null>(null);
  /** igralca pri igri v dvoje, prvi ima bele */
  const [duo, setDuo] = useState(loadDuo);
  const duoRef = useRef(duo);
  duoRef.current = duo;
  /** slišano, ki ga igra ni razumela takoj: ko igralec pokaže pravo potezo, si zapomni izgovorjavo */
  const missed = useRef<{ t: string[]; at: number } | null>(null);
  const held = useRef<{ piece?: Kind; from?: number; at: number } | null>(null);
  /** dokler igra govori, ne posluša same sebe */
  const [loud, setLoud] = useState(false);
  /** med zadnjim napadom na kralja: dotik ga preskoči */
  const [fall, setFall] = useState<(() => void) | null>(null);
  const soon = useRef({ id: 0, key: '' });
  const tellIt = (...keys: (string | undefined | null | false)[]) => {
    if (!c.current.voice) return;
    const my = token.current;
    setLoud(true);
    void tell(lang, keys).then(() => my === token.current && setLoud(false));
  };
  const forget = () => {
    clearTimeout(soon.current.id);
    soon.current = { id: 0, key: '' };
    held.current = null;
    setAsk(null);
    setNote(null);
    setHeard('');
  };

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
  /** dva igralca: kdo sedi za ploščo; zamenja se šele, ko se poteza do konca odigra */
  const seat = useRef<Col>('w');
  const flip = () => (c.current.vs === 'ai' ? c.current.side === 'b' : c.current.turn === 'both' && seat.current === 'b');
  const mapFlip = () => (c.current.vs === 'ai' ? c.current.side === 'b' : (c.current.turn ?? 'map') !== 'off' && seat.current === 'b');

  /** poteze izbrane figure, s kartami vred */
  const options = (): ChessMove[] => [...legalMoves(g.current.s), ...(pend.current.leap ? leaps(g.current.s) : [])];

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
    if (foe && sel.current < 0 && !act.current) scene.current?.updateMarkers(s, who.current, movesOf(s, who.current), last, danger, pick, true);
    else scene.current?.updateMarkers(s, act.current === 'swap' ? p.a : sel.current, selMoves.current, last, danger, pick);
    const ice = [s.fz ?? -1, p.ice].filter((x) => x >= 0);
    const shield = [s.sh ?? -1, p.shield].filter((x) => x >= 0);
    scene.current?.setMagic(ice, shield);
    signs.current = { danger, pick, ice, shield };
  };
  const sync = () => {
    if (!busy.current && !over.current) seat.current = g.current.s.t;
    if (scene.current) scene.current.orbit = c.current.vs === 'friends';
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
    if (!x.practice && !x.paid && human(x.s.t)) {
      x.paid = true;
      Kljuci.porabi();
    }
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
    const lost = missed.current;
    missed.current = null;
    if (lost && human(by) && !m.castle && Date.now() - lost.at < 12000) lost.t.slice(0, 3).forEach((t) => teach(t, m.p.toLowerCase() as Kind, m.t, lang));
    busy.current = true;
    clearSel();
    forget();
    setPromo(null);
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
      const chk = inCheck(x.s);
      const mate = chk && !legalMoves(x.s).length;
      const move = human(by) ? [] : mv.castle ? [(mv.t & 7) === 6 ? 'mala' : 'velika'] : [mv.p.toLowerCase(), mv.cap && 'vzame', squareName(mv.t).toLowerCase()];
      // mat razglasi dvorana sama
      if (mate ? c.current.rival && move.length : human(by) ? chk : c.current.rival) tellIt(...move, !mate && chk && 'sah');
      if (human(by) && x.hist.length % 10 < 2) rxProgress();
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
      const n = Math.ceil(hist.length / 2);
      finish(s.t === 'w' ? 'b' : 'w', L(`Šah mat v ${n}. potezi.`, `Checkmate on move ${n}.`), finale(s));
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

  /** Šah mat: dvorana ga razglasi, nato napadalec stopi do kralja in ga razbije. */
  const finale = (s: ChessState): Promise<void> => {
    const my = token.current;
    const wait = (ms: number) => new Promise<void>((ok) => window.setTimeout(ok, ms));
    const hit = killer(s, g.current.last);
    const show = async () => {
      await wait(350);
      if (my !== token.current) return;
      sayMate();
      buzz([60, 60, 160]);
      flash(L('Šah mat', 'Checkmate'), 'mat', undefined, 2100);
      await wait(1900);
      if (my !== token.current || !hit) return;
      await new Promise<void>((ok) => (scene.current ? scene.current.assault(s, hit, ok) : ok()));
      await wait(1300);
    };
    return Promise.race([show(), new Promise<void>((ok) => setFall(() => ok))]).then(() => setFall(null));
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

  const finish = (winner: Col | null, text: string, hold?: Promise<void>) => {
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
    const was = Progress.getProfile();
    const reward = x.practice || !real ? none : ai ? Progress.recordResult('chess', outcome, { rival: rv.id }) : Progress.recordLocal();
    const rated = ai && real && !x.practice && !x.helped && !k.magic;
    const elo = rated ? Progress.rateChess(RATING[k.lvl], outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0) : null;
    if (winner && !hold) {
      if (ai && outcome === 'loss') Snd.defeat();
      else Snd.gong();
    }
    buzz(outcome === 'win' ? [30, 50, 30, 50, 90] : 60);
    store();
    const my = token.current;
    const now = Progress.getProfile();
    void (hold ?? new Promise<void>((ok) => window.setTimeout(ok, 1500))).then(() => {
      if (my !== token.current) return;
      if (ai && outcome === 'win') {
        Snd.victory();
      }
      const mine = Math.ceil(x.hist.length / 2);
      const stats: EndInfo['stats'] = [[L('potez', 'moves'), mine]];
      if (ai) stats.push([L('vzel', 'taken'), x.caps[k.side].length], [L('izgubil', 'lost'), x.caps[k.side === 'w' ? 'b' : 'w'].length]);
      else stats.push([nameOf('w'), x.caps.w.length], [nameOf('b'), x.caps.b.length]);
      if (elo) stats.push([L('rejting', 'rating'), elo.now], [L('sprememba', 'change'), `${elo.diff >= 0 ? '+' : '−'}${Math.abs(elo.diff)}`]);
      const goal = ai && !x.practice ? nextGoal(now) : null;
      setEnd({
        outcome: ai ? outcome : 'local',
        title: !winner ? L('Remi', 'Draw') : ai ? (outcome === 'win' ? L('Zmaga!', 'You win!') : L('Poraz', 'Defeat')) : L(`${nameOf(winner)} zmaga`, `${nameOf(winner)} wins`),
        text,
        reward,
        stats,
        goals: ai && !x.practice ? freshGoals(was, now) : undefined,
        next: goal ? { sl: goal.sl, en: goal.en, now: goal.at(now), need: goal.need } : undefined,
      });
    });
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
    if (askRef.current || note) {
      setAsk(null);
      setNote(null);
      scene.current?.setArrows([]);
    }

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
  /** besede -> poteza. Napačne ne odigra: vpraša ali zavrne. */
  const answer = (a: Answer) => {
    const x = g.current;
    const nm = (k?: Kind) => (k ? BIO[k].name[sl ? 0 : 1] : '');
    clearTimeout(soon.current.id);
    soon.current = { id: 0, key: '' };
    if (a.do === 'play' || a.do === 'cmd') rxSpoken();
    const point = (l: ChessMove[]) => scene.current?.setArrows(l.map((m) => ({ f: m.f, t: m.t, color: 0xffb54a })));
    if (a.do === 'play') {
      hintDone();
      buzz(12);
      return play(a.move, fxOf(a.move));
    }
    if (a.do === 'none') return;
    if (a.do !== 'hold') setNote(null);
    if (a.do === 'ask' || a.do === 'which') {
      const moves = a.do === 'ask' ? [a.move] : a.moves.slice(0, 4);
      held.current = null;
      clearSel();
      marks();
      setAsk({ moves });
      point(moves);
      const pick = moves.length > 1 && moves.every((m) => m.t === moves[0].t);
      return tellIt(pick ? 'katera' : 'ali');
    }
    if (a.do === 'promo') {
      setAsk(null);
      setPromo(a.moves);
      return tellIt('nova');
    }
    if (a.do === 'no') {
      setAsk(null);
      point([]);
      Snd.foul();
      buzz([30, 40, 30]);
      const chk = a.why === 'check' || inCheck(x.s);
      const what = a.sq === undefined ? L('Rokada zdaj ni mogoča.', 'You cannot castle now.') : `${nm(a.piece) || L('Na to polje nihče', 'No piece')} ${a.piece ? L('ne more na', 'cannot go to') : L('ne more:', 'can go to')} ${squareName(a.sq)}.`;
      setNote({ h: chk ? L('Šah!', 'Check!') : L('Ne gre', 'Not possible'), t: chk ? L('Najprej moraš rešiti kralja.', 'You must save your king first.') : what });
      if (chk) flash(L('Šah!', 'Check!'), 'red');
      return tellIt(chk ? 'sah' : 'ne');
    }
    if (a.do === 'hold') {
      held.current = { piece: a.piece, from: a.from, at: Date.now() };
      const from = a.from ?? (() => {
        const f = [...new Set(options().filter((m) => m.p.toLowerCase() === a.piece).map((m) => m.f))];
        return f.length === 1 ? f[0] : -1;
      })();
      if (from >= 0 && sel.current !== from) clickRef.current(from);
      setNote({ h: nm(a.piece), t: L('Na katero polje?', 'To which square?') });
      return;
    }
    if (a.do === 'what') {
      setNote({ h: L('Povej še enkrat', 'Say it again'), t: L('Na primer: kmet na E4.', 'For example: pawn to E4.') });
      return tellIt('kaj');
    }
    // ukazi
    if (a.cmd === 'no') {
      forget();
      setPromo(null);
      point([]);
      clearSel();
      marks();
      return render();
    }
    if (a.cmd === 'undo') return undo();
    if (a.cmd === 'hint') return void (c.current.kind !== 'clock' && c.current.vs === 'ai' && askHint());
    if (a.cmd === 'yes') return;
    if (c.current.magic && x.cards[x.s.t].includes(a.cmd)) {
      if (act.current !== a.cmd) pickCard(a.cmd);
      a.squares.forEach((q) => clickRef.current(q));
    }
  };
  const answerRef = useRef(answer);
  answerRef.current = answer;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const hearRef = useRef<(t: string[], final: boolean, unsure?: boolean) => void>(() => undefined);
  const nameOf = (k: Col) => duoRef.current.two[k === 'w' ? 0 : 1].name.trim() || (k === 'w' ? L('Beli', 'White') : L('Črni', 'Black'));
  hearRef.current = (texts, final, unsure) => {
    if (menuRef.current || over.current || busy.current || !human(g.current.s.t)) return;
    const d = duoRef.current;
    const tone = c.current.vs === 'friends' && d.guard && d.two.every(known) && ear.current instanceof OwnEar ? ear.current.voice : null;
    if (tone) {
      const k = g.current.s.t === 'w' ? 0 : 1;
      const v = sounds(d, k, tone);
      if (v < -1.2) {
        // govori drugi igralec: klepet preslišiš, poteze pa ne odigraš
        if (!texts.length || askRef.current) return;
        const my = token.current;
        const was = g.current.hist.length;
        setHeard(texts[0]);
        return setNote({
          h: L(`Na potezi: ${nameOf(k ? 'b' : 'w')}`, `To move: ${nameOf(k ? 'b' : 'w')}`),
          t: L('Slišim drugega igralca.', 'I hear the other player.'),
          go: () => {
            if (my !== token.current || was !== g.current.hist.length) return;
            hearMore(d, k, tone);
            setNote(null);
            obey(texts, true, unsure);
          },
        });
      }
      if (v > 1.5 && texts.length && !unsure) hearMore(d, k, tone);
    }
    obey(texts, final, unsure);
  };
  const obey = (texts: string[], final: boolean, unsure?: boolean) => {
    if (!texts.length) {
      // slišal je govor, ukaza pa v njem ni
      setHeard('');
      if (!askRef.current) setNote({ h: L('Nisem razumel', 'I did not catch that'), t: L('Povej na primer: kmet na E4.', 'Say for example: pawn to E4.') });
      return;
    }
    setHeard(texts[0]);
    const h = held.current && Date.now() - held.current.at < 9000 ? held.current : undefined;
    const open = promo ? { moves: promo, promo: true } : askRef.current ? { moves: askRef.current.moves, move: askRef.current.moves.length === 1 ? askRef.current.moves[0] : undefined } : undefined;
    const at = { s: g.current.s, legal: options(), held: h, open };
    if (final) {
      let a = understand(texts, at, lang);
      if (unsure && a.do === 'play' && !open) a = { do: 'ask', move: a.move };
      if (unsure && (a.do === 'no' || a.do === 'cmd')) a = { do: 'what' };
      if (a.do === 'ask' || a.do === 'which' || a.do === 'what' || a.do === 'none' || a.do === 'hold') {
        if (!askRef.current) missed.current = { t: texts, at: Date.now() };
      } else if (a.do !== 'play' || !askRef.current) missed.current = null;
      return answerRef.current(a);
    }
    // cela poteza je že jasna: ne čaka na konec poslušanja
    const m = whole(texts[0], at, lang);
    const key = m ? `${m.f}-${m.t}` : '';
    if (key === soon.current.key) return;
    clearTimeout(soon.current.id);
    soon.current = { key, id: m ? window.setTimeout(() => answerRef.current({ do: 'play', move: m }), 650) : 0 };
  };
  const clickRef = useRef(click);
  clickRef.current = click;

  const begin = (next: ChessConfig, game?: Game) => {
    token.current++;
    hush();
    setLoud(false);
    forget();
    engine.reset();
    Snd.init();
    Snd.warmChord();
    next = { ...next, voice: Povsod.look.on };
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
    setFall(null);
    scene.current?.wide();
    setReview(false);
    setMenu(false);
    setThinking(false);
    setSay('');
    scene.current?.setArrows([]);
    sync();
    store();
    render();
    if (!human(g.current.s.t)) void rivalTurn();
  };

  /** nova partija; vsaka rabi ključ */
  const [gate, setGate] = useState<ChessConfig | null>(null);
  const enter = (next: ChessConfig) => (Kljuci.vsi ? odkleni(() => begin(next)) : setGate(next));

  useEffect(() => {
    if (!mount.current) return;
    const sc = new ChessScene3D(mount.current, (sq) => clickRef.current(sq));
    scene.current = sc;
    sc.canGrab = (sq) => {
      const { s } = g.current;
      return !busy.current && !over.current && !act.current && human(s.t) && s.b[sq] !== '.' && isW(s.b[sq]) === (s.t === 'w') && s.fz !== sq;
    };
    // samo za samodejne preizkuse na lokalnem strežniku
    if (import.meta.env.VITE_TEST) Object.assign(window, { __scena: scene });
    if (location.hostname === 'localhost') Object.assign(window, { __raka: (f: number, t: number) => { clickRef.current(f); clickRef.current(t); }, __rakaXY: (sq: number) => sc.screenOf(sq), __rakaInfo: () => sc.load() });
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
    if (resume && saved?.g?.hist?.length) {
      begin(saved.cfg, { ...saved.g, paid: true });
      flash(L('Nadaljujeva', 'Welcome back'), 'gold', L('Partija je tam, kjer si jo pustil', 'Your game is where you left it'), 1700);
    } else begin(cfg);
    return () => {
      token.current++;
      hush();
      engine.reset();
      sc.dispose();
      scene.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // uho živi, dokler je glas vklopljen; posluša samo, ko je igralec na potezi in igra molči
  useEffect(() => {
    if (!cfg.voice || !canListen()) return;
    void loadVoice(lang);
    const e = makeEar(lang, (t, f, u) => hearRef.current(t, f, u), setEarState, () => ({ legal: optionsRef.current(), mode: 'all' }), cfg.vs === 'friends');
    if (e instanceof OwnEar) {
      e.words = Povsod.cmds;
      e.onWord = Povsod.fire;
      e.onLevel = (v) => Povsod.level(v);
      const all = e.scope;
      e.scope = () => (talking.current ? { legal: [], mode: 'none' } : all());
    }
    ear.current = e;
    return () => {
      e.end();
      ear.current = null;
      setEarState('off');
    };
  }, [cfg.voice, cfg.vs, lang]);
  // skupni gumb: v partiji posluša uho partije, gumb pa kaže njegovo stanje
  const glas = useGlas();
  useGost();
  useEffect(() => {
    if (!!c.current.voice !== glas.on) live2({ voice: glas.on });
  }, [glas.on]);
  useEffect(() => Povsod.report(cfg.voice ? earState : 'off'), [earState, cfg.voice]);
  /** odprto je okno: veljajo besede, ne poteze */
  const talking = useRef(false);
  talking.current = menu || review || !!end || !!gate;
  useUkazi(!talking.current, fall ? [] : ['menu'], () => { setDraft(cfg); setTab('game'); setMenu(true); });
  useUkazi(menu && !gate, ['resume', 'again', 'home', 'close'], (k) => {
    if (k === 'home') onHome();
    else if (k === 'again') enter(cfg);
    else setMenu(false);
  });
  const after1 = end && !review && c.current.vs === 'ai' && !g.current.practice && end.outcome === 'win' && cfg.lvl < 5;
  useUkazi(!!end && !review && !gate, ['again', ...(after1 ? (['next'] as const) : []), 'review', ...(rxReady() ? (['shop'] as const) : []), 'home', 'close'], (k) => {
    if (k === 'again') enter(cfg);
    else if (k === 'next') enter({ ...cfg, lvl: (cfg.lvl + 1) as Level });
    else if (k === 'shop') openRxShop();
    else if (k === 'review') {
      if (g.current.hist.length < 6 || (cfg.magic && g.current.cards.w.length + g.current.cards.b.length < CARDS.length * 2)) return;
      scene.current?.wide();
      sync();
      setReview(true);
    } else onHome();
  });

  // ob igri na glas mikrofon ne sme slišati glasbe, figure pa so glasnejše
  useEffect(() => {
    const listening = cfg.voice && canListen();
    Glasba.scene('boj');
    Glasba.level(listening ? 0 : 0.5, listening ? 0.15 : 0.8);
    Snd.boost = cfg.voice && canListen() ? 1.5 : 1;
    return () => {
      Snd.boost = 1;
    };
  }, [cfg.voice]);
  useEffect(() => {
    const go = () => ear.current?.want(document.visibilityState === 'visible' && !loud && (talking.current ? true : !over.current && !busy.current && human(g.current.s.t)));
    go();
    document.addEventListener('visibilitychange', go);
    return () => document.removeEventListener('visibilitychange', go);
  });

  const mini = cfg.mini !== false && view !== 'overhead';
  // šahovnica se umakne nad pult, kolikor je ta visok
  useEffect(() => {
    if (!dock.current || review) return;
    const fit = () => {
      const d = dock.current;
      if (!d) return;
      const wide = window.innerWidth > window.innerHeight;
      const m = d.querySelector<HTMLElement>('.mini');
      scene.current?.setBottom(wide ? 0 : d.offsetHeight + 6, wide && m && d.classList.contains('duo') ? m.offsetWidth + 24 : 0, !wide && !!m);
    };
    const o = new ResizeObserver(fit);
    o.observe(dock.current);
    fit();
    return () => o.disconnect();
  }, [review, end, cfg.voice, cfg.vs, mini]);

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
    forget();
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
    setMisli(true);
    const a = await engine.think(x.s, { past: x.hist.map((h) => h.s), ms: 700, depth: 9, only });
    setMisli(false);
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
  const mine = who.current >= 0 && x.s.b[who.current] !== '.' && isW(x.s.b[who.current]) === (turn === 'w');
  const card = who.current >= 0 && cfg.info !== false && myTurn && !busy.current ? factsOf(x.s, who.current, mine ? options().filter((m) => m.f === who.current) : undefined) : null;
  // odigrana karta ni običajna poteza, zato takšne partije analiza ne zna brati
  const spent = cfg.magic && x.cards.w.length + x.cards.b.length < CARDS.length * 2;
  const canGiveUp = live && ai && x.hist.length >= 2 && !x.practice;
  const foeShown = who.current >= 0 && !mine && sel.current < 0 && !a;
  const face = (k: Col): Portrait => (ai && k === foe ? `${k === 'w' ? 'w' : 'k'}${RIVAL_FACE[cfg.lvl - 1]}` : k === 'w' ? 'wq' : 'kq');
  const name = (k: Col) => (ai ? (k === me ? L('Ti', 'You') : rivalShort(rival, lang)) : nameOf(k));


  /** plošča s podatki: karta, figura, rival ali kdo je na potezi */
  const news = (): React.ReactNode => {
    if (a) return <><h2>{CARD_TEXT[a][lang]}</h2><p>{aimed ? L('Pripravljeno. Zdaj odigraj svojo potezo.', 'Ready. Now make your move.') : a === 'swap' && p.a >= 0 ? L('Zdaj izberi še drugo figuro.', 'Now pick the second piece.') : CARD_TEXT[a][sl ? 'doSl' : 'doEn']}</p></>;
    if (ask && myTurn) {
      const one = ask.moves.length === 1;
      const pick = !one && ask.moves.every((m) => m.t === ask.moves[0].t);
      const label = (m: ChessMove) => m.castle ? ((m.t & 7) === 6 ? L('Mala rokada', 'Kingside') : L('Velika rokada', 'Queenside')) : `${BIO[m.p.toLowerCase()].name[sl ? 0 : 1]} ${squareName(pick ? m.f : m.t)}`;
      return (
        <>
          <h2>{one ? `${label(ask.moves[0])}?` : pick ? L('Katera figura?', 'Which piece?') : L('Kaj od tega?', 'Which one?')}</h2>
          <div className="odgovori">
            {ask.moves.map((m) => <button type="button" key={`${m.f}-${m.t}`} onClick={() => { tap(); const l = options().filter((y) => y.f === m.f && y.t === m.t); if (l[0]?.promo && !m.promo) setPromo(l); else answerRef.current({ do: 'play', move: m }); }}>{one ? L('Da', 'Yes') : label(m)}</button>)}
            <button type="button" className="ne" onClick={() => { tap(); answerRef.current({ do: 'cmd', cmd: 'no', squares: [] }); }}>{L('Ne', 'No')}</button>
          </div>
        </>
      );
    }
    if (note && myTurn) return <><h2>{note.h}</h2><p>{note.t}</p>{heard && <p className="drugo slisi">»{heard}«</p>}{note.go && <div className="odgovori"><button type="button" onClick={() => { tap(); note.go?.(); }}>{L('Vseeno odigraj', 'Play it anyway')}</button></div>}</>;
    if (card) return <PieceInfo lang={lang} f={card} />;
    if (say) return <><h2>{rivalShort(rival, lang)}</h2><p>»{say}«</p></>;
    if (thinking) return <><h2>{rivalShort(rival, lang)}</h2><p>{L('razmišlja …', 'is thinking …')}</p></>;
    if (!live) return null;
    const m = x.last;
    return (
      <>
        <h2>{inCheck(x.s) ? L('Šah!', 'Check!') : ai ? (myTurn ? L('Tvoja poteza', 'Your move') : rivalShort(rival, lang)) : L(`Na potezi: ${nameOf(turn)}`, `To move: ${nameOf(turn)}`)}</h2>
        {cfg.voice && myTurn && !busy.current && canListen() ? <p>{earState !== 'on' && earState !== 'off' ? EAR_TEXT[earState][sl ? 0 : 1] : heard ? <span className="slisi">»{heard}«</span> : L('Poslušam. Reci na primer: kmet na E4.', 'Listening. Say for example: pawn to E4.')}</p> : hint && (!ai || myTurn) ? <p>{L('Dotakni se figure in nato polja. Figuro lahko tudi povlečeš.', 'Tap a piece, then a square. You can also drag it.')}</p> : m && m.p && m.p !== '.' && <p className="drugo">{L('Zadnja poteza: ', 'Last move: ')}{BIO[m.p.toLowerCase()].name[sl ? 0 : 1].toLowerCase()} <span style={{ whiteSpace: 'nowrap' }}>{at(m.f)}–{at(m.t)}</span></p>}
      </>
    );
  };
  const live2 = (n: Partial<ChessConfig>) => {
    // nastavitve pogleda veljajo takoj, brez nove partije
    const c2 = { ...c.current, ...n };
    c.current = c2;
    setCfg(c2);
    saveCfg(CHESS_KEY, c2);
    setDraft((d) => ({ ...d, ...n }));
    marks();
  };
  const rules = (k: ChessConfig) => JSON.stringify([k.kind, k.magic, k.vs, k.lvl, k.side, k.kind === 'clock' ? k.mins : 0]);
  const changed = rules(draft) !== rules(cfg);
  const mode = MODE_NAME[cfg.magic ? 'magic' : 'plain'][sl ? 0 : 1];

  return (
    <div className="stage kamen" style={{ background: '#15100d' }}>
      <div ref={mount} className="gl" style={{ touchAction: 'none' }} />

      <header className="zgoraj">
        <Ikona label={L('Meni', 'Menu')} onClick={() => { setDraft(cfg); setTab('game'); setMenu(true); }}><Menu size={25} /></Ikona>
        <div className="igralca">
          {([me, foe] as Col[]).map((k) => (
            <Stone key={k} className={`igralec ${turn === k && live ? 'on' : ''}`} r={9} seed={k === me ? 31 : 32}>
              <Medaljon who={face(k)} size={40} on={turn === k && live} />
              <div className="t"><b>{name(k)}</b>{strip(k)}</div>
            </Stone>
          ))}
        </div>
        <Ikona label={L('Zamenjaj pogled', 'Change view')} onClick={nextView}><Eye size={25} /></Ikona>
      </header>
      {shout && <div className={`shout small-s ${shout.tone}`} key={shout.k}>{shout.t}{shout.sub && <small>{shout.sub}</small>}</div>}

      {!end && !review && (
        <div ref={dock} style={fall ? { visibility: 'hidden' } : undefined} className={`pult ${mini ? '' : 'brez'} ${cfg.voice && canListen() ? `govor ${ai ? '' : 'duo'}` : ''}`}>
          {mini && (
            <MalaPlosca
              label={L('Mala šahovnica', 'Mini board')}
              s={x.s}
              flip={mapFlip()}
              sel={a === 'swap' ? p.a : foeShown ? who.current : sel.current}
              foe={foeShown}
              moves={foeShown ? movesOf(x.s, who.current) : selMoves.current}
              last={x.last}
              {...signs.current}
              canMove={(sq) => (a ? signs.current.pick.includes(sq) : !!scene.current?.canMove(sq))}
              onPick={(sq) => clickRef.current(sq)}
            />
          )}
          <div className="desno">
            <Stone className="podatki" r={9} seed={41}>{news()}</Stone>
            {cfg.magic && (
              <div className="karte">
                {CARDS.map((k) => (
                  <Gumb key={k} icon={ICON[k]} on={a === k} aria-pressed={a === k} title={CARD_TEXT[k][lang]} disabled={!x.cards[ai ? me : turn].includes(k) || !myTurn} onClick={() => pickCard(k)}>{CARD_TEXT[k][lang]}</Gumb>
                ))}
              </div>
            )}
            {(cfg.kind !== 'clock' || canListen()) && <div className="dejanja">{cfg.kind !== 'clock' && <>
              <Gumb icon={<Undo2 size={20} />} title={L('Vrni potezo', 'Undo')} disabled={!myTurn || x.hist.length < (ai ? 2 : 1)} onClick={undo}>{L('Nazaj', 'Undo')}</Gumb>
              {ai && <Gumb icon={misli ? <Kocke size={24} /> : <Lightbulb size={20} />} title={L('Namig', 'Hint')} disabled={!myTurn || x.hints < 1} onClick={() => void askHint()}>{L('Namig', 'Hint')} <b>{x.hints}</b></Gumb>}
            </>}</div>}
          </div>
        </div>
      )}

      {menu && (
        <Okno label={mode} onClose={() => setMenu(false)}>
          <div className="glava">
            <h2>{mode}</h2>
            <Ikona label={L('Zapri', 'Close')} onClick={() => setMenu(false)}><X size={24} /></Ikona>
          </div>
          <Izbira label={L('Podmeni', 'Section')} value={tab} options={[['game', L('Igra', 'Game')], ['view', L('Pogled', 'View')], ['sound', L('Zvok', 'Sound')]]} onChange={setTab} />
          {tab === 'game' && (
            <>
              <Izbira label={L('S kom', 'With whom')} value={draft.vs} options={[['ai', L('Proti rivalu', 'Versus rival')], ['friends', L('V dvoje', 'Two players')]]} onChange={(vs) => setDraft({ ...draft, vs })} />
              {draft.vs === 'ai' && <Tekmeci lang={lang} list={RIVALS.chess} value={draft.lvl - 1} side={draft.side === 'w' ? 'k' : 'w'} onChange={(i) => setDraft({ ...draft, lvl: (i + 1) as Level })} />}
              <div className="niz">
                <h3>{L('Čas', 'Time')}</h3>
                <Izbira label={L('Čas', 'Time')} value={draft.kind} options={(['game', 'clock'] as const).map((k) => [k, KIND_NAME[k][sl ? 0 : 1]])} onChange={(kind) => setDraft({ ...draft, kind })} />
                {draft.kind === 'clock' && <Izbira label={L('Minute', 'Minutes')} value={draft.mins} options={[[3, '3 min'], [5, '5 min'], [10, '10 min']]} onChange={(mins) => setDraft({ ...draft, mins })} />}
              </div>
              {draft.vs === 'ai' && (
                <div className="niz">
                  <h3>{L('Tvoje figure', 'Your pieces')}</h3>
                  <Izbira label={L('Tvoje figure', 'Your pieces')} value={draft.side} options={[['w', L('Bele', 'White')], ['b', L('Črne', 'Black')]]} onChange={(side) => setDraft({ ...draft, side })} />
                </div>
              )}
            </>
          )}
          {tab === 'view' && (
            <div className="niz">
              <Stikalo title={L('Mala šahovnica', 'Mini board')} text={L('zemljevid partije ob strani', 'a map of the game at the side')} on={cfg.mini !== false} onChange={(v) => live2({ mini: v })} />
              {cfg.vs === 'friends' && (
                <div className="niz">
                  <h3>{L('K igralcu na potezi se obrne', 'Turns to the player to move')}</h3>
                  <Izbira label={L('K igralcu na potezi se obrne', 'Turns to the player to move')} value={cfg.turn ?? 'map'} options={[['map', L('Mala', 'Mini')], ['both', L('Obe', 'Both')], ['off', L('Nobena', 'None')]]} onChange={(turn) => { live2({ turn }); sync(); }} />
                </div>
              )}
              <Stikalo title={L('Filmski dvoboji', 'Cinematic duels')} text={L('kamera se spusti k udarcu', 'the camera drops in on each strike')} on={cfg.film !== false} onChange={(v) => live2({ film: v })} />
              <Stikalo title={L('Podatki o figuri', 'Piece details')} text={L('ob dotiku figure', 'when you tap a piece')} on={cfg.info !== false} onChange={(v) => live2({ info: v })} />
              <Stikalo title={L('Ogrožene figure', 'Pieces in danger')} text={L('oranžen obroč proti rivalu brez ure', 'orange ring versus a rival, no clock')} on={cfg.help} onChange={(v) => live2({ help: v })} />
            </div>
          )}
          {tab === 'sound' && (
            <div className="niz">
              <Stikalo title={L('Zvok in tresenje', 'Sound and vibration')} on={snd} onChange={(v) => { Snd.setEnabled(v); setSnd(v); }} />
              <StikaloGlasu lang={lang} on={!!cfg.voice} ask={false} onChange={(v) => Povsod.set(v)} />
              {cfg.voice && cfg.vs === 'ai' && <Stikalo title={L('Nasprotnik govori', 'Rival speaks')} text={L('na glas pove svojo potezo', 'says its move out loud')} on={!!cfg.rival} onChange={(v) => { live2({ rival: v }); if (!v) { hush(); setLoud(false); } }} />}
              {cfg.voice && cfg.vs === 'friends' && duo.two.every(known) && <Stikalo title={L('Vsak s svojim glasom', 'Each with their own voice')} text={apart(duo) ? L('velja le poteza tistega, ki je na vrsti', 'only the player to move is heard') : L('glasova sta si zelo podobna', 'the voices are very alike')} on={duo.guard} onChange={(guard) => { const d = { ...duo, guard }; saveDuo(d); setDuo(d); }} />}
              {cfg.voice && <Slisano sl={sl} />}
            </div>
          )}
          <Gumb pri onClick={() => (changed ? enter(draft) : setMenu(false))}>{changed ? L('Začni s tem', 'Start with this') : L('Nadaljuj', 'Continue')}</Gumb>
          <div className="par">
            <Gumb icon={<RotateCcw size={19} />} onClick={() => (changed ? setMenu(false) : enter(cfg))}>{changed ? L('Nadaljuj', 'Continue') : L('Začni znova', 'Start over')}</Gumb>
            <Gumb icon={<House size={20} />} onClick={onHome}>{L('Domov', 'Home')}</Gumb>
          </div>
          {canGiveUp && <button type="button" className="tiho" onClick={() => { tap(); setMenu(false); menuRef.current = false; finish(foe, L('Partijo si predal.', 'You resigned.')); }}>{L('Predaj partijo', 'Resign')}</button>}
        </Okno>
      )}

      {promo && (
        <Okno label={L('Nova figura', 'New piece')}>
          <h2>{L('V kaj se spremeni kmet?', 'What does the pawn become?')}</h2>
          <div className="nova">
            {(['q', 'r', 'b', 'n'] as const).map((k) => {
              const m = promo.find((y) => y.promo?.toLowerCase() === k);
              return m ? (
                <button type="button" key={k} onClick={() => { tap(); play(m, fxOf(m)); }}>
                  <Medaljon who={`${turn === 'w' ? 'w' : 'k'}${k}`} size={72} />
                  {BIO[k].name[sl ? 0 : 1]}
                </button>
              ) : null;
            })}
          </div>
        </Okno>
      )}

      {fall && !end && <button type="button" className="preskoci" onClick={() => fall()}><span>{L('Preskoči', 'Skip')}</span></button>}
      {end && !review && (
        <Konec
          lang={lang}
          info={end}
          face={ai ? face(foe) : undefined}
          rival={ai ? rival : undefined}
          next={ai && !x.practice && end.outcome === 'win' && cfg.lvl < 5 ? RIVALS.chess[cfg.lvl] : undefined}
          onAgain={() => enter(cfg)}
          onNext={() => enter({ ...cfg, lvl: (cfg.lvl + 1) as Level })}
          onHome={onHome}
          onReview={!spent && x.hist.length >= 6 ? () => { scene.current?.wide(); sync(); setReview(true); } : undefined}
        />
      )}
      {gate && <KljuciOkno lang={lang} onClose={() => setGate(null)} onGo={() => { const n = gate; setGate(null); enter(n); }} />}
      {review && (
        <Review
          lang={lang}
          states={[...x.hist.map((h) => h.s), x.s]}
          uci={x.uci}
          me={ai ? cfg.side : null}
          flip={flip()}
          scene={scene.current!}
          onRetry={(s) => begin({ ...cfg, vs: 'ai', kind: 'game', magic: false, side: s.t }, { ...fresh(cfg, s), practice: true })}
          onClose={() => { scene.current?.setBottom(0); scene.current?.setArrows([]); sync(); setReview(false); }}
        />
      )}
    </div>
  );
};
const at = (q: number) => 'abcdefgh'[q & 7] + ((q >> 3) + 1);

/** Konec partije: izid, nagrada in ena jasna naslednja poteza. */
const Konec: React.FC<{ lang: Lang; info: EndInfo; face?: Portrait; rival?: (typeof RIVALS.chess)[number]; next?: (typeof RIVALS.chess)[number]; onAgain: () => void; onNext: () => void; onHome: () => void; onReview?: () => void }> = ({ lang, info, face, rival, next, onAgain, onNext, onHome, onReview }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const r = info.reward;
  return (
    <Okno label={info.title} className="konec" top={<Naslov>{info.title}</Naslov>}>
      {info.outcome === 'win' && <Confetti />}
      <div className="kdo">
        {face && <Medaljon who={face} size={68} />}
        <div>{rival && <h2>{rivalName(rival, lang)}</h2>}<p>{info.text}</p></div>
      </div>
      {info.stats && (
        <div className="stevila">
          {info.stats.map(([k, v]) => (
            <div key={k} data-pit="9"><b className={String(v).startsWith('+') ? 'plus' : ''}>{v}</b><span>{k}</span></div>
          ))}
        </div>
      )}
      {(r.xp > 0 || r.mrx > 0) && (
        <div className="dobil">
          {r.mrx > 0 && <b className="rx"><Zn t={`+${r.mrx} mRX`} /></b>}
          {r.xp > 0 && <b>+{r.xp} XP</b>}
          {r.streak >= 2 && info.outcome === 'win' && <b className="hot"><Flame size={18} /> {r.streak} {L('zapored', 'in a row')}</b>}
        </div>
      )}
      {(r.levelUp || !!info.goals?.length || info.next) && (
        <ul className="dosegel">
          {r.levelUp && <li><span className="kolo"><Award size={20} /></span>{L('Nova stopnja: ', 'New rank: ')}{COPY[lang].ranks[Progress.getRankIndex()]}</li>}
          {info.goals?.map((g) => <li key={g.id}><span className="kolo"><Award size={20} /></span>{sl ? g.sl : g.en}<small>{L('doseženo', 'done')}</small></li>)}
          {info.next && (
            <li className="cakam">
              <span className="kolo"><Award size={20} /></span>
              <span>{sl ? info.next.sl : info.next.en}<i className="crta"><b style={{ width: `${Math.round((100 * info.next.now) / info.next.need)}%` }} /></i></span>
              <small>{info.next.now} / {info.next.need}</small>
            </li>
          )}
        </ul>
      )}
      <Gumb pri icon={<Swords size={28} />} onClick={onAgain}>{L('Nova igra', 'New game')}</Gumb>
      {next && <Gumb className="naprej" onClick={onNext}>{L('Naslednji: ', 'Next: ')}{rivalName(next, lang)}</Gumb>}
      <div className="par">
        {onReview && <Gumb onClick={onReview}>{L('Ključni trenutki', 'Key moments')}</Gumb>}
        {rxReady() && <Gumb icon={<Gem size={19} />} onClick={() => openRxShop()}>{L('Trgovina', 'Shop')}</Gumb>}
        <Gumb icon={<House size={20} />} onClick={onHome}>{L('Domov', 'Home')}</Gumb>
      </div>
    </Okno>
  );
};
