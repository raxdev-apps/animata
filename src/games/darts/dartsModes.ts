import { AiLevelId, DartHit, evalLocal3D, findCheckout, InOutMode, outOK, TAU, WheelId, WHEELS } from './dartsLogic';

/** Pravila vseh načinov pikada. Brez slike in brez zvoka, da jih lahko preverimo s simulacijo. */
export type ModeId = 'ruleta' | 'x01' | 'cricket' | 'clock' | 'knock';
export type Call = 'red' | 'black' | 'even' | 'odd';
export type PowerKind = 'x2' | 'dart' | 'freeze';
export interface Power {
  idx: number;
  kind: PowerKind;
}
export interface Player {
  id: number;
  name: string;
  ai: boolean;
  score: number;
  /** kriket: zadetki 20, 19, 18, 17, 16, 15, sredina */
  marks: number[];
  next: number;
  lives: number;
  darts: number;
  sum: number;
  best: number;
}
export interface Rules {
  mode: ModeId;
  start: number;
  out: InOutMode;
  wheel: WheelId;
}
export interface Match {
  rules: Rules;
  players: Player[];
  cur: number;
  round: number;
  left: number;
  throws: string[];
  turnPts: number;
  turnStart: number;
  power: Power[];
  call: Call | null;
  /** izločanje: toliko mora doseči naslednji */
  toBeat: number;
  winner: number | null;
}
export interface Fx {
  title?: string;
  sub?: string;
  tone?: 'gold' | 'green' | 'red';
  endTurn: boolean;
  good: number;
  freeze?: boolean;
  charge?: boolean;
  lifeLost?: boolean;
}

export const ROUNDS = 5;
export const CRICKET = [20, 19, 18, 17, 16, 15, 25];
export const wheelFor = (m: ModeId, chosen: WheelId): WheelId => (m === 'ruleta' ? 'roulette' : m === 'x01' || chosen === 'blue' ? chosen : 'dart');

export function newMatch(rules: Rules, names: { name: string; ai: boolean }[]): Match {
  return {
    rules,
    players: names.map((p, id) => ({ ...p, id, score: rules.mode === 'x01' ? rules.start : 0, marks: Array(7).fill(0), next: 1, lives: 3, darts: 0, sum: 0, best: 0 })),
    cur: 0,
    round: 1,
    left: 3,
    throws: [],
    turnPts: 0,
    turnStart: rules.mode === 'x01' ? rules.start : 0,
    power: rules.mode === 'ruleta' ? rollPower() : [],
    call: null,
    toBeat: 0,
    winner: null,
  };
}

/** Dve presenečenji na kolesu, vsak krog drugje. */
export function rollPower(): Power[] {
  const kinds: PowerKind[] = ['x2', 'dart', 'freeze', 'x2'];
  const a = 1 + Math.floor(Math.random() * 36);
  const b = 1 + ((a + 9 + Math.floor(Math.random() * 18)) % 36);
  const k = Math.floor(Math.random() * 4);
  return [
    { idx: a, kind: kinds[k] },
    { idx: b, kind: kinds[(k + 1) % 4] },
  ];
}

export const isRed = (idx: number): boolean => idx % 2 === 1;
export function callHit(call: Call, h: DartHit): boolean {
  if (h.idx == null || h.zero) return false;
  return call === 'red' ? isRed(h.idx) : call === 'black' ? !isRed(h.idx) : call === 'even' ? h.num % 2 === 0 : h.num % 2 === 1;
}

/** Točke na ruleti: napoved podvoji ali razpolovi, zelena ničla je vedno 50. */
export function ruletaPts(h: DartHit, call: Call | null, power: Power[]): number {
  if (h.miss) return 0;
  if (h.zero) return 50;
  if (h.kind === 'bull') return h.pts; // sredina nima barve, zato napoved ne velja
  let p = h.pts;
  if (call) p = callHit(call, h) ? p * 2 : Math.floor(p / 2);
  if (power.some((x) => x.idx === h.idx && x.kind === 'x2')) p *= 2;
  return p;
}

