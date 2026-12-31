import React, { useEffect, useRef, useState } from 'react';
import { useGost } from './povsod';
import { Mic, MicOff, X } from 'lucide-react';
import type { Lang } from '../../../engine/i18n';
import { Gumb, Ikona, Izbira, Okno, Stikalo } from '../../../ui/kamen/Kamen';
import { Snd } from '../../../engine/sound';
import { tap } from '../../../ui/ui';
import { BIO } from '../pieceInfo';
import { LESSONS, read, squareName, teach } from './govor';
import { learned, unlearn } from './moj';
import { loadVoice } from './povej';
import { BROWSER, earLog, EarState, Step } from './poslusaj';
import { adapt } from '../uho/razvozlaj';
import { canHear, OwnEar } from '../uho/posluh';
import { initialChess, legalMoves } from '../chessEngine';
import { AnyEar, askMic, canListen, canWeb, engine, Kinds, makeEar, setEngine } from './uho';

export const EAR_TEXT: Record<Exclude<EarState, 'off' | 'on'>, [string, string]> = {
  sleep: ['Dotakni se mikrofona in povej potezo.', 'Tap the microphone and say your move.'],
  app: ['Ta aplikacija igri ne da mikrofona. Odpri igro v Chromu.', 'This app does not give the game a microphone. Open the game in Chrome.'],
  denied: ['Mikrofon ni dovoljen. Dovoli ga ob naslovu strani. Če si v drugi aplikaciji, odpri igro v Chromu.', 'The microphone is blocked. Allow it next to the page address. If you are inside another app, open the game in Chrome.'],
  net: ['Brskalnik ne doseže storitve za govor. Preveri internet ali odpri igro v Chromu.', 'The browser cannot reach its speech service. Check the internet or open the game in Chrome.'],
  dead: ['Brskalnik se ne odziva. Dovoli mikrofon ob naslovu strani in jo osveži.', 'The browser does not respond. Allow the microphone next to the address and reload.'],
  edge: ['Edge trenutno ne prepozna govora. Odpri igro v Chromu.', 'Edge cannot recognise speech right now. Open the game in Chrome.'],
  lang: ['Ta brskalnik ne posluša. Odpri igro v Chromu.', 'This browser cannot listen. Open the game in Chrome.'],
  mic: ['Mikrofona ne najdem.', 'No microphone found.'],
};

export const MikGumb: React.FC<{ lang: Lang; state: EarState; onClick: () => void; className?: string }> = ({ lang, state, onClick, className = '' }) => (
  <Gumb
    className={`mik ${state} ${className}`}
    icon={state === 'denied' || state === 'app' || state === 'mic' || state === 'lang' ? <MicOff size={23} /> : <Mic size={23} />}
    on={state === 'on'}
    aria-label={lang === 'sl' ? 'Mikrofon' : 'Microphone'}
    title={lang === 'sl' ? 'Mikrofon' : 'Microphone'}
    onClick={onClick}
  />
);

/** Stikalo za glasovno igro. Ob vklopu takoj vpraša za dovoljenje. */
export const StikaloGlasu: React.FC<{ lang: Lang; on: boolean; onChange: (v: boolean) => void; ask?: boolean }> = ({ lang, on, onChange, ask = true }) => {
  const L = (a: string, b: string) => (lang === 'sl' ? a : b);
  const [bad, setBad] = useState<EarState | null>(canListen() ? null : 'lang');
  const flip = async (v: boolean) => {
    onChange(v);
    if (!v) return;
    Snd.init();
    void loadVoice(lang);
    if (!ask) return;
    const s = await askMic(lang);
    setBad(s === 'on' || s === 'off' || s === 'sleep' ? null : s);
  };
  return (
    <Stikalo
      title={L('Glasovni ukazi', 'Voice commands')}
      text={bad && bad !== 'on' && bad !== 'off' ? EAR_TEXT[bad][lang === 'sl' ? 0 : 1] : L('reci na primer: kmet na E4', 'say for example: pawn to E4')}
      on={on && canListen()}
      onChange={(v) => canListen() && void flip(v)}
    />
  );
};

