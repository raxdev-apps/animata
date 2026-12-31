import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, LogIn, UserPlus, X } from 'lucide-react';
import { Zn } from '../../components/Zn';
import type { Lang } from '../../engine/i18n';
import { CENA, doPolnoci, Kljuci, kljucev, NA_DAN, PAKET } from '../../engine/kljuci';
import { Progress } from '../../engine/progression';
import { openRxPortal, triggerRxSignIn } from '../../engine/rxCloud';
import { openRxShop, rxReady } from '../../engine/rxShop';
import { Gumb, Ikona, Naslov, Okno } from '../../ui/kamen/Kamen';
import { useUkazi } from './glas/povsod';
import kljuc from './assets/kljuc.webp';
import kljucP from './assets/kljuc-p.webp';
import zaprta from './assets/kljucavnica.webp';
import odprta from './assets/kljucavnica-z.webp';

/** Ključ kot ikona v gumbih in značkah. */
export const KljucIkona: React.FC<{ size: number }> = ({ size }) => <img className="kljuc-i" src={kljucP} alt="" width={size} height={size} draggable={false} />;

/** Niše v kamnu: trije dnevni ključi (porabljeni pustijo prazno nišo) in zraven kupljeni. */
export const KljuciVrsta: React.FC<{ sl: boolean }> = ({ sl }) => {
  const [, draw] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => draw((n) => n + 1), 20000);
    const off = Progress.subscribe(() => draw((n) => n + 1));
    return () => {
      clearInterval(id);
      off();
    };
  }, []);
  const { danes, kupljeni, vsi } = Kljuci;
  return (
    <div className="nise" role="img" aria-label={sl ? `Imaš ${kljucev(vsi, true)}` : `You have ${kljucev(vsi, false)}`}>
      {Array.from({ length: NA_DAN }, (_, k) => <span key={k} className={k < danes ? 'da' : ''}><img src={kljuc} alt="" draggable={false} /></span>)}
      {kupljeni > 0 && <span className="da vec"><img src={kljuc} alt="" draggable={false} /><b>×{kupljeni}</b></span>}
    </div>
  );
};