const clone = (m: Match): Match => ({ ...m, players: m.players.map((p) => ({ ...p, marks: [...p.marks] })), throws: [...m.throws], power: [...m.power] });
const closedByAll = (m: Match, k: number): boolean => m.players.every((p) => p.marks[k] >= 3);

/** T16 je za poznavalce, 3×16 razume vsak. */
export const nice = (l: string): string => l.replace(/^S(?=\d)/, '').replace(/^D(?=\d)/, '2×').replace(/^T(?=\d)/, '3×').replace(/^5×(?=\d)/, '5×').replace(/^BULL$/, '50');

export function applyDart(prev: Match, h: DartHit, sl: boolean): [Match, Fx] {
  const m = clone(prev);
  const p = m.players[m.cur];
  const { mode, out } = m.rules;
  const fx: Fx = { endTurn: false, good: 0 };
  p.darts++;
  m.left--;
  const name = nice(h.label);
  m.throws.push(name);

  const add = (n: number) => {
    m.turnPts += n;
    p.sum += n;
    fx.good = n;
  };

  if (mode === 'ruleta') {
    const n = ruletaPts(h, m.call, m.power);
    p.score += n;
    add(n);
    m.throws[m.throws.length - 1] = `+${n}`;
    const pw = m.power.find((x) => x.idx === h.idx && !h.miss && !h.zero);
    if (h.kind === 'bull') {
      fx.title = h.isDouble ? 'Bull!' : sl ? 'Sredina!' : 'Outer bull!';
      fx.tone = 'gold';
      fx.sub = `+${n}`;
    } else if (h.zero) {
      fx.title = sl ? 'Zelena!' : 'Green!';
      fx.tone = 'green';
      fx.sub = '+50';
    } else if (pw) {
      m.power = m.power.filter((x) => x !== pw);
      fx.tone = 'green';
      fx.sub = `+${n}`;
      if (pw.kind === 'x2') fx.title = sl ? 'Dvojno!' : 'Double!';
      if (pw.kind === 'dart') {
        m.left++;
        fx.title = sl ? 'Še ena puščica!' : 'Extra dart!';
      }
      if (pw.kind === 'freeze') {
        fx.freeze = true;
        fx.title = sl ? 'Kolo stoji!' : 'Wheel frozen!';
      }
    } else if (n >= 60) {
      fx.title = `+${n}`;
      fx.tone = 'gold';
    }
  } else if (mode === 'x01') {
    const after = p.score - h.pts;
    const strict = out !== 'straight';
    if (after === 0 && outOK(h.mult, out)) {
      p.score = 0;
      add(h.pts);
      m.winner = p.id;
    } else if (after <= 0 || (strict && after === 1)) {
      p.sum -= m.turnPts;
      m.turnPts = 0;
      p.score = m.turnStart;
      fx.title = sl ? 'Preveč!' : 'Bust!';
      fx.sub = sl ? `Ostane ${m.turnStart}` : `Back to ${m.turnStart}`;
      fx.tone = 'red';
      fx.endTurn = true;
    } else {
      p.score = after;
      add(h.pts);
      if (h.pts >= 45) {
        fx.title = name;
        fx.tone = h.kind === 'bull' ? 'green' : 'gold';
      }
    }
  } else if (mode === 'cricket') {
    const k = CRICKET.indexOf(h.num);
    if (k >= 0 && !h.miss) {
      const hits = h.num === 25 || h.num === 50 ? (h.isDouble ? 2 : 1) : h.mult;
      const before = p.marks[k];
      const need = Math.max(0, 3 - before);
      p.marks[k] = Math.min(3, before + hits);
      const extra = hits - need;
      const n = extra > 0 && !m.players.every((q) => q.id === p.id || q.marks[k] >= 3) ? extra * CRICKET[k] : 0;
      p.score += n;
      add(n);
      if (before < 3 && p.marks[k] === 3) {
        fx.title = sl ? `${CRICKET[k] === 25 ? 'Sredina' : CRICKET[k]} zaprta!` : `${CRICKET[k] === 25 ? 'Bull' : CRICKET[k]} closed!`;
        fx.tone = 'green';
      } else if (n) {
        fx.title = `+${n}`;
        fx.tone = 'gold';
      }
    }
    const top = Math.max(...m.players.map((q) => q.score));
    if (p.marks.every((x) => x >= 3) && p.score >= top) m.winner = p.id;
  } else if (mode === 'clock') {
    if (h.num === p.next && !h.miss && h.kind !== 'bull') {
      const from = p.next;
      p.next += h.mult;
      p.score = p.next - 1;
      fx.good = h.mult * 30;
      fx.title = h.mult > 1 ? (sl ? `${h.mult} naprej!` : `${h.mult} steps!`) : undefined;
      fx.tone = 'gold';
      m.throws[m.throws.length - 1] = `✓${from}`;
      if (p.next > 20) m.winner = p.id;
    }
  } else {
    add(h.pts);
    if (m.toBeat > 0 && prev.turnPts < m.toBeat && m.turnPts >= m.toBeat) {
      fx.title = sl ? 'Rešen!' : 'Safe!';
      fx.tone = 'green';
    } else if (h.pts >= 45) {
      fx.title = name;
      fx.tone = 'gold';
    }
  }

  if (h.kind === 'triple' || h.kind === 'bull') fx.charge = true;
  if (m.winner != null) fx.endTurn = true;
  if (m.left <= 0) fx.endTurn = true;
  if (fx.endTurn) {
    p.best = Math.max(p.best, m.turnPts);
    if (mode === 'knock' && m.winner == null) {
      if (m.toBeat > 0 && m.turnPts < m.toBeat) {
        p.lives--;
        fx.lifeLost = true;
        fx.title = p.lives ? (sl ? 'Življenje manj' : 'Lost a life') : sl ? 'Izpadeš!' : 'Knocked out!';
        fx.sub = `${m.turnPts} < ${m.toBeat}`;
        fx.tone = 'red';
      }
      m.toBeat = Math.max(1, m.turnPts);
      p.score = m.turnPts;
      const alive = m.players.filter((q) => q.lives > 0);
      if (alive.length === 1) m.winner = alive[0].id;
    }
  }
  return [m, fx];
}

