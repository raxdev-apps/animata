import * as THREE from 'three';
import { Snd } from '../../engine/sound';
import { Figure, Kind, partOf } from './army';

/** Prizor, ki ga koreografija lahko strese, zapraši ali posveti. */
export interface Stage {
  dust: (x: number, z: number, n: number, size?: number) => void;
  shake: (a: number) => void;
  flash: (x: number, y: number, z: number, hex: number, size: number) => void;
}
interface Gait {
  /** trajanje hoje pri razdalji d */
  walk: (d: number) => number;
  /** zamah do udarca in umik po njem, v sekundah */
  wind: number;
  after: number;
  /** kako blizu nasprotnika se figura ustavi */
  reach: number;
}
export const GAIT: Record<Kind, Gait> = {
  p: { walk: (d) => 0.35 + d * 0.42, wind: 0.62, after: 0.42, reach: 0.86 },
  n: { walk: (d) => 0.72 + d * 0.06, wind: 0, after: 0.5, reach: 0 },
  b: { walk: (d) => 0.55 + d * 0.2, wind: 0.6, after: 0.45, reach: 1.02 },
  r: { walk: (d) => 0.45 + d * 0.32, wind: 0.78, after: 0.5, reach: 0.92 },
  q: { walk: (d) => 0.6 + d * 0.13, wind: 0.6, after: 0.45, reach: 1.12 },
  k: { walk: (d) => 0.5 + d * 0.75, wind: 0.95, after: 0.6, reach: 0.95 },
};

const S = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const inOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const rot = (f: Figure, n: 'glava' | 'roke' | 'desna' | 'leva' | 'noge', x: number, y = 0, z = 0) => partOf(f, n)?.rotation.set(x, y, z);

export function restPose(f: Figure): void {
  for (const c of f.children) c.rotation.set(0, 0, 0);
  f.rotation.x = f.rotation.z = 0;
}

