import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, Wind } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { Progress } from '../../engine/progression';
import { RIVALS, rivalShort } from '../../engine/rivals';
import { Snd } from '../../engine/sound';
import { Big, buzz, EndInfo, EndSheet, Field, firstUnbeaten, loadCfg, MatchSheet, RivalPick, saveCfg, Seg, Side, TopBar, useHint } from '../../ui/ui';
import {
  AI_LEVELS,
  AiLevelId,
  aiSigma,
  DartHit,
  evalLocal3D,
  findCheckout,
  InOutMode,
  inOK,
  outOK,
  pickAiTarget3D,
  ThrowStyle,
  VenueId,
  VENUES,
  WheelId,
  WHEELS,
} from './dartsLogic';
import { DartsScene3D } from './DartsScene3D';

const LEVELS: AiLevelId[] = ['rookie', 'club', 'pro', 'champion'];

interface DartsPlayer {
  id: number;
  name: string;
  isAi: boolean;
  score: number;
  turnStart: number;
  opened: boolean;
  turnStartOpened: boolean;
  totalDarts: number;
  highest: number;
  turns: number[];
}

interface DartsConfig {
  venue: VenueId;
  wheel: WheelId;
  start: 301 | 501 | 901;
  inMode: InOutMode;
  outMode: InOutMode;
  throwStyle: ThrowStyle;
  mode: 'local' | 'ai';
  playerCount: number;
  aiLevel: AiLevelId;
  spin: boolean;
  speed: number;
  zeroBonus: boolean;
}

interface Props {
  lang: Lang;
  onExit: () => void;
}

const DEFAULT_CFG: DartsConfig = {
  venue: 'lounge',
  wheel: 'roulette',
  start: 301,
  inMode: 'straight',
  outMode: 'straight',
  throwStyle: 'sling',
  mode: 'ai',
  playerCount: 2,
  aiLevel: 'rookie',
  spin: true,
  speed: 3,
  zeroBonus: false,
};

function makePlayers(cfg: DartsConfig, lang: Lang): DartsPlayer[] {
  const opened = cfg.inMode === 'straight';
  if (cfg.mode === 'ai') {
    const aiLabel = rivalShort(RIVALS.darts[LEVELS.indexOf(cfg.aiLevel)], lang);
    return [
      {
        id: 0,
        name: lang === 'sl' ? 'Ti' : 'You',
        isAi: false,
        score: cfg.start,
        turnStart: cfg.start,
        opened,
        turnStartOpened: opened,
        totalDarts: 0,
        highest: 0,
        turns: [],
      },
      {
        id: 1,
        name: aiLabel,
        isAi: true,
        score: cfg.start,
        turnStart: cfg.start,
        opened,
        turnStartOpened: opened,
        totalDarts: 0,
        highest: 0,
        turns: [],
      },
    ];
  }
  return Array.from({ length: cfg.playerCount }, (_, i) => ({
    id: i,
    name: lang === 'sl' ? `Igralec ${i + 1}` : `Player ${i + 1}`,
    isAi: false,
    score: cfg.start,
    turnStart: cfg.start,
    opened,
    turnStartOpened: opened,
    totalDarts: 0,
    highest: 0,
    turns: [],
  }));
}

