import React, { useEffect, useState } from 'react';
import { KeyRound, Swords, UserPlus, X } from 'lucide-react';
import { Zn } from '../../components/Zn';
import type { Lang } from '../../engine/i18n';
import { CENA, doPolnoci, Kljuci, kljucev, NA_DAN } from '../../engine/kljuci';
import { Progress } from '../../engine/progression';
import { openRxPortal } from '../../engine/rxCloud';
import { openRxShop, rxReady } from '../../engine/rxShop';
import { Gumb, Ikona, Okno } from '../../ui/kamen/Kamen';
import { useUkazi } from './glas/povsod';

/** Trije dnevni ključi (porabljeni ugasnejo) in zraven kupljeni. */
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
    <div className="kljuci" role="img" aria-label={sl ? `Imaš ${kljucev(vsi, true)}` : `You have ${kljucev(vsi, false)}`}>
      {Array.from({ length: NA_DAN }, (_, k) => <KeyRound key={k} size={25} className={k < danes ? 'da' : ''} />)}
      {kupljeni > 0 && <b>+{kupljeni}</b>}
    </div>
  );
};

/** Ključev je zmanjkalo: kdaj pridejo novi in kako do dodatnih. */
export const KljuciOkno: React.FC<{ lang: Lang; onGo: () => void; onClose: () => void }> = ({ lang, onGo, onClose }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const [, draw] = useState(0);
  const again = () => draw((n) => n + 1);
  useEffect(() => {
    const id = window.setInterval(again, 20000); // odštevanje do polnoči
    const off = Progress.subscribe(again); // nakup v skupni trgovini
    Kljuci.minute(again);
    return () => {
      clearInterval(id);
      off();
    };
  }, []);
  const has = Kljuci.vsi > 0;
  const { demo } = Kljuci;
  const canBuy = demo !== null ? demo >= CENA : rxReady();
  const buy = () => {
    if (demo !== null) Kljuci.demoKupi();
    else openRxShop('trije_kljuci');
  };
  const invite = () => {
    if (demo !== null) {
      Kljuci.demoPrijatelj();
      again();
    } else if (openRxPortal()) onClose();
  };
  useUkazi(true, [...(has ? (['play'] as const) : canBuy && demo === null ? (['shop'] as const) : []), 'close', 'home'], (c) => {
    if (c === 'play') onGo();
    else if (c === 'shop') buy();
    else onClose();
  });
  return (
    <Okno label={L('Ključi', 'Keys')} onClose={onClose} className="vstopnica">
      <div className="glava">
        <h2>{has ? L('Ključi so tu', 'Your keys are here') : L('Zmanjkalo je ključev', 'You’re out of keys')}</h2>
        <Ikona label={L('Zapri', 'Close')} onClick={onClose}><X size={24} /></Ikona>
      </div>
      <KljuciVrsta sl={sl} />
      {has ? (
        <>
          <p>{L(`Imaš ${kljucev(Kljuci.vsi, true)}. Ena partija porabi enega.`, `You have ${kljucev(Kljuci.vsi, false)}. One game uses one.`)}</p>
          <Gumb pri icon={<Swords size={26} />} onClick={onGo}>{L('Igraj', 'Play')}</Gumb>
        </>
      ) : (
        <>
          <p>{L(`Ob polnoči dobiš 3 nove, to je čez ${doPolnoci()}.`, `You get 3 new ones at midnight, in ${doPolnoci()}.`)}</p>
          <Gumb pri disabled={!canBuy} icon={<KeyRound size={24} />} onClick={buy}><Zn t={L(`3 ključi za ${CENA} 💎`, `3 keys for ${CENA} 💎`)} /></Gumb>
          <ul className="dobis">
            <li><b><Zn t="+5 💎" /></b>{L(`ko povabljeni prijatelj odigra ${Kljuci.m1} minut`, `when a friend you invite has played ${Kljuci.m1} minutes`)}</li>
            <li><b><Zn t="+15 💎" /></b>{L(`ko odigra še ${Kljuci.m2 - Kljuci.m1} minut`, `after ${Kljuci.m2 - Kljuci.m1} more minutes`)}</li>
          </ul>
          <Gumb icon={<UserPlus size={22} />} onClick={invite}>{L('Povabi prijatelja', 'Invite a friend')}</Gumb>
        </>
      )}
      <p className="mali">{L('Navadni šah in uganke so vedno brezplačni.', 'Classic chess and puzzles are always free.')}</p>
      {import.meta.env.VITE_TEST && demo !== null && <p className="mali">{L(`Preizkusna stran: namišljenih diamantov imaš ${demo}, povabilo takoj doda 5.`, `Test page: you have ${demo} pretend diamonds, an invite adds 5 right away.`)}</p>}
    </Okno>
  );
};
