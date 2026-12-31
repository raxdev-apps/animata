import React, { useEffect, useRef, useState } from 'react';
import type { Lang } from '../../engine/i18n';
import { Gumb, Okno } from '../../ui/kamen/Kamen';
import { useUkazi } from './glas/povsod';
import { KljucIkona } from './KljuciOkno';

const slike = import.meta.glob('./assets/oglas/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const IGRE = ['rxhq', 'game11v1', 'avtoplac', 'sproxi'];
const IME: Record<string, string> = { rxhq: 'RXHQ', game11v1: 'Game11v1', avtoplac: 'Avtoplac', sproxi: 'Sproxi' };
const CAS = 15;
const KEY = 'raka-oglas';

/** Kratek oglas za našo igro. Ključ dobi, kdor ga pogleda do konca; čas teče samo, ko je stran vidna. */
export const Oglas: React.FC<{ lang: Lang; onDone: (seen: boolean) => void }> = ({ lang, onDone }) => {
  const L = (a: string, b: string) => (lang === 'sl' ? a : b);
  const [igra] = useState(() => {
    let n = 0;
    try {
      n = (+(localStorage.getItem(KEY) || 0) || 0) % IGRE.length;
      localStorage.setItem(KEY, String(n + 1));
    } catch {
      /* vedno prva */
    }
    return IGRE[n];
  });
  const [t, setT] = useState(0);
  const link = useRef(false);
  useEffect(() => {
    let last = performance.now();
    const step = () => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      // kdor odpre igro iz oglasa, mu čas teče naprej
      if (document.visibilityState === 'visible' || link.current) setT((v) => Math.min(CAS, v + dt));
      if (document.visibilityState === 'visible') link.current = false;
    };
    const id = window.setInterval(step, 200);
    document.addEventListener('visibilitychange', step);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', step);
    };
  }, []);
  const ok = t >= CAS;
  useUkazi(true, ['close'], () => onDone(ok));
  const url = `https://raxdevlab.com/#izdelek-${igra}`;
  return (
    <Okno label={L('Oglas', 'Ad')} className="oglas zaklep">
      <a className="slika" href={url} target="_blank" rel="noopener noreferrer" onClick={() => { link.current = true; }} aria-label={L(`Oglas: ${IME[igra]}, odpri na raxdevlab.com`, `Ad: ${IME[igra]}, open on raxdevlab.com`)}>
        <img src={slike[`./assets/oglas/${igra}-${lang}.webp`]} alt="" />
      </a>
      <p className="mali">{L(`Oglas: ${IME[igra]} na raxdevlab.com`, `Ad: ${IME[igra]} on raxdevlab.com`)}</p>
      <div className="cas" aria-hidden="true"><i style={{ width: `${(t / CAS) * 100}%` }} /></div>
      <Gumb pri disabled={!ok} icon={<KljucIkona size={46} />} onClick={() => onDone(true)}>{ok ? L('Vzemi ključ', 'Take the key') : L(`Še ${Math.ceil(CAS - t)} s`, `${Math.ceil(CAS - t)} s left`)}</Gumb>
      {!ok && <Gumb onClick={() => onDone(false)}>{L('Zapri brez ključa', 'Close without the key')}</Gumb>}
    </Okno>
  );
};
