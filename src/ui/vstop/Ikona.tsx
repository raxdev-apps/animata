import React, { useState } from 'react';
import { NAME } from '../../engine/ime';
import type { Lang } from '../../engine/i18n';
import { tap } from '../ui';

/** Začasno: klik zamenja temen in zlat rob ikone, dokler ne izberemo enega. */
const KEY = 'animata-ikona';
const BASE = import.meta.env.BASE_URL;
type Rim = 'temna' | 'zlata';
const read = (): Rim => {
  try {
    return localStorage.getItem(KEY) === 'zlata' ? 'zlata' : 'temna';
  } catch {
    return 'temna';
  }
};
const tab = (r: Rim) => document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', `${BASE}icon-64${r === 'zlata' ? '-zlata' : ''}.png`);
if (read() === 'zlata') tab('zlata');
const all = new Set<(r: Rim) => void>();

export const IkonaIgre: React.FC<{ lang: Lang; className?: string }> = ({ lang, className = '' }) => {
  const [rim, setRim] = useState(read);
  React.useEffect(() => {
    all.add(setRim);
    return () => void all.delete(setRim);
  }, []);
  return (
    <button
      type="button"
      className={`ikona-igre ${rim} ${className}`}
      aria-label={lang === 'sl' ? `Ikona ${NAME}: zamenjaj rob` : `${NAME} icon: switch the rim`}
      onClick={(e) => {
        e.stopPropagation();
        tap();
        const n: Rim = rim === 'zlata' ? 'temna' : 'zlata';
        try {
          localStorage.setItem(KEY, n);
        } catch {
          /* velja do osvežitve */
        }
        tab(n);
        all.forEach((f) => f(n));
      }}
    >
      <img src={`${BASE}ikona-temna.webp`} alt="" width={168} height={168} />
      <img src={`${BASE}ikona-zlata.webp`} alt="" width={168} height={168} />
    </button>
  );
};
