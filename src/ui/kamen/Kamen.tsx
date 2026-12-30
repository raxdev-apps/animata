import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import type { Lang } from '../../engine/i18n';
import { Rival, rivalName, rivalShort } from '../../engine/rivals';
import { Progress } from '../../engine/progression';
import { buzz, tap } from '../ui';
import { chisel, klesarReady, Look, PAD, Pit } from './klesar';
import { setSlog, slog, SLOGI, useSlog } from './slog';
import './pisave.css';
import './kamen.css';

const faces = import.meta.glob('./assets/obraz-*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export type Portrait = `${'w' | 'k'}${'p' | 'n' | 'b' | 'r' | 'q' | 'k'}`;
export const portrait = (p: Portrait): string => faces[`./assets/obraz-${p}.webp`];

const hash = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7);

/** Nariše besedilo in ikone elementa natančno tja, kjer že stojijo. */
function carver(el: HTMLElement): (c: CanvasRenderingContext2D) => void {
  const box = el.getBoundingClientRect();
  const k = el.offsetWidth / (box.width || 1);
  const at = (r: DOMRect) => ({ x: (r.left - box.left) * k, y: (r.top - box.top) * k, w: r.width * k, h: r.height * k });
  const words: { t: string; x: number; y: number; h: number; font: string; sp: string }[] = [];
  const tree = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = tree.nextNode(); n; n = tree.nextNode()) {
    const p = n.parentElement!;
    if (!n.textContent?.trim() || p.closest('[data-plain]')) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getClientRects()[0];
    if (!r) continue;
    const s = getComputedStyle(p);
    words.push({ t: n.textContent, ...at(r), font: `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`, sp: s.letterSpacing });
  }
  const icons = [...el.querySelectorAll('svg')].filter((s) => !s.closest('[data-plain]')).map((s) => ({ s, ...at(s.getBoundingClientRect()) }));
  return (c) => {
    c.textBaseline = 'alphabetic';
    for (const w of words) {
      c.font = w.font;
      if ('letterSpacing' in c) (c as unknown as { letterSpacing: string }).letterSpacing = w.sp === 'normal' ? '0px' : w.sp;
      const m = c.measureText(w.t);
      const up = m.fontBoundingBoxAscent ?? w.h * 0.76;
      const dn = m.fontBoundingBoxDescent ?? w.h * 0.24;
      c.fillText(w.t, w.x, w.y + (w.h - up - dn) / 2 + up);
    }
    for (const { s, x, y, w } of icons) {
      const vb = (s.getAttribute('viewBox') || '0 0 24 24').split(' ').map(Number);
      const z = w / vb[2];
      const full = s.getAttribute('fill') !== 'none';
      c.save();
      c.translate(x, y);
      c.scale(z, z);
      c.lineWidth = +(s.getAttribute('stroke-width') || 2) * 1.12;
      c.lineCap = c.lineJoin = 'round';
      for (const e of s.children) {
        const v = (n: string) => +(e.getAttribute(n) || 0);
        const p = new Path2D();
        if (e.tagName === 'path') p.addPath(new Path2D(e.getAttribute('d') || ''));
        else if (e.tagName === 'circle') p.arc(v('cx'), v('cy'), v('r'), 0, 7);
        else if (e.tagName === 'rect') p.roundRect ? p.roundRect(v('x'), v('y'), v('width'), v('height'), v('rx')) : p.rect(v('x'), v('y'), v('width'), v('height'));
        else if (e.tagName === 'line') {
          p.moveTo(v('x1'), v('y1'));
          p.lineTo(v('x2'), v('y2'));
        } else {
          const q = (e.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
          for (let i = 0; i < q.length; i += 2) p[i ? 'lineTo' : 'moveTo'](q[i], q[i + 1]);
          if (e.tagName === 'polygon') p.closePath();
        }
        if (full) c.fill(p);
        else c.stroke(p);
      }
      c.restore();
    }
  };
}

const queue = new Set<() => void>();
let raf = 0;
const soon = (f: () => void) => {
  queue.add(f);
  raf ||= requestAnimationFrame(() => {
    raf = 0;
    const l = [...queue];
    queue.clear();
    l.forEach((x) => x());
  });
};