/** Naslednji na potezi. V načinih na kroge lahko tu pade odločitev. */
export function nextTurn(prev: Match): Match {
  const m = clone(prev);
  let i = m.cur;
  let wrapped = false;
  do {
    i++;
    if (i >= m.players.length) {
      i = 0;
      wrapped = true;
    }
  } while (m.players[i].lives <= 0);
  if (wrapped) {
    m.round++;
    if (m.rules.mode === 'ruleta') {
      m.power = rollPower();
      const top = Math.max(...m.players.map((p) => p.score));
      const best = m.players.filter((p) => p.score === top);
      if (m.round > ROUNDS && best.length === 1) m.winner = best[0].id;
    }
    if (m.rules.mode === 'cricket' && m.round > 15) {
      const val = (p: Player) => p.score * 10 + p.marks.reduce((a, b) => a + b, 0);
      m.winner = [...m.players].sort((a, b) => val(b) - val(a))[0].id;
    }
  }
  m.cur = i;
  m.left = 3;
  m.throws = [];
  m.turnPts = 0;
  m.turnStart = m.players[i].score;
  m.call = null;
  return m;
}

/** Bi ta met končal igro? Za počasni posnetek. */
export const wouldWin = (m: Match, h: DartHit): boolean => {
  const [n] = applyDart(m, h, true);
  if (n.winner != null) return n.winner === m.players[m.cur].id;
  if (n.left > 0 || m.rules.mode !== 'ruleta') return false;
  const e = nextTurn(n);
  return e.winner === m.players[m.cur].id && e.winner !== nextTurn(m).winner;
};

