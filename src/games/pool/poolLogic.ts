export type PoolStyle = 'cue' | 'foot';
export type BallGroup = 'solid' | 'stripe' | null;

export const TABLE_L = 254;
export const TABLE_W = 127;

export interface PoolBall {
  n: number; // 0 = cue, 1-7 = solid, 8 = eight, 9-15 = stripe
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** vrtenje naprej/nazaj, izraženo kot hitrost, s katero bi se krogla kotalila brez drsenja */
  rx: number;
  ry: number;
  /** stransko vrtenje: plus je desno, gledano v smeri udarca */
  s: number;
  in: boolean;
  sink: number;
  px: number;
  py: number;
}

export interface PoolPlayer {
  name: string;
  ai: boolean;
  group: BallGroup;
}

/** Kam palica zadene belo: x levo/desno, y spodaj/zgoraj, vse od -1 do 1. */
export interface Spin {
  x: number;
  y: number;
}
export const NO_SPIN: Spin = { x: 0, y: 0 };

type Seg = [number, number, number, number];
export interface PoolParams {
  br: number;
  /** polmer, v katerem krogla pade */
  pr: number;
  fric: number;
  slide: number;
  maxV: number;
  /** odprtina: od vogala po robu in polovica srednje */
  corner: number;
  side: number;
  pockets: [number, number][];
  rails: Seg[];
}

export interface ShotInfo {
  first: number | null;
  potted: number[];
  power: number;
}

export interface StepEvents {
  clacks: number[];
  cushions: number[];
  potted: number[];
}

/** Robovi mize: šest ravnih odbojev in poševne čeljusti ob vsaki luknji. */
function buildRails(c: number, m: number): Seg[] {
  const L = TABLE_L;
  const W = TABLE_W;
  const out: Seg[] = [];
  const cx = 0.6 * 7;
  const cy = 0.8 * 7;
  for (const [y, o] of [[0, -1], [W, 1]] as const) {
    out.push([c, y, L / 2 - m, y], [L / 2 + m, y, L - c, y]);
    out.push([c, y, c - cx, y + o * cy], [L - c, y, L - c + cx, y + o * cy]);
    out.push([L / 2 - m, y, L / 2 - m + 1.6, y + o * 7], [L / 2 + m, y, L / 2 + m - 1.6, y + o * 7]);
  }
  for (const [x, o] of [[0, -1], [L, 1]] as const) {
    out.push([x, c, x, W - c]);
    out.push([x, c, x + o * cy, c - cx], [x, W - c, x + o * cy, W - c + cx]);
  }
  return out;
}

function makeParams(foot: boolean): PoolParams {
  const corner = foot ? 12.8 : 9.6;
  const side = foot ? 9.8 : 7.3;
  const k = foot ? 1.2 : 0.7;
  const d = foot ? 4.6 : 3.6;
  return {
    br: foot ? 4.15 : 3.05,
    pr: foot ? 7.5 : 5.7,
    fric: foot ? 42 : 21,
    slide: foot ? 240 : 105,
    maxV: foot ? 500 : 740,
    corner,
    side,
    pockets: [
      [-k, -k],
      [TABLE_L / 2, -d],
      [TABLE_L + k, -k],
      [-k, TABLE_W + k],
      [TABLE_L / 2, TABLE_W + d],
      [TABLE_L + k, TABLE_W + k],
    ],
    rails: buildRails(corner, side),
  };
}
const PARAMS: Record<PoolStyle, PoolParams> = { cue: makeParams(false), foot: makeParams(true) };
export const getPoolParams = (style: PoolStyle): PoolParams => PARAMS[style];

export const makeBall = (n: number, x: number, y: number): PoolBall => ({ n, x, y, vx: 0, vy: 0, rx: 0, ry: 0, s: 0, in: false, sink: 0, px: 0, py: 0 });

