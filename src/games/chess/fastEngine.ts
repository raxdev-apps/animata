/**
 * Hiter šahovski motor: 0x88 plošča, vračanje potez, tabela položajev, PVS z null-move in LMR.
 * Brez DOM-a, zato teče v Web Workerju in v testih.
 */
import { ChessState, PST } from './chessEngine';

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const CODE: Record<string, number> = { p: P, n: N, b: B, r: R, q: Q, k: K };
const VAL = [0, 100, 320, 330, 500, 940, 0];
const EGV = [0, 125, 300, 330, 530, 950, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0];
export const MATE = 30000;
const INF = 32000;

const KN = [33, 31, 18, 14, -33, -31, -18, -14];
const DIAG = [17, 15, -17, -15];
const ORTH = [16, -16, 1, -1];
const ALL = [...DIAG, ...ORTH];

// kralj in kmetje v končnici
const KEG = [
  -50, -30, -30, -30, -30, -30, -30, -50, -30, -20, 0, 0, 0, 0, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -20, -10, 0, 0, -10, -20, -30, -50, -40, -30, -20, -20, -30, -40, -50,
];
const PASS = [0, 5, 10, 22, 45, 80, 130, 0];

// predizračun: [figura barva][polje]
const MG = new Int16Array(16 * 128);
const EG = new Int16Array(16 * 128);
const NAMES = ['', 'p', 'n', 'b', 'r', 'q', 'k'];
for (let t = 1; t <= 6; t++)
  for (let sq = 0; sq < 64; sq++) {
    const i = ((sq >> 3) << 4) | (sq & 7);
    const m = (((7 - (sq >> 3)) << 4) | (sq & 7)) >>> 0;
    const pst = PST[NAMES[t]][sq];
    const eg = t === K ? KEG[sq] : t === P ? (sq >> 3) * 6 - 6 : pst;
    MG[(t << 7) | i] = VAL[t] + pst;
    EG[(t << 7) | i] = EGV[t] + eg;
    MG[((t + 8) << 7) | m] = -(VAL[t] + pst);
    EG[((t + 8) << 7) | m] = -(EGV[t] + eg);
  }

// Zobrist z lastnim generatorjem, da je vedno enak
let seed = 20261229;
const rnd = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
};
const ZA = new Int32Array(16 * 128).map(rnd);
const ZB = new Int32Array(16 * 128).map(rnd);
const ZC = new Int32Array(32).map(rnd);
const ZE = new Int32Array(129).map(rnd);
const SIDEA = rnd();
const SIDEB = rnd();

const TT = 1 << 18;
const tA = new Int32Array(TT);
const tMove = new Int32Array(TT);
const tScore = new Int16Array(TT);
const tDepth = new Int8Array(TT);
const tFlag = new Uint8Array(TT);

// poteza: od | do<<7 | nova figura<<14 | vrsta<<17 (1 dvojni korak, 2 mimogrede, 3 rokada)
export type M = number;
const mk = (f: number, t: number, pr = 0, k = 0): M => f | (t << 7) | (pr << 14) | (k << 17);

const bd = new Int8Array(128);
let side = 0; // 0 beli, 8 črni
let castle = 0;
let ep = 128;
let half = 0;
let hA = 0;
let hB = 0;
let mg = 0;
let eg = 0;
let phase = 0;
const kings = [0, 0];
let ply = 0;
let nodes = 0;
let stopAt = Infinity;
let exact = false;
const STOP = { stop: 1 };

const und: Int32Array = new Int32Array(1024 * 9);
let sp = 0;
const histA = new Int32Array(2048);
let hn = 0;
const killers = new Int32Array(256);
const history = new Int32Array(16 * 128);

