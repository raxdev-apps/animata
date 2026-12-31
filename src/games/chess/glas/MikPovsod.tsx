import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import type { Lang } from '../../../engine/i18n';
import { Snd } from '../../../engine/sound';
import { buzz } from '../../../ui/ui';
import { canListen } from './uho';
import { EAR_TEXT } from './Glas';
import { Povsod, useGlas } from './povsod';
import { label } from './ukazi';

/** Gumb za glas, ki spremlja celo igro: vedno spodaj desno, en dotik ga vklopi ali izklopi. */
export const MikPovsod: React.FC<{ lang: Lang; quiet?: boolean }> = ({ lang, quiet = false }) => {
  const L = (a: string, b: string) => (lang === 'sl' ? a : b);
  const g = useGlas();
  const el = useRef<HTMLButtonElement>(null);
  const [tip, setTip] = useState('');
  const timer = useRef(0);
  const show = (t: string, ms: number) => {
    clearTimeout(timer.current);
    setTip(t);
    timer.current = window.setTimeout(() => setTip(''), ms);
  };
  const bad = g.on && g.state !== 'on' && g.state !== 'off' && g.state !== 'sleep';
  useEffect(() => {
    Povsod.level = (v) => el.current?.style.setProperty('--glas', v.toFixed(2));
    return () => {
      Povsod.level = () => undefined;
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (g.heard) show(`»${label(g.heard.c, lang)}«`, 1500);
  }, [g.heard]);
  const words = g.cmds.filter((c) => c !== 'stop').slice(0, 4).map((c) => label(c, lang)).join(', ');
  const key = `${g.on}${g.state}${words}`;
  const fresh = useRef(false);
  useEffect(() => {
    if (quiet || !g.on) return;
    if (bad) show(EAR_TEXT[g.state as keyof typeof EAR_TEXT][lang === 'sl' ? 0 : 1], 9000);
    else if (g.state === 'on' && fresh.current && words) {
      fresh.current = false;
      show(L(`Poslušam. Reci: ${words}.`, `Listening. Say: ${words}.`), 6000);
    }
  }, [key]);
  if (!canListen()) return null;
  return (
    <div className={`povsod kamen ${g.on ? (bad ? 'ovira' : g.state === 'on' ? 'slusa' : 'caka') : ''}`}>
      {tip && <p role="status">{tip}</p>}
      <button
        ref={el}
        type="button"
        aria-pressed={g.on}
        aria-label={g.on ? L('Izklopi glasovne ukaze', 'Turn voice commands off') : L('Vklopi glasovne ukaze', 'Turn voice commands on')}
        onClick={() => {
          Snd.init();
          Snd.click();
          buzz(10);
          if (bad) {
            show(EAR_TEXT[g.state as keyof typeof EAR_TEXT][lang === 'sl' ? 0 : 1], 9000);
            return Povsod.wake();
          }
          fresh.current = !g.on;
          if (g.on) show(L('Glas je izklopljen.', 'Voice is off.'), 1600);
          Povsod.set(!g.on);
        }}
      >
        {g.on && !bad ? <Mic size={27} /> : <MicOff size={27} />}
      </button>
    </div>
  );
};
