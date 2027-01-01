import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Clapperboard, UserPlus, X } from 'lucide-react';
import { Zn } from '../../components/Zn';
import type { Lang } from '../../engine/i18n';
import { diamantov, doPolnoci, Kljuci, kljucev, NA_DAN, Paket, PAKETI } from '../../engine/kljuci';
import { Progress } from '../../engine/progression';
import { openRxPortal, triggerRxSignIn } from '../../engine/rxCloud';
import { openRxShop, rxReady } from '../../engine/rxShop';
import { Kocke } from '../../ui/Kocke';
import { Gumb, Ikona, Naslov, Okno } from '../../ui/kamen/Kamen';
import { useUkazi } from './glas/povsod';
import { Oglas } from './Oglas';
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

/** Zaklenjena vrata: kdaj pridejo novi ključi in kako do dodatnih. Z info ga igralec odpre sam z začetne strani. */
export const KljuciOkno: React.FC<{ lang: Lang; info?: boolean; onGo: () => void; onClose: () => void }> = ({ lang, info = false, onGo, onClose }) => {
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  const [, draw] = useState(0);
  const again = () => draw((n) => n + 1);
  const [wait, setWait] = useState<Paket | null>(null);
  const [ad, setAd] = useState(false);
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
  const has = Kljuci.vsi > 0;
  const buy = async (p: Paket) => {
    if (wait) return;
    if (!Kljuci.trgovina) return setMsg(L('Za nakup rabiš povezavo z internetom.', 'You need an internet connection to buy.'));
    if (!Kljuci.prijavljen) return triggerRxSignIn();
    if (imam !== null && imam < PAKETI[p]) return setMsg(L(`Imaš ${diamantov(imam, true)}. Povabi prijatelja ali zamenjaj RX.`, `You have ${diamantov(imam, false)}. Invite a friend or exchange RX.`));
    setWait(p);
    setMsg('');
    const r = await Kljuci.kupi(p);
    if (!alive.current) return; // ključi so vpisani, počakajo na naslednjič
    setWait(null);
    if (r === 'busy') setMsg(L('Denarnica se še usklajuje. Poskusi čez trenutek.', 'The wallet is still syncing. Try again in a moment.'));
    else if (r === 'error') setMsg(L('Plačilo ni potrjeno. Poskusi znova, dvakrat ne plačaš nikoli.', 'The payment isn’t confirmed. Try again, you never pay twice.'));
    else if (r === 'unknown' || r === 'limit') setMsg(L('Ni uspelo. Nič ti nismo odšteli.', 'It didn’t work. Nothing was taken.'));
    else if (r === 'insufficient') setMsg(L('Premalo diamantov. Povabi prijatelja ali zamenjaj RX.', 'Not enough diamonds. Invite a friend or exchange RX.'));
    again();
  };
  const invite = () => {
    if (demo !== null) Kljuci.demoPrijatelj();
    else if (openRxPortal()) onClose();
  };
  useUkazi(!ad, [...(has && !info ? (['play'] as const) : []), 'close', 'home'], (c) => (c === 'play' ? onGo() : onClose()));
  const title = info ? L('Ključi', 'Keys') : has ? L('Ključ je tvoj', 'Key in hand') : L('Zaklenjeno', 'Locked');
  if (ad) return <Oglas lang={lang} onDone={(ok) => { setAd(false); if (ok) Kljuci.dodaj(1); }} />;
  return (
    <Okno label={L('Ključi', 'Keys')} onClose={onClose} className="zaklep" top={<Naslov key={title}>{title}</Naslov>}>
      <div className="vrata">
        <img src={has ? odprta : zaprta} alt="" width={300} height={300} draggable={false} />
        <KljuciVrsta sl={sl} />
        <Ikona label={L('Zapri', 'Close')} onClick={onClose}><X size={24} /></Ikona>
      </div>
      <p>{has
        ? L(`Imaš ${kljucev(Kljuci.vsi, true)}. Eden odklene eno partijo.`, `You have ${kljucev(Kljuci.vsi, false)}. One unlocks one game.`)
        : L('Ključ odklene eno partijo.', 'A key unlocks one game.')} {L(`Novi trije te čakajo ob polnoči, čez ${doPolnoci()}.`, `Three new ones are waiting at midnight, in ${doPolnoci()}.`)}</p>
      {has && !info && <Gumb pri icon={<KljucIkona size={46} />} onClick={onGo}>{L('Odkleni', 'Unlock')}</Gumb>}
      {(!has || info) && (
        <>
          <Gumb pri={!has} icon={<Clapperboard size={24} />} onClick={() => setAd(true)}>{L('Oglas za 1 ključ', 'Watch an ad for 1 key')}</Gumb>
          <div className="paketi">
            <Gumb disabled={!!wait} icon={wait === 'kljuc' ? <Kocke size={32} /> : <KljucIkona size={36} />} onClick={() => void buy('kljuc')} aria-label={L('1 ključ za 1 diamant', '1 key for 1 diamond')}><b>1</b><Zn t="1 💎" /></Gumb>
            <Gumb disabled={!!wait} icon={wait === 'trije_kljuci' ? <Kocke size={32} /> : <KljucIkona size={36} />} onClick={() => void buy('trije_kljuci')} aria-label={L('3 ključi za 3 diamante', '3 keys for 3 diamonds')}><b>3</b><Zn t="3 💎" /></Gumb>
          </div>
          {!Kljuci.prijavljen && Kljuci.trgovina && <p className="mali">{L('Diamanti so v tvojem Google računu. Nov račun jih dobi 10.', 'Diamonds are kept in your Google account. A new account gets 10.')}</p>}
          <div className="paketi">
            <Gumb icon={<UserPlus size={20} />} onClick={invite} aria-label={L('Povabi prijatelja za do 20 diamantov', 'Invite a friend for up to 20 diamonds')}>{L('Povabi', 'Invite')} <Zn t="+20 💎" /></Gumb>
            {rxReady() && <Gumb icon={<ArrowLeftRight size={20} />} onClick={() => openRxShop('exchange')}><Zn t={L('RX v 💎', 'RX to 💎')} /></Gumb>}
          </div>
          <p className="mali">{L(`Za povabilo dobiš 5 diamantov, ko prijatelj odigra ${Kljuci.m1} minut, in 15, ko odigra še ${Kljuci.m2 - Kljuci.m1}. Uganke so brez ključa.`, `An invite gives you 5 diamonds once your friend has played ${Kljuci.m1} minutes and 15 after ${Kljuci.m2 - Kljuci.m1} more. Puzzles need no key.`)}</p>
        </>
      )}
      {msg && <p role="status" className="opozorilo">{msg}</p>}
      {import.meta.env.VITE_TEST && demo !== null && (!has || info) && <p className="mali">{L(`Preizkusna stran: namišljenih diamantov imaš ${demo}, povabilo takoj doda 5.`, `Test page: you have ${demo} pretend diamonds, an invite adds 5 right away.`)}</p>}
    </Okno>
  );
};
