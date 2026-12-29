import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lightbulb, Video } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { MatchReward, Progress } from '../../engine/progression';
import { RIVALS, rivalShort } from '../../engine/rivals';
import { Snd } from '../../engine/sound';
import { buzz, EndInfo, EndSheet, Field, firstUnbeaten, loadCfg, MatchSheet, RivalPick, Round, saveCfg, Seg, Side, tap, TopBar, useHint } from '../../ui/ui';
import {
  aimAtNearestTarget,
  createRack,
  findBestAiShot,
  getPoolParams,
  isAnyMoving,
  planAiShot,
  POOL_STEP,
  NO_SPIN,
  Spin,
  strike,
  typeOfBall,
  PoolBall,
  PoolPlayer,
  PoolStyle,
  remainingInGroup,
  settlePoolShot,
  snapAim,
  ShotInfo,
  stepPoolPhysics,
  TABLE_L,
  TABLE_W,
} from './poolLogic';
import { PoolCamMode, PoolScene3D } from './PoolScene3D';
import { setupTrick, trickResult, TRICKS } from './tricks';
import { nextTrick, TrickDone, TrickGrid, trickId } from './TrickSheets';

const AI_ERR = [0, 0.024, 0.012, 0.005];
const AI_DEPTH = [0, 3, 4, 8];

/** Zadnja odločilna krogla tik pred luknjo: slika se upočasni. */
function nearFinish(g: { balls: PoolBall[]; players: PoolPlayer[]; turn: number; cfg: PoolConfig }, p: ReturnType<typeof getPoolParams>): boolean {
  const left = g.balls.filter((b) => !b.in && b.n > 0 && (g.cfg.mode === 'trick' ? b.n !== 8 && b.n < 20 : b.n === 8));
  if (left.length !== 1) return false;
  const grp = g.players[g.turn]?.group;
  if (g.cfg.mode !== 'trick' && (!grp || remainingInGroup(g.balls, grp) > 0)) return false;
  const b = left[0];
  if (Math.hypot(b.vx, b.vy) < 6) return false;
  return p.pockets.some(([x, y]) => {
    const dx = x - b.x;
    const dy = y - b.y;
    const d = Math.hypot(dx, dy);
    return d < 26 && (dx * b.vx + dy * b.vy) / (d * Math.hypot(b.vx, b.vy)) > 0.8;
  });
}

interface PoolConfig {
  style: PoolStyle;
  mode: 'ai' | 'pvp' | 'trick';
  lvl: 1 | 2 | 3;
}

interface Props {
  lang: Lang;
  initialStyle?: PoolStyle;
  tricks?: boolean;
  onExit: () => void;
}

