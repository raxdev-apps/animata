import React, { useEffect, useRef, useState } from 'react';
import { Check, Flame, Menu } from 'lucide-react';
import type { Lang } from '../engine/i18n';
import { FaceSpec, GameId, Rival, rivalName, rivalShort } from '../engine/rivals';
import { MatchReward, Progress } from '../engine/progression';
import { Snd } from '../engine/sound';
import { Face, YOU } from './Face';
import { Zn } from '../components/Zn';

/** Kratek dotik v roki (telefoni, ki to podpirajo). */
export function buzz(ms: number | number[] = 12): void {
  try {
    if (Snd.isEnabled()) navigator.vibrate?.(ms);
  } catch {
    /* brez tresenja */
  }
}

export const tap = (): void => {
  Snd.init();
  Snd.click();
};

export const Round: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }> = ({ label, children, className = '', ...p }) => (
  <button {...p} aria-label={label} title={label} className={`round ${className}`}>
    {children}
  </button>
);

export const Big: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'go' | 'soft' }> = ({ kind = 'go', className = '', ...p }) => (
  <button {...p} className={`big ${kind} ${className}`} />
);

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <button key={String(v)} aria-pressed={v === value} onClick={() => { tap(); onChange(v); }}>
          {t}
        </button>
      ))}
    </div>
  );
}

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="field">
    <span>{label}</span>
    {children}
  </div>
);

export const Sheet: React.FC<{ children: React.ReactNode; onClose?: () => void; label: string }> = ({ children, onClose, label }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="veil" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="sheet" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
};

/** Izbira nasprotnika: obrazi od lažjega k težjemu. */
export const RivalPick: React.FC<{ lang: Lang; list: Rival[]; value: number; onChange: (i: number) => void }> = ({ lang, list, value, onChange }) => (
  <div>
    <div className="rivals">
      {list.map((r, i) => (
        <button key={r.id} aria-pressed={i === value} onClick={() => { tap(); onChange(i); }}>
          <span className="pic">
            <Face f={r.face} size={58} mood={Progress.hasBeaten(r.id) ? 'sad' : 'ok'} />
            {Progress.hasBeaten(r.id) && <i><Check size={13} strokeWidth={4} /></i>}
          </span>
          {rivalShort(r, lang)}
        </button>
      ))}
    </div>
    <p className="says">
      <b>{rivalName(list[value], lang)}.</b> {lang === 'sl' ? list[value].slT : list[value].enT}
    </p>
  </div>
);

export const firstUnbeaten = (list: Rival[]): number => {
  const i = list.findIndex((r) => !Progress.hasBeaten(r.id));
  return i < 0 ? list.length - 1 : i;
};

export const TopBar: React.FC<{ lang: Lang; onMenu: () => void; children?: React.ReactNode; right?: React.ReactNode }> = ({ lang, onMenu, children, right }) => (
  <header className="bar">
    <Round label={lang === 'sl' ? 'Meni' : 'Menu'} onClick={() => { tap(); onMenu(); }}>
      <Menu size={21} />
    </Round>
    <div className="mid">{children}</div>
    {right ?? <span className="round ghost" />}
  </header>
);

export const Side: React.FC<{ name: string; face?: FaceSpec; on: boolean; small?: boolean; children: React.ReactNode }> = ({ name, face, on, small, children }) => (
  <div className={`side ${on ? 'on' : ''} ${small ? 'small' : ''}`}>
    <Face f={face || YOU} size={34} />
    <div>
      <span>{name}</span>
      {children}
    </div>
  </div>
);

/** Namig za prvo igro. Izgine po prvi potezi in se ne vrne. */
export function useHint(id: string): [boolean, () => void] {
  const key = `rakagame-hint-${id}`;
  const [show, setShow] = useState(() => {
    try {
      return !localStorage.getItem(key);
    } catch {
      return true;
    }
  });
  return [
    show,
    () => {
      if (!show) return;
      setShow(false);
      try {
        localStorage.setItem(key, '1');
      } catch {
        /* pokaže se še naslednjič */
      }
    },
  ];
}

const COL = ['#ffc64d', '#ff7a59', '#6fd3a4', '#7fb0e8', '#f29bb7'];
export const Confetti: React.FC = () => (
  <div className="confetti" aria-hidden="true">
    {Array.from({ length: 28 }, (_, i) => (
      <i key={i} style={{ left: `${(i * 37) % 100}%`, background: COL[i % 5], animationDelay: `${(i % 9) * 0.07}s`, ['--dx' as string]: `${((i * 53) % 90) - 45}px`, ['--r' as string]: `${(i * 97) % 720}deg` }} />
    ))}
  </div>
);

