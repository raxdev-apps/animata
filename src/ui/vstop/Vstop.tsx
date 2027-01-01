import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pointer, Swords, Volume2, VolumeX } from 'lucide-react';
import { Cry, cry, Glasba } from '../../engine/glasba';
import type { Lang } from '../../engine/i18n';
import { NAME, SLOGAN } from '../../engine/ime';
import { Snd } from '../../engine/sound';
import { stoneSounds } from '../../games/chess/zvoki';
import { Povsod, useUkazi } from '../../games/chess/glas/povsod';
import { Gumb, Naslov } from '../kamen/Kamen';
import { buzz } from '../ui';
import { JEZIKI } from '../../engine/jezik';
import { Lupina, UTRIPI } from './lupina';
import ikona from './ikona.webp';
import napis from './napis.webp';
import glaveUrl from './glave.webp';
import lupinaUrl from './lupina.webp';
import osnovaUrl from './skakac.webp';
import ploscaUrl from './plosca.webp';

/** glave.webp: 30 sličic giba, 6 v vrsti; od povešene glave (0) prek vzpona (0,45) do pogleda v igralca (1) */
const GLAV = 30;
const VRSTA = 6;
/** izrez glave v kvadratu figure: levi rob, zgornji rob, širina, višina */
const IZREZ = [0.27, 0, 0.49, 0.74];
/** ozadje je isti pogled kot figura, samo širši: levo, zgoraj, širina, višina v merah figure */
const PLOSCA = [-1.25, -0.42, 2.75, 1.54];
const ease = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** od dotika do trenutka, ko figura oživi (sekunde); enako je v hook.mp3 */
const WAKE = 1.1;
/** srce v kamnu: dvojni utrip na 1,7 s */
const srce = (t: number): number => {
  const p = (((t % 1.7) + 1.7) % 1.7);
  const b = (x: number) => (x < 0 ? 0 : Math.min(1, x / 0.05) * Math.exp(-x * 5.5));
  return b(p) + 0.75 * b(p - 0.27);
};
interface Kos { x: number; y: number; vx: number; vy: number; r: number; a: number; va: number; at: number; n: number }
interface Speck { x: number; y: number; v: number; r: number; s: number; at: number }
type Move = { k: Cry; at: number; landed: boolean };

