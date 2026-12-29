import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Map as MapIcon, Navigation } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { Progress } from '../../engine/progression';
import { Snd } from '../../engine/sound';
import { Big, buzz, EndInfo, EndSheet, Field, loadCfg, MatchSheet, Round, saveCfg, Seg, Sheet, tap, TopBar, useHint } from '../../ui/ui';
import {
  buildHole,
  BuiltHole,
  carryOf,
  getClubs,
  GOLF_PLAYER_COLS,
  GolfBall,
  GolfPlayer,
  GolfStyle,
  HOLES,
  launchBall,
  scoreCallout,
  stepGolfBall,
  suggestClub,
  terrainOf,
  WindState,
} from './golfLogic';
import { GolfCamMode, GolfScene3D } from './GolfScene3D';

interface GolfConfig {
  style: GolfStyle;
  holes: 3 | 9;
  playerCount: number;
}

interface Props {
  lang: Lang;
  initialStyle?: GolfStyle;
  onExit: () => void;
}

const LIE_SL: Record<string, string> = {
  tee: 'Teišče',
  fairway: 'Čistina',
  rough: 'Visoka trava',
  sand: 'Pesek',
  green: 'Zelenica',
  fringe: 'Rob zelenice',
  water: 'Voda',
  ob: 'Zunaj igrišča',
};

const LIE_EN: Record<string, string> = {
  tee: 'Tee',
  fairway: 'Fairway',
  rough: 'Rough',
  sand: 'Bunker',
  green: 'Green',
  fringe: 'Fringe',
  water: 'Water',
  ob: 'Out of bounds',
};