const put = (sq: number, p: number) => {
  bd[sq] = p;
  const i = (p << 7) | sq;
  mg += MG[i];
  eg += EG[i];
  hA ^= ZA[i];
  hB ^= ZB[i];
  phase += PHASE[p & 7];
  if ((p & 7) === K) kings[p >> 3] = sq;
};
const lift = (sq: number) => {
  const p = bd[sq];
  bd[sq] = 0;
  const i = (p << 7) | sq;
  mg -= MG[i];
  eg -= EG[i];
  hA ^= ZA[i];
  hB ^= ZB[i];
  phase -= PHASE[p & 7];
};

export function load(s: ChessState, past: ChessState[] = []): void {
  hn = 0;
  for (const h of past) {
    setup(h);
    histA[hn++] = hA;
  }
  setup(s);
}
function setup(s: ChessState): void {
  bd.fill(0);
  hA = hB = mg = eg = phase = 0;
  for (let i = 0; i < 64; i++) {
    const c = s.b[i];
    if (c === '.') continue;
    const l = c.toLowerCase();
    put(((i >> 3) << 4) | (i & 7), CODE[l] | (c === l ? 8 : 0));
  }
  side = s.t === 'w' ? 0 : 8;
  castle = s.cr;
  ep = s.ep < 0 ? 128 : ((s.ep >> 3) << 4) | (s.ep & 7);
  half = s.hm;
  hA ^= ZC[castle] ^ ZE[ep] ^ (side ? SIDEA : 0);
  hB ^= side ? SIDEB : 0;
  ply = 0;
  sp = 0;
}

function hit(sq: number, by: number): boolean {
  const d = by ? 1 : -1;
  let t = sq + d * 15;
  if (!(t & 0x88) && bd[t] === (P | by)) return true;
  t = sq + d * 17;
  if (!(t & 0x88) && bd[t] === (P | by)) return true;
  for (let i = 0; i < 8; i++) {
    t = sq + KN[i];
    if (!(t & 0x88) && bd[t] === (N | by)) return true;
    t = sq + ALL[i];
    if (!(t & 0x88) && bd[t] === (K | by)) return true;
  }
  for (let i = 0; i < 8; i++) {
    const o = ALL[i];
    const need = (i < 4 ? B : R) | by;
    t = sq + o;
    while (!(t & 0x88)) {
      const p = bd[t];
      if (p) {
        if (p === need || p === (Q | by)) return true;
        break;
      }
      t += o;
    }
  }
  return false;
}
const checked = () => hit(kings[side >> 3], side ^ 8);

const CR = new Uint8Array(128).fill(15);
CR[4] = 12;
CR[0] = 13;
CR[7] = 14;
CR[116] = 3;
CR[112] = 7;
CR[119] = 11;

function make(m: M): boolean {
  const f = m & 127;
  const t = (m >> 7) & 127;
  const pr = (m >> 14) & 7;
  const k = m >> 17;
  const p = bd[f];
  const cs = k === 2 ? t + (side ? 16 : -16) : t;
  const cap = bd[cs];
  const o = sp * 9;
  und[o] = m;
  und[o + 1] = cap;
  und[o + 2] = castle;
  und[o + 3] = ep;
  und[o + 4] = half;
  und[o + 5] = hA;
  und[o + 6] = hB;
  sp++;
  histA[hn++] = hA;
  if (cap) lift(cs);
  lift(f);
  put(t, pr ? pr | side : p);
  if (k === 3) {
    const [rf, rt] = t > f ? [t + 1, t - 1] : [t - 2, t + 1];
    const r = bd[rf];
    lift(rf);
    put(rt, r);
  }
  hA ^= ZC[castle] ^ ZE[ep];
  castle &= CR[f] & CR[t];
  ep = k === 1 ? (f + t) >> 1 : 128;
  hA ^= ZC[castle] ^ ZE[ep] ^ SIDEA;
  hB ^= SIDEB;
  half = cap || (p & 7) === P ? 0 : half + 1;
  side ^= 8;
  ply++;
  if (hit(kings[(side ^ 8) >> 3], side)) {
    unmake();
    return false;
  }
  return true;
}
function unmake(): void {
  sp--;
  hn--;
  ply--;
  side ^= 8;
  const o = sp * 9;
  const m = und[o];
  const cap = und[o + 1];
  const f = m & 127;
  const t = (m >> 7) & 127;
  const pr = (m >> 14) & 7;
  const k = m >> 17;
  const p = pr ? P | side : bd[t];
  lift(t);
  put(f, p);
  if (k === 3) {
    const [rf, rt] = t > f ? [t + 1, t - 1] : [t - 2, t + 1];
    const r = bd[rt];
    lift(rt);
    put(rf, r);
  }
  if (cap) put(k === 2 ? t + (side ? 16 : -16) : t, cap);
  castle = und[o + 2];
  ep = und[o + 3];
  half = und[o + 4];
  hA = und[o + 5];
  hB = und[o + 6];
}

