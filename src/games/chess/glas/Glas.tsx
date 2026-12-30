import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, X } from 'lucide-react';
import type { Lang } from '../../../engine/i18n';
import { Gumb, Ikona, Medaljon, Okno, Stikalo } from '../../../ui/kamen/Kamen';
import { Snd } from '../../../engine/sound';
import { tap } from '../../../ui/ui';
import { BIO } from '../pieceInfo';
import { Kind, read } from './govor';
import { hush, loadVoice, say } from './povej';
import { askMic, canListen, Ear, earLog, EarState } from './poslusaj';

export const EAR_TEXT: Record<Exclude<EarState, 'off' | 'on'>, [string, string]> = {
  sleep: ['Dotakni se mikrofona in povej potezo.', 'Tap the microphone and say your move.'],
  denied: ['Mikrofon ni dovoljen. Dovoli ga v brskalniku ob naslovu strani.', 'The microphone is blocked. Allow it in the browser, next to the page address.'],
  net: ['Za poslušanje je potreben internet.', 'Listening needs an internet connection.'],
  lang: ['Ta brskalnik ne posluša. Odpri igro v Chromu.', 'This browser cannot listen. Open the game in Chrome.'],
  mic: ['Mikrofona ne najdem.', 'No microphone found.'],
};

export const MikGumb: React.FC<{ lang: Lang; state: EarState; onClick: () => void; className?: string }> = ({ lang, state, onClick, className = '' }) => (
  <Gumb
    className={`mik ${state} ${className}`}
    icon={state === 'denied' || state === 'mic' || state === 'lang' ? <MicOff size={23} /> : <Mic size={23} />}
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

const MEN: Kind[] = ['k', 'q', 'r', 'b', 'n', 'p'];
/** Predstavitev figur: kako je komu ime, kako se premika in vaja za mikrofon. */
export const SpoznajFigure: React.FC<{ lang: Lang; side: 'w' | 'k'; onClose: () => void }> = ({ lang, side, onClose }) => {
  const i = lang === 'sl' ? 0 : 1;
  const L = (a: string, b: string) => (i ? b : a);
  const [who, setWho] = useState<Kind | null>(null);
  const [state, setState] = useState<EarState>('off');
  const [heard, setHeard] = useState('');
  const [practice, setPractice] = useState(false);
  const ear = useRef<Ear | null>(null);
  useEffect(() => {
    if (!practice) return;
    const e = new Ear(lang, (texts) => {
      const h = texts.map((t) => read(t, lang)).find((x) => x.men.length);
      setHeard(texts[0]);
      if (h) setWho(h.men[0]);
    }, setState);
    ear.current = e;
    e.want(true);
    return () => e.end();
  }, [practice, lang]);
  useEffect(() => () => hush(), []);
  const tell = (k: Kind) => {
    tap();
    Snd.init();
    setPractice(false);
    setState('off');
    setWho(k);
    void say(lang, [k, `b${k}`]);
  };
  return (
    <Okno label={L('Spoznaj figure', 'Meet the pieces')} onClose={onClose} className="spoznaj">
      <div className="glava">
        <h2>{L('Spoznaj figure', 'Meet the pieces')}</h2>
        <Ikona label={L('Zapri', 'Close')} onClick={onClose}><X size={24} /></Ikona>
      </div>
      <div className="figure">
        {MEN.map((k) => (
          <button type="button" key={k} className={who === k ? 'on' : ''} onClick={() => tell(k)}>
            <Medaljon who={`${side}${k}`} size={58} on={who === k} />
            <span><b>{BIO[k].name[i]}</b>{BIO[k].move[i]}</span>
            <Volume2 size={20} />
          </button>
        ))}
      </div>
      {canListen() && (
        <div className="vaja">
          <MikGumb lang={lang} state={practice ? state : 'off'} onClick={() => (practice && state === 'on' ? (setPractice(false), setState('off')) : practice ? ear.current?.wake() : (hush(), setHeard(''), setPractice(true)))} />
          <p role="status">
            {practice && state !== 'on' && state !== 'off' ? EAR_TEXT[state][i] : practice ? (heard ? <>{L('Slišim: ', 'I hear: ')}<b>{heard}</b></> : L('Poslušam. Povej ime figure.', 'Listening. Say the name of a piece.')) : L('Vaja: dotakni se mikrofona in povej ime figure.', 'Practice: tap the microphone and say the name of a piece.')}
          </p>
        </div>
      )}
      <ul className="ukazi">
        {(i
          ? [['pawn to E4', 'a move'], ['knight takes bishop', 'a capture'], ['E2 to E4', 'from one square to another'], ['castle kingside', 'king and rook'], ['undo, hint', 'help']]
          : [['kmet na E4', 'poteza'], ['skakač vzame lovca', 'jemanje'], ['E2 na E4', 's polja na polje'], ['mala rokada', 'kralj in trdnjava'], ['nazaj, namig', 'pomoč']]
        ).map(([a, b]) => <li key={a}><b>»{a}«</b><span>{b}</span></li>)}
      </ul>
      <p className="mali">{L('Če črke ne sliši dobro, povej besedo: Ankaran, Bled, Celje, Drava, Evropa, Fala, Gorica, Hrastnik. Na primer »kmet na Evropa štiri«.', 'If a letter is misheard, say a word instead: alpha, bravo, charlie, delta, echo, foxtrot, golf, hotel.')}</p>
      <p className="mali">{L('Govor prepozna brskalnik, pri tem lahko zvok pošlje svojemu ponudniku. Igra posnetkov ne shranjuje.', 'Your browser recognises the speech and may send the sound to its provider. The game stores no recordings.')}</p>
      <p className="mali">{L('Slovenski glas igre: Piper, govorna zbirka ARTUR (CC BY 4.0).', 'English voice of the game: Piper, LJ Speech (public domain).')}</p>
    </Okno>
  );
};

/** Samo v preizkusni različici: kaj je mikrofon slišal, da se posluh lahko izboljša. */
export const Slisano: React.FC<{ sl: boolean }> = ({ sl }) => {
  const [ok, setOk] = useState(false);
  if (!import.meta.env.VITE_TEST) return null;
  const t = earLog.join('\n');
  return (
    <div className="niz">
      <b className="mali">{sl ? 'Preizkus: kaj je igra slišala' : 'Test: what the game heard'}</b>
      <textarea className="slisano" readOnly value={t} rows={5} onFocus={(e) => e.target.select()} />
      <Gumb onClick={() => void navigator.clipboard?.writeText(t).then(() => setOk(true), () => setOk(false))}>{ok ? (sl ? 'Kopirano' : 'Copied') : sl ? 'Kopiraj' : 'Copy'}</Gumb>
    </div>
  );
};