/** Vsaka figura hodi po svoje. u gre od 0 do 1; vrne delež prehojene poti, sama pa doda višino, nagib in gib rok. */
export function stride(f: Figure, u: number, prev: number, d: number, st: Stage): number {
  const k = f.userData.kind;
  const { x, z } = f.position;
  const steps = (per: number) => Math.max(1, Math.round(d * per));
  const foot = (n: number, hit: () => void) => {
    if (Math.floor(u * n) > Math.floor(prev * n)) hit();
  };
  if (k === 'p') {
    // vojaški korak: trd zibaj levo in desno
    const n = steps(2);
    const s = u * n;
    const up = Math.abs(Math.sin(s * Math.PI));
    f.position.y = up * 0.07;
    f.rotation.z = Math.sin(s * Math.PI) * (Math.floor(s) % 2 ? 0.09 : -0.09);
    f.rotation.x = 0.05 * S(u, 0, 0.1) * (1 - S(u, 0.9, 1));
    rot(f, 'glava', 0, Math.sin(s * Math.PI) * 0.12);
    foot(n, () => {
      Snd.stoneStep(0.5);
      st.dust(x, z, 3, 0.5);
    });
    // korak se zatakne ob pristanku, zato je hoja težka
    const i = Math.floor(s);
    return Math.min(1, (i + inOut(s - i)) / n);
  }
  if (k === 'n') {
    // vzpon na zadnji nogi, lok po zraku, trd pristanek
    const crouch = S(u, 0, 0.2) * (1 - S(u, 0.2, 0.34));
    const fly = THREE.MathUtils.clamp((u - 0.24) / 0.62, 0, 1);
    f.position.y = Math.sin(fly * Math.PI) * 1.35;
    f.rotation.x = -0.42 * crouch - 0.38 * Math.sin(Math.min(1, fly * 1.6) * Math.PI) + 0.3 * Math.sin(Math.max(0, fly - 0.5) * 2 * Math.PI);
    rot(f, 'noge', -0.55 * Math.sin(Math.min(1, u * 1.7) * Math.PI) + 0.5 * S(fly, 0.7, 1) * (1 - S(u, 0.9, 1)));
    rot(f, 'glava', -0.22 * crouch + 0.18 * Math.sin(fly * Math.PI));
    if (prev < 0.24 && u >= 0.24) {
      Snd.whoosh();
      st.dust(x, z, 5, 0.7);
    }
    if (prev < 0.86 && u >= 0.86) {
      Snd.stoneStep(1.3);
      st.dust(x, z, 12, 1);
      st.shake(0.22);
    }
    return inOut(fly);
  }
  if (k === 'b') {
    // tiho drsi, ogrinjalo se nagne, svetilka na palici niha
    const e = inOut(u);
    const v = Math.sin(u * Math.PI);
    f.position.y = 0.05 * v;
    f.rotation.x = 0.13 * v;
    rot(f, 'desna', 0.16 * v + Math.sin(u * 14) * 0.05 * v, 0, Math.sin(u * 9) * 0.05 * v);
    rot(f, 'glava', -0.1 * v);
    if (prev === 0) Snd.chessSlide();
    foot(steps(2.5), () => st.dust(x, z, 1, 0.4));
    return e;
  }
  if (k === 'r') {
    // velikan: dolgi koraki, tla se tresejo
    const n = steps(1);
    const s = u * n;
    const i = Math.floor(s);
    const w = s - i;
    const up = Math.sin(Math.pow(w, 0.7) * Math.PI);
    const side = i % 2 ? 1 : -1;
    f.position.y = up * 0.15;
    f.rotation.z = side * 0.1 * up;
    f.rotation.x = 0.06 * up;
    rot(f, 'desna', -0.5 * side * up);
    rot(f, 'leva', 0.5 * side * up);
    foot(n, () => {
      Snd.stoneStep(1.6);
      st.dust(x, z, 8, 0.9);
      st.shake(0.16);
    });
    return Math.min(1, (i + inOut(Math.min(1, w * 1.15))) / n);
  }
  if (k === 'q') {
    // hiter zdrs z vrtincem okoli lastne osi
    const e = inOut(u);
    const v = Math.sin(u * Math.PI);
    f.position.y = 0.08 * v;
    f.rotation.y += (e - inOut(prev)) * Math.PI * 2;
    f.rotation.x = 0.1 * v;
    rot(f, 'desna', 0.12 * v, 0, -0.35 * v);
    rot(f, 'glava', 0, -0.4 * Math.sin(u * Math.PI * 2));
    if (prev === 0) Snd.whoosh();
    foot(steps(3), () => st.dust(x, z, 2, 0.45));
    return e;
  }
  // kralj: počasen, veličasten korak
  const n = steps(2);
  const s = u * n;
  const i = Math.floor(s);
  const w = s - i;
  const side = i % 2 ? 1 : -1;
  f.position.y = Math.sin(w * Math.PI) * 0.055;
  f.rotation.z = side * 0.05 * Math.sin(w * Math.PI);
  rot(f, 'glava', -0.06, side * 0.1 * Math.sin(w * Math.PI));
  rot(f, 'roke', -0.12 * Math.sin(u * Math.PI));
  foot(n, () => {
    Snd.stoneStep(1.1);
    st.dust(x, z, 5, 0.7);
    st.shake(0.07);
  });
  return Math.min(1, (i + inOut(w)) / n);
}

/** Rokada: kralj počepne, se odrine, zavihti čez trdnjavo in trdo pristane. Vrne delež poti. */
export function vault(f: Figure, u: number, prev: number, over: number, st: Stage): number {
  const { x, z } = f.position;
  const crouch = S(u, 0, 0.2) * (1 - S(u, 0.22, 0.32));
  const fly = THREE.MathUtils.clamp((u - 0.26) / 0.52, 0, 1);
  const arc = Math.sin(fly * Math.PI);
  const land = S(u, 0.76, 0.82) * (1 - S(u, 0.84, 1));
  // širok vrh loka, da je kralj nad trdnjavo ves čas dovolj visoko
  f.position.y = Math.pow(arc, 0.72) * (over + 0.22);
  f.scale.y = 1 - 0.13 * crouch - 0.12 * land + 0.05 * arc;
  f.rotation.x = 0.2 * crouch + 0.3 * Math.sin(fly * Math.PI * 2) * (fly < 0.5 ? 1 : 0.7) + 0.16 * land;
  rot(f, 'roke', 0.25 * crouch - 1.5 * arc);
  rot(f, 'glava', -0.15 * crouch + 0.25 * arc);
  if (prev < 0.26 && u >= 0.26) {
    Snd.whoosh();
    st.dust(x, z, 8, 0.9);
  }
  if (prev < 0.78 && u >= 0.78) {
    Snd.stoneStep(1.9);
    st.dust(x, z, 18, 1.2);
    st.shake(0.3);
  }
  if (u >= 1) f.scale.y = 1;
  return fly;
}
/** Trdnjava se pod kraljem skrči in pogleda gor. */
export function duck(f: Figure, u: number): void {
  const a = S(u, 0.18, 0.4) * (1 - S(u, 0.7, 0.95));
  f.scale.y = 1 - 0.14 * a;
  rot(f, 'desna', 0.18 * a);
  rot(f, 'leva', 0.18 * a);
  if (u >= 1) f.scale.y = 1;
}

