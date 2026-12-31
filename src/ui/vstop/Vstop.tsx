import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pointer, Swords, Volume2, VolumeX } from 'lucide-react';
import { Cry, cry, cryReady, Glasba, Theme, THEME } from '../../engine/glasba';
import type { Lang } from '../../engine/i18n';
import { NAME, SLOGAN } from '../../engine/ime';
import { Snd } from '../../engine/sound';
import { Povsod, useUkazi } from '../../games/chess/glas/povsod';
import { Gumb, Naslov } from '../kamen/Kamen';
import { buzz } from '../ui';
import { JEZIKI } from '../../engine/jezik';
import ikona from './ikona.webp';
import napis from './napis.webp';
import o0 from './ozadje0.webp';
import o1 from './ozadje1.webp';
import o2 from './ozadje2.webp';
import glava from './p_c_glava.webp';
import glavaZ from './p_c_glava_z.webp';
import noge from './p_c_noge.webp';
import nogeZ from './p_c_noge_z.webp';
import telo from './p_c_telo.webp';
import teloZ from './p_c_telo_z.webp';

const CAVE: Record<Theme, string> = { a: o0, b: o1, c: o2 };
const LAST = 'raka-vstop';
/** Prvič se figura zbudi z udarcem, potem se trije vstopi menjajo. */
function pick(): Theme {
  try {
    const old = localStorage.getItem(LAST);
    const k: Theme = old === 'b' ? 'a' : old === 'a' ? 'c' : 'b';
    localStorage.setItem(LAST, k);
    return k;
  } catch {
    return 'b';
  }
}
const ease = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const ring = (t: number, a: number, w: number, d: number) => (t < 0 ? 0 : a * Math.sin(t * w) * Math.exp(-t * d));
const COL = '255,150,40';
/** od dotika do trenutka, ko figura oživi (sekunde); enako je v hook.mp3 */
const WAKE = 1.1;
/** srce v kamnu: dvojni utrip na 1,7 s */
const srce = (t: number): number => {
  const p = (((t % 1.7) + 1.7) % 1.7);
  const b = (x: number) => (x < 0 ? 0 : Math.min(1, x / 0.05) * Math.exp(-x * 5.5));
  return b(p) + 0.75 * b(p - 0.27);
};
interface Kos { x: number; y: number; vx: number; vy: number; r: number; a: number; va: number; at: number; n: number }
const HEAD = [[0, 0], [1, 0], [1, 0.485], [0.602, 0.485], [0.46, 0.54], [0.436, 0.545], [0.436, 0.8], [0, 0.8]];
const COLLAR = [[0.437, 0.528], [0.585, 0.47], [0.603, 0.48], [0.601, 0.501], [0.462, 0.556], [0.437, 0.551]];
interface Speck { x: number; y: number; v: number; r: number; s: number; a: number; q: number; spark: boolean; at: number; cx: number; cy: number }
type Move = { k: Cry; at: number; landed: boolean };