/** Udarec s palico: višje kot zadeneš, bolj se bela kotali naprej, nižje jo vrne nazaj. */
/** Drsnik ni linearen: spodnja polovica je namenjena nežnim udarcem. */
const POW = 1.5;
export const speedOf = (power: number, params: PoolParams): number => Math.pow(Math.max(0.04, power), POW) * params.maxV;
const powerFor = (v: number, params: PoolParams): number => Math.max(0.16, Math.min(0.95, Math.pow(v / params.maxV, 1 / POW)));

export function strike(cb: PoolBall, angle: number, power: number, spin: Spin, params: PoolParams): void {
  const v = speedOf(power, params);
  cb.vx = Math.cos(angle) * v;
  cb.vy = Math.sin(angle) * v;
  cb.rx = cb.vx * spin.y * 1.25;
  cb.ry = cb.vy * spin.y * 1.25;
  cb.s = v * spin.x * 1.1;
}

export function typeOfBall(n: number): 'cue' | 'eight' | 'solid' | 'stripe' {
  if (n === 0) return 'cue';
  if (n === 8 || n >= 20) return 'eight'; // 20 in več: črne ovire v trik udarcih
  return n < 8 ? 'solid' : 'stripe';
}

export function createRack(style: PoolStyle): PoolBall[] {
  const { br } = getPoolParams(style);
  const balls: PoolBall[] = [
    makeBall(0, TABLE_L * 0.25, TABLE_W / 2),
  ];

  // Standard 8-ball triangle: 8 in center (index 4), solid & stripe on opposite back corners
  const solids = [1, 2, 3, 4, 5, 6, 7];
  const stripes = [9, 10, 11, 12, 13, 14, 15];
  const order = [
    solids[0],
    stripes[0],
    solids[1],
    stripes[1],
    8,
    solids[2],
    solids[3],
    stripes[2],
    solids[4],
    stripes[3],
    stripes[4],
    solids[5],
    stripes[5],
    solids[6],
    stripes[6],
  ];

  const sp = br * 2.04;
  const rx = TABLE_L * 0.72;
  const ry = TABLE_W / 2;
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const x = rx + row * sp * 0.866;
      const y = ry + (col - row / 2) * sp;
      balls.push(makeBall(order[k++], x, y));
    }
  }
  return balls;
}

export function remainingInGroup(balls: PoolBall[], g: BallGroup): number {
  if (!g) return 7;
  return balls.filter((b) => !b.in && typeOfBall(b.n) === g).length;
}

export function placeBallFree(balls: PoolBall[], b: PoolBall, br: number): void {
  for (let k = 0; k < 200; k++) {
    const overlap = balls.some((o) => o !== b && !o.in && Math.hypot(o.x - b.x, o.y - b.y) < br * 2.08);
    if (!overlap) return;
    b.x = Math.max(br, Math.min(TABLE_L - br, b.x + (Math.random() - 0.5) * br * 2.5));
    b.y = Math.max(br, Math.min(TABLE_W - br, b.y + (Math.random() - 0.5) * br * 2.5));
  }
}

export function isAnyMoving(balls: PoolBall[]): boolean {
  return balls.some((b) => !b.in && (b.vx !== 0 || b.vy !== 0 || b.rx !== 0 || b.ry !== 0));
}

