import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, Heart, Wind } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { Progress } from '../../engine/progression';
import { FaceSpec, RIVALS, rivalShort } from '../../engine/rivals';
import { Snd } from '../../engine/sound';
import { YOU } from '../../ui/Face';
import { buzz, EndInfo, EndSheet, Field, firstUnbeaten, loadCfg, MatchSheet, RivalPick, saveCfg, Seg, Side, tap, TopBar, useHint } from '../../ui/ui';
import { AI_LEVELS, AiLevelId, aiSigma, DartHit, evalLocal3D, findCheckout, InOutMode, VenueId, VENUES, WheelId, WHEELS } from './dartsLogic';
import { aiCall, aiTarget, applyDart, Call, callHit, CRICKET, Match, ModeId, newMatch, nextTurn, nice, ROUNDS, ruletaPts, wheelFor, wouldWin } from './dartsModes';
import { DARTS_DEF, DARTS_KEY, DartsConfig, MODE_NAME, MODE_SAY } from './config';
import { DartsScene3D, Form } from './DartsScene3D';
import { talk } from './rivalTalk';

const LEVELS: AiLevelId[] = ['rookie', 'club', 'pro', 'champion'];
const FACES: FaceSpec[] = [YOU, { ...YOU, bg: '#6fd3a4', hair: '#33261f', style: 'long' }, { ...YOU, bg: '#7fb0e8', hair: '#c9571e', style: 'curly' }, { ...YOU, bg: '#f29bb7', hair: '#8a5a2c', style: 'bun' }];

const CALLS: [Call, string, string, string][] = [
  ['red', 'Rdeče', 'Red', '#d8323f'],
  ['black', 'Črno', 'Black', '#241a1c'],
  ['even', 'Sodo', 'Even', '#7a4a2c'],
  ['odd', 'Liho', 'Odd', '#7a4a2c'],
];

interface Props {
  lang: Lang;
  friends?: boolean;
  onExit: () => void;
}

