import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, Check, Mic, Swords, X } from 'lucide-react';
import type { Lang } from '../../../engine/i18n';
import { Snd } from '../../../engine/sound';
import { Gumb, Ikona, Medaljon, Okno, Stikalo } from '../../../ui/kamen/Kamen';
import { tap } from '../../../ui/ui';
import { initialChess, legalMoves } from '../chessEngine';
import { BIO } from '../pieceInfo';
import type { Print } from '../uho/odtis';
import { canHear, OwnEar } from '../uho/posluh';
import { adapt } from '../uho/razvozlaj';
import { EAR_TEXT } from './Glas';
import { LESSONS, read, squareName } from './govor';
import { apart, Duo, known, loadDuo, PHRASES, saveDuo } from './igralca';
import { useGost, useUkazi } from './povsod';
import { loadVoice } from './povej';
import type { EarState } from './poslusaj';

type Step = 'list' | 'ready' | 'talk' | 'done';
/** Dva igralca na eni napravi: imeni, barvi in preizkus obeh glasov pred partijo. */
export const VDvoje: React.FC<{ lang: Lang; voice: boolean; onVoice: (v: boolean) => void; onPlay: () => void; onClose: () => void }> = ({ lang, voice, onVoice, onPlay, onClose }) => {
  const i = lang === 'sl' ? 0 : 1;
  const L = (a: string, b: string) => (i ? b : a);
  const [duo, setDuo] = useState<Duo>(loadDuo);
  const put = (d: Duo) => {
    setDuo(d);
    saveDuo(d);
  };
  const [step, setStep] = useState<Step>('list');
  const [who, setWho] = useState<0 | 1>(0);
  /** posname samo enega, če drugega že pozna */
  const [solo, setSolo] = useState(false);
  const [n, setN] = useState(0);
  const [msg, setMsg] = useState('');
  const [state, setState] = useState<EarState>('off');
  const got = useRef<Print[]>([]);
  const miss = useRef(0);
  const bar = useRef<HTMLElement>(null);
  const ear = useRef<OwnEar | null>(null);
  const name = (k: 0 | 1) => duo.two[k].name.trim() || (k ? L('Črni', 'Black') : L('Beli', 'White'));
  const hear = useRef<(texts: string[], final: boolean) => void>(() => undefined);
  hear.current = (texts, final) => {
    const e = ear.current;
    if (!final || !e) return;
    const [piece, sq] = LESSONS[n];
    const h = texts.length ? read(texts[0], lang) : null;
    const right = h?.men[0] === piece && h.squares[0] === sq;
    const near = adapt(e.raw, piece, sq, lang);
    // po dveh poskusih mu verjame: tu šteje glas, ne izgovorjava
    if (!e.voice || (!right && !near && miss.current++ < 2)) return setMsg(L('Še enkrat, prosim.', 'Once more, please.'));
    miss.current = 0;
    got.current.push(e.voice);
    setMsg('');
    Snd.select();
    if (n + 1 < PHRASES) return setN(n + 1);
    const two = duo.two.map((p, k) => (k === who ? { ...p, prints: got.current } : p)) as Duo['two'];
    const next = { ...duo, two };
    if (!solo && who === 0) {
      put(next);
      setWho(1);
      return setStep('ready');
    }
    put({ ...next, guard: apart(next) });
    setStep('done');
  };
  const live = step === 'talk';
  useGost(step !== 'list');
  useUkazi(step === 'list', ['play', 'close'], (c) => (c === 'play' ? onPlay() : onClose()));
  useEffect(() => {
    if (!live) return;
    const e = new OwnEar(lang, (t, f) => hear.current(t, f), setState);
    e.prints = true;
    e.scope = () => ({ legal: legalMoves(initialChess()), mode: 'all' });
    e.onLevel = (v) => bar.current?.style.setProperty('--glas', String(v));
    ear.current = e;
    e.want(true);
    return () => {
      e.end();
      ear.current = null;
    };
  }, [live, lang]);
  const ready = (k: 0 | 1, one: boolean) => {
    Snd.init();
    void loadVoice(lang);
    setWho(k);
    setSolo(one);
    setStep('ready');
  };
  const talk = () => {
    got.current = [];
    miss.current = 0;
    setN(0);
    setMsg('');
    setState('off');
    setStep('talk');
  };
  const both = known(duo.two[0]) && known(duo.two[1]);
  const bad = live && state !== 'on' && state !== 'off' ? EAR_TEXT[state][i] : '';
  const face = (k: 0 | 1) => (k ? 'kq' : 'wq') as 'kq' | 'wq';
  return (
    <Okno label={L('Dva igralca', 'Two players')} onClose={onClose}>
      <div className="glava">
        <h2>{L('Dva igralca', 'Two players')}</h2>
        <Ikona label={L('Zapri', 'Close')} onClick={onClose}><X size={24} /></Ikona>
      </div>
      {step === 'list' && (
        <>
          <div className="dvojica">
            {([0, 1] as const).map((k) => (
              <div key={k} className="oseba">
                <Medaljon who={face(k)} size={54} />
                <label>
                  <span>{k ? L('Črne figure', 'Black pieces') : L('Bele figure', 'White pieces')}</span>
                  <input value={duo.two[k].name} maxLength={12} placeholder={L('Ime', 'Name')} autoComplete="off" onChange={(e) => put({ ...duo, two: duo.two.map((p, j) => (j === k ? { ...p, name: e.target.value } : p)) as Duo['two'] })} />
                </label>
                {voice && both && (
                  <button type="button" className="tiho" onClick={() => { tap(); ready(k, true); }}>{L('Novi glas', 'New voice')}</button>
                )}
              </div>
            ))}
            <Gumb className="menjaj" icon={<ArrowUpDown size={20} />} onClick={() => put({ ...duo, two: [duo.two[1], duo.two[0]] })}>{L('Zamenjaj barvi', 'Swap colours')}</Gumb>
          </div>
          {canHear() && <Stikalo title={L('Igra na glas', 'Play by voice')} text={L('poteze povesta, naprava je lahko na mizi ali pri TV', 'say your moves, the device can stand on the table or by the TV')} on={voice} onChange={onVoice} />}
          {voice && both && <Stikalo title={L('Vsak s svojim glasom', 'Each with their own voice')} text={L('velja le poteza tistega, ki je na vrsti', 'only the player to move is heard')} on={duo.guard} onChange={(guard) => put({ ...duo, guard })} />}
          {voice && !both && canHear() ? (
            <>
              <Gumb pri icon={<Mic size={25} />} onClick={() => ready(0, false)}>{L('Test glasov', 'Voice test')}</Gumb>
              <button type="button" className="tiho" onClick={() => { tap(); onPlay(); }}>{L('Igraj brez testa', 'Play without the test')}</button>
            </>
          ) : (
            <>
              <Gumb pri icon={<Swords size={27} />} onClick={onPlay}>{L('Igraj', 'Play')}</Gumb>
              {voice && both && <button type="button" className="tiho" onClick={() => { tap(); put({ ...duo, two: duo.two.map((p) => ({ ...p, prints: [] })) as unknown as Duo['two'] }); }}>{L('Pozabi oba glasova', 'Forget both voices')}</button>}
            </>
          )}
          {voice && <p className="mali">{L('Glasova ostaneta samo na tej napravi.', 'Both voices stay on this device only.')}</p>}
        </>
      )}
      {(step === 'ready' || step === 'talk') && (
        <>
          <div className="oseba velika">
            <Medaljon who={face(who)} size={74} on={live} />
            <div>
              <h3>{live ? L(`Preberi na glas, ${n + 1} od ${PHRASES}`, `Read aloud, ${n + 1} of ${PHRASES}`) : L('Na vrsti je', 'Next up')}</h3>
              <b className="beri">{live ? `${BIO[LESSONS[n][0]].name[i]} ${L('na', 'to')} ${squareName(LESSONS[n][1])}` : name(who)}</b>
            </div>
          </div>
          {live ? (
            <>
              <i ref={bar} className="glasnost" aria-hidden="true" />
              <div className="koraki sest" aria-hidden="true">{Array.from({ length: PHRASES }, (_, k) => <span key={k} className={k < n ? 'da' : ''} />)}</div>
              <p role="status">{bad || msg || (state === 'on' ? L(`${name(who)}, poslušam te.`, `${name(who)}, I am listening.`) : L('Čakam na mikrofon …', 'Waiting for the microphone …'))}</p>
              {bad && <Gumb onClick={() => ear.current?.wake()}>{L('Poskusi znova', 'Try again')}</Gumb>}
            </>
          ) : (
            <>
              <p>{L('Preberi šest potez z mesta, kjer boš igral. Drugi naj bo medtem tiho.', 'Read six moves from the spot where you will play. The other player stays quiet meanwhile.')}</p>
              <Gumb pri icon={<Mic size={25} />} onClick={talk}>{L('Začni', 'Start')}</Gumb>
            </>
          )}
          <button type="button" className="tiho" onClick={() => { tap(); setStep('list'); }}>{L('Nazaj', 'Back')}</button>
        </>
      )}
      {step === 'done' && (
        <>
          <div className="dvojica">
            {([0, 1] as const).map((k) => <div key={k} className="oseba"><Medaljon who={face(k)} size={54} /><b>{name(k)}</b><Check size={26} /></div>)}
          </div>
          <p>{duo.guard ? L('Igra pozna oba glasova. Poteza velja le od tistega, ki je na vrsti.', 'The game knows both voices. Only the player to move is heard.') : L('Vajina glasova sta si zelo podobna, zato ju igra ne bo ločevala. Potezo naj pove tisti, ki je na vrsti.', 'Your voices are very alike, so the game will not tell them apart. The player to move should speak.')}</p>
          <Gumb pri icon={<Swords size={27} />} onClick={onPlay}>{L('Igraj', 'Play')}</Gumb>
          <button type="button" className="tiho" onClick={() => { tap(); ready(0, false); }}>{L('Ponovi test', 'Repeat the test')}</button>
        </>
      )}
    </Okno>
  );
};