export function stepPoolPhysics(balls: PoolBall[], params: PoolParams, dt: number, shotInfo: ShotInfo | null): StepEvents {
  const { br, pr, fric, slide, pockets, rails } = params;
  const ev: StepEvents = { clacks: [], cushions: [], potted: [] };

  const pocketBall = (b: PoolBall, px: number, py: number) => {
    b.in = true;
    b.sink = 0;
    b.px = px;
    b.py = py;
    b.vx = b.vy = b.rx = b.ry = b.s = 0;
    ev.potted.push(b.n);
    if (shotInfo) shotInfo.potted.push(b.n);
  };

  for (const b of balls) {
    if (b.in) {
      if (b.sink < 1) b.sink = Math.min(1, b.sink + dt * 3.2);
      continue;
    }
    if (b.vx === 0 && b.vy === 0 && b.rx === 0 && b.ry === 0) continue;

    // drsenje po suknu: trenje počasi izenači vrtenje in gibanje
    const ux = b.vx - b.rx;
    const uy = b.vy - b.ry;
    const u = Math.hypot(ux, uy);
    if (u > 0.01) {
      const dv = Math.min(slide * dt, (u * 2) / 7);
      b.vx -= (ux / u) * dv;
      b.vy -= (uy / u) * dv;
      b.rx += (ux / u) * dv * 2.5;
      b.ry += (uy / u) * dv * 2.5;
    }
    const sp = Math.hypot(b.vx, b.vy);
    if (u < 3) {
      const ns = sp - fric * dt;
      if (ns < 1.3) {
        b.vx = b.vy = b.rx = b.ry = b.s = 0;
        continue;
      }
      b.vx *= ns / sp;
      b.vy *= ns / sp;
      b.rx = b.vx;
      b.ry = b.vy;
    }
    if (b.s) b.s = Math.abs(b.s) < 1 ? 0 : b.s - Math.sign(b.s) * Math.min(Math.abs(b.s), 45 * dt);
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // luknje in odboji zanimajo samo krogle blizu roba
    if (b.x > br + 1 && b.x < TABLE_L - br - 1 && b.y > br + 1 && b.y < TABLE_W - br - 1) continue;
    for (const [px, py] of pockets) {
      if (Math.hypot(b.x - px, b.y - py) < pr) {
        pocketBall(b, px, py);
        break;
      }
    }
    if (b.in) continue;
    for (const [x0, y0, x1, y1] of rails) {
      const ex = x1 - x0;
      const ey = y1 - y0;
      const t = Math.max(0, Math.min(1, ((b.x - x0) * ex + (b.y - y0) * ey) / (ex * ex + ey * ey)));
      const nx0 = b.x - x0 - ex * t;
      const ny0 = b.y - y0 - ey * t;
      const d = Math.hypot(nx0, ny0);
      if (d >= br || d < 1e-6) continue;
      const nx = nx0 / d;
      const ny = ny0 / d;
      b.x += nx * (br - d);
      b.y += ny * (br - d);
      const vn = b.vx * nx + b.vy * ny;
      if (vn >= 0) continue;
      ev.cushions.push(-vn);
      const tx = -ny;
      const ty = nx;
      const vt = b.vx * tx + b.vy * ty;
      const slip = vt + b.s;
      const lim = 0.25 * -vn;
      const dvt = Math.max(-lim, Math.min(lim, (-slip * 2) / 7));
      const vn2 = -vn * 0.82;
      const vt2 = vt + dvt;
      b.vx = nx * vn2 + tx * vt2;
      b.vy = ny * vn2 + ty * vt2;
      b.s = (b.s + 2.5 * dvt) * 0.8;
      const rt = b.rx * tx + b.ry * ty;
      b.rx = nx * vn2 * 0.2 + tx * rt;
      b.ry = ny * vn2 * 0.2 + ty * rt;
    }
    if (b.x < -9 || b.x > TABLE_L + 9 || b.y < -9 || b.y > TABLE_W + 9) {
      const p = pockets.reduce((m, q) => (Math.hypot(b.x - q[0], b.y - q[1]) < Math.hypot(b.x - m[0], b.y - m[1]) ? q : m));
      pocketBall(b, p[0], p[1]);
    }
  }

  // trki krogel: hitrost se prenese po zvezni črti, vrtenje vsaka obdrži (zato bela sledi ali se vrne)
  const min = br * 2;
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.in) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.in) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || d2 < 0.0001) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      const ov = (min - d) / 2;
      a.x -= nx * ov;
      a.y -= ny * ov;
      b.x += nx * ov;
      b.y += ny * ov;
      const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rv <= 0) continue;
      const imp = (rv * 1.95) / 2;
      a.vx -= imp * nx;
      a.vy -= imp * ny;
      b.vx += imp * nx;
      b.vy += imp * ny;
      ev.clacks.push(rv);
      if (shotInfo && shotInfo.first == null) {
        if (a.n === 0) shotInfo.first = b.n;
        else if (b.n === 0) shotInfo.first = a.n;
      }
    }
  }
  return ev;
}