/** Zamah pred udarcem (u 0 do 1). Ob u = 1 orožje zadene. */
export function strike(f: Figure, u: number, prev: number, home: THREE.Vector3, dir: THREE.Vector3): void {
  const k = f.userData.kind;
  const up = S(u, 0, 0.6);
  const down = Math.pow(THREE.MathUtils.clamp((u - 0.74) / 0.26, 0, 1), 2.2);
  const push = (a: number) => f.position.copy(home).addScaledVector(dir, a);
  const swing = () => prev < 0.74 && u >= 0.74 && Snd.swing(k === 'r' || k === 'k' ? 1.4 : 1);
  swing();
  if (k === 'p') {
    push(-0.1 * up + 0.3 * down);
    f.rotation.x = -0.16 * up + 0.42 * down;
    rot(f, 'roke', -2.75 * up + 1.55 * down);
    rot(f, 'glava', -0.15 * up + 0.3 * down);
  } else if (k === 'b') {
    push(-0.08 * up + 0.22 * down);
    f.rotation.x = -0.12 * up + 0.34 * down;
    f.rotation.z = 0.1 * up - 0.14 * down;
    rot(f, 'desna', -0.75 * up + 2.05 * down, 0, 0.15 * up);
    rot(f, 'glava', 0.2 * down);
  } else if (k === 'r') {
    push(-0.08 * up + 0.24 * down);
    f.rotation.x = -0.2 * up + 0.5 * down;
    f.position.y = 0.12 * up * (1 - down);
    rot(f, 'desna', -2.9 * up + 1.75 * down, 0, 0.12 * up);
    rot(f, 'leva', -2.9 * up + 1.75 * down, 0, -0.12 * up);
  } else if (k === 'q') {
    // sulica se spusti v napad, nato sunek
    push(-0.24 * up + 0.62 * down);
    f.rotation.x = -0.05 * up + 0.2 * down;
    rot(f, 'desna', 1.5 * S(u, 0.1, 0.6), 0.1 * up, 0);
    const a = partOf(f, 'desna');
    if (a) a.userData.y ??= a.position.y;
    rot(f, 'glava', 0.12 * up);
  } else if (k === 'k') {
    push(-0.14 * up + 0.34 * down);
    f.rotation.x = -0.18 * up + 0.4 * down;
    f.position.y = 0.05 * up * (1 - down);
    rot(f, 'roke', -2.95 * up + 1.75 * down, 0, 0.18 * up - 0.18 * down);
    rot(f, 'glava', -0.2 * up + 0.3 * down);
  }
}

/** Po udarcu se figura umiri v svojo držo in stopi na osvojeno polje. */
export function settle(f: Figure, u: number, pose: { x: number; z: number; parts: Map<THREE.Object3D, THREE.Euler> }): void {
  const e = 1 - S(u, 0.12, 0.92);
  f.rotation.x = pose.x * e;
  f.rotation.z = pose.z * e;
  pose.parts.forEach((r, o) => o.rotation.set(r.x * e, r.y * e, r.z * e));
}

/** Nasprotnik zasluti udarec: odmakne se in zatrepeta. */
export function flinch(v: THREE.Object3D, u: number, t: number, home: THREE.Vector3, dir: THREE.Vector3): void {
  const a = S(u, 0.15, 0.75);
  const tr = Math.sin(t * 70) * 0.008 * a;
  v.position.set(home.x + dir.x * 0.05 * a + tr, 0, home.z + dir.z * 0.05 * a - tr);
  v.rotation.x = -0.07 * a;
  const h = partOf(v, 'glava');
  if (h) h.rotation.x = -0.22 * a;
}
export const mix = lerp;