export const PoolGame: React.FC<Props> = ({ lang, initialStyle = 'cue', tricks = false, onExit }) => {
  const sl = lang === 'sl';
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PoolScene3D | null>(null);
  const powerTrackRef = useRef<HTMLDivElement>(null);

  const [cfg, setCfg] = useState<PoolConfig>(() => {
    const c = loadCfg<PoolConfig>('raka-pool-v3', { style: initialStyle, mode: 'ai', lvl: 1 });
    return { ...c, mode: tricks ? 'trick' : c.mode === 'pvp' ? 'pvp' : 'ai', style: initialStyle, lvl: (firstUnbeaten(RIVALS.pool) + 1) as 1 | 2 | 3 };
  });
  const [camMode, setCamMode] = useState<PoolCamMode>('salon');
  const [showSetup, setShowSetup] = useState(false);
  const [draft, setDraft] = useState(cfg);
  const [hint, hintDone] = useHint('pool');
  const [power, setPower] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [spin, setSpin] = useState<Spin>(NO_SPIN);
  const [spinHint, spinHintDone] = useHint('pool-spin');
  const [trick, setTrick] = useState(0);
  const [tries, setTries] = useState(1);
  const [grid, setGrid] = useState(false);
  const [solved, setSolved] = useState<{ stars: number; tries: number; reward: MatchReward } | null>(null);

  // HUD snapshot state synced cleanly on turns/pockets
  const [hud, setHud] = useState<{
    players: PoolPlayer[];
    turn: number;
    phase: 'aim' | 'roll' | 'done';
    ballInHand: boolean;
    remSolid: number;
    remStripe: number;
  }>({
    players: [
      { name: lang === 'sl' ? 'Ti' : 'You', ai: false, group: null },
      { name: 'AI', ai: true, group: null },
    ],
    turn: 0,
    phase: 'aim',
    ballInHand: false,
    remSolid: 7,
    remStripe: 7,
  });

  // High-frequency physics state in refs for smooth 60fps loop
  const gameRef = useRef<{
    cfg: PoolConfig;
    balls: PoolBall[];
    players: PoolPlayer[];
    turn: number;
    phase: 'aim' | 'roll' | 'done';
    aim: number;
    power: number;
    isBreak: boolean;
    ballInHand: boolean;
    shotInfo: ShotInfo | null;
    aiAnim: { from: number; to: number; pw: number; t0: number } | null;
    spin: Spin;
    run: number;
    trick: number;
    tries: number;
  }>({
    cfg: { style: initialStyle, mode: 'ai', lvl: 2 },
    balls: createRack(initialStyle),
    players: [
      { name: lang === 'sl' ? 'Ti' : 'You', ai: false, group: null },
      { name: 'AI', ai: true, group: null },
    ],
    turn: 0,
    phase: 'aim',
    aim: 0,
    power: 0,
    isBreak: true,
    ballInHand: false,
    shotInfo: null,
    aiAnim: null,
    spin: NO_SPIN,
    run: 0,
    trick: 0,
    tries: 1,
  });

  const bannerTimerRef = useRef<number>(0);
  const aiDelayRef = useRef<number>(0);
  const pullActiveRef = useRef(false);

  const flashMsg = useCallback((text: string) => {
    setBanner(text);
    clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 2400);
  }, []);

  const syncHud = useCallback(() => {
    const g = gameRef.current;
    setHud({
      players: g.players.map((p) => ({ ...p })),
      turn: g.turn,
      phase: g.phase,
      ballInHand: g.ballInHand,
      remSolid: remainingInGroup(g.balls, 'solid'),
      remStripe: remainingInGroup(g.balls, 'stripe'),
    });
  }, []);

  const syncScene = useCallback(() => {
    const g = gameRef.current;
    sceneRef.current?.syncState({
      balls: g.balls,
      aim: g.aim,
      power: g.power,
      phase: g.phase,
      ballInHand: g.ballInHand,
      activeGroup: g.players[g.turn]?.group ?? null,
      isAiTurn: !!g.players[g.turn]?.ai,
      spin: g.spin,
    });
  }, []);

  const putSpin = useCallback((v: Spin) => {
    gameRef.current.spin = v;
    setSpin(v);
  }, []);

  const fireShot = useCallback(
    (pw: number) => {
      const g = gameRef.current;
      if (g.phase !== 'aim') return;
      const params = getPoolParams(g.cfg.style);
      const cb = g.balls[0];
      strike(cb, g.aim, pw, g.spin, params);
      if (g.cfg.mode !== 'trick') putSpin(NO_SPIN);
      g.power = 0;
      setPower(0);
      g.shotInfo = { first: null, potted: [], power: pw };
      g.phase = 'roll';
      g.ballInHand = false;
      sceneRef.current?.triggerStrikeAnim();
      Snd.poolShot(pw, g.cfg.style === 'foot');
      buzz(8 + Math.round(pw * 22));
      syncHud();
      syncScene();
    },
    [putSpin, syncHud, syncScene]
  );

  const scheduleAi = useCallback(() => {
    clearTimeout(aiDelayRef.current);
    aiDelayRef.current = window.setTimeout(() => {
      const g = gameRef.current;
      if (g.phase !== 'aim' || !g.players[g.turn]?.ai) return;
      const params = getPoolParams(g.cfg.style);
      const cb = g.balls[0];

      if (g.ballInHand) {
        let bestPos: [number, number] = [cb.x, cb.y];
        let bs = -1e9;
        for (let k = 0; k < 55; k++) {
          const x = params.br + Math.random() * (TABLE_L - 2 * params.br);
          const y = params.br + Math.random() * (TABLE_W - 2 * params.br);
          if (g.balls.some((o) => !o.in && o.n !== 0 && Math.hypot(o.x - x, o.y - y) < params.br * 2.2)) continue;
          const s = findBestAiShot(g.balls, g.players[g.turn].group, params, x, y);
          if (s.score > bs) {
            bs = s.score;
            bestPos = [x, y];
          }
        }
        cb.x = bestPos[0];
        cb.y = bestPos[1];
      }

      const err = AI_ERR[g.cfg.lvl];
      const shot = planAiShot(g.balls, g.players, g.turn, g.isBreak, params, AI_DEPTH[g.cfg.lvl], err);
      const targetAngle = shot.angle + (Math.random() - 0.5) * 2 * err * (1 + Math.random());
      const targetPw = Math.max(0.18, Math.min(0.95, shot.pw * (1 + (Math.random() - 0.5) * 0.14 * (4 - g.cfg.lvl))));
      g.spin = shot.spin ?? NO_SPIN;
      g.aiAnim = { from: g.aim, to: targetAngle, pw: targetPw, t0: performance.now() };
    }, 520);
  }, []);

  const startNewGame = useCallback(
    (nextCfg: PoolConfig) => {
      if (nextCfg.mode === 'trick') {
        startTrickRef.current(nextTrick(), 1);
        return;
      }
      clearTimeout(aiDelayRef.current);
      const g = gameRef.current;
      g.cfg = nextCfg;
      g.balls = createRack(nextCfg.style);
      g.run = 0;
      putSpin(NO_SPIN);
      setSolved(null);
      setGrid(false);
      const rv = RIVALS.pool[nextCfg.lvl - 1];
      g.players =
        nextCfg.mode === 'ai'
          ? [
              { name: sl ? 'Ti' : 'You', ai: false, group: null },
              { name: rivalShort(rv, lang), ai: true, group: null },
            ]
          : [
              { name: sl ? 'Igralec 1' : 'Player 1', ai: false, group: null },
              { name: sl ? 'Igralec 2' : 'Player 2', ai: false, group: null },
            ];
      g.turn = 0;
      g.phase = 'aim';
      g.aim = 0;
      g.power = 0;
      g.isBreak = true;
      g.ballInHand = false;
      g.shotInfo = null;
      g.aiAnim = null;

      setCfg(nextCfg);
      setPower(0);
      setEnd(null);
      setShowSetup(false);
      sceneRef.current?.setStyle(nextCfg.style);
      syncHud();
      syncScene();
      Snd.warmChord();
      saveCfg('raka-pool-v3', nextCfg);
    },
    [lang, putSpin, sl, syncHud, syncScene]
  );

  /** Trik: postavi krogle. Pri novem poskusu ostaneta smer in rotacija, da igralec samo popravi. */
  const startTrick = useCallback(
    (i: number, tryNo: number) => {
      clearTimeout(aiDelayRef.current);
      const g = gameRef.current;
      const again = tryNo > 1 && g.trick === i;
      const next: PoolConfig = { ...g.cfg, mode: 'trick', style: 'cue' };
      g.cfg = next;
      g.balls = setupTrick(TRICKS[i]);
      g.players = [{ name: sl ? 'Ti' : 'You', ai: false, group: null }];
      g.turn = 0;
      g.phase = 'aim';
      g.power = 0;
      g.isBreak = false;
      g.ballInHand = false;
      g.shotInfo = null;
      g.aiAnim = null;
      g.trick = i;
      g.tries = tryNo;
      if (!again) {
        g.aim = aimAtNearestTarget(g.balls, null) + (i % 2 ? 0.24 : -0.24); // nameriti mora igralec
        putSpin(NO_SPIN);
      }
      setCfg(next);
      setTrick(i);
      setTries(tryNo);
      setSolved(null);
      setGrid(false);
      setEnd(null);
      setPower(0);
      setShowSetup(false);
      sceneRef.current?.setStyle('cue');
      syncHud();
      syncScene();
    },
    [putSpin, sl, syncHud, syncScene]
  );
  const startTrickRef = useRef(startTrick);
  startTrickRef.current = startTrick;

  // Mount Three.js Scene
  useEffect(() => {
    if (!mountRef.current) return;
    const sc = new PoolScene3D(mountRef.current, initialStyle, {
      onAimChange: (angle) => {
        gameRef.current.aim = angle;
        syncScene();
      },
      onAimEnd: () => {
        const g = gameRef.current;
        if (g.phase !== 'aim' || g.cfg.mode === 'trick' || g.isBreak) return;
        const a = snapAim(g.balls, g.players[g.turn].group, getPoolParams(g.cfg.style), g.aim);
        if (a !== g.aim) {
          g.aim = a;
          buzz(6);
          syncScene();
        }
      },
      onCueBallMoved: (x, y) => {
        gameRef.current.balls[0].x = x;
        gameRef.current.balls[0].y = y;
        syncScene();
      },
    });
    sceneRef.current = sc;
    startNewGame(cfg);

    return () => {
      clearTimeout(aiDelayRef.current);
      clearTimeout(bannerTimerRef.current);
      sc.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main Physics + AI animation loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let pace = 1;

    const loop = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const g = gameRef.current;
      const foot = g.cfg.style === 'foot';

      if (g.aiAnim && g.phase === 'aim') {
        const u = (now - g.aiAnim.t0) / 1050;
        let diff = g.aiAnim.to - g.aiAnim.from;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        if (u < 0.6) {
          g.aim = g.aiAnim.from + diff * (1 - Math.pow(1 - u / 0.6, 3));
        } else {
          g.aim = g.aiAnim.from + diff;
          g.power = Math.min(g.aiAnim.pw, ((u - 0.6) / 0.4) * g.aiAnim.pw);
          setPower(g.power);
        }
        syncScene();
        if (u >= 1) {
          const pw = g.aiAnim.pw;
          g.aiAnim = null;
          fireShot(pw);
        }
      } else if (g.phase === 'roll') {
        const params = getPoolParams(g.cfg.style);
        pace += ((nearFinish(g, params) ? 0.28 : 1) - pace) * Math.min(1, dt * 9);
        acc = Math.min(acc + dt * pace, 0.05);
        while (acc >= POOL_STEP) {
          acc -= POOL_STEP;
          const ev = stepPoolPhysics(g.balls, params, POOL_STEP, g.shotInfo);
          for (const rv of ev.clacks) Snd.poolClack(rv, foot);
          for (const cs of ev.cushions) Snd.poolCushion(cs, foot);
          for (let i = 0; i < ev.potted.length; i++) {
            Snd.poolPocket(foot);
            buzz(24);
          }
          if (!isAnyMoving(g.balls)) {
            acc = 0;
            break;
          }
        }
        syncScene();

        if (!isAnyMoving(g.balls)) {
          const sInfo = g.shotInfo || { first: null, potted: [], power: 0 };
          g.shotInfo = null;
          if (g.cfg.mode === 'trick') {
            const r = trickResult(g.balls, sInfo);
            const i = g.trick;
            const n = g.tries;
            g.phase = 'done';
            if (r === 'ok') {
              const stars = n === 1 ? 3 : n <= 3 ? 2 : 1;
              Snd.fanfare();
              buzz([20, 40, 60]);
              setSolved({ stars, tries: n, reward: Progress.recordTrick(trickId(i), stars) });
            } else {
              Snd.foul();
              flashMsg(r === 'white' ? (sl ? 'Bela je padla' : 'The cue ball dropped') : r === 'black' ? (sl ? 'Črna mora ostati' : 'The black must stay') : sl ? 'Še malo!' : 'So close!');
              aiDelayRef.current = window.setTimeout(() => startTrickRef.current(i, n + 1), 1000);
            }
            syncHud();
            syncScene();
            raf = requestAnimationFrame(loop);
            return;
          }
          const mine = g.players[g.turn];
          const res = settlePoolShot(g.balls, g.players, g.turn, g.isBreak, sInfo, params.br);
          g.isBreak = false;

          if (res.winner !== undefined) {
            g.phase = 'done';
            const winPlayer = g.players[res.winner];
            const vsAi = g.cfg.mode === 'ai';
            const won = !winPlayer.ai;
            if (won) Snd.fanfare();
            else Snd.bust();
            buzz(won ? [30, 50, 30, 50, 90] : 60);
            const rv = RIVALS.pool[g.cfg.lvl - 1];
            const reward = vsAi ? Progress.recordResult('pool', won ? 'win' : 'loss', { rival: rv.id }) : Progress.recordLocal();
            const clean = res.winner === g.turn;
            setEnd({
              outcome: vsAi ? (won ? 'win' : 'loss') : 'local',
              title: vsAi ? (won ? (sl ? 'Zmaga!' : 'You win!') : sl ? `${rivalShort(rv, 'sl')} zmaga` : `${rivalShort(rv, 'en')} wins`) : sl ? `Zmaga: ${winPlayer.name}` : `${winPlayer.name} wins`,
              text: clean
                ? sl ? 'Osmica je padla ob pravem času.' : 'The 8 dropped right on time.'
                : sl ? 'Osmica je padla prezgodaj ali s prekrškom.' : 'The 8 dropped too early or on a foul.',
              reward,
            });
          } else {
            if (res.foul) Snd.foul();
            // pohvala za več krogel naenkrat ali zapored
            const good = res.foul ? 0 : sInfo.potted.filter((n) => n !== 0 && (!mine.group || typeOfBall(n) === mine.group)).length;
            g.run = res.nextTurn === g.turn ? g.run + good : 0;
            if (good >= 2) flashMsg(sl ? (good === 2 ? 'Dve naenkrat!' : 'Tri naenkrat!') : good === 2 ? 'Two at once!' : 'Three at once!');
            else if (g.run >= 3 && good) flashMsg(sl ? `${g.run} zapored!` : `${g.run} in a row!`);
            else if (res.messageSl || res.messageEn) {
              flashMsg((lang === 'sl' ? res.messageSl : res.messageEn) || '');
            }
            g.turn = res.nextTurn;
            g.ballInHand = res.ballInHand;
            g.phase = 'aim';
            if (!res.foul) {
              g.aim = aimAtNearestTarget(g.balls, g.players[g.turn].group);
            }
            if (g.players[g.turn].ai) {
              scheduleAi();
            }
          }
          syncHud();
          syncScene();
        }
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fireShot, flashMsg, lang, scheduleAi, sl, syncHud, syncScene]);

  // Keyboard fine aim & space shot
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const g = gameRef.current;
      if (showSetup || (e.target as HTMLElement)?.tagName === 'BUTTON' || g.phase !== 'aim' || g.players[g.turn]?.ai) return;
      if (e.code === 'ArrowLeft') {
        g.aim -= 0.025;
        syncScene();
      } else if (e.code === 'ArrowRight') {
        g.aim += 0.025;
        syncScene();
      } else if (e.code === 'Space') {
        e.preventDefault();
        Snd.init();
        fireShot(0.68);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fireShot, showSetup, syncScene]);

  const spinRef = useRef<HTMLDivElement>(null);
  const onSpin = (e: React.PointerEvent) => {
    const r = spinRef.current?.getBoundingClientRect();
    if (!r || (e.type === 'pointermove' && !e.buttons)) return;
    if (e.type === 'pointerdown') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    let x = (e.clientX - r.left - r.width / 2) / (r.width * 0.35);
    let y = -(e.clientY - r.top - r.height / 2) / (r.height * 0.35);
    const d = Math.hypot(x, y);
    if (d > 1) {
      x /= d;
      y /= d;
    }
    // sredina prime, da je navaden udarec vedno lahek
    putSpin(d < 0.16 ? NO_SPIN : { x, y });
    spinHintDone();
    syncScene();
  };

  // Vertical Power Pull handlers
  const updatePowerFromClientY = (clientY: number) => {
    const el = powerTrackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (clientY - r.top) / r.height));
    gameRef.current.power = p;
    setPower(p);
    syncScene();
  };

  const onPowerDown = (e: React.PointerEvent) => {
    const g = gameRef.current;
    if (g.phase !== 'aim' || g.players[g.turn]?.ai) return;
    Snd.init();
    pullActiveRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updatePowerFromClientY(e.clientY);
  };

  const onPowerMove = (e: React.PointerEvent) => {
    if (!pullActiveRef.current) return;
    updatePowerFromClientY(e.clientY);
  };

  const onPowerUp = () => {
    if (!pullActiveRef.current) return;
    pullActiveRef.current = false;
    const p = gameRef.current.power;
    if (p > 0.06) {
      hintDone();
      fireShot(p);
    } else {
      gameRef.current.power = 0;
      setPower(0);
      syncScene();
    }
  };

  const toggleCam = () => {
    Snd.init();
    Snd.click();
    const next: PoolCamMode = camMode === 'salon' ? 'overhead' : 'salon';
    setCamMode(next);
    sceneRef.current?.setCameraMode(next);
  };

  const rival = RIVALS.pool[cfg.lvl - 1];
  const vsAi = cfg.mode === 'ai';
  const myTurn = hud.phase === 'aim' && !hud.players[hud.turn]?.ai;

  return (
    <div className="stage side-ui" style={{ background: cfg.style === 'foot' ? '#23452b' : '#43261c' }}>
      <div ref={mountRef} className="gl" />

      <TopBar
        lang={lang}
        onMenu={() => {
          setDraft(cfg);
          setShowSetup(true);
        }}
        right={
          <Round label={sl ? 'Zamenjaj pogled' : 'Change view'} onClick={toggleCam}>
            <Video size={21} />
          </Round>
        }
      >
        {cfg.mode === 'trick' && (
          <button className="pill" style={{ minHeight: 46 }} onClick={() => { tap(); setGrid(true); }}>
            {sl ? 'Trik' : 'Trick'} {trick + 1}/{TRICKS.length}{tries > 1 ? (sl ? `, ${tries}. poskus` : `, try ${tries}`) : ''}
          </button>
        )}
        {cfg.mode !== 'trick' && hud.players.map((pl, i) => {
          const left = pl.group === 'solid' ? hud.remSolid : pl.group === 'stripe' ? hud.remStripe : 7;
          return (
            <Side key={i} name={pl.name} face={i === 1 && vsAi ? rival.face : undefined} on={i === hud.turn}>
              <span className="dots" role="img" aria-label={sl ? `Še ${left} krogel` : `${left} balls left`}>
                {Array.from({ length: 7 }, (_, k) => (
                  <i key={k} className={pl.group && k < left ? (pl.group === 'solid' ? 'f' : 's') : ''} />
                ))}
              </span>
            </Side>
          );
        })}
      </TopBar>

      {!end && myTurn && (
        <div
          ref={powerTrackRef}
          className="power"
          role="slider"
          aria-label={sl ? 'Moč udarca' : 'Shot power'}
          aria-valuenow={Math.round(power * 100)}
          onPointerDown={onPowerDown}
          onPointerMove={onPowerMove}
          onPointerUp={onPowerUp}
          onPointerCancel={onPowerUp}
        >
          <i style={{ height: `${power * 100}%` }} />
          <b style={{ top: `calc(5px + (100% - 50px) * ${power})` }}>{power > 0 ? Math.round(power * 100) : '↓'}</b>
        </div>
      )}

      {!end && !solved && myTurn && (
        <div
          ref={spinRef}
          className="spin"
          role="img"
          aria-label={sl ? 'Kje palica zadene belo' : 'Where the cue hits the ball'}
          onPointerDown={onSpin}
          onPointerMove={onSpin}
          onDoubleClick={() => { putSpin(NO_SPIN); syncScene(); }}
        >
          <i style={{ transform: `translate(${spin.x * 28}px, ${-spin.y * 28}px)` }} />
        </div>
      )}

      <div className="foot by-spin" style={{ pointerEvents: 'none' }}>
        {cfg.mode === 'trick' && !solved && myTurn && tries >= 5 && (
          <button
            className="pill"
            style={{ minHeight: 46, pointerEvents: 'auto' }}
            onClick={() => {
              tap();
              const [deg, pw, y] = TRICKS[trick].sol;
              gameRef.current.aim = (deg * Math.PI) / 180;
              putSpin(y ? { x: 0, y } : NO_SPIN);
              syncScene();
              flashMsg(sl ? `Moč ${Math.round(pw * 100)}` : `Power ${Math.round(pw * 100)}`);
            }}
          >
            <Lightbulb size={18} /> {sl ? 'Namig' : 'Hint'}
          </button>
        )}
        {!end && myTurn && !hud.ballInHand && !hint && spinHint && (
          <p className="hint">{sl ? 'Premakni piko: spodaj se bela vrne, zgoraj sledi.' : 'Move the dot: low brings the cue ball back, high makes it follow.'}</p>
        )}
        {!end && myTurn && (hud.ballInHand || hint) && (
          <p className="hint">
            {hud.ballInHand
              ? sl ? 'Belo kroglo povleci, kamor želiš.' : 'Drag the cue ball anywhere you like.'
              : sl ? 'Povleci po mizi in nameri. Nato potegni drsnik na desni in spusti.' : 'Drag on the table to aim. Then pull the slider on the right and let go.'}
          </p>
        )}
      </div>

      {banner && <div className="shout small" key={banner}>{banner}</div>}

      {showSetup && (
        <MatchSheet
          lang={lang}
          title={draft.style === 'foot' ? (sl ? 'Nožni biljard' : 'Foot pool') : sl ? 'Biljard' : 'Pool'}
          changed={JSON.stringify(draft) !== JSON.stringify(cfg)}
          onClose={() => setShowSetup(false)}
          onStart={() => (draft.mode === 'trick' && cfg.mode === 'trick' ? startTrick(trick, tries + 1) : startNewGame(draft))}
          onHome={onExit}
        >
          <Seg
            label={sl ? 'Nasprotnik' : 'Opponent'}
            value={draft.mode}
            options={[['ai', sl ? 'Rival' : 'Rival'], ['pvp', sl ? 'V dvoje' : 'Two players'], ['trick', sl ? 'Triki' : 'Tricks']]}
            onChange={(mode) => setDraft({ ...draft, mode })}
          />
          {draft.mode === 'ai' && (
            <RivalPick lang={lang} list={RIVALS.pool} value={draft.lvl - 1} onChange={(i) => setDraft({ ...draft, lvl: (i + 1) as 1 | 2 | 3 })} />
          )}
          {draft.mode !== 'trick' && <Field label={sl ? 'Miza' : 'Table'}>
            <Seg label={sl ? 'Miza' : 'Table'} value={draft.style} options={[['cue', sl ? 'S palico' : 'With a cue'], ['foot', sl ? 'Z nogo' : 'With your foot']]} onChange={(style) => setDraft({ ...draft, style })} />
          </Field>}
        </MatchSheet>
      )}

      {grid && <TrickGrid lang={lang} current={trick} onPick={(i) => startTrick(i, 1)} onClose={() => (setGrid(false), solved && startTrick(trick, 1))} />}
      {solved && !grid && (
        <TrickDone
          lang={lang}
          i={trick}
          trick={TRICKS[trick]}
          stars={solved.stars}
          tries={solved.tries}
          reward={solved.reward}
          onNext={() => startTrick(trick + 1, 1)}
          onAgain={() => startTrick(trick, 1)}
          onAll={() => setGrid(true)}
        />
      )}

      {end && (
        <EndSheet
          lang={lang}
          game="pool"
          info={end}
          rival={vsAi ? rival : undefined}
          next={vsAi ? RIVALS.pool[cfg.lvl] : undefined}
          onAgain={() => startNewGame(cfg)}
          onNext={() => startNewGame({ ...cfg, lvl: (cfg.lvl + 1) as 2 | 3 })}
          onHome={onExit}
        />
      )}
    </div>
  );
};
