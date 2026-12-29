import React, { useEffect, useRef, useState } from 'react';
import { Undo2, Video } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { Progress } from '../../engine/progression';
import { RIVALS, rivalShort } from '../../engine/rivals';
import { Snd } from '../../engine/sound';
import { buzz, EndInfo, EndSheet, Field, firstUnbeaten, MatchSheet, RivalPick, Round, Seg, Sheet, Side, TopBar, useHint } from '../../ui/ui';
import {
  aiChooseMove,
  applyMove,
  ChessMove,
  ChessState,
  GLYPH,
  inCheck,
  initialChess,
  insufficientMaterial,
  isW,
  legalMoves,
  posKey,
} from './chessEngine';
import { ChessCamPreset, ChessScene3D } from './ChessScene3D';

interface Props {
  lang: Lang;
  friends?: boolean;
  onHome: () => void;
}

interface ChessConfig {
  mode: 'ai' | 'pvp';
  lvl: 1 | 2 | 3;
  side: 'w' | 'b';
}

interface HistEntry {
  state: ChessState;
  lastMove: ChessMove | null;
  capsW: number;
  capsB: number;
}

export const ChessGame: React.FC<Props> = ({ lang, friends = false, onHome }) => {
  const sl = lang === 'sl';
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ChessScene3D | null>(null);

  const [cfg, setCfg] = useState<ChessConfig>(() => {
    try {
      return { side: 'w', ...JSON.parse(localStorage.getItem('raka-chess-v2') || '{}'), mode: friends ? 'pvp' : 'ai', lvl: (firstUnbeaten(RIVALS.chess) + 1) as 1 | 2 | 3 };
    } catch {
      return { mode: 'ai', lvl: 1, side: 'w' };
    }
  });
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;

  const stateRef = useRef<ChessState>(initialChess());
  const histRef = useRef<HistEntry[]>([]);
  const repsRef = useRef<Record<string, number>>({});
  const selRef = useRef<number>(-1);
  const selMovesRef = useRef<ChessMove[]>([]);
  const lastMoveRef = useRef<ChessMove | null>(null);
  const capsWRef = useRef<string[]>([]);
  const capsBRef = useRef<string[]>([]);
  const busyRef = useRef<boolean>(false);
  const overRef = useRef<boolean>(false);
  const aiTimerRef = useRef<number>(0);

  const [showSetup, setShowSetup] = useState(false);
  const [draft, setDraft] = useState(cfg);
  const [hint, hintDone] = useHint('chess');
  const [promoChoices, setPromoChoices] = useState<ChessMove[] | null>(null);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [turn, setTurn] = useState<'w' | 'b'>('w');
  const [thinking, setThinking] = useState(false);
  const [capsW, setCapsW] = useState<string[]>([]);
  const [capsB, setCapsB] = useState<string[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [checkBanner, setCheckBanner] = useState(false);
  const [camPreset, setCamPreset] = useState<ChessCamPreset>('classic');

  const updateHud = (busy = false) => {
    setTurn(stateRef.current.t);
    setThinking(busy);
    setCapsW([...capsWRef.current]);
    setCapsB([...capsBRef.current]);
    setCanUndo(histRef.current.length > 0 && !busyRef.current && !overRef.current);
  };

  const syncVisuals = () => {
    const flip = cfgRef.current.mode === 'ai' && cfgRef.current.side === 'b';
    sceneRef.current?.syncBoard(stateRef.current, selRef.current, selMovesRef.current, lastMoveRef.current, flip);
  };

  const triggerAi = () => {
    const c = cfgRef.current;
    if (overRef.current || c.mode !== 'ai' || stateRef.current.t === c.side) return;
    busyRef.current = true;
    updateHud(true);
    clearTimeout(aiTimerRef.current);
    aiTimerRef.current = window.setTimeout(() => {
      const m = aiChooseMove(stateRef.current, c.lvl);
      if (m && !overRef.current) {
        executeMove(m);
      } else {
        busyRef.current = false;
        updateHud(false);
      }
    }, 320);
  };

  const executeMove = (move: ChessMove) => {
    busyRef.current = true;
    histRef.current.push({
      state: stateRef.current,
      lastMove: lastMoveRef.current,
      capsW: capsWRef.current.length,
      capsB: capsBRef.current.length,
    });
    selRef.current = -1;
    selMovesRef.current = [];
    sceneRef.current?.updateMarkers(stateRef.current, -1, [], lastMoveRef.current);

    sceneRef.current?.animateMove(stateRef.current, move, (m) => {
      if (m.cap) {
        if (isW(m.p)) capsWRef.current.push(m.cap);
        else capsBRef.current.push(m.cap);
      }
      stateRef.current = applyMove(stateRef.current, m);
      lastMoveRef.current = m;
      const k = posKey(stateRef.current);
      repsRef.current[k] = (repsRef.current[k] || 0) + 1;
      busyRef.current = false;
      syncVisuals();
      afterMove();
    });
  };

  /** Konec partije. Remi ne prekine niza zmag, igra na eni napravi ne šteje kot zmaga. */
  const finish = (winner: 'w' | 'b' | null, text: string) => {
    overRef.current = true;
    const c = cfgRef.current;
    const vsAi = c.mode === 'ai';
    const rv = RIVALS.chess[c.lvl - 1];
    const outcome = !winner ? 'draw' : winner === c.side ? 'win' : 'loss';
    const reward = vsAi ? Progress.recordResult('chess', outcome, { rival: rv.id }) : Progress.recordLocal();
    if (winner) Snd.gong();
    buzz(outcome === 'win' ? [30, 50, 30, 50, 90] : 60);
    window.setTimeout(() => {
      if (!overRef.current) return;
      if (vsAi && outcome === 'win') Snd.fanfare();
      setEnd({
        outcome: vsAi ? outcome : 'local',
        title: !winner ? (sl ? 'Remi' : 'Draw') : vsAi ? (outcome === 'win' ? (sl ? 'Šah mat!' : 'Checkmate!') : sl ? `${rv.slS} zmaga` : `${rv.enS} wins`) : winner === 'w' ? (sl ? 'Beli zmaga' : 'White wins') : sl ? 'Črni zmaga' : 'Black wins',
        text,
        reward,
      });
    }, 900);
  };

  const afterMove = () => {
    const s = stateRef.current;
    const c = cfgRef.current;
    const lm = legalMoves(s);
    const chk = inCheck(s);

    if (!lm.length) {
      if (chk) finish(s.t === 'w' ? 'b' : 'w', sl ? 'Kralj nima več kam.' : 'The king has nowhere to go.');
      else finish(null, sl ? 'Pat: na potezi, a brez dovoljene poteze.' : 'Stalemate: no legal move left.');
    } else if (s.hm >= 100) {
      finish(null, sl ? 'Petdeset potez brez jemanja.' : 'Fifty moves without a capture.');
    } else if (insufficientMaterial(s.b)) {
      finish(null, sl ? 'Za mat je ostalo premalo figur.' : 'Too few pieces left for a mate.');
    } else if ((repsRef.current[posKey(s)] || 0) >= 3) {
      finish(null, sl ? 'Isti položaj se je ponovil trikrat.' : 'The same position came up three times.');
    } else if (chk) {
      Snd.chessCheck();
      buzz([20, 40, 20]);
      setCheckBanner(true);
      setTimeout(() => setCheckBanner(false), 1100);
    }

    updateHud(false);
    if (!overRef.current && c.mode === 'ai' && s.t !== c.side) {
      triggerAi();
    }
  };

  const handleSquareClick = (sq: number) => {
    Snd.init();
    hintDone();
    if (showSetup || overRef.current || busyRef.current || promoChoices) return;
    const c = cfgRef.current;
    const s = stateRef.current;
    if (c.mode === 'ai' && s.t !== c.side) return;

    if (selRef.current >= 0) {
      const cands = selMovesRef.current.filter((m) => m.t === sq);
      if (cands.length) {
        if (cands[0].promo) {
          setPromoChoices(cands);
          return;
        }
        executeMove(cands[0]);
        return;
      }
    }

    const p = s.b[sq];
    if (p !== '.' && isW(p) === (s.t === 'w')) {
      selRef.current = sq;
      selMovesRef.current = legalMoves(s).filter((m) => m.f === sq);
      Snd.select();
    } else {
      selRef.current = -1;
      selMovesRef.current = [];
    }
    sceneRef.current?.updateMarkers(s, selRef.current, selMovesRef.current, lastMoveRef.current);
  };

  const handleClickRef = useRef(handleSquareClick);
  handleClickRef.current = handleSquareClick;

  useEffect(() => {
    if (!mountRef.current) return;
    const sc = new ChessScene3D(mountRef.current, (sq) => handleClickRef.current(sq));
    sceneRef.current = sc;
    startNewGame(cfg);

    return () => {
      clearTimeout(aiTimerRef.current);
      sc.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startNewGame = (nextCfg = cfg) => {
    Snd.init();
    Snd.warmChord();
    clearTimeout(aiTimerRef.current);
    try {
      localStorage.setItem('raka-chess-v2', JSON.stringify(nextCfg));
    } catch {
      // ignore
    }
    cfgRef.current = nextCfg;
    setCfg(nextCfg);
    stateRef.current = initialChess();
    histRef.current = [];
    repsRef.current = { [posKey(stateRef.current)]: 1 };
    selRef.current = -1;
    selMovesRef.current = [];
    lastMoveRef.current = null;
    capsWRef.current = [];
    capsBRef.current = [];
    busyRef.current = false;
    overRef.current = false;
    setPromoChoices(null);
    setEnd(null);
    setShowSetup(false);
    syncVisuals();
    updateHud(false);
    if (nextCfg.mode === 'ai' && nextCfg.side === 'b') {
      triggerAi();
    }
  };

  const handleUndo = () => {
    if (busyRef.current || overRef.current || !histRef.current.length) return;
    Snd.click();
    let steps = cfgRef.current.mode === 'ai' ? (stateRef.current.t === cfgRef.current.side ? 2 : 1) : 1;
    while (steps-- > 0 && histRef.current.length) {
      const h = histRef.current.pop()!;
      const k = posKey(stateRef.current);
      if (repsRef.current[k]) repsRef.current[k]--;
      stateRef.current = h.state;
      lastMoveRef.current = h.lastMove;
      capsWRef.current.length = h.capsW;
      capsBRef.current.length = h.capsB;
    }
    overRef.current = false;
    selRef.current = -1;
    selMovesRef.current = [];
    setEnd(null);
    syncVisuals();
    updateHud(false);
  };

  const nextCam = () => {
    Snd.click();
    const order: ChessCamPreset[] = ['classic', 'overhead', 'dramatic'];
    const preset = order[(order.indexOf(camPreset) + 1) % 3];
    setCamPreset(preset);
    sceneRef.current?.applyCameraPreset(preset, true);
  };

  const vsAi = cfg.mode === 'ai';
  const rival = RIVALS.chess[cfg.lvl - 1];
  const my = vsAi ? cfg.side : 'w';
  // capsW = figure, ki jih je vzel beli
  const caps = (side: 'w' | 'b') => (side === 'w' ? capsW : capsB).map((p) => GLYPH[p.toLowerCase()]).join('');
  const other = my === 'w' ? 'b' : 'w';

  return (
    <div className="stage side-ui" style={{ background: '#5a3a28' }}>
      <div ref={mountRef} className="gl" />

      <TopBar
        lang={lang}
        onMenu={() => {
          setDraft(cfg);
          setShowSetup(true);
        }}
        right={
          <Round label={sl ? 'Zamenjaj pogled' : 'Change view'} onClick={nextCam}>
            <Video size={21} />
          </Round>
        }
      >
        <Side name={vsAi ? (sl ? 'Ti' : 'You') : sl ? 'Beli' : 'White'} on={turn === my}>
          <div className="caps">{caps(my)}</div>
        </Side>
        <Side name={vsAi ? (thinking ? (sl ? 'Razmišlja …' : 'Thinking …') : rivalShort(rival, lang)) : sl ? 'Črni' : 'Black'} face={vsAi ? rival.face : undefined} on={turn === other}>
          <div className="caps">{caps(other)}</div>
        </Side>
      </TopBar>

      {checkBanner && <div className="shout gold">{sl ? 'Šah!' : 'Check!'}</div>}

      {!end && (
        <div className="foot" style={{ pointerEvents: 'none' }}>
          {hint && <p className="hint">{sl ? 'Dotakni se figure in nato polja, kamor naj gre.' : 'Tap a piece, then the square it should go to.'}</p>}
          <button className="pill" disabled={!canUndo} style={{ opacity: canUndo ? 1 : 0.45, minHeight: 46 }} onClick={handleUndo}>
            <Undo2 size={18} /> {sl ? 'Vzemi potezo nazaj' : 'Take back'}
          </button>
        </div>
      )}

      {showSetup && (
        <MatchSheet lang={lang} title={sl ? 'Šah' : 'Chess'} changed={JSON.stringify(draft) !== JSON.stringify(cfg)} onClose={() => setShowSetup(false)} onStart={() => startNewGame(draft)} onHome={onHome}>
          <Seg label={sl ? 'Nasprotnik' : 'Opponent'} value={draft.mode} options={[['ai', sl ? 'Proti rivalu' : 'Versus rival'], ['pvp', sl ? 'V dvoje' : 'Two players']]} onChange={(mode) => setDraft({ ...draft, mode })} />
          {draft.mode === 'ai' && (
            <>
              <RivalPick lang={lang} list={RIVALS.chess} value={draft.lvl - 1} onChange={(i) => setDraft({ ...draft, lvl: (i + 1) as 1 | 2 | 3 })} />
              <Field label={sl ? 'Tvoje figure' : 'Your pieces'}>
                <Seg label={sl ? 'Figure' : 'Pieces'} value={draft.side} options={[['w', sl ? 'Bele' : 'White'], ['b', sl ? 'Črne' : 'Black']]} onChange={(side) => setDraft({ ...draft, side })} />
              </Field>
            </>
          )}
        </MatchSheet>
      )}

      {promoChoices && (
        <Sheet label={sl ? 'Nova figura' : 'New piece'}>
          <h2>{sl ? 'V kaj se spremeni kmet?' : 'What does the pawn become?'}</h2>
          <div className="promo">
            {(['q', 'r', 'b', 'n'] as const).map((pt) => {
              const move = promoChoices.find((m) => m.promo?.toLowerCase() === pt);
              return move ? (
                <button
                  key={pt}
                  aria-label={{ q: sl ? 'Dama' : 'Queen', r: sl ? 'Trdnjava' : 'Rook', b: sl ? 'Lovec' : 'Bishop', n: sl ? 'Skakač' : 'Knight' }[pt]}
                  onClick={() => {
                    setPromoChoices(null);
                    executeMove(move);
                  }}
                >
                  {GLYPH[pt]}
                </button>
              ) : null;
            })}
          </div>
        </Sheet>
      )}

      {end && (
        <EndSheet
          lang={lang}
          game="chess"
          info={end}
          rival={vsAi ? rival : undefined}
          next={vsAi ? RIVALS.chess[cfg.lvl] : undefined}
          onAgain={() => startNewGame(cfg)}
          onNext={() => startNewGame({ ...cfg, lvl: (cfg.lvl + 1) as 2 | 3 })}
          onHome={onHome}
        />
      )}
    </div>
  );
};
