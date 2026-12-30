import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Footprints, Mic, Swords, Volume2 } from 'lucide-react';
import type { Lang } from '../../../engine/i18n';
import { Snd } from '../../../engine/sound';
import { Gumb, Ikona, Medaljon } from '../../../ui/kamen/Kamen';
import { buzz, tap } from '../../../ui/ui';
import type { Kind } from '../army';
import { BIO } from '../pieceInfo';
import { EAR_TEXT } from '../glas/Glas';
import { read } from '../glas/govor';
import { hush, say } from '../glas/povej';
import type { EarState } from '../glas/poslusaj';
import { AnyEar, canListen, makeEar } from '../glas/uho';
import { HIGH, Studio3D } from './Studio3D';

const ORDER: Kind[] = ['k', 'q', 'r', 'b', 'n', 'p'];
export const LORE: Record<Kind, [string, string]> = {
  k: ['Počasen je, a njegov meč je najtežji. Ko pade on, je konec partije.', 'He is slow, but his sword is the heaviest. When he falls, the game is over.'],
  q: ['Najmočnejša v vojski. Njena sulica doseže vsako smer.', 'The strongest in the army. Her spear reaches in every direction.'],
  r: ['Hodeča trdnjava s kamnitimi pestmi. Pod njenim korakom se trese plošča.', 'A walking tower with fists of stone. The board shakes under its steps.'],
  b: ['Tihi čuvaj s svetilko. Celo partijo hodi samo po svoji barvi polj.', 'A silent keeper with a lantern. It stays on its own colour all game.'],
  n: ['Edini preskoči vse, kar mu stoji na poti, in pristane nasprotniku na glavi.', 'The only one that leaps over everything in its way and lands on its enemy.'],
  p: ['Prvi gre v boj in nikoli ne stopi nazaj. Če pride do konca, postane kraljica.', 'First into battle and never steps back. If it reaches the end, it becomes a queen.'],
};
const HIT: Record<Kind, [string, string]> = { k: ['velik meč', 'great sword'], q: ['sulica', 'spear'], r: ['kamnite pesti', 'stone fists'], b: ['palica s svetilko', 'lantern staff'], n: ['kopita', 'hooves'], p: ['kratek meč', 'short sword'] };

/** Kam gre figura: 7 × 7 polj, figura je na sredini. */
const Gibanje: React.FC<{ k: Kind; label: string }> = ({ k, label }) => {
  const dots: [number, number, boolean?][] = [];
  const ray = (d: number[][], n: number) => d.forEach(([x, y]) => Array.from({ length: n }, (_, i) => dots.push([x * (i + 1), y * (i + 1)])));
  const line = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const diag = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  if (k === 'k') ray([...line, ...diag], 1);
  if (k === 'q') ray([...line, ...diag], 3);
  if (k === 'r') ray(line, 3);
  if (k === 'b') ray(diag, 3);
  if (k === 'n') dots.push([1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]);
  if (k === 'p') dots.push([0, 1], [0, 2], [1, 1, true], [-1, 1, true]);
  return (
    <svg className="gibanje" viewBox="0 0 70 70" role="img" aria-label={label}>
      {Array.from({ length: 49 }, (_, i) => <rect key={i} x={(i % 7) * 10} y={Math.floor(i / 7) * 10} width="10" height="10" fill={(i % 7) + Math.floor(i / 7) & 1 ? 'rgba(180,220,255,.05)' : 'rgba(180,220,255,.15)'} />)}
      <rect x="31" y="31" width="8" height="8" rx="2" fill="#ffc55c" />
      {dots.map(([x, y, hit]) => (hit ? <path key={`${x}${y}`} d={`M${33 + x * 10} ${33 - y * 10}l4 4m0-4l-4 4`} stroke="#ff9a7a" strokeWidth="1.7" strokeLinecap="round" /> : <circle key={`${x}${y}`} cx={35 + x * 10} cy={35 - y * 10} r="2.5" fill="#bfe6ff" />))}
    </svg>
  );
};

