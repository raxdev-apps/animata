import React, { useEffect, useRef, useState } from 'react';
import { LogIn, ShoppingBag, Swords, UserPlus, X } from 'lucide-react';
import { Zn } from '../../components/Zn';
import type { Lang } from '../../engine/i18n';
import { openRxPortal, triggerRxSignIn } from '../../engine/rxCloud';
import { openRxShop, rxReady } from '../../engine/rxShop';
import { Vstopnica } from '../../engine/vstopnica';
import { Gumb, Ikona, Okno } from '../../ui/kamen/Kamen';
import { useUkazi } from './glas/povsod';

/** tožilnik (stane, imaš): 1 diamant, 2 diamanta, 3 diamante, 5 diamantov */
export const diamanti = (n: number, sl: boolean): string => {
  if (!sl) return `${n} ${n === 1 ? 'diamond' : 'diamonds'}`;
  const m = n % 100;
  return `${n} ${m === 1 ? 'diamant' : m === 2 ? 'diamanta' : m === 3 || m === 4 ? 'diamante' : 'diamantov'}`;
};

/** Pred čarovniško partijo: prva je brezplačna, vsaka naslednja stane 1 diamant. Ko je diamantov premalo, pokaže pot do njih. */
export const VstopOkno: React.FC<{ lang: Lang; onGo: () => void; onClose: () => void }> = ({ lang, onGo, onClose }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const [, draw] = useState(0);
  const [wait, setWait] = useState(false);
  const [msg, setMsg] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const off = Vstopnica.watch(() => draw((n) => n + 1));
    return () => {
      alive.current = false;
      off();
    };
  }, []);
  const { price, gems, free } = Vstopnica;
  const state = free ? 'free' : !Vstopnica.ready ? 'offline' : !Vstopnica.signedIn ? 'sign' : gems !== null && gems < price ? 'few' : 'pay';
  const go = async () => {
    if (wait) return;
    if (state === 'free') {
      Vstopnica.takeFree();
      return onGo();
    }
    if (state !== 'pay') return;
    setWait(true);
    setMsg('');
    const r = await Vstopnica.buy();
    if (!alive.current) return; // plačana vstopnica počaka na naslednjič
    setWait(false);
    if (r === 'spent') return onGo();
    if (r === 'busy') setMsg(L('Denarnica se še usklajuje. Poskusi čez trenutek.', 'The wallet is still syncing. Try again in a moment.'));
    else if (r === 'error') setMsg(L('Plačilo ni potrjeno. Poskusi znova, dvakrat ne plačaš nikoli.', 'The payment isn’t confirmed. Try again, you never pay twice.'));
    else if (r !== 'insufficient' && r !== 'signin') setMsg(L('Ni uspelo. Nič ti nismo odšteli.', 'It didn’t work. Nothing was taken.'));
    draw((n) => n + 1);
  };
  const invite = () => {
    if (Vstopnica.demo) return Vstopnica.demoFriend();
    if (openRxPortal()) onClose();
  };
  useUkazi(true, ['play', ...(state === 'few' && rxReady() ? (['shop'] as const) : []), 'close', 'home'], (c) => {
    if (c === 'play') void go();
    else if (c === 'shop') openRxShop();
    else onClose();
  });
  const cost = diamanti(price, sl);
  return (
    <Okno label={L('Čarovniški šah', 'Wizard chess')} onClose={onClose} className="vstopnica">
      <div className="glava">
        <h2>{L('Čarovniški šah', 'Wizard chess')}</h2>
        <Ikona label={L('Zapri', 'Close')} onClick={onClose}><X size={24} /></Ikona>
      </div>
      {state === 'free' && (
        <>
          <p>{L(`Prva partija je brezplačna. Vsaka naslednja stane ${cost}.`, `Your first game is free. After that each game costs ${cost}.`)}</p>
          <Gumb pri icon={<Swords size={26} />} onClick={() => void go()}>{L('Igraj brezplačno', 'Play for free')}</Gumb>
        </>
      )}
      {state === 'pay' && (
        <>
          <p>{L(`Partija stane ${cost}.`, `One game costs ${cost}.`)} {gems !== null && <b>{L(`Imaš ${diamanti(gems, true)}.`, `You have ${diamanti(gems, false)}.`)}</b>}</p>
          <Gumb pri disabled={wait} icon={<Swords size={26} />} onClick={() => void go()}>{wait ? L('Trenutek …', 'One moment …') : <Zn t={L(`Igraj za ${price} 💎`, `Play for ${price} 💎`)} />}</Gumb>
        </>
      )}
      {state === 'sign' && (
        <>
          <p>{L(`Partija stane ${cost}. Diamanti so shranjeni v tvojem Google računu, nov račun jih dobi 10.`, `One game costs ${cost}. Diamonds are kept in your Google account, and a new account gets 10.`)}</p>
          <Gumb pri icon={<LogIn size={24} />} onClick={triggerRxSignIn}>{L('Prijava z Google', 'Sign in with Google')}</Gumb>
        </>
      )}
      {state === 'few' && (
        <>
          <p>{L(`Partija stane ${cost}, ti pa jih imaš premalo.`, `One game costs ${cost} and you don’t have enough.`)}</p>
          <ul className="dobis">
            <li><b><Zn t="+5 💎" /></b>{L(`ko povabljeni prijatelj odigra ${Vstopnica.m1} minut`, `when a friend you invite has played ${Vstopnica.m1} minutes`)}</li>
            <li><b><Zn t="+15 💎" /></b>{L(`ko odigra še ${Vstopnica.m2 - Vstopnica.m1} minut`, `after ${Vstopnica.m2 - Vstopnica.m1} more minutes`)}</li>
          </ul>
          <Gumb pri icon={<UserPlus size={24} />} onClick={invite}>{L('Povabi prijatelja', 'Invite a friend')}</Gumb>
          {rxReady() && <Gumb icon={<ShoppingBag size={21} />} onClick={openRxShop}>{L('Trgovina in menjalnica', 'Shop and exchange')}</Gumb>}
        </>
      )}
      {state === 'offline' && <p>{L('Za čarovniški šah rabiš povezavo z internetom.', 'Wizard chess needs an internet connection.')}</p>}
      {msg && <p role="status" className="opozorilo">{msg}</p>}
      {state !== 'free' && <p className="mali">{L('Navadni šah in uganke so vedno brezplačni.', 'Classic chess and puzzles are always free.')}</p>}
      {import.meta.env.VITE_TEST && Vstopnica.demo && <p className="mali">{L('Preizkusna stran: diamanti so namišljeni, povabilo takoj doda 5.', 'Test page: these diamonds are pretend, an invite adds 5 right away.')}</p>}
    </Okno>
  );
};