/** Zaklenjena vrata čarovniškega šaha: kdaj pridejo novi ključi in kako do dodatnih. */
export const KljuciOkno: React.FC<{ lang: Lang; onGo: () => void; onClose: () => void }> = ({ lang, onGo, onClose }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const [, draw] = useState(0);
  const again = () => draw((n) => n + 1);
  const [wait, setWait] = useState(false);
  const [msg, setMsg] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const id = window.setInterval(again, 20000); // odštevanje do polnoči
    const off = [Progress.subscribe(again), Kljuci.spremljaj(again)];
    return () => {
      alive.current = false;
      clearInterval(id);
      off.forEach((f) => f());
    };
  }, []);
  const { demo, diamanti: imam } = Kljuci;
  const state = Kljuci.vsi > 0 ? 'has' : !Kljuci.trgovina ? 'offline' : !Kljuci.prijavljen ? 'sign' : imam !== null && imam < CENA ? 'few' : 'pay';
  const buy = async () => {
    if (wait || state !== 'pay') return;
    setWait(true);
    setMsg('');
    const r = await Kljuci.kupi();
    if (!alive.current) return; // ključi so vpisani, počakajo na naslednjič
    setWait(false);
    if (r === 'busy') setMsg(L('Denarnica se še usklajuje. Poskusi čez trenutek.', 'The wallet is still syncing. Try again in a moment.'));
    else if (r === 'error') setMsg(L('Plačilo ni potrjeno. Poskusi znova, dvakrat ne plačaš nikoli.', 'The payment isn’t confirmed. Try again, you never pay twice.'));
    else if (r === 'unknown' || r === 'limit') setMsg(L('Ni uspelo. Nič ti nismo odšteli.', 'It didn’t work. Nothing was taken.'));
    again();
  };
  const invite = () => {
    if (demo !== null) Kljuci.demoPrijatelj();
    else if (openRxPortal()) onClose();
  };
  useUkazi(true, [...(state === 'has' ? (['play'] as const) : []), 'close', 'home'], (c) => (c === 'play' ? onGo() : onClose()));
  return (
    <Okno label={L('Ključi za čarovniški šah', 'Wizard chess keys')} onClose={onClose} className="zaklep" top={<Naslov key={state === 'has' ? 'o' : 'z'}>{state === 'has' ? L('Ključ je tvoj', 'Key in hand') : L('Zaklenjeno', 'Locked')}</Naslov>}>
      <div className="vrata">
        <img src={state === 'has' ? odprta : zaprta} alt="" width={300} height={300} draggable={false} />
        <KljuciVrsta sl={sl} />
        <Ikona label={L('Zapri', 'Close')} onClick={onClose}><X size={24} /></Ikona>
      </div>
      {state === 'has' ? (
        <>
          <p>{L(`Imaš ${kljucev(Kljuci.vsi, true)}. Eden odklene eno partijo.`, `You have ${kljucev(Kljuci.vsi, false)}. One unlocks one game.`)}</p>
          <Gumb pri icon={<KljucIkona size={46} />} onClick={onGo}>{L('Odkleni', 'Unlock')}</Gumb>
        </>
      ) : (
        <>
          <p>{L(`Čarovniški šah odklene ključ. Novi trije te čakajo ob polnoči, čez ${doPolnoci()}.`, `A key unlocks wizard chess. Three new ones are waiting at midnight, in ${doPolnoci()}.`)}</p>
          {state === 'pay' && <Gumb pri disabled={wait} icon={<KljucIkona size={46} />} onClick={() => void buy()}>{wait ? L('Trenutek …', 'One moment …') : <Zn t={L(`${PAKET} ključi za ${CENA} 💎`, `${PAKET} keys for ${CENA} 💎`)} />}</Gumb>}
          {state === 'sign' && (
            <>
              <p>{L(`Dodatni ${PAKET} ključi stanejo ${CENA} diamante. Diamanti so v tvojem Google računu, nov račun jih dobi 10.`, `${PAKET} extra keys cost ${CENA} diamonds. Diamonds are kept in your Google account, and a new account gets 10.`)}</p>
              <Gumb pri icon={<LogIn size={24} />} onClick={triggerRxSignIn}>{L('Prijava z Google', 'Sign in with Google')}</Gumb>
            </>
          )}
          {state === 'few' && <p><Zn t={L(`Dodatni ${PAKET} ključi stanejo ${CENA} 💎, ti imaš ${imam} 💎.`, `${PAKET} extra keys cost ${CENA} 💎, you have ${imam} 💎.`)} /></p>}
          {state === 'offline' && <p>{L('Za dodatne ključe rabiš povezavo z internetom.', 'You need an internet connection for extra keys.')}</p>}
          {(state === 'few' || state === 'pay') && (
            <>
              <ul className="dobis">
                <li><b><Zn t="+5 💎" /></b>{L(`ko povabljeni prijatelj odigra ${Kljuci.m1} minut`, `when a friend you invite has played ${Kljuci.m1} minutes`)}</li>
                <li><b><Zn t="+15 💎" /></b>{L(`ko odigra še ${Kljuci.m2 - Kljuci.m1} minut`, `after ${Kljuci.m2 - Kljuci.m1} more minutes`)}</li>
              </ul>
              <Gumb pri={state === 'few'} icon={<UserPlus size={22} />} onClick={invite}>{L('Povabi prijatelja', 'Invite a friend')}</Gumb>
              {state === 'few' && rxReady() && <Gumb icon={<ArrowLeftRight size={20} />} onClick={() => openRxShop('exchange')}>{L('Zamenjaj RX za diamante', 'Exchange RX for diamonds')}</Gumb>}
            </>
          )}
        </>
      )}
      {msg && <p role="status" className="opozorilo">{msg}</p>}
      {import.meta.env.VITE_TEST && demo !== null && state !== 'has' && <p className="mali">{L(`Preizkusna stran: namišljenih diamantov imaš ${demo}, povabilo takoj doda 5.`, `Test page: you have ${demo} pretend diamonds, an invite adds 5 right away.`)}</p>}
    </Okno>
  );
};