function gen(caps: boolean): M[] {
  const ms: M[] = [];
  const up = side ? -16 : 16;
  const home = side ? 6 : 1;
  const last = side ? 0 : 7;
  for (let sq = 0; sq < 120; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const p = bd[sq];
    if (!p || (p & 8) !== side) continue;
    const ty = p & 7;
    if (ty === P) {
      const t1 = sq + up;
      const prom = t1 >> 4 === last;
      if (!bd[t1]) {
        if (prom) {
          ms.push(mk(sq, t1, Q));
          if (!caps) ms.push(mk(sq, t1, N), mk(sq, t1, R), mk(sq, t1, B));
        } else if (!caps) {
          ms.push(mk(sq, t1));
          if (sq >> 4 === home && !bd[t1 + up]) ms.push(mk(sq, t1 + up, 0, 1));
        }
      }
      for (const t of [t1 - 1, t1 + 1]) {
        if (t & 0x88) continue;
        const c = bd[t];
        if (c && (c & 8) !== side) {
          if (prom) ms.push(mk(sq, t, Q), mk(sq, t, N), mk(sq, t, R), mk(sq, t, B));
          else ms.push(mk(sq, t));
        } else if (t === ep && !c) ms.push(mk(sq, t, 0, 2));
      }
    } else if (ty === N || ty === K) {
      const D = ty === N ? KN : ALL;
      for (let i = 0; i < 8; i++) {
        const t = sq + D[i];
        if (t & 0x88) continue;
        const c = bd[t];
        if (c ? (c & 8) !== side : !caps) ms.push(mk(sq, t));
      }
      if (ty === K && !caps) {
        const a = side ? 4 : 1;
        const o = side ? 112 : 0;
        if (sq === o + 4) {
          const e = side ^ 8;
          if (castle & a && !bd[o + 5] && !bd[o + 6] && bd[o + 7] === (R | side) && !hit(o + 4, e) && !hit(o + 5, e)) ms.push(mk(sq, o + 6, 0, 3));
          if (castle & (a << 1) && !bd[o + 3] && !bd[o + 2] && !bd[o + 1] && bd[o] === (R | side) && !hit(o + 4, e) && !hit(o + 3, e)) ms.push(mk(sq, o + 2, 0, 3));
        }
      }
    } else {
      const a = ty === R ? 4 : 0;
      const z = ty === B ? 4 : 8;
      for (let i = a; i < z; i++) {
        const d = ALL[i];
        let t = sq + d;
        while (!(t & 0x88)) {
          const c = bd[t];
          if (c) {
            if ((c & 8) !== side) ms.push(mk(sq, t));
            break;
          }
          if (!caps) ms.push(mk(sq, t));
          t += d;
        }
      }
    }
  }
  return ms;
}