export const DartsGame: React.FC<Props> = ({ lang, onExit }) => {
  const sl = lang === 'sl';
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<DartsScene3D | null>(null);

  const [cfg, setCfg] = useState<DartsConfig>(() => ({ ...loadCfg('raka-darts-v3', DEFAULT_CFG), aiLevel: LEVELS[firstUnbeaten(RIVALS.darts)] }));
  const [players, setPlayers] = useState<DartsPlayer[]>(() => makePlayers(cfg, lang));
  const [cur, setCur] = useState(0);
  const [dartsLeft, setDartsLeft] = useState(3);
  const [turnThrows, setTurnThrows] = useState<{ label: string; pts: number; kind: string }[]>([]);
  const [wind, setWind] = useState(0);
  const [banner, setBanner] = useState<{ title: string; sub?: string; tone?: 'gold' | 'green' | 'red' } | null>(null);
  const [winner, setWinner] = useState<DartsPlayer | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [draft, setDraft] = useState(cfg);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [hint, hintDone] = useHint('darts');
  const [focusCooling, setFocusCooling] = useState(false);

  const stateRef = useRef({ cfg, players, cur, dartsLeft, turnThrows, wind, winner, showSetup });
  stateRef.current = { cfg, players, cur, dartsLeft, turnThrows, wind, winner, showSetup };

  const hintRef = useRef(hintDone);
  hintRef.current = hintDone;
  const aiTimerRef = useRef<number>(0);
  const turnTimerRef = useRef<number>(0);
  const bannerTimerRef = useRef<number>(0);

  const flashBanner = useCallback((title: string, sub?: string, tone: 'gold' | 'green' | 'red' = 'gold') => {
    setBanner({ title, sub, tone });
    clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1500);
  }, []);

  const rollWind = useCallback((venue: VenueId) => {
    if (!VENUES[venue].hasWind) return 0;
    return (Math.random() - 0.5) * 1.8;
  }, []);

  const scheduleAiIfNeeded = useCallback(
    (nextPlayers: DartsPlayer[], nextCur: number, nextDartsLeft: number, nextCfg: DartsConfig, nextWind: number) => {
      clearTimeout(aiTimerRef.current);
      const p = nextPlayers[nextCur];
      if (!p || !p.isAi) return;
      aiTimerRef.current = window.setTimeout(() => {
        const st = stateRef.current;
        if (st.winner || st.showSetup) return;
        const lvl = AI_LEVELS[nextCfg.aiLevel];
        const target = pickAiTarget3D(
          nextCfg.wheel,
          p.score,
          nextDartsLeft,
          p.opened,
          nextCfg.inMode,
          nextCfg.outMode,
          nextCfg.zeroBonus,
          nextCfg.aiLevel
        );
        Snd.whoosh();
        sceneRef.current?.throwAiDart(target.nx, target.ny, aiSigma(nextCfg.wheel, nextCfg.aiLevel), lvl.timing, lvl.windComp);
      }, 680);
    },
    []
  );

  const startNewMatch = useCallback(
    (nextCfg: DartsConfig) => {
      clearTimeout(aiTimerRef.current);
      clearTimeout(turnTimerRef.current);
      const fresh = makePlayers(nextCfg, lang);
      const w = rollWind(nextCfg.venue);
      setCfg(nextCfg);
      setPlayers(fresh);
      setCur(0);
      setDartsLeft(3);
      setTurnThrows([]);
      setWind(w);
      setWinner(null);
      setEnd(null);
      setShowSetup(false);
      stateRef.current = { cfg: nextCfg, players: fresh, cur: 0, dartsLeft: 3, turnThrows: [], wind: w, winner: null, showSetup: false };
      saveCfg('raka-darts-v3', nextCfg);
      sceneRef.current?.clearDarts();
      sceneRef.current?.setWheel(nextCfg.wheel);
      sceneRef.current?.setVenue(nextCfg.venue);
      sceneRef.current?.setConfig({
        spinning: nextCfg.spin,
        spinSpeed: nextCfg.speed,
        wind: w,
        throwStyle: nextCfg.throwStyle,
        activePlayerIdx: 0,
        locked: false,
      });
      Snd.warmChord();
    },
    [lang, rollWind]
  );

  const handleDartImpact = useCallback(
    (nx: number, ny: number) => {
      const st = stateRef.current;
      if (st.winner || st.showSetup) return;

      const hit: DartHit = evalLocal3D(st.cfg.wheel, nx, ny, st.cfg.zeroBonus);
      Snd.dartThud(!!hit.miss);
      buzz(hit.miss ? 8 : hit.mult > 1 ? [14, 40, 26] : 14);
      if (!st.players[st.cur].isAi) hintRef.current();
      if (hit.kind === 'triple' || hit.kind === 'double' || hit.kind === 'zero' || hit.kind === 'x5' || hit.kind === 'bull') {
        Snd.dartChime(hit.kind);
      }

      const nextPlayers = st.players.map((p) => ({ ...p, turns: [...p.turns] }));
      const p = nextPlayers[st.cur];
      p.totalDarts++;

      let scoredPts = 0;
      let busted = false;
      let won = false;
      let label = hit.label;

      if (!hit.miss) {
        if (!p.opened) {
          if (inOK(hit.mult, st.cfg.inMode)) {
            p.opened = true;
            scoredPts = hit.pts;
          } else {
            label = `${hit.label} (LOCK)`;
          }
        } else {
          scoredPts = hit.pts;
        }
      }

      const after = p.score - scoredPts;
      const strictOut = st.cfg.outMode !== 'straight';

      if (after === 0) {
        if (outOK(hit.mult, st.cfg.outMode)) {
          p.score = 0;
          won = true;
        } else {
          busted = true;
        }
      } else if (after < 0 || (strictOut && after === 1)) {
        busted = true;
      } else {
        p.score = after;
      }

      const nextThrows = [...st.turnThrows, { label, pts: busted ? 0 : scoredPts, kind: hit.kind }];
      const nextDartsLeft = st.dartsLeft - 1;

      if (busted) {
        p.score = p.turnStart;
        p.opened = p.turnStartOpened;
        Snd.bust();
        flashBanner(lang === 'sl' ? 'Preveč!' : 'Bust!', lang === 'sl' ? 'Točke ostanejo kot prej' : 'Your score stays as it was', 'red');
      } else if (won) {
        const turnTotal = p.turnStart;
        p.turns.push(turnTotal);
        if (turnTotal > p.highest) p.highest = turnTotal;
        if (!p.isAi) Snd.fanfare();
        setPlayers(nextPlayers);
        setTurnThrows(nextThrows);
        setDartsLeft(0);
        setWinner(p);
        sceneRef.current?.setConfig({ locked: true });

        const avg = p.totalDarts > 0 ? ((st.cfg.start - p.score) / p.totalDarts) * 3 : 0;
        const humanWon = !p.isAi;
        const vsAi = st.cfg.mode === 'ai';
        const rv = RIVALS.darts[LEVELS.indexOf(st.cfg.aiLevel)];
        if (!humanWon) Snd.bust();
        buzz(humanWon ? [30, 50, 30, 50, 90] : 60);
        const reward = vsAi
          ? Progress.recordResult('darts', humanWon ? 'win' : 'loss', { dartsAvg: humanWon ? avg : undefined, rival: rv.id })
          : Progress.recordLocal();
        setEnd({
          outcome: vsAi ? (humanWon ? 'win' : 'loss') : 'local',
          title: vsAi ? (humanWon ? (sl ? 'Zmaga!' : 'You win!') : sl ? `${rv.slS} zmaga` : `${rv.enS} wins`) : sl ? `Zmaga: ${p.name}` : `${p.name} wins`,
          text: humanWon ? (sl ? `Od ${st.cfg.start} do nič.` : `From ${st.cfg.start} down to zero.`) : sl ? `Tebi je ostalo še ${nextPlayers[0].score}.` : `You had ${nextPlayers[0].score} left.`,
          reward,
          stats: [
            [sl ? 'puščic' : 'darts', p.totalDarts],
            [sl ? 'povprečje' : 'average', avg.toFixed(0)],
            [sl ? 'najboljši krog' : 'best turn', p.highest],
          ],
        });
        return;
      } else if (scoredPts >= 45 || hit.kind === 'bull' || hit.kind === 'x5') {
        flashBanner(hit.label, `−${scoredPts}`, hit.kind === 'bull' || hit.kind === 'x5' ? 'green' : 'gold');
      }

      setPlayers(nextPlayers);
      setTurnThrows(nextThrows);
      setDartsLeft(busted ? 0 : nextDartsLeft);

      if (busted || nextDartsLeft <= 0) {
        // End of turn
        const turnSum = busted ? 0 : p.turnStart - p.score;
        p.turns.push(turnSum);
        if (turnSum > p.highest) p.highest = turnSum;
        sceneRef.current?.setConfig({ locked: true });

        turnTimerRef.current = window.setTimeout(() => {
          const nextCur = (st.cur + 1) % nextPlayers.length;
          const updated = nextPlayers.map((pl, idx) =>
            idx === nextCur ? { ...pl, turnStart: pl.score, turnStartOpened: pl.opened } : pl
          );
          const nextWind = rollWind(st.cfg.venue);
          setPlayers(updated);
          setCur(nextCur);
          setDartsLeft(3);
          setTurnThrows([]);
          setWind(nextWind);
          sceneRef.current?.clearDarts();
          sceneRef.current?.setConfig({
            activePlayerIdx: nextCur,
            wind: nextWind,
            locked: updated[nextCur].isAi,
          });
          if (updated[nextCur].isAi) {
            scheduleAiIfNeeded(updated, nextCur, 3, st.cfg, nextWind);
          }
        }, 1150);
      } else if (p.isAi) {
        scheduleAiIfNeeded(nextPlayers, st.cur, nextDartsLeft, st.cfg, st.wind);
      }
    },
    [flashBanner, lang, rollWind, scheduleAiIfNeeded, sl]
  );

  const impactRef = useRef(handleDartImpact);
  impactRef.current = handleDartImpact;

  // Mount Three.js Scene once
  useEffect(() => {
    if (!mountRef.current) return;
    const sc = new DartsScene3D(mountRef.current, {
      onDartImpact: (nx, ny) => impactRef.current(nx, ny),
    });
    sceneRef.current = sc;
    sc.setWheel(cfg.wheel);
    sc.setVenue(cfg.venue);
    sc.setConfig({
      spinning: cfg.spin,
      spinSpeed: cfg.speed,
      wind,
      throwStyle: cfg.throwStyle,
      activePlayerIdx: 0,
      locked: true,
    });
    startNewMatch(cfg);

    return () => {
      clearTimeout(aiTimerRef.current);
      clearTimeout(turnTimerRef.current);
      clearTimeout(bannerTimerRef.current);
      sc.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync live config changes (spin, wheel, throwStyle) to 3D scene
  useEffect(() => {
    if (!sceneRef.current) return;
    sceneRef.current.setWheel(cfg.wheel);
    sceneRef.current.setVenue(cfg.venue);
    sceneRef.current.setConfig({
      spinning: cfg.spin,
      spinSpeed: cfg.speed,
      throwStyle: cfg.throwStyle,
      locked: showSetup || !!winner || players[cur]?.isAi,
    });
  }, [cfg.wheel, cfg.venue, cfg.spin, cfg.speed, cfg.throwStyle, showSetup, winner, players, cur]);

  const handleFocus = useCallback(() => {
    if (focusCooling || showSetup || winner || players[cur]?.isAi) return;
    Snd.init();
    if (sceneRef.current?.triggerFocus()) {
      Snd.focusIn();
      setFocusCooling(true);
      window.setTimeout(() => {
        Snd.focusOut();
        setFocusCooling(false);
      }, 2600);
    }
  }, [focusCooling, showSetup, winner, players, cur]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyF' || e.code === 'Space') {
        if (!showSetup && !winner) {
          e.preventDefault();
          handleFocus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleFocus, showSetup, winner]);

  const activePlayer = players[cur] || players[0];
  const route =
    !activePlayer.isAi && activePlayer.opened && activePlayer.score <= WHEELS[cfg.wheel].coMax
      ? findCheckout(cfg.wheel, activePlayer.score, Math.max(1, dartsLeft), cfg.outMode, cfg.zeroBonus)
      : null;
  const vsAi = cfg.mode === 'ai';
  const lvl = LEVELS.indexOf(cfg.aiLevel);
  const rival = RIVALS.darts[lvl];
  const mine = !end && !activePlayer.isAi && dartsLeft > 0;
  // pri treh ali štirih igralcih pokažemo tistega na potezi in naslednjega
  const shown = players.length <= 2 ? players : [players[cur], players[(cur + 1) % players.length]];

  return (
    <div className="stage side-ui" style={{ background: '#4a1c22' }}>
      <div ref={mountRef} className="gl" />

      <TopBar
        lang={lang}
        onMenu={() => {
          setDraft(cfg);
          setShowSetup(true);
        }}
      >
        {shown.map((p) => (
          <Side key={p.id} name={p.name} face={p.isAi ? rival.face : undefined} on={p.id === activePlayer.id}>
            <strong>{p.score}</strong>
          </Side>
        ))}
      </TopBar>

      <div className="under">
        {[0, 1, 2].map((i) => (
          <span key={i} className="throws">
            <i className={turnThrows[i] ? '' : 'n'}>{turnThrows[i]?.label ?? '–'}</i>
          </span>
        ))}
        {route && mine && (
          <span className="pill lit">
            {sl ? 'Za konec' : 'To finish'} {route.map((x) => x.l).join(', ')}
          </span>
        )}
        {VENUES[cfg.venue].hasWind && (
          <span className="pill">
            <Wind size={17} /> {wind >= 0 ? '→' : '←'} {Math.abs(wind * 3.5).toFixed(1)} m/s
          </span>
        )}
      </div>

      {banner && (
        <div className={`shout ${banner.tone || 'gold'}`} key={banner.title}>
          {banner.title}
          {banner.sub && <small>{banner.sub}</small>}
        </div>
      )}

      <div className="foot" style={{ pointerEvents: 'none' }}>
        {mine && hint && (
          <p className="hint">
            {cfg.throwStyle === 'sling'
              ? sl ? 'Pritisni na polje, povleci prst nazaj, da obroč postane zelen, in spusti.' : 'Press a field, pull back until the ring turns green, then let go.'
              : sl ? 'Podrsaj navzgor proti polju.' : 'Swipe up towards a field.'}
          </p>
        )}
        {mine && (
          <div className="focus">
            <Big kind="soft" style={{ pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }} onClick={handleFocus} disabled={focusCooling}>
              <Hand size={19} /> {focusCooling ? (sl ? 'Roka je mirna' : 'Hand is steady') : sl ? 'Umiri roko' : 'Steady hand'}
            </Big>
          </div>
        )}
      </div>

      {showSetup && (
        <MatchSheet
          lang={lang}
          title={sl ? 'Pikado' : 'Darts'}
          changed={JSON.stringify(draft) !== JSON.stringify(cfg)}
          onClose={() => setShowSetup(false)}
          onStart={() => startNewMatch(draft)}
          onHome={onExit}
        >
          <Seg
            label={sl ? 'Nasprotnik' : 'Opponent'}
            value={draft.mode}
            options={[['ai', sl ? 'Proti rivalu' : 'Versus rival'], ['local', sl ? 'Družba' : 'Friends']]}
            onChange={(mode) => setDraft({ ...draft, mode })}
          />
          {draft.mode === 'ai' ? (
            <RivalPick lang={lang} list={RIVALS.darts} value={LEVELS.indexOf(draft.aiLevel)} onChange={(i) => setDraft({ ...draft, aiLevel: LEVELS[i] })} />
          ) : (
            <Field label={sl ? 'Koliko vas igra' : 'How many players'}>
              <Seg label={sl ? 'Igralci' : 'Players'} value={draft.playerCount} options={[[1, '1'], [2, '2'], [3, '3'], [4, '4']]} onChange={(playerCount) => setDraft({ ...draft, playerCount })} />
            </Field>
          )}
          <Field label={sl ? 'Tarča' : 'Board'}>
            <Seg<WheelId> label={sl ? 'Tarča' : 'Board'} value={draft.wheel} options={[['roulette', sl ? 'Ruleta' : 'Roulette'], ['dart', sl ? 'Klasična' : 'Classic'], ['mini', '1–11']]} onChange={(wheel) => setDraft({ ...draft, wheel })} />
          </Field>
          <details className="more">
            <summary>{sl ? 'Več nastavitev' : 'More settings'}</summary>
            <div>
              <Field label={sl ? 'Začetne točke' : 'Start from'}>
                <Seg label={sl ? 'Točke' : 'Points'} value={draft.start} options={[[301, '301'], [501, '501'], [901, '901']]} onChange={(start) => setDraft({ ...draft, start })} />
              </Field>
              <Field label={sl ? 'Zaključek' : 'Finish on'}>
                <Seg<InOutMode> label={sl ? 'Zaključek' : 'Finish'} value={draft.outMode} options={[['straight', sl ? 'Katerokoli' : 'Any'], ['double', sl ? 'Dvojno' : 'Double'], ['master', sl ? 'Dvojno ali trojno' : 'Double or treble']]} onChange={(outMode) => setDraft({ ...draft, outMode })} />
              </Field>
              <Field label={sl ? 'Kolo' : 'Wheel'}>
                <Seg label={sl ? 'Vrtenje' : 'Spin'} value={draft.spin ? 1 : 0} options={[[1, sl ? 'Se vrti' : 'Spins'], [0, sl ? 'Miruje' : 'Still']]} onChange={(v) => setDraft({ ...draft, spin: !!v })} />
              </Field>
              <Field label={sl ? 'Met' : 'Throw'}>
                <Seg<ThrowStyle> label={sl ? 'Met' : 'Throw'} value={draft.throwStyle} options={[['sling', sl ? 'Povleci nazaj' : 'Pull back'], ['flick', sl ? 'Podrsaj gor' : 'Swipe up']]} onChange={(throwStyle) => setDraft({ ...draft, throwStyle })} />
              </Field>
              <Field label={sl ? 'Prostor' : 'Room'}>
                <Seg<VenueId> label={sl ? 'Prostor' : 'Room'} value={draft.venue} options={[['lounge', 'Salon'], ['neon', sl ? 'Bulvar' : 'Boulevard'], ['yacht', sl ? 'Riviera, veter' : 'Riviera, wind'], ['alpine', sl ? 'Koča' : 'Chalet']]} onChange={(venue) => setDraft({ ...draft, venue })} />
              </Field>
            </div>
          </details>
        </MatchSheet>
      )}

      {end && (
        <EndSheet
          lang={lang}
          game="darts"
          info={end}
          rival={vsAi ? rival : undefined}
          next={vsAi ? RIVALS.darts[lvl + 1] : undefined}
          onAgain={() => startNewMatch(cfg)}
          onNext={() => startNewMatch({ ...cfg, aiLevel: LEVELS[lvl + 1] })}
          onHome={onExit}
        />
      )}
    </div>
  );
};