/** Pot bele po trku za prikaz med merjenjem: kratka, da ostane izziv. */
export function previewCue(balls: PoolBall[], angle: number, power: number, spin: Spin, params: PoolParams, maxLen: number): [number, number][] {
  const sim = balls.map((b) => ({ ...b }));
  strike(sim[0], angle, power, spin, params);
  const info: ShotInfo = { first: null, potted: [], power };
  const path: [number, number][] = [];
  let len = 0;
  for (let i = 0; i < 1200 && len < maxLen; i++) {
    stepPoolPhysics(sim, params, 1 / 240, info);
    const c = sim[0];
    if (c.in) break;
    if (info.first == null) continue;
    const l = path[path.length - 1];
    if (l) len += Math.hypot(c.x - l[0], c.y - l[1]);
    path.push([c.x, c.y]);
    if (c.vx === 0 && c.vy === 0 && c.rx === 0) break;
  }
  return path;
}

export interface SettleResult {
  nextTurn: number;
  ballInHand: boolean;
  foul: boolean;
  messageSl?: string;
  messageEn?: string;
  winner?: number;
  winReasonSl?: string;
  winReasonEn?: string;
}

export function settlePoolShot(
  balls: PoolBall[],
  players: PoolPlayer[],
  turn: number,
  isBreak: boolean,
  shotInfo: ShotInfo,
  br: number
): SettleResult {
  const P = players[turn];
  const O = players[1 - turn];
  const potted = shotInfo.potted;
  const cuePot = potted.includes(0);
  const eightPot = potted.includes(8);

  let foul = false;
  let whySl = '';
  let whyEn = '';

  if (cuePot) {
    foul = true;
    whySl = 'Bela je padla v luknjo';
    whyEn = 'The cue ball dropped';
  } else if (shotInfo.first == null) {
    foul = true;
    whySl = 'Nobena krogla ni zadeta';
    whyEn = 'No ball was hit';
  } else if (P.group) {
    const ft = typeOfBall(shotInfo.first);
    const clearedBefore = remainingInGroup(balls, P.group) + potted.filter((n) => typeOfBall(n) === P.group).length === 0;
    if (ft !== P.group && !(clearedBefore && ft === 'eight')) {
      foul = true;
      whySl = 'Najprej zadeta napačna krogla';
      whyEn = 'Wrong ball hit first';
    }
  } else if (typeOfBall(shotInfo.first) === 'eight' && !isBreak) {
    foul = true;
    whySl = 'Najprej zadeta osmica';
    whyEn = 'The 8 was hit first';
  }

  if (eightPot) {
    const clearedBefore =
      !!P.group && remainingInGroup(balls, P.group) === 0 && !potted.some((n) => typeOfBall(n) === P.group);
    const wins = !isBreak && clearedBefore && !foul;
    if (isBreak && !cuePot) {
      // Respot 8-ball on the break
      const b8 = balls.find((x) => x.n === 8);
      if (b8) {
        b8.in = false;
        b8.sink = 0;
        b8.x = TABLE_L * 0.72;
        b8.y = TABLE_W / 2;
        placeBallFree(balls, b8, br);
      }
      return {
        nextTurn: turn,
        ballInHand: false,
        foul: false,
        messageSl: 'Osmica gre nazaj na mizo',
        messageEn: 'The 8 goes back on the table',
      };
    }
    return {
      nextTurn: wins ? turn : 1 - turn,
      ballInHand: false,
      foul,
      winner: wins ? turn : 1 - turn,
      winReasonSl: wins ? `${P.name} potopi črno 8-ko!` : `${P.name} prehitro potopi 8-ko.`,
      winReasonEn: wins ? `${P.name} sinks the 8-ball!` : `${P.name} potted the 8-ball too early.`,
    };
  }

  let assignSl: string | undefined;
  let assignEn: string | undefined;
  const nonCue = potted.filter((n) => n !== 0 && n !== 8);
  if (!P.group && !foul && nonCue.length > 0 && !isBreak) {
    const g = typeOfBall(nonCue[0]) as 'solid' | 'stripe';
    P.group = g;
    O.group = g === 'solid' ? 'stripe' : 'solid';
    assignSl = `${P.name}: ${g === 'solid' ? 'polne krogle' : 'črtaste krogle'}`;
    assignEn = `${P.name}: ${g === 'solid' ? 'solids' : 'stripes'}`;
  }

  const ownPot = P.group ? potted.some((n) => typeOfBall(n) === P.group) : nonCue.length > 0;

  if (cuePot) {
    const cb = balls[0];
    cb.in = false;
    cb.sink = 0;
    cb.vx = cb.vy = cb.rx = cb.ry = cb.s = 0;
    cb.x = TABLE_L * 0.25;
    cb.y = TABLE_W / 2;
    placeBallFree(balls, cb, br);
  }

  if (foul) {
    return {
      nextTurn: 1 - turn,
      ballInHand: true,
      foul: true,
      messageSl: whySl,
      messageEn: whyEn,
    };
  }

  return {
    nextTurn: ownPot ? turn : 1 - turn,
    ballInHand: false,
    foul: false,
    messageSl: assignSl,
    messageEn: assignEn,
  };
}