/** Začetni zaslon: v jami spi kamnit skakač. Prvi dotik ga zbudi, vsak naslednji ga razigra. */
export const Vstop: React.FC<{ lang: Lang; onLang: (l: Lang) => void; awake: boolean; onAwake: () => void; onPlay: () => void }> = ({ lang, onLang, awake, onAwake, onPlay }) => {
  const L = (a: string, b: string) => (lang === 'sl' ? a : b);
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
    stoneSounds();
    buzz([35, 180, 14, 150, 14, 110, 14]);
    // uvod naj se sliši v celoti, šele potem začne poslušati
    window.setTimeout(() => Povsod.unlock(), 6000);
  }, []);
  const react = (k: Cry) => {
    const now = performance.now();
    if (now - t0.current < WAKE * 1000 + 700) return;
    // počaka, da prejšnji gib skoraj mine
    if (moves.current.some((m) => now - m.at < 450)) return;
    moves.current = [...moves.current.filter((m) => now - m.at < 4000), { k, at: now, landed: false }];
    buzz(k === 'pristanek' ? [0, 60, 50] as number[] : 14);
    if (k !== 'pristanek') cry(k);
  };
  const touch = (e: React.MouseEvent) => {
    if (!t0.current) return wake(e);
    const { x, y, s } = spot.current;
    const u = (e.clientX - x) / s;
    const v = (e.clientY - y) / s;
    if (e.detail === 0) return react((['vstane', 'pristanek', 'praska'] as const)[turn.current++ % 3]); // tipkovnica
    if (u < 0.16 || u > 0.8 || v < 0.04 || v > 0.97) return;
    react(v > 0.46 ? 'pristanek' : turn.current++ % 3 === 1 ? 'praska' : 'vstane');
  };

  useUkazi(true, ['play', 'neigh', 'hit', 'wake'], (c) => (!t0.current ? wake() : c === 'play' ? onPlay() : react(c === 'hit' ? 'pristanek' : 'vstane')));

  useEffect(() => {
    if (awake) void Glasba.loop();
    else Glasba.preload();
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
    const plosca = img(ploscaUrl);
    const skorja = img(lupinaUrl);
    const osnova = img(osnovaUrl);
    // gib glave se naloži šele, ko je prvi zaslon že narisan; do takrat stoji cela figura
    const glave = new Image();
    glave.fetchPriority = 'low';
    let specks: Speck[] = [];
    const motes = Array.from({ length: 30 }, () => ({ x: Math.random(), y: Math.random(), v: 0.004 + Math.random() * 0.01, r: 0.6 + Math.random() * 1.5, p: Math.random() * 6 }));
    const osip = (at: number, n: number) => {
      for (let i = 0; i < n; i++) specks.push({ x: Math.random(), y: -0.05 - Math.random() * 0.3, v: 0.25 + Math.random() * 0.6, r: 1 + Math.random() * 3, s: (Math.random() - 0.5) * 0.05, at });
    };
    let prasi: { at: number; n: number }[] = [];
    let zadnji = 0;
    /** nekaj zrn se ob utripu odkruši s kamna */
    const drobci = (at: number, cx: number, cy: number) => {
      if (calm) return;
      for (let i = 0; i < 4; i++) kosi.push({ x: cx + (Math.random() - 0.5) * 30, y: cy, vx: (Math.random() - 0.5) * 40, vy: -20, r: 1 + Math.random() * 2, a: 0, va: 6, at, n: 5 });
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
    let lupina: Lupina | null = null;
    /** kamnito skorjo nareže na kose, še preden se je kdo dotakne */
    const narezi = () => {
      const S = Math.min(1000, skorja.width);
      const c = document.createElement('canvas');
      c.width = c.height = S;
      c.getContext('2d')!.drawImage(skorja, 0, 0, S, S);
      lupina = new Lupina(c);
    };
    let hit = awake;
    let poc = awake;
    let last = 0;
    let id = 0;
    /** kje v gibu je glava; vzmet jo pripelje do cilja */
    let gib = awake ? 1 : 0;
    let hitrost = 0;
    const figura = (s: number) => {
      if (!glave.complete || !glave.width) return void x.drawImage(osnova, 0, 0, s, s);
      const O = osnova.width;
      const rez = IZREZ[3] - 0.004;
      x.drawImage(osnova, 0, O * rez, O, O * (1 - rez), 0, s * rez, s, s * (1 - rez));
      const n = Math.max(0, Math.min(GLAV - 1, gib * (GLAV - 1)));
      const w = glave.width / VRSTA;
      const h = glave.height / Math.ceil(GLAV / VRSTA);
      const slika = (i: number) => x.drawImage(glave, (i % VRSTA) * w, Math.floor(i / VRSTA) * h + 2, w, h - 2, IZREZ[0] * s, (IZREZ[1] + (IZREZ[3] * 2) / h) * s, IZREZ[2] * s, IZREZ[3] * (1 - 2 / h) * s);
      // hiter gib kaže čiste sličice, le počasen se med njimi preliva
      if (Math.abs(hitrost) > 0.35 || Math.abs(n - Math.round(n)) < 0.06) return slika(Math.round(n));
      const i = Math.floor(n);
      slika(i);
      if (i + 1 < GLAV) {
        x.globalAlpha = n - i;
        slika(i + 1);
        x.globalAlpha = 1;
      }
    };
    const draw = (ms: number) => {
      id = requestAnimationFrame(draw);
      const now = ms / 1000;
      const dt = Math.min(0.05, now - last);
      last = now;
      const on = t0.current > 0;
      const t = on ? Math.max(0, (ms - t0.current) / 1000) : -1;
      const w = on ? t - WAKE : -9;
      const land = W > H && W >= 700;
      const s = land ? Math.min(H * (H < 520 ? 0.9 : 1.03), W * 0.8) : Math.min(W * 1.6, (H - 100 - H * (H > 740 ? 0.285 : 0.19)) / 0.88);
      const fx = (land ? W * 0.7 : W * 0.5) - s * 0.473;
      const fy = (land ? H * 0.972 : H - 96) - s * 0.945;
      if (spot.current.y !== fy || spot.current.s !== s) koren.current?.style.setProperty('--srce', `${Math.round(fy + s * 0.55)}px`);
      spot.current = { x: fx, y: fy, s };
      if (on && !poc) {
        poc = true;
        razbij(now, tapAt.current.x, tapAt.current.y, 18, 360);
        lupina?.zacni((tapAt.current.x - fx) / s, (tapAt.current.y - fy) / s);
      }
      if (w > 0 && !hit) {
        hit = true;
        osip(now, 70);
        razbij(now, fx + s * 0.5, fy + s * 0.5, 40, 820);
        buzz([120, 60, 60]);
        setUp(true);
        if (!told.current) onAwake();
        told.current = true;
      }
      let quake = w > 0 && w < 3 ? Math.exp(-w * 2.6) * 17 : 0;
      // ob dotiku kamen poči, potem se trese vedno močneje, dokler ne eksplodira
      if (on && w < 0) quake += 11 * Math.exp(-t * 9) + 5.5 * (t / WAKE) ** 3;
      // udarec napisa strese jamo še enkrat
      if (w > 0.32 && w < 2) quake += 9 * Math.exp(-(w - 0.32) * 6);
      // dvigne glavo, pogleda igralca in ostane živ: diha, včasih pogleda po šahovnici
      let cilj = w < 0 ? 0 : w < 0.75 ? 0.45 : 1 - 0.55 * Math.max(0, Math.sin(w * 0.33 - 1.4)) ** 9;
      let skok = 0;
      let trd = 0;
      for (const m of moves.current) {
        const u = (ms - m.at) / 1000;
        if (u > 3) continue;
        if (m.k === 'vstane') {
          if (u < 0.75) cilj = 0.42;
          if (u > 0.62) quake += 6 * Math.exp(-(u - 0.62) * 6);
        } else if (m.k === 'praska') {
          if (u < 0.9) cilj = 0.72 + 0.26 * Math.sin(u * 17) * (1 - u);
        } else {
          // figura poskoči in trdo pristane na šahovnici
          if (u < 0.36) {
            skok = Math.sin((u / 0.36) * Math.PI) * 0.055;
            cilj = 0.5;
          } else {
            if (!m.landed) {
              m.landed = true;
              cry('pristanek', 1.5);
              prasi.push({ at: now, n: Math.random() * 6 });
            }
            quake += 10 * Math.exp(-(u - 0.36) * 6);
            trd = 0.012 * Math.exp(-(u - 0.36) * 14);
          }
        }
      }
      const sila = calm ? 30 : w < 0.75 ? 95 : 48;
      hitrost += ((cilj - gib) * sila - hitrost * (w < 0.75 ? 11 : 9.5)) * dt;
      gib += hitrost * dt;
      const utrip = on ? 0 : srce(now);
      // srce pospešuje do eksplozije, kot v zvoku
      const hitro = on && w < 0 ? UTRIPI.slice(1).reduce((n, b) => n + (t > b ? Math.exp(-(t - b) * 14) : 0), 1.1 * Math.exp(-t * 7)) : 0;
      x.setTransform(D, 0, 0, D, 0, 0);
      x.fillStyle = '#3a2616';
      x.fillRect(0, 0, W, H);
      const noga = { x: fx + s * 0.48, y: fy + s * 0.9 };
      if (!calm) {
        // kamera se pred eksplozijo zategne, nato jo odrine
        const zz = 1.012 + (on ? (w < 0 ? 0.035 * (t / WAKE) ** 2 : 0.13 * Math.exp(-w * 3.4)) : 0);
        x.translate(noga.x, noga.y - s * 0.3);
        x.scale(zz, zz);
        x.translate(-noga.x, -(noga.y - s * 0.3));
        x.translate(quake * Math.sin(now * 71), quake * Math.cos(now * 63));
      }
      if (plosca.width) {
        // ozadje je vezano na figuro, da se senca ujema; kjer ga na visokem zaslonu zmanjka, se raztegne samo rob
        const rob = 30;
        const k = Math.max(1, (noga.x + rob) / (s * (0.48 - PLOSCA[0])), (W - noga.x + rob) / (s * (PLOSCA[0] + PLOSCA[2] - 0.48)));
        const px = noga.x + (PLOSCA[0] - 0.48) * s * k;
        const py = noga.y + (PLOSCA[1] - 0.9) * s * k;
        const pw = PLOSCA[2] * s * k;
        const ph = PLOSCA[3] * s * k;
        const trak = plosca.height * 0.07;
        // rob se nadaljuje zrcalno, da na stiku ni šiva
        const zrcalo = (sy: number, stik: number, vis: number, smer: 1 | -1) => {
          x.save();
          x.translate(0, stik);
          x.scale(1, -1);
          x.drawImage(plosca, 0, sy, plosca.width, trak, px, smer > 0 ? -vis : 0, pw, vis);
          x.restore();
        };
        if (py > -rob) zrcalo(0, py + 1, py + rob + 1, -1);
        if (py + ph < H + rob) zrcalo(plosca.height - trak, py + ph - 1, H + rob - py - ph + 1, 1);
        x.drawImage(plosca, px, py, pw, ph);
        // pred prebujenjem je v jami še mrak
        const mrak = on ? 0.2 * (1 - ease(-0.1, 0.5, w)) : 0.2;
        if (mrak > 0.005) {
          x.fillStyle = `rgba(24,14,6,${mrak})`;
          x.fillRect(-60, -60, W + 120, H + 120);
        }
      }
      x.save();
      x.translate(fx, fy - skok * s);
      if (on && w > 1.5 && !calm) trd -= 0.0022 * (1 + Math.sin(now * 1.5));
      if (trd) {
        x.translate(0, s * 0.9);
        x.scale(1 + trd, 1 - trd);
        x.translate(0, -s * 0.9);
      }
      const cela = !calm && lupina;
      if (cela && on && w >= 0) lupina!.ozadje(x, s, w);
      if (!on) {
        // skala v utripu srca komaj opazno trzne
        x.translate(calm ? 0 : 1.1 * utrip * Math.sin(now * 80), 0);
        x.drawImage(skorja, 0, 0, s, s);
      } else if (w < 0) {
        if (cela) {
          figura(s);
          // dokler so razpoke še plitve, je pod njimi kamen
          const cel = 1 - 1.6 * lupina!.napredek(t);
          if (cel > 0) {
            x.globalAlpha = Math.min(1, cel * 2);
            x.drawImage(skorja, 0, 0, s, s);
            x.globalAlpha = 1;
          }
          lupina!.pred(x, s, t, Math.min(1, hitro));
        } else x.drawImage(skorja, 0, 0, s, s);
      } else figura(s);
      x.restore();
      if (!on && utrip > 0.9 && now - zadnji > 0.5) {
        zadnji = now;
        drobci(now, fx + s * (0.3 + 0.3 * Math.random()), fy + s * (0.3 + 0.3 * Math.random()));
      }
      // prah, ki ga figura dvigne ob pristanku
      prasi = prasi.filter((q) => now - q.at < 1.4);
      for (const q of prasi) lupina?.prah(x, noga.x, noga.y, s, now - q.at, q.n);
      if (w > 0 && w < 0.4) {
        x.fillStyle = `rgba(255,248,232,${0.92 * Math.max(0, 1 - w / 0.17) ** 1.7})`;
        x.fillRect(-60, -60, W + 120, H + 120);
      }
      if (!calm && lupina?.leti(w)) {
        x.save();
        x.translate(fx, fy);
        lupina.po(x, s, w);
        x.restore();
      }
      kosi = kosi.filter((k) => now - k.at < 2.4 && k.y < H + 60);
      for (const k of kosi) {
        k.vy += 1500 * dt;
        k.x += k.vx * dt;
        k.y += k.vy * dt;
        k.a += k.va * dt;
        x.fillStyle = k.r > 7 ? '#5d5145' : '#7a6b5b';
        x.beginPath();
        for (let i = 0; i < k.n; i++) {
          const q = k.a + (i / k.n) * 6.283;
          const r = k.r * (0.7 + 0.3 * Math.sin(i * 5.1 + k.r));
          x[i ? 'lineTo' : 'moveTo'](k.x + Math.cos(q) * r, k.y + Math.sin(q) * r);
        }
        x.fill();
      }
      // prah v svetlobi
      for (const p of motes) {
        p.y -= p.v * dt;
        p.x += Math.sin(now * 0.4 + p.p) * 0.0003;
        if (p.y < 0) p.y = 1;
        x.fillStyle = `rgba(255,246,226,${0.2 + 0.34 * Math.sin(now + p.p) ** 2})`;
        x.beginPath();
        x.arc(p.x * W, p.y * H, p.r, 0, 7);
        x.fill();
      }
      specks = specks.filter((p) => now - p.at < 5);
      for (const p of specks) {
        p.v += dt * 0.5;
        p.y += p.v * dt;
        if (p.y > 1.05) continue;
        x.fillStyle = 'rgba(120,102,82,.8)';
        x.fillRect((p.x + p.s * p.y) * W, p.y * H, p.r, p.r * 1.6);
      }
      x.setTransform(D, 0, 0, D, 0, 0);
      // zgoraj temneje, da se napis bere
      const g = x.createLinearGradient(0, 0, 0, H * 0.4);
      g.addColorStop(0, 'rgba(14,8,3,.62)');
      g.addColorStop(0.55, 'rgba(14,8,3,.22)');
      g.addColorStop(1, 'rgba(14,8,3,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, W, H * 0.4);
    };
    // najprej vse slike, da se figura ne sestavlja pred očmi
    let live = true;
    let kos = 0;
    const slika = (i: HTMLImageElement) => i.decode().catch(() => undefined).then(() => window.RXL?.part(0.6 + 0.1 * ++kos));
    void Promise.all([plosca, skorja, osnova].map(slika)).then(() => {
      if (!live) return;
      if (!awake && !calm) narezi();
      window.setTimeout(() => { if (live) glave.src = glaveUrl; }, 600);
      id = requestAnimationFrame((ms) => {
        draw(ms);
        void window.RXL?.done();
      });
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