/** Začetni zaslon: v jami spi kamnit skakač. Prvi dotik ga zbudi, vsak naslednji ga razigra. */
export const Vstop: React.FC<{ lang: Lang; onLang: (l: Lang) => void; awake: boolean; onAwake: () => void; onPlay: () => void }> = ({ lang, onLang, awake, onAwake, onPlay }) => {
  const L = (a: string, b: string) => (lang === 'sl' ? a : b);
  const [theme] = useState<Theme>(pick);
  const [up, setUp] = useState(awake);
  const [snd, setSnd] = useState(() => Snd.isEnabled());
  const canvas = useRef<HTMLCanvasElement>(null);
  /** trenutek, ko se je zvok začel; 0, dokler figura spi */
  const t0 = useRef(awake ? performance.now() - 60000 : 0);
  const moves = useRef<Move[]>([]);
  const turn = useRef(0);
  const spot = useRef({ x: 0, y: 0, s: 1 });
  const told = useRef(awake);
  /** kje se je igralec dotaknil kamna */
  const tapAt = useRef({ x: innerWidth / 2, y: innerHeight * 0.6 });
  const [miren] = useState(awake);
  const koren = useRef<HTMLDivElement>(null);
  const [struck, setStruck] = useState(awake);

  const wake = useCallback((e?: React.MouseEvent) => {
    if (t0.current) return;
    if (e && e.detail) tapAt.current = { x: e.clientX, y: e.clientY };
    t0.current = performance.now();
    setStruck(true);
    Snd.init();
    Glasba.strike();
    cryReady();
    buzz([35, 180, 14, 150, 14, 110, 14]);
    void Glasba.enter(theme, t0.current, WAKE);
    window.setTimeout(() => void cry('rzget'), WAKE * 1000 + 120);
    // uvod naj se sliši v celoti, šele potem začne poslušati
    window.setTimeout(() => Povsod.unlock(), 6000);
  }, [theme]);
  const react = (k: Cry) => {
    const now = performance.now();
    if (now - t0.current < WAKE * 1000 + 700) return;
    // počaka, da prejšnji gib skoraj mine
    if (moves.current.some((m) => now - m.at < 450)) return;
    moves.current = [...moves.current.filter((m) => now - m.at < 4000), { k, at: now, landed: false }];
    buzz(k === 'kopito' ? [0, 60, 50] as number[] : 14);
    if (k !== 'kopito') void cry(k);
  };
  const touch = (e: React.MouseEvent) => {
    if (!t0.current) return wake(e);
    const { x, y, s } = spot.current;
    const u = (e.clientX - x) / s;
    const v = (e.clientY - y) / s;
    if (e.detail === 0) return react((['rzget', 'kopito', 'zar', 'prh'] as const)[turn.current++ % 4]); // tipkovnica
    if (v < 0.5 && u > 0.36 && u < 0.76 && v > 0.16) react(turn.current++ % 3 === 1 ? 'prh' : 'rzget');
    else if (v >= 0.48 && v < 0.77 && u > 0.55 && u < 0.79) react('kopito');
    else if (v >= 0.42 && v < 0.98 && u > 0.24 && u < 0.76) react('zar');
  };

  useUkazi(true, ['play', 'neigh', 'hit', 'wake'], (c) => (!t0.current ? wake() : c === 'play' ? onPlay() : react(c === 'hit' ? 'kopito' : 'rzget')));

  useEffect(() => {
    if (awake) void Glasba.loop(theme);
    else Glasba.preload(theme);
    const cv = canvas.current!;
    const x = cv.getContext('2d')!;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0;
    let H = 0;
    let D = 1;
    const size = () => {
      D = Math.min(2, devicePixelRatio || 1);
      W = innerWidth;
      H = innerHeight;
      cv.width = W * D;
      cv.height = H * D;
    };
    size();
    addEventListener('resize', size);
    const img = (src: string) => {
      const i = new Image();
      i.src = src;
      return i;
    };
    const cave = img(CAVE[theme]);
    const T = [img(telo), img(teloZ)];
    const N = [img(noge), img(nogeZ)];
    const G = [img(glava), img(glavaZ)];
    let specks: Speck[] = [];
    const motes = Array.from({ length: 30 }, () => ({ x: Math.random(), y: Math.random(), v: 0.004 + Math.random() * 0.01, r: 0.6 + Math.random() * 1.5, p: Math.random() * 6 }));
    const burst = (at: number, cx: number, cy: number, sparks: number, dust: number) => {
      for (let i = 0; i < sparks + dust; i++) specks.push({ x: Math.random(), y: -0.05 - Math.random() * 0.3, v: 0.25 + Math.random() * 0.6, r: 1 + Math.random() * 3, s: (Math.random() - 0.5) * 0.05, a: Math.random() * 6.28, q: 0.1 + Math.random() * 0.4, spark: i < sparks, at, cx, cy });
    };
    let kosi: Kos[] = [];
    /** kosi kamna odletijo od točke */
    const razbij = (at: number, cx: number, cy: number, n: number, moc: number) => {
      if (calm) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.28;
        const v = moc * (0.3 + Math.random());
        kosi.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - moc * 0.45, r: 2.5 + Math.random() ** 2 * 11, a: Math.random() * 6, va: (Math.random() - 0.5) * 14, at, n: 4 + Math.floor(Math.random() * 3) });
      }
    };
    let hit = awake;
    let poc = awake;
    let last = 0;
    let id = 0;
    const path = (p: number[][], s: number) => {
      x.beginPath();
      p.forEach(([a, b], i) => x[i ? 'lineTo' : 'moveTo'](a * s, b * s));
      x.clip();
    };
    const part = (im: HTMLImageElement[], px: number, py: number, rot: number, s: number, glow: number, cut?: number[][]) => {
      x.save();
      x.translate(px * s, py * s);
      x.rotate(rot);
      x.translate(-px * s, -py * s);
      if (cut) path(cut, s);
      x.drawImage(im[0], 0, 0, s, s);
      x.globalCompositeOperation = 'lighter';
      for (let g = glow; g > 0.01; g -= 1) {
        x.globalAlpha = Math.min(1, g);
        x.drawImage(im[1], 0, 0, s, s);
      }
      x.restore();
    };
    const draw = (ms: number) => {
      id = requestAnimationFrame(draw);
      const now = ms / 1000;
      const dt = Math.min(0.05, now - last);
      last = now;
      const on = t0.current > 0;
      const t = on ? Math.max(0, (ms - t0.current) / 1000) : -1;
      const w = on ? t - WAKE : -9;
      const l = on ? Glasba.pulse() : 0;
      const land = W > H && W >= 700;
      const s = land ? Math.min(H * 1.22, W * 0.86) : Math.min(W * 1.72, H * 0.92);
      const fx = (land ? W * 0.7 : W * 0.5) - s * 0.5;
      const fy = (land ? H * 1.02 : H - 92) - s * 0.955;
      if (spot.current.y !== fy || spot.current.s !== s) koren.current?.style.setProperty('--srce', `${Math.round(fy + s * 0.6)}px`);
      spot.current = { x: fx, y: fy, s };
      if (on && !poc) {
        poc = true;
        razbij(now, tapAt.current.x, tapAt.current.y, 16, 330);
      }
      if (w > 0 && !hit) {
        hit = true;
        burst(now, 0.5, 0.45, 80, 60);
        razbij(now, fx + s * 0.5, fy + s * 0.5, 46, 760);
        buzz([120, 60, 60]);
        setUp(true);
        if (!told.current) onAwake();
        told.current = true;
      }
      // odzivi na dotik
      let head = 0;
      let leg = 0;
      let body = 0;
      let glow = 0;
      let quake = w > 0 && w < 3 ? Math.exp(-w * 2.6) * 17 : 0;
      // ob dotiku kamen poči, potem se trese vedno močneje, dokler ne eksplodira
      if (on && w < 0) quake += 11 * Math.exp(-t * 9) + 5.5 * (t / WAKE) ** 3;
      // ob prebujenju se vzpne in zarezgeta
      if (w > 0 && w < 2.4) {
        head += -15 * ease(0, 0.14, w) * (1 - ease(0.95, 1.9, w)) + 3 * Math.sin(w * 60) * ease(0.1, 0.25, w) * (1 - ease(0.8, 1.6, w));
        body += -2.6 * ease(0, 0.2, w) * (1 - ease(0.9, 1.9, w));
      }
      for (const m of moves.current) {
        const u = (ms - m.at) / 1000;
        if (u > 4) continue;
        const e = Math.exp(-u * 1.3);
        if (m.k === 'rzget') {
          head += -17 * ease(0, 0.16, u) * (1 - ease(0.9, 1.8, u)) + 3.4 * Math.sin(u * 60) * ease(0.1, 0.25, u) * (1 - ease(0.9, 1.6, u));
          leg += ring(u - 0.1, 9, 9, 1.6);
          body += -2.4 * ease(0, 0.25, u) * (1 - ease(0.9, 1.9, u));
          glow += 0.7 * e * ease(0, 0.1, u);
        } else if (m.k === 'prh') {
          head += 9 * ease(0, 0.2, u) * (1 - ease(0.5, 1.2, u)) + 4 * Math.sin(u * 34) * Math.exp(-u * 3.4);
          glow += 0.35 * e;
        } else if (m.k === 'kopito') {
          leg += u < 0.3 ? -26 * ease(0, 0.28, u) : -26 * (1 - ease(0.3, 0.4, u)) + ring(u - 0.4, 7, 16, 4);
          body += u < 0.3 ? -2.6 * ease(0, 0.28, u) : -2.6 + 2.6 * ease(0.3, 0.42, u) + ring(u - 0.42, 1.2, 14, 4);
          head += ring(u - 0.38, 7, 11, 3);
          if (u >= 0.36 && !m.landed) {
            m.landed = true;
            void cry('kopito', 1.6);
            burst(now, 0.66, 0.74, 14, 12);
          }
          if (u > 0.36) {
            quake += 7 * Math.exp(-(u - 0.36) * 5);
            glow += 0.5 * Math.exp(-(u - 0.36) * 2.4);
          }
        } else {
          if (!m.landed) {
            m.landed = true;
            burst(now, 0.48, 0.62, 26, 0);
          }
          glow += 1.25 * ease(0, 0.18, u) * (1 - ease(1, 2.8, u));
          body += ring(u, 0.8, 7, 1.6);
          head += -6 * ease(0, 0.4, u) * (1 - ease(1.3, 2.4, u));
        }
      }
      const waking = on ? ease(-WAKE, 0.05, w) : 0;
      const utrip = on ? 0 : srce(now);
      // srce pospešuje do eksplozije, kot v zvoku
      const hitro = on && w < 0 ? [0.3, 0.52, 0.71, 0.86, 0.97, 1.04].reduce((n, b) => n + (t > b ? Math.exp(-(t - b) * 14) : 0), 1.1 * Math.exp(-t * 7)) : 0;
      const idle = ease(1.5, 3, w);
      glow += on ? (w < 0 ? waking * 0.8 + hitro * 0.75 : 0.62 + 1.7 * Math.exp(-w * 2.1) + l * 0.75) : 0.13 + 0.62 * utrip;
      x.setTransform(D, 0, 0, D, 0, 0);
      x.fillStyle = '#050b0d';
      x.fillRect(0, 0, W, H);
      if (!calm) {
        // kamera se pred eksplozijo zategne, nato jo odrine
        const zz = on ? (w < 0 ? 1 + 0.035 * (t / WAKE) ** 2 : 1 + 0.13 * Math.exp(-w * 3.4)) : 1 + 0.004 * utrip;
        x.translate(W / 2, H * 0.55);
        x.scale(zz, zz);
        x.translate(-W / 2, -H * 0.55);
        x.translate(quake * Math.sin(now * 71), quake * Math.cos(now * 63));
      }
      if (cave.width) {
        const z = Math.max(W / cave.width, H / cave.height) * (1.1 + (calm ? 0 : 0.05 * ease(0, 14, t)));
        x.globalAlpha = on ? 0.34 + 0.5 * ease(-0.1, 1.4, w) + 0.1 * l + 0.2 * Math.min(1, hitro) : 0.36 + 0.16 * utrip;
        x.drawImage(cave, (W - cave.width * z) / 2, (H - cave.height * z) * 0.42, cave.width * z, cave.height * z);
        x.globalAlpha = 1;
      }
      let g = x.createRadialGradient(fx + s * 0.5, fy + s * 0.42, 0, fx + s * 0.5, fy + s * 0.42, s * 0.55);
      g.addColorStop(0, `rgba(${COL},${0.05 + 0.26 * Math.min(1.5, glow)})`);
      g.addColorStop(1, `rgba(${COL},0)`);
      x.globalCompositeOperation = 'lighter';
      x.fillStyle = g;
      x.fillRect(-20, -20, W + 40, H + 40);
      x.globalCompositeOperation = 'source-over';

      const R = (Math.PI / 180) * (calm ? 0.25 : 1);
      const nod = Math.max(0, Math.sin(now * 0.47)) ** 6 * Math.sin(now * 5);
      const paw = Math.max(0, Math.sin(now * 0.31 + 2)) ** 8 * Math.sin(now * 9);
      const aLean = (ring(w, 1.6, 5, 1.6) + idle * 0.5 * Math.sin(now * 1.1) + body) * R * 0.5;
      const aHead = (ring(w, -13, 6.2, 1.5) + idle * (1.6 * Math.sin(now * 1.1 + 0.6) + 3.2 * nod) + head) * R;
      const aLeg = (ring(w - 0.08, 15, 8.5, 1.5) + idle * (1.3 * Math.sin(now * 1.7) + 5 * paw) + leg) * R;
      x.save();
      x.translate(fx + s * 0.5, fy + s * 0.93);
      x.rotate(aLean);
      x.translate(-s * 0.5, -s * 0.93);
      part(T, 0.5, 0.93, 0, s, glow);
      part(N, 0.5, 0.61, aLeg, s, glow);
      part(G, 0.5, 0.52, aHead, s, glow * 1.1, HEAD);
      x.save();
      path(COLLAR, s);
      x.drawImage(T[0], 0, 0, s, s);
      x.restore();
      x.restore();
      x.globalCompositeOperation = 'lighter';
      // obroč, ki se širi po zaslonu
      const val = (cx: number, cy: number, r: number, wd: number, a: number) => {
        if (a <= 0.01 || r <= 0) return;
        const q = x.createRadialGradient(cx, cy, Math.max(0, r - wd), cx, cy, r + wd * 0.35);
        q.addColorStop(0, `rgba(${COL},0)`);
        q.addColorStop(0.75, `rgba(255,196,110,${a})`);
        q.addColorStop(1, `rgba(${COL},0)`);
        x.fillStyle = q;
        x.fillRect(-40, -40, W + 80, H + 80);
      };
      const hx = fx + s * 0.5;
      const hy = fy + s * 0.6;
      if (!on) {
        // utrip iz srca kamna pokaže, kam se dotakniti
        for (const d of [0, 0.27]) {
          const u = ((((now - d) % 1.7) + 1.7) % 1.7) / 1.15;
          if (u < 1) val(hx, hy, s * (0.05 + 0.3 * u ** 0.7), s * 0.05, (d ? 0.3 : 0.42) * (1 - u) ** 1.5);
        }
      } else if (t < 0.8) val(tapAt.current.x, tapAt.current.y, Math.max(W, H) * 0.75 * (t / 0.8) ** 0.6, 60, 0.7 * (1 - t / 0.8) ** 2);
      if (w > 0 && w < 1.3) {
        val(hx, hy - s * 0.1, Math.max(W, H) * 1.05 * (w / 0.95) ** 0.62, 130, 0.95 * Math.max(0, 1 - w / 0.95) ** 1.6);
        if (!calm) {
          // žarki iz razpok
          x.save();
          x.translate(hx, hy - s * 0.12);
          x.rotate(w * 0.25);
          const len = Math.max(W, H) * (0.5 + w);
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * 6.283 + Math.sin(i * 12.9) * 0.18;
            const wd = 0.03 + 0.05 * Math.abs(Math.sin(i * 7.7));
            const q = x.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
            q.addColorStop(0, `rgba(255,214,140,${0.55 * (1 - w / 1.3) ** 2})`);
            q.addColorStop(1, `rgba(${COL},0)`);
            x.fillStyle = q;
            x.beginPath();
            x.moveTo(0, 0);
            x.lineTo(Math.cos(a - wd) * len, Math.sin(a - wd) * len);
            x.lineTo(Math.cos(a + wd) * len, Math.sin(a + wd) * len);
            x.fill();
          }
          x.restore();
          x.fillStyle = `rgba(255,205,130,${0.8 * Math.max(0, 1 - w / 0.45) ** 2})`;
          x.fillRect(-40, -40, W + 80, H + 80);
        }
      }
      x.globalCompositeOperation = 'source-over';
      kosi = kosi.filter((k) => now - k.at < 2.4 && k.y < H + 60);
      for (const k of kosi) {
        k.vy += 1500 * dt;
        k.x += k.vx * dt;
        k.y += k.vy * dt;
        k.a += k.va * dt;
        const vroc = Math.max(0, 1 - (now - k.at) / 0.9);
        x.fillStyle = `rgb(${46 + 190 * vroc},${38 + 88 * vroc},${32 + 14 * vroc})`;
        x.beginPath();
        for (let i = 0; i < k.n; i++) {
          const q = k.a + (i / k.n) * 6.283;
          const r = k.r * (0.7 + 0.3 * Math.sin(i * 5.1 + k.r));
          x[i ? 'lineTo' : 'moveTo'](k.x + Math.cos(q) * r, k.y + Math.sin(q) * r);
        }
        x.fill();
      }
      for (const p of motes) {
        p.y -= p.v * dt * (1 + l * 3);
        p.x += Math.sin(now * 0.4 + p.p) * 0.0003;
        if (p.y < 0) p.y = 1;
        x.fillStyle = `rgba(${COL},${0.16 + 0.22 * Math.sin(now + p.p) ** 2})`;
        x.beginPath();
        x.arc(p.x * W, p.y * H, p.r, 0, 7);
        x.fill();
      }
      specks = specks.filter((p) => now - p.at < 5);
      for (const p of specks) {
        const u = now - p.at;
        if (p.spark) {
          const a = 1 - u / 2.2;
          if (a <= 0) continue;
          const k = u * p.q * 1.5 * s;
          x.fillStyle = `rgba(${COL},${a})`;
          x.beginPath();
          x.arc(fx + s * p.cx + Math.cos(p.a) * k, fy + s * p.cy + Math.sin(p.a) * k + u * u * 40, p.r * 0.8, 0, 7);
          x.fill();
        } else {
          p.v += dt * 0.5;
          p.y += p.v * dt;
          if (p.y > 1.05) continue;
          x.fillStyle = 'rgba(190,170,140,.75)';
          x.fillRect((p.x + p.s * p.y) * W, p.y * H, p.r, p.r * 1.6);
        }
      }
      x.setTransform(D, 0, 0, D, 0, 0);
      g = x.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.35, W / 2, H * 0.5, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(2,5,7,.72)');
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
    };
    // najprej vse slike, da se figura ne sestavlja pred očmi
    let live = true;
    void Promise.all([cave, ...T, ...N, ...G].map((i) => i.decode().catch(() => undefined))).then(() => {
      if (live) id = requestAnimationFrame(draw);
    });
    return () => {
      live = false;
      cancelAnimationFrame(id);
      removeEventListener('resize', size);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`vstop kamen ${up ? 'zbujen' : ''} ${miren ? 'miren' : ''}`} data-l={lang} ref={koren}>
      <canvas ref={canvas} aria-hidden="true" />
      <button type="button" className="dotik" aria-label={up ? L('Dotakni se figure', 'Touch the piece') : L('Zbudi figuro', 'Wake the piece')} onClick={touch} />
      <h1 aria-label={NAME}>
        <img src={napis} alt="" width={1394} height={430} />
        <small>{SLOGAN[lang]}</small>
      </h1>
      {!up && (
        <div className={`vabi ${struck ? 'gre' : ''}`}>
          <Naslov key={lang}>{L('Dotakni se', 'Touch')}</Naslov>
          <Naslov key={`${lang}2`} className="velik">{L('kamna', 'the stone')}</Naslov>
          <Pointer className="prst" size={58} strokeWidth={1.7} aria-hidden="true" />
        </div>
      )}
      <img className="ikona-igre zgoraj-levo" src={ikona} alt="" width={168} height={168} />
      <div className="jezik" role="group" aria-label="Jezik / Language">
        {JEZIKI.map((j) => (
          <button key={j.id} type="button" lang={j.id} aria-label={j.ime} aria-pressed={j.id === lang} onClick={() => { if (j.id !== lang) { Snd.select(); onLang(j.id); } }}>
            <span>{j.ime}</span>
            <span>{j.kratko}</span>
          </button>
        ))}
      </div>
      <button type="button" className="utisaj" aria-label={snd ? L('Izklopi zvok', 'Turn sound off') : L('Vklopi zvok', 'Turn sound on')} onClick={() => { Snd.setEnabled(!snd); setSnd(!snd); }}>{snd ? <Volume2 size={24} /> : <VolumeX size={24} />}</button>
      <div className="spodaj">
        {up && <Gumb pri icon={<Swords size={27} />} onClick={onPlay}>{L('Igraj', 'Play')}</Gumb>}
      </div>
    </div>
  );
};