/* ---------- nasprotnik ---------- */
interface Pt {
  nx: number;
  ny: number;
}
const NOISE: [number, number][] = Array.from({ length: 40 }, (_, i) => {
  const r = Math.sqrt(-2 * Math.log(1 - (i + 0.5) / 40));
  const a = i * 2.399963;
  return [Math.cos(a) * r, Math.sin(a) * r];
});
/** Izmed vseh polj izbere tisto, ki ob njegovi natančnosti v povprečju prinese največ. */
function bestTarget(wheel: WheelId, sigma: number, value: (h: DartHit) => number): { pt: Pt; ev: number } {
  const w = WHEELS[wheel];
  const seg = TAU / w.order.length;
  let pt: Pt = { nx: 0, ny: 0 };
  let ev = -1;
  const test = (nx: number, ny: number) => {
    let s = 0;
    for (const [a, b] of NOISE) s += value(evalLocal3D(wheel, nx + a * sigma, ny + b * sigma, false));
    if (s > ev) {
      ev = s;
      pt = { nx, ny };
    }
  };
  test(0, 0);
  w.order.forEach((_n, i) => {
    for (const b of w.bands) {
      const r = (b.r0 + b.r1) / 2;
      test(Math.sin(i * seg) * r, Math.cos(i * seg) * r);
    }
  });
  return { pt, ev: ev / NOISE.length };
}

export function aiCall(m: Match, sigma: number): Call {
  let best: Call = 'red';
  let bv = -1;
  for (const c of ['red', 'black', 'even', 'odd'] as Call[]) {
    const { ev } = bestTarget('roulette', sigma, (h) => ruletaPts(h, c, m.power));
    if (ev > bv) {
      bv = ev;
      best = c;
    }
  }
  return best;
}

export function aiTarget(m: Match, sigma: number, level: AiLevelId): Pt {
  const p = m.players[m.cur];
  const { mode, wheel, out } = m.rules;
  if (mode === 'ruleta') return bestTarget(wheel, sigma, (h) => ruletaPts(h, m.call, m.power)).pt;
  if (mode === 'knock') return bestTarget(wheel, sigma, (h) => h.pts).pt;
  if (mode === 'clock') return bestTarget(wheel, sigma, (h) => (h.num === p.next && !h.miss && h.kind !== 'bull' ? h.mult : 0)).pt;
  if (mode === 'cricket') {
    const lead = p.score - Math.max(...m.players.filter((q) => q.id !== p.id).map((q) => q.score));
    return bestTarget(wheel, sigma, (h) => {
      const k = CRICKET.indexOf(h.num);
      if (k < 0 || h.miss || closedByAll(m, k)) return 0;
      const hits = CRICKET[k] === 25 ? (h.isDouble ? 2 : 1) : h.mult;
      const need = Math.max(0, 3 - p.marks[k]);
      const use = Math.min(hits, need);
      const extra = hits - use;
      const open = m.players.some((q) => q.id !== p.id && q.marks[k] < 3);
      return use * (12 + CRICKET[k] * 0.4) + (open ? extra * CRICKET[k] * (lead > 40 ? 0.2 : 1) : 0);
    }).pt;
  }
  const w = WHEELS[wheel];
  if (p.score <= w.coMax && level !== 'rookie') {
    const co = findCheckout(wheel, p.score, m.left, out, false);
    if (co?.[0]) {
      const t = co[0];
      if (t.cen) return { nx: 0, ny: t.cen.dbl ? 0 : t.cen.r * 0.72 };
      const i = w.order.indexOf(t.n!);
      const b = w.bands.find((x) => x.m === t.m)!;
      // enojno polje: širši zunanji pas
      const r = t.m === 1 ? w.bands.filter((x) => x.m === 1).reduce((a, x) => (x.r1 - x.r0 > a.r1 - a.r0 || x.r0 > 0.5 ? x : a), b) : b;
      const rad = (r.r0 + r.r1) / 2;
      return { nx: Math.sin((i * TAU) / w.order.length) * rad, ny: Math.cos((i * TAU) / w.order.length) * rad };
    }
  }
  return bestTarget(wheel, sigma, (h) => {
    const a = p.score - h.pts;
    if (a === 0 && outOK(h.mult, out)) return 200;
    return a < 0 || a === 0 || (out !== 'straight' && a === 1) ? -30 : h.pts;
  }).pt;
}
