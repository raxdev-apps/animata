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

export interface PoolParams {
  br: number;
  pr: number;
  fric: number;
  maxV: number;
  pockets: [number, number][];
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

export function getPoolParams(style: PoolStyle): PoolParams {
  const foot = style === 'foot';
  const br = foot ? 4.15 : 3.05;
  const pr = foot ? 7.6 : 6.1;
  return {
    br,
    pr,
    fric: foot ? 44 : 33,
    maxV: foot ? 310 : 395,
    pockets: [
      [1.2, 1.2],
      [TABLE_L / 2, -1.6],
      [TABLE_L - 1.2, 1.2],
      [1.2, TABLE_W - 1.2],
      [TABLE_L / 2, TABLE_W + 1.6],
      [TABLE_L - 1.2, TABLE_W - 1.2],
    ],
  };
}

export function typeOfBall(n: number): 'cue' | 'eight' | 'solid' | 'stripe' {
  if (n === 0) return 'cue';
  if (n === 8) return 'eight';
  return n < 8 ? 'solid' : 'stripe';
}

export function createRack(style: PoolStyle): PoolBall[] {
  const { br } = getPoolParams(style);
  const balls: PoolBall[] = [
    { n: 0, x: TABLE_L * 0.25, y: TABLE_W / 2, vx: 0, vy: 0, in: false, sink: 0, px: 0, py: 0 },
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
      balls.push({
        n: order[k++],
        x,
        y,
        vx: 0,
        vy: 0,
        in: false,
        sink: 0,
        px: 0,
        py: 0,
      });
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
  return balls.some((b) => !b.in && (Math.abs(b.vx) > 0.1 || Math.abs(b.vy) > 0.1));
}

export function stepPoolPhysics(
  balls: PoolBall[],
  params: PoolParams,
  dt: number,
  shotInfo: ShotInfo | null
): StepEvents {
  const { br, pr, fric, pockets } = params;
  const ev: StepEvents = { clacks: [], cushions: [], potted: [] };

  const pocketBall = (b: PoolBall, px: number, py: number) => {
    b.in = true;
    b.sink = 0;
    b.px = px;
    b.py = py;
    b.vx = 0;
    b.vy = 0;
    ev.potted.push(b.n);
    if (shotInfo) shotInfo.potted.push(b.n);
  };

  for (const b of balls) {
    if (b.in) {
      if (b.sink < 1) b.sink = Math.min(1, b.sink + dt * 3.2);
      continue;
    }
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const ns = Math.max(0, sp - fric * dt);
      if (ns < 1.3) {
        b.vx = 0;
        b.vy = 0;
      } else {
        b.vx *= ns / sp;
        b.vy *= ns / sp;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }

    let near = false;
    for (const [px, py] of pockets) {
      const d = Math.hypot(b.x - px, b.y - py);
      if (d < pr) {
        pocketBall(b, px, py);
        near = true;
        break;
      }
      if (d < pr * 1.85) near = true;
    }
    if (b.in) continue;

    if (!near) {
      if (b.x < br) {
        b.x = br;
        if (b.vx < 0) {
          ev.cushions.push(-b.vx);
          b.vx = -b.vx * 0.78;
          b.vy *= 0.95;
        }
      }
      if (b.x > TABLE_L - br) {
        b.x = TABLE_L - br;
        if (b.vx > 0) {
          ev.cushions.push(b.vx);
          b.vx = -b.vx * 0.78;
          b.vy *= 0.95;
        }
      }
      if (b.y < br) {
        b.y = br;
        if (b.vy < 0) {
          ev.cushions.push(-b.vy);
          b.vy = -b.vy * 0.78;
          b.vx *= 0.95;
        }
      }
      if (b.y > TABLE_W - br) {
        b.y = TABLE_W - br;
        if (b.vy > 0) {
          ev.cushions.push(b.vy);
          b.vy = -b.vy * 0.78;
          b.vx *= 0.95;
        }
      }
    } else if (b.x < -pr || b.x > TABLE_L + pr || b.y < -pr || b.y > TABLE_W + pr) {
      let best = pockets[0];
      let bd = 1e9;
      for (const p of pockets) {
        const d = Math.hypot(b.x - p[0], b.y - p[1]);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      pocketBall(b, best[0], best[1]);
    }
  }

  // Elastic ball-ball collisions
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.in) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.in) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      const min = br * 2;
      if (d2 < min * min && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const ov = (min - d) / 2;
        a.x -= nx * ov;
        a.y -= ny * ov;
        b.x += nx * ov;
        b.y += ny * ov;
        const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rv > 0) {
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
    }
  }

  return ev;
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

interface AiShot {
  score: number;
  angle: number;
  pw: number;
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
      const pw = Math.max(0.24, Math.min(0.92, 0.24 + (ad + ud * 1.6) / (TABLE_L * 1.4) / Math.max(0.35, Math.cos(cut))));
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
  for (const c of base.slice(0, depth)) {
    tries.push(c);
    // pri 8-ki poskusi več moči, da bela ne pade za njo
    if (depth > 3 && group && remainingInGroup(balls, group) === 0) for (const k of [0.55, 0.7, 0.85, 1.25]) tries.push({ ...c, pw: Math.max(0.16, Math.min(0.95, c.pw * k)) });
    else if (depth > 4) tries.push({ ...c, pw: Math.max(0.2, c.pw * 0.78) });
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
      sim[0].vx = Math.cos(c.angle + off) * c.pw * params.maxV;
      sim[0].vy = Math.sin(c.angle + off) * c.pw * params.maxV;
      let n = 0;
      do stepPoolPhysics(sim, params, 1 / 180, info);
      while (isAnyMoving(sim) && ++n < 2600);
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