type StoneProps<T extends 'div' | 'button' | 'span' | 'h1'> = { as?: T; look?: Look; r?: number; seed?: number } & Omit<React.ComponentPropsWithoutRef<T>, 'as'>;
/** Kos kamna. Vsebina ostane pravo besedilo (za bralnike in izbiro), na zaslonu pa jo vidiš vklesano. */
export function Stone<T extends 'div' | 'button' | 'span' | 'h1' = 'div'>({ as, look = 'slab', r = 10, seed, className = '', children, ...p }: StoneProps<T>) {
  const ref = useRef<HTMLElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const key = useRef('');
  const args = useRef({ look, r, seed });
  args.current = { look, r, seed };
  const draw = useRef(() => {
    const el = ref.current;
    const c = cv.current;
    if (!el || !c || !el.offsetWidth) return;
    const { look: lk, r: rad, seed: sd } = args.current;
    if (slog() !== 'kamen' && lk !== 'gold') {
      if (key.current) c.width = c.height = 1;
      key.current = '';
      el.classList.remove('cut');
      return;
    }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const carve = lk !== 'slab';
    const pits: Pit[] = carve ? [] : [...el.querySelectorAll<HTMLElement>('[data-pit]')].map((e) => {
      let x = 0;
      let y = 0;
      for (let q: HTMLElement | null = e; q && q !== el; q = q.offsetParent as HTMLElement | null) {
        x += q.offsetLeft;
        y += q.offsetTop;
      }
      return { x, y, w: e.offsetWidth, h: e.offsetHeight, r: +(e.dataset.pit || 8) };
    });
    const sig = carve ? [...el.children].filter((e) => e !== c).map((e) => e.outerHTML).join('') + el.textContent : JSON.stringify(pits);
    const k = [lk, w, h, dpr, rad, sig].join('|');
    if (k === key.current) return;
    const ok = chisel(c, { w, h, look: lk, r: rad, dpr, pits, seed: sd ?? hash((el.textContent || '').slice(0, 14) + w), carve: carve ? carver(el) : undefined });
    if (ok) key.current = k;
    el.classList.toggle('cut', ok);
  });
  useLayoutEffect(() => {
    void klesarReady().then((ok) => ok && soon(draw.current));
  });
  useEffect(() => {
    const o = new ResizeObserver(() => key.current && soon(draw.current));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  useSlog(); // ob menjavi videza se nariše znova
  const Tag = (as || 'div') as React.ElementType;
  return (
    <Tag ref={ref} className={`st ${look} ${className}`} {...p}>
      <canvas ref={cv} aria-hidden="true" style={{ left: -PAD, top: -PAD, width: `calc(100% + ${2 * PAD}px)`, height: `calc(100% + ${2 * PAD}px)` }} />
      {children}
    </Tag>
  );
}

type Btn = React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: React.ReactNode; pri?: boolean; on?: boolean };
export const Gumb: React.FC<Btn> = ({ icon, pri, on, children, className = '', onClick, ...p }) => (
  <Stone as="button" type="button" look={pri ? 'pri' : on ? 'on' : 'btn'} className={`gumb ${icon && !children ? 'solo' : ''} ${className}`} onClick={(e: React.MouseEvent<HTMLButtonElement>) => { tap(); buzz(8); onClick?.(e); }} {...p}>
    {icon}
    {children && <span>{children}</span>}
  </Stone>
);
export const Ikona: React.FC<Btn & { label: string }> = ({ label, children, ...p }) => <Gumb {...p} icon={children} aria-label={label} title={label} />;

/** Izbira ene od možnosti, vsaka je svoj kamen. */
export function Izbira<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="izbira" role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <Gumb key={String(v)} on={v === value} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</Gumb>
      ))}
    </div>
  );
}

export const Stikalo: React.FC<{ on: boolean; onChange: (v: boolean) => void; title: string; text?: string }> = ({ on, onChange, title, text }) => (
  <button type="button" className="stikalo" role="switch" aria-checked={on} onClick={() => { tap(); buzz(8); onChange(!on); }}>
    <span>
      <b>{title}</b>
      {text}
    </span>
    <Stone as="span" className="tir" r={16} seed={5}><i data-pit="13" /><em><Stone as="span" look="pri" r={14} seed={6} /></em></Stone>
  </button>
);

/** Portret kamnite figure v okroglem okvirju. */
export const Medaljon: React.FC<{ who: Portrait; size: number; on?: boolean; dim?: boolean; done?: boolean }> = ({ who, size, on, dim, done }) => (
  <Stone as="span" className={`medal ${on ? 'on' : ''} ${dim ? 'dim' : ''}`} r={99} seed={hash(who)} style={{ width: size, height: size }}>
    <img src={portrait(who)} alt="" draggable={false} />
    {done && <i><Check size={Math.max(12, size * 0.24)} strokeWidth={4} /></i>}
  </Stone>
);
/** Vsak nasprotnik je ena od črnih figur. */
export const RIVAL_FACE = ['p', 'n', 'b', 'r', 'k'] as const;

export const Tekmeci: React.FC<{ lang: Lang; list: Rival[]; value: number; side?: 'w' | 'k'; onChange: (i: number) => void }> = ({ lang, list, value, side = 'k', onChange }) => (
  <div>
    <div className="tekmeci">
      {list.map((r, i) => (
        <button type="button" key={r.id} aria-pressed={i === value} onClick={() => { tap(); buzz(8); onChange(i); }}>
          <Medaljon who={`${side}${RIVAL_FACE[i]}`} size={60} on={i === value} done={Progress.hasBeaten(r.id)} />
          {rivalShort(r, lang)}
        </button>
      ))}
    </div>
    <p className="opis"><b>{rivalName(list[value], lang)}.</b> {lang === 'sl' ? list[value].slT : list[value].enT}</p>
  </div>
);

/** Okno: ena kamnita plošča čez zatemnjeno jamo. */
export const Okno: React.FC<{ label: string; onClose?: () => void; className?: string; top?: React.ReactNode; children: React.ReactNode }> = ({ label, onClose, className = '', top, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close.current?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className={`tema ${className}`} onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="okno" onClick={(e) => e.stopPropagation()}>
        {top}
        <Stone r={13} seed={hash(label)}>{children}</Stone>
      </div>
    </div>
  );
};
export const Naslov: React.FC<{ children: string; className?: string }> = ({ children, className = '' }) => <Stone as="h1" look="gold" className={`naslov ${className}`} seed={3} style={{ ['--n' as string]: Math.max(6, children.length) }}><span>{children}</span></Stone>;

/** Samo v preizkusni različici: primerjava videzov v živo. */
export const IzbiraSloga: React.FC<{ sl: boolean }> = ({ sl }) => {
  const v = useSlog();
  if (!import.meta.env.VITE_TEST) return null;
  return (
    <div className="niz">
      <b className="mali">{sl ? 'Preizkus: videz gumbov' : 'Test: button look'}</b>
      <Izbira label={sl ? 'Videz gumbov' : 'Button look'} value={v} options={SLOGI.map(([k, a, b]) => [k, sl ? a : b])} onChange={setSlog} />
    </div>
  );
};