export const GolfGame: React.FC<Props> = ({ lang, initialStyle = 'club', onExit }) => {
  const sl = lang === 'sl';
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GolfScene3D | null>(null);

  const [cfg, setCfg] = useState<GolfConfig>(() => ({ ...loadCfg<GolfConfig>('raka-golf-v3', { style: initialStyle, holes: 3, playerCount: 1 }), style: initialStyle }));
  const [camMode, setCamMode] = useState<GolfCamMode>('follow');
  const [showSetup, setShowSetup] = useState(false);
  const [draft, setDraft] = useState(cfg);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [hint, hintDone] = useHint('golf');
  const [cardMode, setCardMode] = useState<'hidden' | 'view' | 'next' | 'done'>('hidden');
  const [aimPreview, setAimPreview] = useState<{ pct: number; dist: number }>({ pct: 0, dist: 0 });
  const [banner, setBanner] = useState<{ title: string; sub: string } | null>(null);

  // HUD mirror state
  const [hud, setHud] = useState<{
    holeIdx: number;
    par: number;
    len: number;
    players: GolfPlayer[];
    cur: number;
    clubIdx: number;
    distToPin: number;
    lie: string;
    wind: WindState;
    phase: 'aim' | 'fly' | 'wait';
  }>({
    holeIdx: 0,
    par: 4,
    len: 332,
    players: [],
    cur: 0,
    clubIdx: 0,
    distToPin: 332,
    lie: 'tee',
    wind: { x: 0, y: 0, s: 0, a: 0 },
    phase: 'aim',
  });

  const gameRef = useRef<{
    cfg: GolfConfig;
    hole: BuiltHole | null;
    holeIdx: number;
    players: GolfPlayer[];
    cur: number;
    clubIdx: number;
    wind: WindState;
    ball: GolfBall;
    prevLie: [number, number];
    phase: 'aim' | 'fly' | 'wait';
  }>({
    cfg: { style: initialStyle, holes: 3, playerCount: 1 },
    hole: null,
    holeIdx: 0,
    players: [],
    cur: 0,
    clubIdx: 0,
    wind: { x: 0, y: 0, s: 0, a: 0 },
    ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, roll: true, rollMul: 1, still: 0, t0: 0 },
    prevLie: [0, 0],
    phase: 'aim',
  });

  const hintRef = useRef(hintDone);
  hintRef.current = hintDone;
  const bannerTimerRef = useRef<number>(0);
  const nextTimerRef = useRef<number>(0);

  const flashBanner = useCallback((title: string, sub: string) => {
    setBanner({ title, sub });
    clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1750);
  }, []);

  const syncHud = useCallback(() => {
    const g = gameRef.current;
    if (!g.hole) return;
    const lie = terrainOf(g.hole, g.ball.x, g.ball.y);
    const d = Math.round(Math.hypot(g.hole.cup[0] - g.ball.x, g.hole.cup[1] - g.ball.y));
    setHud({
      holeIdx: g.holeIdx,
      par: g.hole.par,
      len: g.hole.len,
      players: g.players.map((p) => ({ ...p, strokes: [...p.strokes], done: [...p.done] })),
      cur: g.cur,
      clubIdx: g.clubIdx,
      distToPin: d,
      lie,
      wind: { ...g.wind },
      phase: g.phase,
    });
  }, []);

  const beginTurn = useCallback(() => {
    const g = gameRef.current;
    if (!g.hole) return;
    const pl = g.players[g.cur];
    const pos = pl.pos || g.hole.tee;
    g.ball = { x: pos[0], y: pos[1], z: 0, vx: 0, vy: 0, vz: 0, roll: true, rollMul: 1, still: 0, t0: 0 };
    g.clubIdx = suggestClub(g.hole, g.ball.x, g.ball.y, g.cfg.style);
    g.phase = 'aim';
    const clubs = getClubs(g.cfg.style);
    sceneRef.current?.syncBall(g.ball, clubs[g.clubIdx], 'aim', true);
    syncHud();
  }, [syncHud]);

  const startHole = useCallback(
    (idx: number) => {
      const g = gameRef.current;
      g.holeIdx = idx;
      const H = buildHole(idx, g.cfg.style);
      g.hole = H;
      g.players.forEach((p) => {
        p.pos = [H.tee[0], H.tee[1]];
        p.done[idx] = false;
        p.strokes[idx] = 0;
      });
      const ws = Math.random() * (g.cfg.style === 'foot' ? 4.5 : 7.5);
      const wa = Math.random() * Math.PI * 2;
      g.wind = { x: Math.cos(wa) * ws, y: Math.sin(wa) * ws, s: ws, a: wa };
      g.cur = 0;
      sceneRef.current?.loadHole(H, g.cfg.style, g.wind);
      beginTurn();
      flashBanner(
        lang === 'sl' ? `Luknja ${idx + 1}` : `Hole ${idx + 1}`,
        lang === 'sl' ? `Par ${H.par}, ${H.len} m` : `Par ${H.par}, ${H.len} m`
      );
    },
    [beginTurn, flashBanner, lang]
  );

  const advanceTurn = useCallback(() => {
    const g = gameRef.current;
    if (!g.hole) return;
    const left = g.players.map((_, i) => i).filter((i) => !g.players[i].done[g.holeIdx]);
    if (!left.length) {
      const finished = g.holeIdx >= g.cfg.holes - 1;
      if (!finished) {
        setCardMode('next');
      } else {
        const holes = g.cfg.holes;
        const totalPar = HOLES.slice(0, holes).reduce((n, h) => n + h.par, 0);
        const sums = g.players.map((p) => p.strokes.slice(0, holes).reduce((x, y) => x + y, 0));
        const solo = g.players.length === 1;
        const best = Math.min(...sums);
        const rel = sums[0] - totalPar;
        const won = solo && rel <= 0;
        const old = Progress.getProfile().golfBestRel;
        if (won || !solo) Snd.cheer(true);
        buzz([30, 50, 90]);
        const relTxt = rel === 0 ? 'par' : rel > 0 ? `+${rel}` : `${rel}`;
        const reward = solo ? Progress.recordResult('golf', won ? 'win' : 'loss', { golfRel: holes === 9 ? rel : undefined }) : Progress.recordLocal();
        const w = g.players[sums.indexOf(best)];
        setEnd({
          outcome: solo ? (won ? 'win' : 'loss') : 'local',
          title: solo ? (won ? (lang === 'sl' ? 'Odlična runda!' : 'Great round!') : lang === 'sl' ? 'Runda je končana' : 'Round finished') : lang === 'sl' ? `Zmaga: ${w.name}` : `${w.name} wins`,
          text: solo
            ? won
              ? lang === 'sl' ? 'Igrišče si premagal v paru ali bolje.' : 'You beat the course at par or better.'
              : lang === 'sl' ? `Do para ti je zmanjkalo ${rel}.` : `You were ${rel} over par.`
            : lang === 'sl' ? `Najmanj udarcev: ${best}.` : `Fewest strokes: ${best}.`,
          reward,
          stats: solo ? [[lang === 'sl' ? 'udarcev' : 'strokes', sums[0]], [lang === 'sl' ? 'glede na par' : 'to par', relTxt], ...(holes === 9 && old != null ? ([[lang === 'sl' ? 'tvoj rekord' : 'your best', old > 0 ? `+${old}` : old]] as [string, string | number][]) : [])] : undefined,
        });
      }
      syncHud();
      return;
    }
    // Farthest from pin plays next
    left.sort((a, b) => {
      const pa = g.players[a].pos || g.hole!.tee;
      const pb = g.players[b].pos || g.hole!.tee;
      return Math.hypot(g.hole!.cup[0] - pb[0], g.hole!.cup[1] - pb[1]) -
        Math.hypot(g.hole!.cup[0] - pa[0], g.hole!.cup[1] - pa[1]);
    });
    g.cur = left[0];
    beginTurn();
  }, [beginTurn, lang, syncHud]);

  const startNewRound = useCallback(
    (nextCfg: GolfConfig) => {
      clearTimeout(nextTimerRef.current);
      const g = gameRef.current;
      g.cfg = nextCfg;
      g.players = Array.from({ length: nextCfg.playerCount }, (_, i) => ({
        name: nextCfg.playerCount === 1 ? (lang === 'sl' ? 'Ti' : 'You') : lang === 'sl' ? `Igralec ${i + 1}` : `Player ${i + 1}`,
        col: GOLF_PLAYER_COLS[i % GOLF_PLAYER_COLS.length],
        pos: [0, 0],
        strokes: Array(nextCfg.holes).fill(0),
        done: Array(nextCfg.holes).fill(false),
      }));
      setCfg(nextCfg);
      setShowSetup(false);
      setCardMode('hidden');
      setEnd(null);
      saveCfg('raka-golf-v3', nextCfg);
      Snd.warmChord();
      startHole(0);
    },
    [lang, startHole]
  );

  const handleShoot = useCallback(
    (dir: number, power: number) => {
      const g = gameRef.current;
      if (g.phase !== 'aim' || !g.hole) return;
      const clubs = getClubs(g.cfg.style);
      const club = clubs[g.clubIdx];
      g.prevLie = [g.ball.x, g.ball.y];
      g.players[g.cur].strokes[g.holeIdx]++;
      const { putt } = launchBall(g.ball, g.hole, club, dir, power);
      g.phase = 'fly';
      Snd.golfHit(power, putt, g.cfg.style === 'foot');
      buzz(10 + Math.round(power * 20));
      hintRef.current();
      sceneRef.current?.syncBall(g.ball, club, 'fly', false);
      syncHud();
    },
    [syncHud]
  );

  // Mount Three.js Scene
  useEffect(() => {
    if (!mountRef.current) return;
    const sc = new GolfScene3D(mountRef.current, initialStyle, {
      onShoot: (dir, pw) => handleShoot(dir, pw),
      onAimUpdate: (pw, dist) => setAimPreview({ pct: Math.round(pw * 100), dist }),
    });
    sceneRef.current = sc;
    startNewRound(cfg);

    return () => {
      clearTimeout(bannerTimerRef.current);
      clearTimeout(nextTimerRef.current);
      sc.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ball Physics Loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const g = gameRef.current;

      if (g.phase === 'fly' && g.hole) {
        const sub = 4;
        const clubs = getClubs(g.cfg.style);
        for (let k = 0; k < sub; k++) {
          const out = stepGolfBall(g.ball, g.hole, g.wind, g.cfg.style, dt / sub);
          if (out.event === 'land') {
            Snd.golfLand(out.speed || 5);
          } else if (out.event === 'tree' && out.treePos) {
            Snd.golfTree();
            sceneRef.current?.spawnLeaves(out.treePos[0], out.treePos[1]);
          } else if (out.event === 'water' || out.event === 'ob') {
            g.phase = 'wait';
            g.players[g.cur].strokes[g.holeIdx]++;
            if (out.event === 'water') {
              Snd.golfSplash();
              sceneRef.current?.spawnSplash(g.ball.x, g.ball.y);
              flashBanner(lang === 'sl' ? 'Pljusk!' : 'Splash!', lang === 'sl' ? 'V vodi, en udarec več' : 'In the water, one extra stroke');
            } else {
              flashBanner(lang === 'sl' ? 'Zunaj igrišča' : 'Out of bounds', lang === 'sl' ? 'En udarec več' : 'One extra stroke');
            }
            nextTimerRef.current = window.setTimeout(() => {
              g.ball.x = g.prevLie[0];
              g.ball.y = g.prevLie[1];
              g.ball.z = 0;
              g.ball.vx = g.ball.vy = g.ball.vz = 0;
              g.players[g.cur].pos = [g.ball.x, g.ball.y];
              advanceTurn();
            }, 1400);
            break;
          } else if (out.event === 'holed') {
            g.phase = 'wait';
            const pl = g.players[g.cur];
            pl.done[g.holeIdx] = true;
            pl.pos = null;
            Snd.golfCup();
            const n = pl.strokes[g.holeIdx];
            const diff = n - g.hole.par;
            if (diff <= 0 || n === 1) Snd.cheer(n === 1 || diff <= -2);
            flashBanner(scoreCallout(n, g.hole.par, lang), lang === 'sl' ? (n === 1 ? 'V prvo!' : `Udarcev: ${n}`) : n === 1 ? 'First try!' : `${n} strokes`);
            nextTimerRef.current = window.setTimeout(advanceTurn, 1750);
            break;
          } else if (out.event === 'stopped') {
            g.phase = 'wait';
            const pl = g.players[g.cur];
            pl.pos = [g.ball.x, g.ball.y];
            if (pl.strokes[g.holeIdx] >= 10) {
              pl.done[g.holeIdx] = true;
              pl.pos = null;
              flashBanner(lang === 'sl' ? 'Gremo naprej' : 'Moving on', lang === 'sl' ? 'Največ 10 udarcev' : '10 strokes at most');
              nextTimerRef.current = window.setTimeout(advanceTurn, 1300);
            } else {
              nextTimerRef.current = window.setTimeout(advanceTurn, 480);
            }
            break;
          }
        }
        sceneRef.current?.syncBall(g.ball, clubs[g.clubIdx], g.phase, false);
        syncHud();
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [advanceTurn, flashBanner, lang, syncHud]);

  const selectClub = (idx: number) => {
    const g = gameRef.current;
    if (g.phase !== 'aim') return;
    Snd.init();
    Snd.click();
    g.clubIdx = idx;
    sceneRef.current?.syncBall(g.ball, getClubs(g.cfg.style)[idx], 'aim', false);
    syncHud();
  };

  const toggleCam = () => {
    Snd.init();
    Snd.click();
    const next: GolfCamMode = camMode === 'follow' ? 'aerial' : 'follow';
    setCamMode(next);
    sceneRef.current?.setCameraMode(next);
  };

  const clubs = getClubs(cfg.style);
  const pl = hud.players[hud.cur];
  const lie = sl ? LIE_SL[hud.lie] : LIE_EN[hud.lie];
  // veter pokažemo glede na smer pogleda: puščica navzgor pomeni v hrbet
  const camAng = sceneRef.current?.viewAngle() ?? 0;
  const relWind = ((hud.wind.a - camAng) * 180) / Math.PI;
  const strokeNo = pl ? pl.strokes[hud.holeIdx] + (hud.phase === 'aim' ? 1 : 0) : 1;

  const card = (
    <div className="card">
      <table>
        <thead>
          <tr>
            <th>{sl ? 'Luknja' : 'Hole'}</th>
            {Array.from({ length: cfg.holes }, (_, i) => <th key={i}>{i + 1}</th>)}
            <th>{sl ? 'Skupaj' : 'Total'}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Par</td>
            {Array.from({ length: cfg.holes }, (_, i) => <td key={i}>{HOLES[i].par}</td>)}
            <td>{HOLES.slice(0, cfg.holes).reduce((n, h) => n + h.par, 0)}</td>
          </tr>
          {hud.players.map((p, k) => (
            <tr key={k}>
              <td><b>{p.name}</b></td>
              {Array.from({ length: cfg.holes }, (_, i) => {
                const d = p.done[i] ? p.strokes[i] - HOLES[i].par : 0;
                return <td key={i} className={d < 0 ? 'g' : d > 0 ? 'b' : ''}>{p.done[i] ? p.strokes[i] : '–'}</td>;
              })}
              <td><b>{p.strokes.reduce((n, x, i) => n + (p.done[i] ? x : 0), 0)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="stage" style={{ background: '#7fb36a' }}>
      <div ref={mountRef} className="gl" />

      <TopBar
        lang={lang}
        onMenu={() => {
          setDraft(cfg);
          setShowSetup(true);
        }}
        right={
          <Round label={sl ? 'Pogled od zgoraj' : 'View from above'} aria-pressed={camMode === 'aerial'} onClick={toggleCam}>
            <MapIcon size={21} />
          </Round>
        }
      >
        <button className="pill" onClick={() => { tap(); setCardMode('view'); }}>
          {sl ? 'Luknja' : 'Hole'} {hud.holeIdx + 1}/{cfg.holes}, par {hud.par}
        </button>
      </TopBar>

      <div className="under">
        <span className="pill lit">{aimPreview.pct > 0 ? `${aimPreview.dist} m` : sl ? `${hud.distToPin} m do jame` : `${hud.distToPin} m to go`}</span>
        <span className="pill">
          {cfg.playerCount > 1 && pl ? `${pl.name}, ` : ''}
          {sl ? `${strokeNo}. udarec` : `Stroke ${strokeNo}`}
        </span>
        <span className="pill" aria-label={sl ? `Veter ${hud.wind.s.toFixed(0)} metrov na sekundo` : `Wind ${hud.wind.s.toFixed(0)} metres per second`}>
          <Navigation size={16} fill="currentColor" style={{ transform: `rotate(${relWind - 45}deg)` }} /> {hud.wind.s.toFixed(0)} m/s
        </span>
        {hud.lie !== 'tee' && hud.lie !== 'fairway' && <span className="pill">{lie}</span>}
      </div>

      {banner && (
        <div className="shout gold" key={banner.title + banner.sub}>
          {banner.title}
          <small>{banner.sub}</small>
        </div>
      )}

      {!end && cardMode === 'hidden' && (
        <div className="foot" style={{ pointerEvents: 'none' }}>
          {hint && <p className="hint">{sl ? 'Kjerkoli povleci prst nazaj in spusti. Dlje ko povlečeš, močnejši je udarec.' : 'Pull back anywhere and let go. The further you pull, the harder you hit.'}</p>}
          <div className="clubs">
            {clubs.map((c, i) => (
              <button key={c.id} aria-pressed={i === hud.clubIdx} onClick={() => selectClub(i)}>
                {sl ? c.nameSl : c.nameEn}
                <small>{Math.round(carryOf(c, 1, (hud.lie as 'fairway') || 'fairway'))} m</small>
              </button>
            ))}
          </div>
        </div>
      )}

      {showSetup && (
        <MatchSheet lang={lang} title={draft.style === 'foot' ? (sl ? 'Nožni golf' : 'Foot golf') : 'Golf'} changed={JSON.stringify(draft) !== JSON.stringify(cfg)} onClose={() => setShowSetup(false)} onStart={() => startNewRound(draft)} onHome={onExit}>
          <Field label={sl ? 'Kako igraš' : 'How you play'}>
            <Seg label={sl ? 'Slog' : 'Style'} value={draft.style} options={[['club', sl ? 'S palico' : 'With clubs'], ['foot', sl ? 'Z nogo' : 'With your foot']]} onChange={(style) => setDraft({ ...draft, style })} />
          </Field>
          <Field label={sl ? 'Dolžina' : 'Length'}>
            <Seg label={sl ? 'Luknje' : 'Holes'} value={draft.holes} options={[[3, sl ? 'Hitre 3 luknje' : 'Quick 3 holes'], [9, sl ? 'Vseh 9' : 'All 9']]} onChange={(holes) => setDraft({ ...draft, holes })} />
          </Field>
          <Field label={sl ? 'Koliko vas igra' : 'How many players'}>
            <Seg label={sl ? 'Igralci' : 'Players'} value={draft.playerCount} options={[[1, '1'], [2, '2'], [3, '3'], [4, '4']]} onChange={(playerCount) => setDraft({ ...draft, playerCount })} />
          </Field>
        </MatchSheet>
      )}

      {!end && cardMode !== 'hidden' && (
        <Sheet label={sl ? 'Rezultat' : 'Scorecard'} onClose={cardMode === 'view' ? () => setCardMode('hidden') : undefined}>
          <h2>{cardMode === 'view' ? (sl ? 'Rezultat' : 'Scorecard') : pl ? scoreCallout(hud.players[0].strokes[hud.holeIdx], hud.par, lang) : ''}</h2>
          {card}
          <Big
            onClick={() => {
              tap();
              const next = cardMode === 'next';
              setCardMode('hidden');
              if (next) startHole(hud.holeIdx + 1);
            }}
          >
            {cardMode === 'next' ? (sl ? 'Naslednja luknja' : 'Next hole') : sl ? 'Nadaljuj' : 'Continue'}
          </Big>
        </Sheet>
      )}

      {end && (
        <EndSheet lang={lang} game="golf" info={end} onAgain={() => startNewRound(cfg)} onHome={onExit}>
          {card}
        </EndSheet>
      )}
    </div>
  );
};