export function rayCastAim(balls: PoolBall[], aim: number, br: number): { t: number; ball: PoolBall | null } {
  const cb = balls[0];
  const dx = Math.cos(aim);
  const dy = Math.sin(aim);
  let tmin = 1e9;
  let hit: PoolBall | null = null;

  for (const b of balls) {
    if (b.in || b.n === 0) continue;
    const fx = b.x - cb.x;
    const fy = b.y - cb.y;
    const tc = fx * dx + fy * dy;
    if (tc < 0) continue;
    const d2 = fx * fx + fy * fy - tc * tc;
    const rr2 = 4 * br * br;
    if (d2 > rr2) continue;
    const t = tc - Math.sqrt(rr2 - d2);
    if (t < tmin) {
      tmin = t;
      hit = b;
    }
  }

  const twx = dx > 0 ? (TABLE_L - br - cb.x) / dx : dx < 0 ? (br - cb.x) / dx : 1e9;
  const twy = dy > 0 ? (TABLE_W - br - cb.y) / dy : dy < 0 ? (br - cb.y) / dy : 1e9;
  const tw = Math.min(twx, twy);
  if (tw < tmin) return { t: Math.max(0, tw), ball: null };
  return { t: Math.max(0, tmin), ball: hit };
}

function segClear(
  balls: PoolBall[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  ignore: PoolBall[],
  rad: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  for (const o of balls) {
    if (o.in || ignore.includes(o)) continue;
    const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.y - ay) * dy) / l2));
    if (Math.hypot(ax + dx * t - o.x, ay + dy * t - o.y) < rad) return false;
  }
  return true;
}

/** Korak fizike je na vseh napravah enak, zato ima isti udarec povsod isti izid. */
export const POOL_STEP = 1 / 360;

export interface AiShot {
  score: number;
  angle: number;
  pw: number;
  spin?: Spin;
}

