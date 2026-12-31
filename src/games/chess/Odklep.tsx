import React, { useEffect, useRef, useState } from 'react';
import { bytes } from '../../engine/bytes';
import { Snd } from '../../engine/sound';
import { buzz } from '../../ui/ui';
import { useUkazi } from './glas/povsod';
import slike from './assets/odkleni.webp';
import zvok from './assets/odkleni.mp3?url';

/* Ključ odklene čarovniški šah. Sličice so izrisane vnaprej (24 v mreži 6 × 4), zato teče gladko tudi na počasnem telefonu.
   Dotik preskoči; kdor ima v napravi izklopljene animacije, gre naravnost v igro. */
const W = 600;
const H = 450;
const STOLP = 6;
/** kdaj se pokaže katera sličica: ključ prileti, obrat, znamenja zažarijo (sekunde) */
const kdaj = (t: number): number => (t < 0.56 ? (t / 0.56) * 8.99 : t < 0.78 ? 8.99 : t < 1.2 ? 9 + ((t - 0.78) / 0.42) * 6.99 : Math.min(23, 16 + ((t - 1.2) / 0.62) * 8));
const ZOOM = 1.95;
const KONEC = 2.45;

let img: Promise<HTMLImageElement> | null = null;
let buf: Promise<AudioBuffer | null> | null = null;
let zazeni: ((cb: () => void) => void) | null = null;
/** Vnaprej naloži sličice in zvok, ko igralec odpre stran čarovniškega šaha. */
export function pripraviOdklep(): void {
  img ??= new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => void (i.decode?.() ?? Promise.resolve()).then(() => ok(i), () => ok(i));
    i.onerror = no;
    i.src = slike;
  });
  img.catch(() => { img = null; });
  buf ??= bytes(zvok).then((b) => Snd.decode(b)).catch(() => null);
}
/** Odigra odklepanje in ob blisku pokliče igro. */
export function odkleni(cb: () => void): void {
  if (!zazeni || matchMedia('(prefers-reduced-motion: reduce)').matches) return cb();
  zazeni(cb);
}

export const Odklep: React.FC = () => {
  const [cb, setCb] = useState<{ f: () => void } | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const oder = useRef<HTMLDivElement>(null);
  const blisk = useRef<HTMLDivElement>(null);
  const skip = useRef<() => void>(() => undefined);
  useEffect(() => {
    zazeni = (f) => setCb((old) => old ?? { f });
    return () => { zazeni = null; };
  }, []);
  useUkazi(!!cb, [], () => undefined);
  useEffect(() => {
    if (!cb) return;
    let raf = 0;
    let off = false;
    let done = false;
    let hush: () => void = () => undefined;
    const go = () => {
      if (done) return;
      done = true;
      cb.f();
    };
    const end = () => {
      go();
      off = true;
      hush();
      setCb(null);
    };
    skip.current = end;
    pripraviOdklep();
    // če sličic še ni, igra ne čaka
    const late = window.setTimeout(end, 1500);
    void img!.then((i) => {
      if (off) return;
      clearTimeout(late);
      const x = cv.current!.getContext('2d')!;
      const t0 = performance.now();
      let was = -1;
      let felt = 0;
      void buf!.then((b) => { if (b && !off && performance.now() - t0 < 300) hush = Snd.clip(b, (performance.now() - t0) / 1000, 3, 0, 0.9); });
      const tick = () => {
        if (off) return;
        const t = (performance.now() - t0) / 1000;
        const n = Math.floor(kdaj(t));
        if (n !== was) {
          was = n;
          x.clearRect(0, 0, W, H);
          x.drawImage(i, (n % STOLP) * W, Math.floor(n / STOLP) * H, W, H, 0, 0, W, H);
        }
        if (felt < 1 && t > 0.56) { felt = 1; buzz(18); }
        if (felt < 2 && t > 1.17) { felt = 2; buzz(45); }
        // skozi ključavnico v igro
        const z = Math.max(0, Math.min(1, (t - ZOOM) / (KONEC - ZOOM)));
        oder.current!.style.transform = z ? `scale(${1 + 5 * z * z * z})` : '';
        blisk.current!.style.opacity = String(Math.min(1, Math.max(0, (t - ZOOM - 0.08) / 0.3)));
        if (t > KONEC) go();
        if (t > KONEC + 0.12) blisk.current!.parentElement!.style.opacity = String(Math.max(0, 1 - (t - KONEC - 0.12) / 0.45));
        if (t > KONEC + 0.6) return end();
        raf = requestAnimationFrame(tick);
      };
      tick();
    }, end);
    return () => {
      off = true;
      clearTimeout(late);
      cancelAnimationFrame(raf);
    };
  }, [cb]);
  if (!cb) return null;
  return (
    <div className="odklep" onClick={() => skip.current()} aria-hidden="true">
      <div ref={oder} className="oder"><canvas ref={cv} width={W} height={H} /></div>
      <div ref={blisk} className="blisk" />
    </div>
  );
};