/** Predstavitev figur: studio, prava figura na odru in načrt za njo. */
export const Studio: React.FC<{ lang: Lang; side?: 'w' | 'k'; onClose: () => void }> = ({ lang, side = 'w', onClose }) => {
  const i = lang === 'sl' ? 0 : 1;
  const L = (a: string, b: string) => (i ? b : a);
  const box = useRef<HTMLDivElement>(null);
  const info = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const st = useRef<Studio3D | null>(null);
  const ear = useRef<AnyEar | null>(null);
  const [k, setK] = useState<Kind>('k');
  const [white, setWhite] = useState(side === 'w');
  const [busy, setBusy] = useState(true);
  const [mic, setMic] = useState(false);
  const [state, setState] = useState<EarState>('off');
  const first = useRef(true);
  const [tall, setTall] = useState(0);

  useEffect(() => {
    let off = false;
    // pisava mora biti naložena, preden se nariše načrt
    void Promise.race([Promise.all([document.fonts.load('900 40px Cinzel', 'AŠČ'), document.fonts.load('700 40px "Alegreya Sans"', 'Ač1')]), new Promise((ok) => setTimeout(ok, 2000))]).then(() => {
      if (off || !box.current) return;
      const s = new Studio3D(box.current, lang);
      st.current = s;
      s.onBusy = setBusy;
      s.onReady = () => setTall(s.height());
      fit();
      s.show(k, white);
      setTall(s.height());
    });
    return () => {
      off = true;
      st.current?.dispose();
      st.current = null;
      hush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const fit = () => {
    const wide = window.innerWidth > window.innerHeight;
    st.current?.setPad(wide ? 0 : info.current?.offsetHeight ?? 0, wide ? (info.current?.offsetWidth ?? 0) + 8 : 0, wide ? 0 : top.current?.offsetHeight ?? 0);
  };
  useLayoutEffect(() => {
    const o = new ResizeObserver(fit);
    if (info.current) o.observe(info.current);
    window.addEventListener('resize', fit);
    return () => {
      o.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    st.current?.show(k, white);
    if (st.current) setTall(st.current.height());
  }, [k, white]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const go = (n: Kind) => {
    if (n === k) return;
    Snd.init();
    Snd.select();
    buzz(8);
    setK(n);
    void say(lang, [n]);
  };
  const step = (d: number) => go(ORDER[(ORDER.indexOf(k) + d + 6) % 6]);
  const goRef = useRef(go);
  goRef.current = go;
  // figuro lahko tudi pokličeš
  useEffect(() => {
    if (!mic) return;
    const e = makeEar(lang, (t) => {
      const h = t.map((x) => read(x, lang)).find((x) => x.men.length);
      if (h) goRef.current(h.men[0]);
    }, setState, () => ({ legal: [], mode: 'men' }));
    ear.current = e;
    e.want(true);
    return () => e.end();
  }, [mic, lang]);
  const b = BIO[k];
  const m = tall ? `${(tall * HIGH).toFixed(2).replace('.', i ? '.' : ',')} m` : '';
  return (
    <div className="studio kamen" role="dialog" aria-modal="true" aria-label={L('Predstavitev figur', 'Meet the pieces')}>
      <div ref={box} className="platno" />
      <div ref={top} className="vrh">
        <Ikona label={L('Nazaj', 'Back')} onClick={onClose}><ArrowLeft size={25} /></Ikona>
        <span style={{ flex: 1 }} />
        <Gumb aria-label={L('Barva figure', 'Piece colour')} onClick={() => setWhite(!white)}><i className={`barva ${white ? 'bela' : ''}`} />{white ? L('Bela', 'White') : L('Črna', 'Black')}</Gumb>
        {canListen() && <Gumb className={`mik ${mic ? state : 'off'}`} icon={<Mic size={23} />} on={mic && state === 'on'} aria-label={L('Pokliči figuro po imenu', 'Call a piece by name')} title={L('Pokliči figuro po imenu', 'Call a piece by name')} onClick={() => (mic && state !== 'on' && state !== 'off' ? ear.current?.wake() : (setMic(!mic), setState('off')))} />}
      </div>
      <button type="button" className="listaj levo" aria-label={L('Prejšnja figura', 'Previous piece')} onClick={() => step(-1)}><ChevronLeft size={34} /></button>
      <button type="button" className="listaj desno" aria-label={L('Naslednja figura', 'Next piece')} onClick={() => step(1)}><ChevronRight size={34} /></button>
      <div ref={info} className="kartoteka">
        <div className="ime">
          <h1>{b.name[i]}</h1>
          <Ikona label={L('Poslušaj opis', 'Hear the description')} onClick={() => { Snd.init(); void say(lang, [k, `s${k}`, `b${k}`]); }}><Volume2 size={23} /></Ikona>
        </div>
        <p>{mic && state !== 'off' ? (state === 'on' ? L('Poslušam. Povej ime figure.', 'Listening. Say the name of a piece.') : EAR_TEXT[state][i]) : LORE[k][i]}</p>
        <div className="podatki-f">
          <Gibanje k={k} label={b.move[i]} />
          <dl>
            <dt>{L('Gibanje', 'Moves')}</dt><dd>{b.move[i]}</dd>
            <dt>{L('Orožje', 'Weapon')}</dt><dd>{HIT[k][i]}</dd>
            <dt>{L('Vrednost', 'Worth')}</dt><dd>{b.worth[i]}</dd>
            {m && <><dt>{L('Višina', 'Height')}</dt><dd>{m}</dd></>}
          </dl>
        </div>
        <div className="par">
          <Gumb icon={<Footprints size={21} />} disabled={busy} onClick={() => st.current?.walk()}>{L('Hoja', 'Walk')}</Gumb>
          <Gumb icon={<Swords size={21} />} disabled={busy} onClick={() => st.current?.attack()}>{L('Udarec', 'Strike')}</Gumb>
        </div>
        <div className="vrsta-f" role="group" aria-label={L('Figure', 'Pieces')}>
          {ORDER.map((n) => (
            <button type="button" key={n} aria-pressed={n === k} aria-label={BIO[n].name[i]} onClick={() => { tap(); go(n); }}><Medaljon who={`${white ? 'w' : 'k'}${n}`} size={46} on={n === k} /></button>
          ))}
        </div>
      </div>
    </div>
  );
};
export default Studio;