function aiCandidates(balls: PoolBall[], group: BallGroup, params: PoolParams, cx: number, cy: number): AiShot[] {
  const { br, pockets } = params;
  const cb = balls[0];
  const cleared = group ? remainingInGroup(balls, group) === 0 : false;
  const own = balls.filter(
    (b) => !b.in && b.n !== 0 && (group ? typeOfBall(b.n) === group || (cleared && b.n === 8) : b.n !== 8)
  );
  const out: AiShot[] = [];
  for (const t of own) {
    for (const [px, py] of pockets) {
      const tx = Math.max(2, Math.min(TABLE_L - 2, px));
      const ty = Math.max(2, Math.min(TABLE_W - 2, py));
      const ux = tx - t.x;
      const uy = ty - t.y;
      const ud = Math.hypot(ux, uy);
      if (ud < 1) continue;
      const gx = t.x - (ux / ud) * br * 2;
      const gy = t.y - (uy / ud) * br * 2;
      const ax = gx - cx;
      const ay = gy - cy;
      const ad = Math.hypot(ax, ay);
      if (ad < 1) continue;
      const cut = Math.acos(Math.max(-1, Math.min(1, (ax * ux + ay * uy) / (ad * ud))));
      if (cut > 1.28) continue;
      if (!segClear(balls, cx, cy, gx, gy, [cb, t], br * 1.95)) continue;
      if (!segClear(balls, t.x, t.y, tx, ty, [t, cb], br * 1.95)) continue;
      const score = Math.cos(cut) * 3 - ad / TABLE_L - (ud / TABLE_L) * 1.2;
      const vo = Math.sqrt(2 * params.fric * ud) * 1.4 + 28;
      const vc = Math.sqrt((vo / Math.max(0.35, Math.cos(cut))) ** 2 + 2 * params.fric * ad) * 1.12;
      const pw = powerFor(vc, params);
      out.push({ score, angle: Math.atan2(ay, ax), pw });
    }
  }
  if (!out.length && own.length) {
    own.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
    for (const n of own.slice(0, 3)) out.push({ score: -9, angle: Math.atan2(n.y - cy, n.x - cx), pw: 0.5 });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Hitra ocena položaja brez poskusa udarca (za postavitev bele krogle). */
export function findBestAiShot(balls: PoolBall[], group: BallGroup, params: PoolParams, cx: number, cy: number): AiShot {
  return aiCandidates(balls, group, params, cx, cy)[0] || { score: -10, angle: 0, pw: 0.6 };
}

/** AI najprej v mislih odigra nekaj udarcev in izbere tistega, ki ne potopi 8-ke ali bele. `depth` = koliko jih preveri. */
export function planAiShot(
  balls: PoolBall[],
  players: PoolPlayer[],
  turn: number,
  isBreak: boolean,
  params: PoolParams,
  depth: number,
  err: number
): AiShot {
  const cb = balls[0];
  const group = players[turn].group;
  const base = aiCandidates(balls, group, params, cb.x, cb.y);
  if (!base.length) return { score: -10, angle: 0, pw: 0.6 };
  if (isBreak) return { ...base[0], angle: Math.atan2(TABLE_W / 2 - cb.y, TABLE_L * 0.72 - cb.x), pw: 0.92 };
  const tries: AiShot[] = [];
  const last = !!group && remainingInGroup(balls, group) === 0;
  for (const c of base.slice(0, depth)) {
    tries.push(c);
    if (depth > 3 || last) for (const k of [0.85, 1.22]) tries.push({ ...c, pw: Math.max(0.14, Math.min(0.95, c.pw * k)) });
    // mojster belo ustavi ali vrne, da ne pade za kroglo in da ima naslednji lep udarec
    if (depth > 4) for (const y of [-0.45, 0.35]) tries.push({ ...c, spin: { x: 0, y } });
  }
  if (base[0].score < -5 && depth > 3) for (const d of [-0.05, -0.02, 0.02, 0.05]) tries.push({ ...base[0], angle: base[0].angle + d });
  let best = tries[0];
  let bs = -1e9;
  const cleared = !!group && remainingInGroup(balls, group) === 0;
  const b8 = balls.find((b) => b.n === 8);
  for (const c of tries) {
    let v = c.score;
    // tudi malo zgrešen udarec ne sme podariti partije
    for (const off of [0, -err, err]) {
      const sim = balls.map((b) => ({ ...b }));
      const ps = players.map((x) => ({ ...x }));
      const info: ShotInfo = { first: null, potted: [], power: c.pw };
      strike(sim[0], c.angle + off, c.pw, c.spin ?? NO_SPIN, params);
      let n = 0;
      do stepPoolPhysics(sim, params, 1 / 240, info);
      while (isAnyMoving(sim) && ++n < 3400);
      const r = settlePoolShot(sim, ps, turn, false, info, params.br);
      const w = off ? 0.5 : 1;
      if (r.winner === turn) v += 100 * w;
      else if (r.winner !== undefined) v -= 120 * w;
      else if (r.foul) v -= 12 * w;
      else if (r.nextTurn === turn) {
        v += 8 * w;
        if (depth > 4 && !off) v += Math.max(-2, findBestAiShot(sim, ps[turn].group, params, sim[0].x, sim[0].y).score);
      }
      const e = sim.find((b) => b.n === 8);
      if (!cleared && b8 && e && !e.in && Math.hypot(e.x - b8.x, e.y - b8.y) > 4) v -= 3 * w;
    }
    if (v > bs) {
      bs = v;
      best = c;
    }
  }
  return best;
}

export function aimAtNearestTarget(balls: PoolBall[], group: BallGroup): number {
  const cb = balls[0];
  const cleared = group ? remainingInGroup(balls, group) === 0 : false;
  const targets = balls.filter(
    (b) => !b.in && b.n !== 0 && (group ? typeOfBall(b.n) === group || (cleared && b.n === 8) : b.n !== 8)
  );
  if (!targets.length) return 0;
  targets.sort((a, b) => Math.hypot(a.x - cb.x, a.y - cb.y) - Math.hypot(b.x - cb.x, b.y - cb.y));
  return Math.atan2(targets[0].y - cb.y, targets[0].x - cb.x);
}

/** Luknja, v katero bi šla zadeta krogla, če jo igralec zdaj udari. */
export function pocketInLine(balls: PoolBall[], target: PoolBall, nx: number, ny: number, params: PoolParams): number {
  let best = -1;
  let bd = 1e9;
  params.pockets.forEach(([px, py], i) => {
    const tx = Math.max(2, Math.min(TABLE_L - 2, px));
    const ty = Math.max(2, Math.min(TABLE_W - 2, py));
    const dx = tx - target.x;
    const dy = ty - target.y;
    const along = dx * nx + dy * ny;
    if (along <= 0 || along > bd) return;
    const side = i % 3 === 1;
    // srednja luknja sprejme samo dovolj raven udarec
    if (side && Math.abs(ny) < 0.5) return;
    if (Math.abs(dx * ny - dy * nx) > params.br * (side ? 0.85 : 1.05)) return;
    if (!segClear(balls, target.x, target.y, tx, ty, [target, balls[0]], params.br * 1.95)) return;
    bd = along;
    best = i;
  });
  return best;
}

/** Ko igralec spusti prst tik ob pravi smeri, jo rahlo poravnamo. */
export function snapAim(balls: PoolBall[], group: BallGroup, params: PoolParams, aim: number): number {
  let best = aim;
  let bd = 0.0105;
  for (const c of aiCandidates(balls, group, params, balls[0].x, balls[0].y)) {
    if (c.score < -5) continue;
    const d = Math.abs(Math.atan2(Math.sin(c.angle - aim), Math.cos(c.angle - aim)));
    if (d < bd) {
      bd = d;
      best = c.angle;
    }
  }
  return best;
}