export const DartsGame: React.FC<Props> = ({ lang, friends = false, onExit }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const mount = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const scene = useRef<DartsScene3D | null>(null);

  const [cfg, setCfg] = useState<DartsConfig>(() => ({ ...loadCfg(DARTS_KEY, DARTS_DEF), aiLevel: LEVELS[firstUnbeaten(RIVALS.darts)], ...(friends ? { vs: 'friends' as const } : { vs: 'ai' as const }) }));
  const [match, setMatch] = useState<Match>(() => makeMatch(cfg, lang));
  const [menu, setMenu] = useState(friends);
  const [draft, setDraft] = useState(cfg);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [shout, setShout] = useState<{ title: string; sub?: string; tone?: string; k: number } | null>(null);
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  const [charges, setCharges] = useState(2);
  const [calm, setCalm] = useState(false);
  const [wind, setWind] = useState(0);
  const [air, setAir] = useState(false);
  const [swing, setSwing] = useState<Form | null>(null);
  const [hint, hintDone] = useHint('darts-3');
  const [callHint, callHintDone] = useHint('darts-call');

  const st = useRef({ cfg, match, menu, end, busy, wind });
  st.current = { cfg, match, menu, end, busy, wind };
  const timers = useRef<number[]>([]);
  const later = (ms: number, f: () => void) => {
    timers.current.push(window.setTimeout(f, ms));
  };
  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  const put = (m: Match) => {
    st.current.match = m;
    setMatch(m);
  };
  const flash = (title: string, sub?: string, tone?: string) => {
    const k = Date.now();
    setShout({ title, sub, tone, k });
    window.setTimeout(() => setShout((s) => (s?.k === k ? null : s)), 1350);
  };
  const speak = (mood: 'good' | 'miss' | 'you') => {
    const text = talk(st.current.cfg.aiLevel, mood, sl);
    setSay(text);
    window.setTimeout(() => setSay((s) => (s === text ? '' : s)), 2300);
  };

  const lock = () => {
    const { match: m, menu: mn, end: e, busy: b } = st.current;
    scene.current?.setConfig({ locked: mn || !!e || b || m.winner != null || m.players[m.cur].ai, activePlayerIdx: m.cur });
  };

  const newWind = (c: DartsConfig) => {
    const w = VENUES[c.venue].hasWind ? (Math.random() - 0.5) * 1.8 : 0;
    st.current.wind = w;
    setWind(w);
    scene.current?.setConfig({ wind: w });
  };

  const spins = (c: DartsConfig) => c.mode === 'ruleta' || (c.mode === 'x01' && c.spin);

  const aiThrow = () => {
    const { match: m, cfg: c, end: e, menu: mn } = st.current;
    if (e || m.winner != null || !m.players[m.cur].ai) return;
    if (mn) return later(400, aiThrow);
    const wheel = m.rules.wheel;
    const sig = aiSigma(wheel, c.aiLevel);
    if (m.rules.mode === 'ruleta' && !m.call) {
      const call = aiCall(m, sig);
      put({ ...m, call });
      return later(700, aiThrow);
    }
    const t = aiTarget(m, sig, c.aiLevel);
    const lv = AI_LEVELS[c.aiLevel];
    Snd.whoosh();
    scene.current?.throwAiDart(t.nx, t.ny, sig, lv.timing, lv.windComp);
  };

  const finish = (m: Match) => {
    const { cfg: c } = st.current;
    const w = m.players[m.winner!];
    const me = m.players[0];
    const vsAi = c.vs === 'ai';
    const won = w.id === 0;
    const rv = RIVALS.darts[LEVELS.indexOf(c.aiLevel)];
    const avg = me.darts ? (me.sum / me.darts) * 3 : 0;
    if (won || !vsAi) {
      Snd.fanfare();
      Snd.cheer(true);
      buzz([30, 50, 30, 50, 90]);
    } else {
      Snd.bust();
      buzz(60);
    }
    const reward = vsAi ? Progress.recordResult('darts', won ? 'win' : 'loss', { dartsAvg: won && m.rules.mode === 'x01' ? avg : undefined, rival: rv.id }) : Progress.recordLocal();
    const text =
      m.rules.mode === 'ruleta'
        ? vsAi ? `${me.score} : ${m.players[1].score}` : [...m.players].sort((a, b) => b.score - a.score).map((p) => `${p.name} ${p.score}`).join(', ')
        : m.rules.mode === 'x01'
        ? won || !vsAi ? L(`Od ${m.rules.start} do nič.`, `From ${m.rules.start} to zero.`) : L(`Tebi je ostalo še ${me.score}.`, `You had ${me.score} left.`)
        : m.rules.mode === 'cricket'
        ? L('Vse številke so zaprte.', 'Every number is closed.')
        : m.rules.mode === 'clock'
        ? L('Krog je sklenjen.', 'Once around the clock.')
        : L('Zadnji na nogah.', 'Last one standing.');
    setEnd({
      outcome: vsAi ? (won ? 'win' : 'loss') : 'local',
      title: vsAi ? (won ? L('Zmaga!', 'You win!') : L(`${rv.slS} zmaga`, `${rv.enS} wins`)) : L(`Zmaga: ${w.name}`, `${w.name} wins`),
      text,
      reward,
      stats: vsAi
        ? m.rules.mode === 'clock'
          ? [[L('puščic', 'darts'), me.darts]]
          : [[L('puščic', 'darts'), me.darts], [L('na krog', 'per turn'), avg.toFixed(0)], [L('najboljši krog', 'best turn'), me.best]]
        : undefined,
    });
  };

  const onImpact = (nx: number, ny: number) => {
    const { match: m0, cfg: c } = st.current;
    setAir(false);
    if (m0.winner != null) return;
    const hit: DartHit = evalLocal3D(m0.rules.wheel, nx, ny, false);
    const ai = m0.players[m0.cur].ai;
    const [m, fx] = applyDart(m0, hit, sl);
    Snd.dartThud(!!hit.miss);
    if (hit.kind === 'triple' || hit.kind === 'double' || hit.kind === 'bull' || hit.kind === 'zero') Snd.dartChime(hit.kind);
    buzz(hit.miss ? 8 : fx.good >= 45 ? [14, 40, 26] : 14);
    if (!ai) {
      hintDone();
      setCalm(false);
      if (fx.charge) setCharges((n) => Math.min(3, n + 1));
    }
    if (fx.title) flash(fx.title, fx.sub, fx.tone);
    if (fx.lifeLost) Snd.foul();
    if (fx.freeze) scene.current?.setConfig({ spinning: false });
    if (m.power !== m0.power) scene.current?.setPowers(m.power);
    if (fx.good >= 90 || m.winner != null) Snd.cheer(fx.good >= 150);
    if (c.vs === 'ai' && m.winner == null && Math.random() < 0.75) {
      if (ai && fx.good >= 60) speak('good');
      else if (ai && (hit.miss || fx.tone === 'red')) speak('miss');
      else if (!ai && fx.good >= 60) speak('you');
    }
    put(m);

    if (m.winner != null) {
      st.current.busy = true;
      setBusy(true);
      lock();
      return later(1500, () => finish(m));
    }
    if (!fx.endTurn) {
      if (ai) later(820, aiThrow);
      return;
    }
    st.current.busy = true;
    setBusy(true);
    lock();
    if (!fx.title && m.turnPts >= 60 && m.rules.mode !== 'clock') later(350, () => flash(`${m.turnPts}`, L('v tem krogu', 'this turn'), 'gold'));
    later(1350, () => {
      const n = nextTurn(st.current.match);
      put(n);
      scene.current?.clearDarts();
      st.current.busy = false;
      setBusy(false);
      if (n.winner != null) {
        lock();
        return finish(n);
      }
      if (n.rules.mode === 'ruleta' && n.round !== m.round) {
        scene.current?.setPowers(n.power);
        if (n.round === ROUNDS) flash(L('Zadnji krog', 'Final round'));
        else if (n.round > ROUNDS) flash(L('Podaljšek!', 'Overtime!'));
      }
      newWind(st.current.cfg);
      scene.current?.setConfig({ spinning: spins(st.current.cfg) });
      lock();
      if (n.players[n.cur].ai) later(750, aiThrow);
    });
  };
  const impact = useRef(onImpact);
  impact.current = onImpact;

  const start = (c: DartsConfig) => {
    clearTimers();
    const m = makeMatch(c, lang);
    st.current = { ...st.current, cfg: c, match: m, menu: false, end: null, busy: false };
    setCfg(c);
    setMatch(m);
    setMenu(false);
    setEnd(null);
    setBusy(false);
    setCharges(2);
    setCalm(false);
    setSay('');
    saveCfg(DARTS_KEY, c);
    const s = scene.current;
    s?.clearDarts();
    s?.setWheel(m.rules.wheel);
    s?.setVenue(c.venue);
    s?.setPowers(m.power);
    s?.setConfig({ spinning: spins(c), spinSpeed: 3, activePlayerIdx: 0 });
    s?.setInsets(insets(c));
    newWind(c);
    lock();
    Snd.warmChord();
  };

  useEffect(() => {
    if (!mount.current) return;
    const s = new DartsScene3D(mount.current, {
      onDartImpact: (x, y) => impact.current(x, y),
      onThrow: (form?: Form) => {
        setAir(true);
        if (form) setSwing(form);
        if (!st.current.match.players[st.current.match.cur].ai) Snd.whoosh();
      },
      label: (x, y) => {
        const m = st.current.match;
        const h = evalLocal3D(m.rules.wheel, x, y, false);
        if (h.miss) return '✕';
        if (h.zero) return m.rules.mode === 'ruleta' ? '50' : '0';
        const pre = h.kind === 'bull' ? '' : h.mult === 2 ? '2×' : h.mult === 3 ? '3×' : h.mult === 5 ? '5×' : '';
        const bull = h.kind === 'bull';
        const hitCall = !!m.call && !bull && callHit(m.call, h);
        label.current?.classList.toggle('good', hitCall);
        // pri ruleti pokaži kar točke, ki jih prinese met
        if (m.rules.mode === 'ruleta') return String(ruletaPts(h, m.call, m.power));
        return `${pre}${h.kind === 'bull' ? h.pts : h.num}`;
      },
      slow: (x, y) => {
        const m = st.current.match;
        return wouldWin(m, evalLocal3D(m.rules.wheel, x, y, false));
      },
    });
    scene.current = s;
    s.labelEl = label.current;
    start(cfg);
    if (friends) {
      st.current.menu = true;
      setMenu(true);
      lock();
    }
    const fit = () => s.setInsets(insets(st.current.cfg));
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('resize', fit);
      clearTimers();
      s.dispose();
      scene.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(lock, [menu, end, busy, match.cur]);

  const steady = useCallback(() => {
    if (charges < 1 || calm || st.current.busy || st.current.menu) return;
    if (scene.current?.triggerFocus()) {
      Snd.focusIn();
      buzz(12);
      setCalm(true);
      setCharges((n) => n - 1);
    }
  }, [calm, charges]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !menu && !end) {
        e.preventDefault();
        steady();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [steady, menu, end]);

  const { mode } = match.rules;
  const me = match.players[match.cur];
  const vsAi = cfg.vs === 'ai';
  const lvl = LEVELS.indexOf(cfg.aiLevel);
  const rival = RIVALS.darts[lvl];
  const mine = !end && !busy && !me.ai;
  const face = (id: number) => (vsAi && id === 1 ? rival.face : FACES[id]);
  const route = mode === 'x01' && mine && me.score <= WHEELS[match.rules.wheel].coMax ? findCheckout(match.rules.wheel, me.score, match.left, match.rules.out, false) : null;
  const canCall = mode === 'ruleta' && mine && match.throws.length === 0;
  const call = CALLS.find((x) => x[0] === match.call);
  const changed = JSON.stringify(draft) !== JSON.stringify(cfg);

  return (
    <div className="stage side-ui" style={{ background: '#4a1c22' }}>
      <div ref={mount} className="gl" style={{ touchAction: 'none' }} />
      <div ref={label} className="aimtag" />

      <TopBar lang={lang} onMenu={() => { setDraft(cfg); setMenu(true); }}>
        {match.players.map((p) => (
          <Side key={p.id} name={p.name} face={face(p.id)} on={p.id === match.cur} small={match.players.length > 2}>
            {mode === 'knock' ? (
              <span className="lives" role="img" aria-label={L(`Življenja: ${p.lives}`, `Lives: ${p.lives}`)}>
                {[1, 2, 3].map((k) => <Heart key={k} size={match.players.length > 2 ? 11 : 16} className={k <= p.lives ? 'on' : ''} />)}
              </span>
            ) : (
              <strong>{mode === 'clock' ? Math.min(20, p.next) : p.score}</strong>
            )}
          </Side>
        ))}
      </TopBar>
      {say && <p className="say" key={say}>{say}</p>}

      <div className="under">
        {mode === 'cricket' ? (
          <table className="marks">
            <tbody>
              <tr>
                <th />
                {CRICKET.map((n) => <th key={n}>{n === 25 ? '●' : n}</th>)}
              </tr>
              {match.players.map((p) => (
                <tr key={p.id} className={p.id === match.cur ? 'on' : ''}>
                  <td>{p.name.slice(0, 7)}</td>
                  {p.marks.map((k, i) => <td key={i} aria-label={`${k}/3`} className={k >= 3 ? 'c' : ''}>{['', '/', '✕', '●'][k]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <>
            {mode === 'ruleta' && <span className="pill">{match.round > ROUNDS ? L('Podaljšek', 'Overtime') : `${L('Krog', 'Round')} ${match.round}/${ROUNDS}`}</span>}
            <span className="throws">
              {Array.from({ length: Math.max(3, match.throws.length + match.left) }, (_, i) => (
                <i key={i} className={match.throws[i] ? '' : 'n'}>{match.throws[i] ?? '–'}</i>
              ))}
            </span>
            {call && !canCall && <span className="pill" style={{ background: call[3] }}>{L(call[1], call[2])}</span>}
          </>
        )}
        {mode === 'knock' && match.toBeat > 0 && <span className={`pill ${match.turnPts >= match.toBeat ? 'lit' : ''}`}>{L('Dosezi', 'Reach')} {match.toBeat}, {L('imaš', 'you have')} {match.turnPts}</span>}
        {mode === 'clock' && !end && <span className="pill lit">{L('Na vrsti je', 'Next up')} {Math.min(20, me.next)}</span>}
        {route && <span className="pill lit">{L('Za konec', 'To finish')} {route.map((x) => nice(x.l)).join(', ')}</span>}
        {VENUES[cfg.venue].hasWind && <span className="pill"><Wind size={17} /> {wind >= 0 ? '→' : '←'} {Math.abs(wind * 3.5).toFixed(1)}</span>}
      </div>

      {shout && <div className={`shout ${shout.tone || 'gold'}`} key={shout.k}>{shout.title}{shout.sub && <small>{shout.sub}</small>}</div>}

      <div className="foot" style={{ pointerEvents: 'none', opacity: air ? 0 : 1, transition: 'opacity .15s' }}>
        {mine && (canCall ? !callHint && hint : hint) && (
          <p className="hint">{L('Podrsaj, da nameriš. Nato puščico vrzi s hitrim potegom navzgor.', 'Slide to aim. Then throw with a quick flick up.')}</p>
        )}
        {mine && !hint && swing && match.throws.length > 0 && <p className="hint" key={me.darts}>{swingText(swing, sl)}</p>}
        {canCall && callHint && <p className="hint">{L('Najprej napovej. Prava napoved podvoji točke, napačna jih razpolovi.', 'Make your call first. A right call doubles the points, a wrong one halves them.')}</p>}
        {canCall && (
          <div className="calls" style={{ pointerEvents: 'auto' }}>
            {CALLS.map(([id, a, b, col]) => (
              <button
                key={id}
                aria-pressed={match.call === id}
                style={{ background: col }}
                onClick={() => {
                  tap();
                  buzz(8);
                  callHintDone();
                  put({ ...match, call: match.call === id ? null : id });
                }}
              >
                {L(a, b)}
              </button>
            ))}
          </div>
        )}
        {mine && (
          <button className={`pill steady ${calm ? 'lit' : ''}`} style={{ pointerEvents: 'auto' }} disabled={!calm && charges < 1} onClick={steady}>
            <Hand size={19} /> {calm ? L('Roka je mirna', 'Hand is steady') : L('Umiri roko', 'Steady hand')}
            <span className="ch" aria-label={L(`Še ${charges}`, `${charges} left`)}>{[1, 2, 3].map((k) => <i key={k} className={k <= charges ? 'on' : ''} />)}</span>
          </button>
        )}
      </div>

      {menu && (
        <MatchSheet lang={lang} title={sl ? 'Pikado' : 'Darts'} changed={changed || friends && match.players[0].darts === 0 && cfg.vs === 'friends'} onClose={() => setMenu(false)} onStart={() => start(draft)} onHome={onExit}>
          <Seg label={L('S kom', 'With whom')} value={draft.vs} options={[['ai', L('Proti rivalu', 'Versus rival')], ['friends', L('Družba', 'Friends')]]} onChange={(vs) => setDraft({ ...draft, vs })} />
          {draft.vs === 'ai' ? (
            <RivalPick lang={lang} list={RIVALS.darts} value={LEVELS.indexOf(draft.aiLevel)} onChange={(i) => setDraft({ ...draft, aiLevel: LEVELS[i] })} />
          ) : (
            <Field label={L('Koliko vas igra', 'How many players')}>
              <Seg label={L('Igralci', 'Players')} value={draft.count} options={[[2, '2'], [3, '3'], [4, '4']]} onChange={(count) => setDraft({ ...draft, count })} />
            </Field>
          )}
          <div>
            <Field label={L('Način', 'Mode')}>
              <Seg<ModeId> label={L('Način', 'Mode')} value={draft.mode} options={(Object.keys(MODE_NAME) as ModeId[]).map((m) => [m, MODE_NAME[m][sl ? 0 : 1]])} onChange={(m) => setDraft({ ...draft, mode: m })} />
            </Field>
            <p className="says">{MODE_SAY[draft.mode][sl ? 0 : 1]}</p>
          </div>
          <details className="more">
            <summary>{L('Več nastavitev', 'More settings')}</summary>
            <div>
              {draft.mode !== 'ruleta' && (
                <Field label={L('Tarča', 'Board')}>
                  <Seg<WheelId> label={L('Tarča', 'Board')} value={draft.mode === 'x01' ? draft.wheel : draft.wheel === 'blue' ? 'blue' : 'dart'} options={[['dart', L('Klasična', 'Classic')], ['blue', L('Modra', 'Blue')], ...(draft.mode === 'x01' ? ([['mini', '1–12'], ['roulette', L('Ruleta', 'Roulette')]] as [WheelId, string][]) : [])]} onChange={(wheel) => setDraft({ ...draft, wheel })} />
                </Field>
              )}
              {draft.mode === 'x01' && (
                <>
                  <Field label={L('Začetne točke', 'Start from')}>
                    <Seg label={L('Točke', 'Points')} value={draft.start} options={[[301, '301'], [501, '501']]} onChange={(v) => setDraft({ ...draft, start: v })} />
                  </Field>
                  <Field label={L('Zaključek', 'Finish on')}>
                    <Seg<InOutMode> label={L('Zaključek', 'Finish')} value={draft.out} options={[['straight', L('Katerokoli', 'Any')], ['double', L('Dvojno', 'Double')], ['master', L('Dvojno ali trojno', 'Double or treble')]]} onChange={(out) => setDraft({ ...draft, out })} />
                  </Field>
                  <Seg label={L('Vrtenje', 'Spin')} value={draft.spin ? 1 : 0} options={[[0, L('Tarča miruje', 'Board is still')], [1, L('Tarča se vrti', 'Board spins')]]} onChange={(v) => setDraft({ ...draft, spin: !!v })} />
                </>
              )}
              <Field label={L('Prostor', 'Room')}>
                <Seg<VenueId> label={L('Prostor', 'Room')} value={draft.venue} options={[['lounge', 'Salon'], ['neon', L('Bulvar', 'Boulevard')], ['yacht', L('Riviera, veter', 'Riviera, wind')], ['alpine', L('Koča', 'Chalet')]]} onChange={(venue) => setDraft({ ...draft, venue })} />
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
          onAgain={() => start(cfg)}
          onNext={() => start({ ...cfg, aiLevel: LEVELS[lvl + 1] })}
          onHome={onExit}
        />
      )}
    </div>
  );
};

function makeMatch(c: DartsConfig, lang: Lang): Match {
  const sl = lang === 'sl';
  const names =
    c.vs === 'ai'
      ? [{ name: sl ? 'Ti' : 'You', ai: false }, { name: rivalShort(RIVALS.darts[LEVELS.indexOf(c.aiLevel)], lang), ai: true }]
      : Array.from({ length: c.count }, (_, i) => ({ name: sl ? `Igralec ${i + 1}` : `Player ${i + 1}`, ai: false }));
  return newMatch({ mode: c.mode, start: c.start, out: c.out, wheel: wheelFor(c.mode, c.wheel) }, names);
}

/** Kratek nauk o zadnjem zamahu. */
function swingText({ q, dev }: Form, sl: boolean): string {
  const v = Math.abs(q) / 0.12;
  const h = Math.abs(dev) / 0.07;
  if (v < 1 && h < 1) return sl ? 'Čist zamah.' : 'Clean throw.';
  if (v >= h) return q > 0 ? (sl ? 'Premočno, zato višje.' : 'Too hard, so it went high.') : sl ? 'Prešibko, zato nižje.' : 'Too soft, so it dropped.';
  return dev > 0 ? (sl ? 'Zamah v desno.' : 'Pulled right.') : sl ? 'Zamah v levo.' : 'Pulled left.';
}

/** Prostor, ki ga tarči pustijo gumbi. */
function insets(c: DartsConfig) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (h > w) {
    const rows = c.mode === 'cricket' ? (c.vs === 'ai' ? 2 : c.count) * 24 + 22 : 0;
    return { t: 124 + rows, r: 10, b: 176, l: 10 };
  }
  return h < 500 ? { t: 64, r: 20, b: 10, l: 250 } : { t: c.mode === 'cricket' ? 200 : 128, r: 20, b: 160, l: 20 };
}