const LINK = import.meta.env.VITE_TEST ? 'https://claude.ai/artifact/UcGb1ECPGpy349zox5SXME' : location.href.split('#')[0];
/** Preizkus mikrofona, učenje govora in seznam ukazov. */
export const GlasOkno: React.FC<{ lang: Lang; onClose: () => void }> = ({ lang, onClose }) => {
  const i = lang === 'sl' ? 0 : 1;
  const L = (a: string, b: string) => (i ? b : a);
  useGost();
  const [state, setState] = useState<EarState>('off');
  const [step, setStep] = useState<Step>(0);
  const [heard, setHeard] = useState('');
  const [on, setOn] = useState(false);
  const [n, setN] = useState(-1);
  const [copied, setCopied] = useState(false);
  const [count, setCount] = useState(() => learned(lang));
  const at = useRef(n);
  at.current = n;
  const ear = useRef<AnyEar | null>(null);
  const [kind, setKind] = useState<Kinds>(engine);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!on) return;
    const e: AnyEar = makeEar(lang, (texts, final) => {
      const k = at.current;
      if (!texts.length && k < 0) return setHeard(L('… nisem razumel', '… not understood'));
      if (texts.length) setHeard(texts[0]);
      if (!final || k < 0) return;
      const [piece, sq] = LESSONS[k];
      if (e instanceof OwnEar) {
        const h = texts.length ? read(texts[0], lang) : null;
        const right = h?.men[0] === piece && h.squares[0] === sq;
        // kašelj ali tuja beseda ne sme postati izgovorjava
        if (!adapt(e.raw, piece, sq, lang) && !right) return setHeard(L('… še enkrat, prosim', '… once more, please'));
      }
      else {
        const h = read(texts[0], lang);
        if (h.men[0] !== piece || h.squares[0] !== sq) texts.slice(0, 3).forEach((t) => teach(t, piece, sq, lang));
      }
      setCount(learned(lang));
      // tudi če ni slišal pravilno, si je zapomnil, kako zveni
      Snd.select();
      setN(k + 1 < LESSONS.length ? k + 1 : -2);
      setHeard('');
      e.reset();
    }, setState, () => ({ legal: legalMoves(initialChess()), mode: 'all' }));
    if (e instanceof OwnEar) e.onLevel = (v) => bar.current?.style.setProperty('--glas', String(v));
    e.onStep = (s) => setStep((x) => (s > x ? s : x));
    ear.current = e;
    e.want(true);
    return () => e.end();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, lang, kind]);
  const mic = () => {
    Snd.init();
    if (on && state === 'on') {
      setOn(false);
      setState('off');
    } else if (on) ear.current?.wake();
    else {
      setHeard('');
      setOn(true);
    }
  };
  const line = n >= 0 ? `${BIO[LESSONS[n][0]].name[i]} ${L('na', 'to')} ${squareName(LESSONS[n][1])}` : '';
  const bad = on && state !== 'on' && state !== 'off' ? EAR_TEXT[state][i] : '';
  const STEPS = [L('mikrofon', 'microphone'), L('zvok', 'sound'), L('govor', 'speech'), L('besedilo', 'text')];
  return (
    <Okno label={L('Glasovni ukazi', 'Voice commands')} onClose={onClose} className="spoznaj">
      <div className="glava">
        <h2>{L('Glasovni ukazi', 'Voice commands')}</h2>
        <Ikona label={L('Zapri', 'Close')} onClick={onClose}><X size={24} /></Ikona>
      </div>
      {canListen() ? (
        <>
          <div className="vaja">
            <MikGumb lang={lang} state={on ? state : 'off'} onClick={mic} />
            <p role="status">{bad || (!on ? L('Dotakni se mikrofona in povej potezo.', 'Tap the microphone and say a move.') : heard ? <>{L('Slišim: ', 'I hear: ')}<b className="slisi">{heard}</b></> : state === 'on' ? L('Poslušam …', 'Listening …') : L('Čakam na dovoljenje za mikrofon …', 'Waiting for microphone permission …'))}</p>
          </div>
          <i ref={bar} className="glasnost" aria-hidden="true" />
          <div className="koraki" aria-hidden="true">{STEPS.map((t, k) => <span key={t} className={step > k ? 'da' : ''}>{t}</span>)}</div>
          <div className="ucenje">
            {on && (state === 'app' || state === 'denied') ? (
              <>
                <b className="ovira">{L('Igra te ne sliši', 'The game cannot hear you')}</b>
                <span>{EAR_TEXT[state][i]}</span>
                <span>{L('Kopiraj povezavo in jo prilepi v naslovno vrstico Chroma:', 'Copy the link and paste it into the address bar in Chrome:')}</span>
                <input className="slisano" readOnly value={LINK} onFocus={(e) => e.target.select()} aria-label={L('Povezava', 'Link')} />
                <Gumb onClick={() => void navigator.clipboard?.writeText(LINK).then(() => setCopied(true), () => setCopied(false))}>{copied ? L('Kopirano', 'Copied') : L('Kopiraj povezavo', 'Copy link')}</Gumb>
                <button type="button" className="tiho" onClick={() => { tap(); ear.current?.wake(); }}>{L('Poskusi znova', 'Try again')}</button>
              </>
            ) : n >= 0 ? (
              <>
                <span>{L('Povej', 'Say')} ({n + 1}/{LESSONS.length})</span>
                <b>{line}</b>
                <button type="button" className="tiho" onClick={() => { tap(); setN(n + 1 < LESSONS.length ? n + 1 : -2); }}>{L('Preskoči', 'Skip')}</button>
              </>
            ) : (
              <>
                <span>{n === -2 ? L('Končano. Igra zdaj pozna tvoj govor.', 'Done. The game now knows your voice.') : L('Govoriš po domače? Preberi osem potez in igra si zapomni, kako jih izgovoriš.', 'Do you have an accent? Read eight moves and the game remembers how you say them.')}</span>
                <Gumb onClick={() => { Snd.init(); setHeard(''); setN(0); setOn(true); if (on && state !== 'on') ear.current?.wake(); }}>{n === -2 || count ? L('Nauči igro znova', 'Teach it again') : L('Nauči igro svoj govor', 'Teach the game your voice')}</Gumb>
                {count > 0 && <button type="button" className="tiho" onClick={() => { tap(); unlearn(lang); setCount(0); setN(-1); }}>{L('Pozabi naučeno', 'Forget what it learned')}</button>}
              </>
            )}
          </div>
        </>
      ) : <p>{EAR_TEXT.lang[i]}</p>}
      <ul className="ukazi">
        {(i
          ? [['pawn to E4', 'a move'], ['knight takes bishop', 'a capture'], ['E2 to E4', 'from one square to another'], ['castle kingside', 'king and rook'], ['undo, hint', 'help']]
          : [['kmet na E4', 'poteza'], ['skakač vzame lovca', 'jemanje'], ['E2 na E4', 's polja na polje'], ['mala rokada', 'kralj in trdnjava'], ['nazaj, namig', 'pomoč']]
        ).map(([a, b]) => <li key={a}><b>»{a}«</b><span>{b}</span></li>)}
      </ul>
      <p className="mali">{L('Če črke ne sliši dobro, povej besedo: Ankaran, Bled, Celje, Drava, Evropa, Fala, Gorica, Hrastnik. Na primer »kmet na Evropa štiri«.', 'If a letter is misheard, say a word instead: alpha, bravo, charlie, delta, echo, foxtrot, golf, hotel.')}</p>
      {canHear() && canWeb() && (
        <div className="niz">
          <h3>{L('Kdo posluša', 'Who listens')}</h3>
          <Izbira label={L('Kdo posluša', 'Who listens')} value={kind} options={[['own', L('Igra', 'The game')], ['web', L('Brskalnik', 'The browser')]]} onChange={(k) => { setEngine(k); setKind(k); setState('off'); setStep(0); }} />
        </div>
      )}
      <p className="mali">{kind === 'own' ? L('Govor prepozna igra sama, brez interneta. Zvok ne zapusti te naprave.', 'The game recognises speech by itself, without internet. The sound never leaves this device.') : L('Govor prepozna brskalnik, pri tem lahko zvok pošlje svojemu ponudniku.', 'Your browser recognises the speech and may send the sound to its provider.')}</p>
      <Slisano sl={!i} />
    </Okno>
  );
};

/** Samo v preizkusni različici: kaj je mikrofon slišal, da se posluh lahko izboljša. */
export const Slisano: React.FC<{ sl: boolean }> = ({ sl }) => {
  const [ok, setOk] = useState(false);
  if (!import.meta.env.VITE_TEST) return null;
  const t = `${BROWSER}\n${earLog.join('\n')}`;
  return (
    <div className="niz">
      <b className="mali">{sl ? 'Preizkus: kaj je igra slišala' : 'Test: what the game heard'}</b>
      <textarea className="slisano" readOnly value={t} rows={5} onFocus={(e) => e.target.select()} />
      <Gumb onClick={() => void navigator.clipboard?.writeText(t).then(() => setOk(true), () => setOk(false))}>{ok ? (sl ? 'Kopirano' : 'Copied') : sl ? 'Kopiraj' : 'Copy'}</Gumb>
    </div>
  );
};