const wf = new Int8Array(8);
const bf = new Int8Array(8);
function evaluate(): number {
  let a = mg;
  let b = eg;
  wf.fill(0);
  bf.fill(0);
  let wb = 0;
  let bb = 0;
  let safe = 0;
  const wk = kings[0];
  const bk = kings[1];
  for (let sq = 0; sq < 120; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const p = bd[sq];
    if (p === P) wf[sq & 7]++;
    else if (p === (P | 8)) bf[sq & 7]++;
  }
  for (let sq = 0; sq < 120; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const p = bd[sq];
    if (!p) continue;
    const w = p < 8;
    const s = w ? 1 : -1;
    const f = sq & 7;
    const ty = p & 7;
    if (ty === P) {
      const own = w ? wf : bf;
      if (own[f] > 1) {
        a -= 8 * s;
        b -= 14 * s;
      }
      if (!(f && own[f - 1]) && !(f < 7 && own[f + 1])) {
        a -= 12 * s;
        b -= 12 * s;
      }
      // prosti kmet
      let free = true;
      const dir = w ? 16 : -16;
      const foe = w ? P | 8 : P;
      for (let t = sq + dir; free && !(t & 0x88); t += dir) if (bd[t] === foe || (f && bd[t - 1] === foe) || (f < 7 && bd[t + 1] === foe)) free = false;
      if (free) {
        const r = w ? sq >> 4 : 7 - (sq >> 4);
        a += (PASS[r] >> 1) * s;
        b += PASS[r] * s;
      }
    } else if (ty === B || ty === R || ty === Q) {
      if (ty === B) w ? wb++ : bb++;
      let n = 0;
      const i0 = ty === R ? 4 : 0;
      const i1 = ty === B ? 4 : 8;
      for (let i = i0; i < i1; i++) for (let t = sq + ALL[i]; !(t & 0x88); t += ALL[i]) {
        n++;
        if (bd[t]) break;
      }
      a += (ty === Q ? n : n * 3) * s;
      b += (ty === Q ? n * 2 : n * 3) * s;
      if (ty === R) {
        if (!(w ? wf : bf)[f]) a += ((w ? bf : wf)[f] ? 10 : 22) * s;
      }
      const e = w ? bk : wk;
      const d = Math.max(Math.abs((sq >> 4) - (e >> 4)), Math.abs(f - (e & 7)));
      if (d < 4) safe += (4 - d) * (ty === Q ? 9 : 4) * s;
    } else if (ty === N) {
      const e = w ? bk : wk;
      const d = Math.max(Math.abs((sq >> 4) - (e >> 4)), Math.abs(f - (e & 7)));
      if (d < 4) safe += (4 - d) * 5 * s;
    } else if (ty === K && (sq >> 4 === (w ? 0 : 7))) {
      // kmečki ščit
      const u = w ? 16 : -16;
      for (const c of [-1, 0, 1]) {
        const t = sq + u + c;
        if (!(t & 0x88) && bd[t] === (P | (w ? 0 : 8))) a += 10 * s;
      }
    }
  }
  a += safe;
  if (wb > 1) {
    a += 28;
    b += 45;
  }
  if (bb > 1) {
    a -= 28;
    b -= 45;
  }
  const ph = Math.min(24, phase);
  let v = (a * ph + b * (24 - ph)) / 24;
  // zmagovalec v končnici potiska kralja v rob, da zna matirati tudi sam
  if (ph <= 8 && Math.abs(b) > 350) {
    const s = b > 0 ? 1 : -1;
    const l = s > 0 ? bk : wk;
    const cr = Math.abs((l >> 4) * 2 - 7) + Math.abs((l & 7) * 2 - 7);
    const dist = Math.abs((wk >> 4) - (bk >> 4)) + Math.abs((wk & 7) - (bk & 7));
    v += s * (cr * 6 + (14 - dist) * 5);
  }
  return (side ? -v : v) | 0;
}

const tick = () => {
  if ((++nodes & 1023) === 0 && performance.now() > stopAt) throw STOP;
};
const drawn = () => {
  if (half >= 100) return true;
  for (let i = hn - 2; i >= 0 && i >= hn - half; i -= 2) if (histA[i] === hA) return true;
  return false;
};

