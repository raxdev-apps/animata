import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Swords, Volume2, VolumeX } from 'lucide-react';
import { Cry, cry, cryReady, Glasba, Theme, THEME } from '../../engine/glasba';
import type { Lang } from '../../engine/i18n';
import { NAME, SLOGAN } from '../../engine/ime';
import { Snd } from '../../engine/sound';
import { Povsod, useUkazi } from '../../games/chess/glas/povsod';
import { Gumb } from '../kamen/Kamen';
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

  const wake = useCallback(async () => {
    if (t0.current) return;
    t0.current = -1;
    Snd.init();
    cryReady();
    buzz(12);
    t0.current = await Glasba.enter(theme);
    // uvod naj se sliši v celoti, šele potem začne poslušati
    window.setTimeout(() => Povsod.unlock(), 6000);
  }, [theme]);
  const react = (k: Cry) => {
    const now = performance.now();
    if (now - t0.current < THEME[theme].wake * 1000 + 700) return;
    // počaka, da prejšnji gib skoraj mine
    if (moves.current.some((m) => now - m.at < 450)) return;
    moves.current = [...moves.current.filter((m) => now - m.at < 4000), { k, at: now, landed: false }];
    buzz(k === 'kopito' ? [0, 60, 50] as number[] : 14);
    if (k !== 'kopito') void cry(k);
  };
  const touch = (e: React.MouseEvent) => {
    if (!t0.current) return void wake();
    if (t0.current < 0) return;
    const { x, y, s } = spot.current;
    const u = (e.clientX - x) / s;
    const v = (e.clientY - y) / s;
    if (e.detail === 0) return react((['rzget', 'kopito', 'zar', 'prh'] as const)[turn.current++ % 4]); // tipkovnica
    if (v < 0.5 && u > 0.36 && u < 0.76 && v > 0.16) react(turn.current++ % 3 === 1 ? 'prh' : 'rzget');
    else if (v >= 0.48 && v < 0.77 && u > 0.55 && u < 0.79) react('kopito');
    else if (v >= 0.42 && v < 0.98 && u > 0.24 && u < 0.76) react('zar');
  };

  useUkazi(true, ['play', 'neigh', 'hit'], (c) => (c === 'play' ? onPlay() : react(c === 'hit' ? 'kopito' : 'rzget')));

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
    let hit = awake;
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
      const t = on ? (ms - t0.current) / 1000 : -1;
      const w = on ? t - THEME[theme].wake : -9;
      const l = on ? Glasba.pulse() : 0;
      const land = W > H && W >= 700;
      const s = land ? Math.min(H * 1.22, W * 0.86) : Math.min(W * 1.72, H * 0.92);
      const fx = (land ? W * 0.7 : W * 0.5) - s * 0.5;
      const fy = (land ? H * 1.02 : H - 92) - s * 0.955;
      spot.current = { x: fx, y: fy, s };
      if (w > 0 && !hit) {
        hit = true;
        burst(now, 0.5, 0.45, 34, 36);
        buzz([40, 40, 90]);
        setUp(true);
        if (!told.current) onAwake();
        told.current = true;
      }
      // odzivi na dotik
      let head = 0;
      let leg = 0;
      let body = 0;
      let glow = 0;
      let quake = w > 0 && w < 3 ? Math.exp(-w * 3.2) * (theme === 'b' ? 9 : 5) : 0;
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
      const waking = on ? ease(-1.6, 0.15, w) : 0;
      const idle = ease(1.5, 3, w);
      glow += on ? (w < 0 ? waking * (Math.random() < 0.2 ? 0.63 : 0.75) : 0.62 + 0.55 * Math.exp(-w * 1.1) + l * 0.75) : 0.1 + 0.08 * Math.sin(now * 2.2);
      x.setTransform(D, 0, 0, D, 0, 0);
      x.fillStyle = '#050b0d';
      x.fillRect(0, 0, W, H);
      if (!calm) x.translate(quake * Math.sin(now * 71), quake * Math.cos(now * 63));
      if (cave.width) {
        const z = Math.max(W / cave.width, H / cave.height) * (1.1 + (calm ? 0 : 0.05 * ease(0, 14, t)));
        x.globalAlpha = on ? 0.34 + 0.5 * ease(-0.1, 1.4, w) + 0.1 * l : 0.34;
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
      if (w > 0 && w < 0.7 && !calm) {
        x.globalCompositeOperation = 'lighter';
        x.fillStyle = `rgba(${COL},${0.5 * (1 - w / 0.7) ** 2})`;
        x.fillRect(-20, -20, W + 40, H + 40);
        x.globalCompositeOperation = 'source-over';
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
    <div className={`vstop kamen ${up ? 'zbujen' : ''}`}>
      <canvas ref={canvas} aria-hidden="true" />
      <button type="button" className="dotik" aria-label={up ? L('Dotakni se figure', 'Touch the piece') : L('Zbudi figuro', 'Wake the piece')} onClick={touch} />
      <h1 aria-label={NAME}>
        <img src={napis} alt="" width={1394} height={430} />
        <small>{SLOGAN[lang]}</small>
      </h1>
      {!up && <p className="vabi">{L('Dotakni se kamna', 'Touch the stone')}</p>}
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