export interface EndInfo {
  outcome: 'win' | 'loss' | 'draw' | 'local';
  title: string;
  text: string;
  reward: MatchReward;
  stats?: [string, string | number][];
  /** dosežki, osvojeni s to partijo, in naslednji cilj */
  goals?: { id: string; sl: string; en: string }[];
  next?: { sl: string; en: string; now: number; need: number };
}

/** Konec partije: izid, nagrada in ena jasna naslednja poteza. */
export const EndSheet: React.FC<{
  lang: Lang;
  game: GameId;
  info: EndInfo;
  rival?: Rival;
  next?: Rival;
  onAgain: () => void;
  onNext?: () => void;
  onHome: () => void;
  children?: React.ReactNode;
}> = ({ lang, info, rival, next, onAgain, onNext, onHome, children }) => {
  const sl = lang === 'sl';
  const { reward: r, outcome } = info;
  const won = outcome === 'win';
  const goNext = won && next && onNext;
  const pct = Progress.getRankProgress().pct;
  return (
    <Sheet label={info.title}>
      {won && <Confetti />}
      <div className="end">
        {rival && <Face f={rival.face} size={84} mood={won ? 'sad' : outcome === 'loss' ? 'glad' : 'ok'} />}
        <h2>{info.title}</h2>
        <p>{info.text}</p>
        {info.stats && (
          <dl className="stats">
            {info.stats.map(([k, v]) => (
              <div key={k}>
                <dd>{v}</dd>
                <dt>{k}</dt>
              </div>
            ))}
          </dl>
        )}
        {children}
        {(r.xp > 0 || r.mrx > 0) && (
          <div className="got">
            {r.xp > 0 && <b>+{r.xp} XP</b>}
            {r.mrx > 0 && <b><Zn t={`+${r.mrx} mRX`} /></b>}
            {r.streak >= 2 && won && <b className="hot"><Flame size={17} /> {r.streak} {sl ? 'zapored' : 'in a row'}</b>}
          </div>
        )}
        {r.xp > 0 && <div className="xp" aria-hidden="true"><i style={{ width: `${Math.round(pct * 100)}%` }} /></div>}
        {r.levelUp && <p className="up">{sl ? 'Nova stopnja v klubu!' : 'New club rank!'}</p>}
        <Big onClick={() => { tap(); (goNext ? onNext! : onAgain)(); }}>
          {goNext ? (sl ? `Izzovi ${next!.slA}` : `Challenge ${next!.enS}`) : outcome === 'loss' ? (sl ? 'Hočem revanšo' : 'Rematch') : sl ? 'Še enkrat' : 'Play again'}
        </Big>
        <div className="row">
          {goNext && <Big kind="soft" onClick={() => { tap(); onAgain(); }}>{sl ? 'Še enkrat' : 'Again'}</Big>}
          <Big kind="soft" onClick={() => { tap(); onHome(); }}>{sl ? 'V klub' : 'To the club'}</Big>
        </div>
      </div>
    </Sheet>
  );
};

/** Meni med igro: nadaljuj, nastavitve partije, nova partija, zvok, v klub. */
export const MatchSheet: React.FC<{
  lang: Lang;
  title: string;
  /** igralec je v meniju spremenil nastavitve: glavni gumb začne novo partijo */
  changed: boolean;
  onClose: () => void;
  onStart: () => void;
  onHome: () => void;
  children: React.ReactNode;
}> = ({ lang, title, changed, onClose, onStart, onHome, children }) => {
  const sl = lang === 'sl';
  const [snd, setSnd] = useState(() => Snd.isEnabled());
  return (
    <Sheet label={title} onClose={onClose}>
      <h2>{title}</h2>
      {children}
      <Big onClick={() => { tap(); (changed ? onStart : onClose)(); }}>{changed ? (sl ? 'Začni s tem' : 'Start with this') : sl ? 'Nadaljuj' : 'Continue'}</Big>
      <div className="row">
        <Big kind="soft" onClick={() => { tap(); (changed ? onClose : onStart)(); }}>{changed ? (sl ? 'Nadaljuj' : 'Continue') : sl ? 'Začni znova' : 'Start over'}</Big>
        <Big kind="soft" onClick={() => { tap(); onHome(); }}>{sl ? 'V klub' : 'To the club'}</Big>
        <Big kind="soft" aria-pressed={snd} onClick={() => setSnd(Snd.toggle())}>{snd ? (sl ? 'Utišaj' : 'Mute') : sl ? 'Vklopi zvok' : 'Sound on'}</Big>
      </div>
    </Sheet>
  );
};

/** Shranjene nastavitve partije, da se igra začne z enim dotikom. */
export function loadCfg<T extends object>(key: string, def: T): T {
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(key) || '{}') };
  } catch {
    return def;
  }
}
export function saveCfg(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* naslednjič privzeto */
  }
}