function order(ms: M[], tt: M): number[] {
  const k0 = killers[ply * 2];
  const k1 = killers[ply * 2 + 1];
  return ms.map((m) => {
    if (m === tt) return 1e9;
    const f = m & 127;
    const t = (m >> 7) & 127;
    const c = bd[t] & 7;
    let s = 0;
    if (c) s = 1e6 + VAL[c] * 16 - VAL[bd[f] & 7];
    else if (m >> 17 === 2) s = 1e6 + 1000;
    else if (m === k0) s = 9e5;
    else if (m === k1) s = 8e5;
    else s = history[(bd[f] << 7) | t];
    if ((m >> 14) & 7) s += ((m >> 14) & 7) === Q ? 2e6 : -1e6;
    return s;
  });
}
const pick = (ms: M[], sc: number[], i: number) => {
  let b = i;
  for (let j = i + 1; j < ms.length; j++) if (sc[j] > sc[b]) b = j;
  if (b !== i) {
    const m = ms[i];
    ms[i] = ms[b];
    ms[b] = m;
    const s = sc[i];
    sc[i] = sc[b];
    sc[b] = s;
  }
  return ms[i];
};

function quiet(a: number, b: number, d: number): number {
  tick();
  const chk = d > -3 && checked();
  let best = -INF;
  if (!chk) {
    best = evaluate();
    if (best >= b || d < -10) return best;
    if (best > a) a = best;
  }
  const ms = gen(!chk);
  const sc = order(ms, 0);
  let n = 0;
  for (let i = 0; i < ms.length; i++) {
    const m = pick(ms, sc, i);
    if (!chk && !((m >> 14) & 7)) {
      const c = bd[(m >> 7) & 127] & 7;
      if (best + VAL[c || P] + 180 < a) continue;
    }
    if (!make(m)) continue;
    n++;
    const v = -quiet(-b, -a, d - 1);
    unmake();
    if (v > best) best = v;
    if (v > a) a = v;
    if (a >= b) break;
  }
  if (chk && !n) return -MATE + ply;
  return best;
}

function search(d: number, a: number, b: number, nul: boolean): number {
  if (drawn()) return 0;
  const chk = checked();
  if (chk) d++;
  if (d <= 0) return exact ? (tick(), checked() && !hasMove() ? -MATE + ply : 0) : quiet(a, b, 0);
  tick();
  if (ply > 90) return evaluate();
  const pv = b - a > 1;
  const slot = (hA >>> 0) & (TT - 1);
  let tt = 0;
  if (tA[slot] === hB) {
    tt = tMove[slot];
    if (!pv && tDepth[slot] >= d) {
      let s = tScore[slot];
      if (s > MATE - 200) s -= ply;
      else if (s < -MATE + 200) s += ply;
      const fl = tFlag[slot];
      if (fl === 0 || (fl === 1 && s >= b) || (fl === 2 && s <= a)) return s;
    }
  }
  if (!exact && !pv && !chk && b < MATE - 200) {
    const ev = evaluate();
    if (d <= 3 && ev - 110 * d >= b) return ev;
    if (nul && d >= 3 && ev >= b && phase > 4) {
      const oe = ep;
      const a0 = hA;
      const b0 = hB;
      histA[hn++] = hA;
      hA ^= ZE[ep] ^ ZE[128] ^ SIDEA;
      hB ^= SIDEB;
      ep = 128;
      side ^= 8;
      ply++;
      const v = -search(d - 3 - (d > 6 ? 1 : 0), -b, -b + 1, false);
      ply--;
      side ^= 8;
      ep = oe;
      hA = a0;
      hB = b0;
      hn--;
      if (v >= b) return v > MATE - 200 ? b : v;
    }
  }
  const ms = gen(false);
  const sc = order(ms, tt);
  const a0 = a;
  let best = -INF;
  let bm = 0;
  let n = 0;
  for (let i = 0; i < ms.length; i++) {
    const m = pick(ms, sc, i);
    const f = m & 127;
    const t = (m >> 7) & 127;
    const cap = !!bd[t] || m >> 17 === 2 || (m >> 14) & 7;
    const pc = bd[f];
    if (!make(m)) continue;
    n++;
    let v: number;
    if (n === 1) v = -search(d - 1, -b, -a, true);
    else {
      let r = 0;
      if (!exact && d >= 3 && n > 3 && !cap && !chk) r = n > 10 ? 2 : 1;
      v = -search(d - 1 - r, -a - 1, -a, true);
      if (v > a && r) v = -search(d - 1, -a - 1, -a, true);
      if (v > a && v < b) v = -search(d - 1, -b, -a, true);
    }
    unmake();
    if (v > best) {
      best = v;
      bm = m;
    }
    if (v > a) a = v;
    if (a >= b) {
      if (!cap) {
        if (killers[ply * 2] !== m) {
          killers[ply * 2 + 1] = killers[ply * 2];
          killers[ply * 2] = m;
        }
        const h = (pc << 7) | t;
        history[h] = Math.min(7e5, history[h] + d * d);
      }
      break;
    }
  }
  if (!n) return chk ? -MATE + ply : 0;
  let s = best;
  if (s > MATE - 200) s += ply;
  else if (s < -MATE + 200) s -= ply;
  tA[slot] = hB;
  tMove[slot] = bm;
  tScore[slot] = s;
  tDepth[slot] = d;
  tFlag[slot] = best >= b ? 1 : best <= a0 ? 2 : 0;
  return best;
}
function hasMove(): boolean {
  for (const m of gen(false))
    if (make(m)) {
      unmake();
      return true;
    }
  return false;
}

export interface Uci {
  f: number;
  t: number;
  promo?: string;
}
const sq64 = (s: number) => ((s >> 4) << 3) | (s & 7);
export const toUci = (m: M): Uci => {
  const pr = (m >> 14) & 7;
  return { f: sq64(m & 127), t: sq64((m >> 7) & 127), ...(pr ? { promo: NAMES[pr] } : {}) };
};
export interface Line extends Uci {
  s: number;
}
export interface Ask {
  /** zgodovina partije zaradi ponavljanja */
  past?: ChessState[];
  ms?: number;
  depth?: number;
  /** oceni vse poteze natančno (za šibkejše rivale in za namig) */
  all?: boolean;
  /** brez bližnjic: zanesljivo iskanje mata */
  exact?: boolean;
  /** dovoljene poteze, na primer pri čarobnem šahu; tudi skoki, ki jih pravila sicer ne poznajo */
  only?: Uci[];
}
export interface Answer {
  lines: Line[];
  depth: number;
  nodes: number;
  pv: Uci[];
}

export function think(s: ChessState, q: Ask): Answer {
  load(s, q.past);
  if (exact || q.exact) tA.fill(0); // natančno iskanje ne deli tabele z običajnim
  exact = !!q.exact;
  nodes = 0;
  killers.fill(0);
  for (let i = 0; i < history.length; i++) history[i] >>= 3;
  stopAt = performance.now() + (q.ms ?? 1000);
  let roots: M[] = [];
  const pool = gen(false);
  const cand = q.only
    ? q.only.map((u) => {
        const f = ((u.f >> 3) << 4) | (u.f & 7);
        const t = ((u.t >> 3) << 4) | (u.t & 7);
        const pr = u.promo ? CODE[u.promo.toLowerCase()] : 0;
        return pool.find((m) => (m & 127) === f && ((m >> 7) & 127) === t && ((m >> 14) & 7) === pr) ?? mk(f, t, pr);
      })
    : pool;
  for (const m of cand)
    if (make(m)) {
      unmake();
      roots.push(m);
    }
  let lines: Line[] = roots.map((m) => ({ ...toUci(m), s: 0 }));
  let done = 0;
  const base = { sp, hn };
  const sc0 = order(roots, 0);
  roots = roots.map((m, i) => [m, sc0[i]] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  try {
    for (let d = 1; d <= (q.depth ?? 60); d++) {
      let a = -INF;
      const got: [M, number][] = [];
      for (const m of roots) {
        make(m);
        let v: number;
        if (q.all || !got.length) v = -search(d - 1, -INF, q.all ? INF : -a, true);
        else {
          v = -search(d - 1, -a - 1, -a, true);
          if (v > a) v = -search(d - 1, -INF, -a, true);
        }
        unmake();
        got.push([m, !q.all && got.length && v <= a ? -INF + 1 : v]);
        if (v > a) {
          a = v;
          if (!q.all && done) {
            // najboljša poteza velja tudi, če se čas izteče sredi globine
            lines = [{ ...toUci(m), s: v }, ...lines.filter((l) => l.f !== toUci(m).f || l.t !== toUci(m).t || l.promo !== toUci(m).promo)];
          }
        }
      }
      // urejanje je stabilno: neprimerjane poteze ostanejo v vrstnem redu
      got.sort((x, y) => y[1] - x[1]);
      roots = got.map((x) => x[0]);
      lines = got.map(([m, v]) => ({ ...toUci(m), s: v }));
      done = d;
      if (Math.abs(a) > MATE - 200 && MATE - Math.abs(a) <= d) break;
      if (roots.length === 1 && !q.all && d > 4) break;
    }
  } catch (e) {
    if (e !== STOP) throw e;
    // povrni ploščo po prekinitvi
    sp = base.sp;
    hn = base.hn;
  }
  // glavna varianta iz tabele položajev
  load(s, q.past);
  const pv: Uci[] = [];
  let m = roots.find((r) => lines[0] && toUci(r).f === lines[0].f && toUci(r).t === lines[0].t && toUci(r).promo === lines[0].promo) ?? 0;
  while (m && pv.length < 6) {
    if (!make(m)) break;
    pv.push(toUci(m));
    const slot = (hA >>> 0) & (TT - 1);
    const next = tA[slot] === hB ? tMove[slot] : 0;
    m = next && gen(false).includes(next) ? next : 0;
  }
  return { lines, depth: done, nodes, pv };
}

export function perft(s: ChessState, d: number): number {
  load(s);
  const go = (n: number): number => {
    if (!n) return 1;
    let c = 0;
    for (const m of gen(false))
      if (make(m)) {
        c += go(n - 1);
        unmake();
      }
    return c;
  };
  return go(d);
}

export function fromFen(f: string): ChessState {
  const [pos, t, c, e, hm, fm] = f.split(' ');
  const b = Array<string>(64).fill('.');
  pos.split('/').forEach((row, i) => {
    let x = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') x += +ch;
      else b[(7 - i) * 8 + x++] = ch;
    }
  });
  const cr = (c?.includes('K') ? 1 : 0) | (c?.includes('Q') ? 2 : 0) | (c?.includes('k') ? 4 : 0) | (c?.includes('q') ? 8 : 0);
  return { b, t: t as 'w' | 'b', cr, ep: !e || e === '-' ? -1 : (+e[1] - 1) * 8 + e.charCodeAt(0) - 97, hm: +(hm || 0), fm: +(fm || 1) };
}
export function toFen(s: ChessState): string {
  let o = '';
  for (let r = 7; r >= 0; r--) {
    let n = 0;
    for (let c = 0; c < 8; c++) {
      const p = s.b[r * 8 + c];
      if (p === '.') n++;
      else {
        o += (n || '') + p;
        n = 0;
      }
    }
    o += (n || '') + (r ? '/' : '');
  }
  const cr = ['K', 'Q', 'k', 'q'].filter((_x, i) => s.cr & (1 << i)).join('') || '-';
  return `${o} ${s.t} ${cr} ${s.ep < 0 ? '-' : 'abcdefgh'[s.ep & 7] + ((s.ep >> 3) + 1)}`;
}
