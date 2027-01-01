import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ChevronRight, Crown, Gem, Puzzle, Settings, UserPlus, X } from 'lucide-react';
import { COPY, Lang } from './engine/i18n';
import { ClubProfile, Progress } from './engine/progression';
import { initRxShop, openRxShop, rxMatch, rxReady } from './engine/rxShop';
import { initRxCloudBridge, openRxPortal, rxProgress } from './engine/rxCloud';
import { Snd } from './engine/sound';
import { Glasba } from './engine/glasba';
import { NAME } from './engine/ime';
import { JEZIKI, prviJezik, shraniJezik } from './engine/jezik';
import ikona from './ui/vstop/ikona.webp';
import napis from './ui/vstop/napis-mali.webp';
import napisCel from './ui/vstop/napis.webp';
import { KljucIkona, KljuciOkno } from './games/chess/KljuciOkno';
import { Odklep } from './games/chess/Odklep';
import { MikPovsod } from './games/chess/glas/MikPovsod';
import { Povsod, useUkazi } from './games/chess/glas/povsod';
import { Vstop } from './ui/vstop/Vstop';
import { MODE_NAME } from './games/chess/config';
import { Mode, NacinStran } from './games/chess/NacinStran';
import { Kljuci } from './engine/kljuci';
import { KockeCez } from './ui/Kocke';
import { buzz, tap } from './ui/ui';
import { Gumb, Ikona, Izbira, Medaljon, Naslov, Okno, Portrait, Stikalo, Stone } from './ui/kamen/Kamen';
import domov from './ui/kamen/assets/domov.webp';
import domovSiroko from './ui/kamen/assets/domov-siroko.webp';

// vsaka igra se naloži šele, ko jo igralec odpre
const load = {
  chess: () => import('./games/chess/ChessGame'),
  puzzles: () => import('./games/chess/ChessPuzzles'),
};
const ChessPuzzles = lazy(() => load.puzzles().then((m) => ({ default: m.ChessPuzzles })));
const Studio = lazy(() => import('./games/chess/studio/Studio'));
const ChessGame = lazy(() => load.chess().then((m) => ({ default: m.ChessGame })));

type Play = 'chess' | 'puzzles';

const MODES: { id: Mode; face: Portrait; sl: string; en: string }[] = [
  { id: 'plain', face: 'wk', sl: 'Prava pravila in pravi boj figur. Šteje za rejting.', en: 'Real rules, real battles. Counts for your rating.' },
  { id: 'magic', face: 'wq', sl: 'Isti boj, zraven pa led, ščit, skok in menjava.', en: 'The same battle, plus ice, shield, leap and swap.' },
  { id: 'army', face: 'wp', sl: 'Figure začnejo majhne. Nadgrajuješ jih in rastejo.', en: 'Pieces start small. Upgrade them and watch them grow.' },
];

export default function App() {
  const [lang, setLang] = useState<Lang>(prviJezik);
  const sl = lang === 'sl';
  const L = (a: string, b: string) => (sl ? a : b);
  /** začetni zaslon: spi, budna ali že v igri */
  const [gate, setGate] = useState(true);
  const [woke, setWoke] = useState(false);
  const [music, setMusic] = useState(() => Glasba.on);
  const [page, setPage] = useState<Mode | null>(null);
  const [playing, setPlaying] = useState<Play | null>(null);
  const [friends, setFriends] = useState(false);
  const [resume, setResume] = useState(false);
  const [settings, setSettings] = useState(false);
  const [meet, setMeet] = useState(false);
  const [keys, setKeys] = useState(false);
  const [snd, setSnd] = useState(() => Snd.isEnabled());
  const [profile, setProfile] = useState<ClubProfile>(() => Progress.getProfile());
  const [shopOn, setShopOn] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    initRxShop(
      () => (document.documentElement.lang === 'en' ? 'en' : 'sl'),
      (m) => {
        setNote(m);
        window.setTimeout(() => setNote(''), 3400);
      }
    );
    Progress.onResult = rxMatch;
    Progress.onProgress = rxProgress;
    setShopOn(rxReady());
    initRxCloudBridge();
    // dvorana se naloži vnaprej, da se partija odpre takoj
    const id = window.setTimeout(() => void load.chess(), 900);
    const off = Progress.subscribe(setProfile);
    const rest = () => Snd.rest(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', rest);
    return () => {
      document.removeEventListener('visibilitychange', rest);
      clearTimeout(id);
      off();
    };
  }, []);

  useUkazi(!gate && !page && !playing && !settings && !meet && !keys, ['plain', 'magic', 'army', 'pieces', 'puzzles', 'settings', ...(shopOn ? (['shop'] as const) : [])], (c) => {
    if (c === 'plain' || c === 'magic' || c === 'army') setPage(c);
    else if (c === 'pieces') setMeet(true);
    else if (c === 'puzzles') start('puzzles');
    else if (c === 'settings') setSettings(true);
    else openRxShop();
  });
  useUkazi(settings, ['close', 'home'], () => setSettings(false));

  // ob polnoči pridejo novi ključi
  const [, minute] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => minute((n) => n + 1), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    Povsod.setLang(lang);
  }, [lang]);

  const start = (what: Play, withFriends = false, old = false) => {
    setFriends(withFriends);
    setResume(old);
    Snd.init();
    Snd.select();
    buzz(14);
    setSettings(false);
    setPlaying(what);
  };
  const back = useCallback(() => {
    setPlaying(null);
    Glasba.scene('vojna');
    Glasba.level(0.55);
    setPage(null);
    setSnd(Snd.isEnabled());
    setProfile(Progress.getProfile());
  }, []);

  const invite = () => {
    tap();
    if (openRxPortal()) return setSettings(false);
    setNote(L('Povabilo odpreš v igri na raxdevlab.com.', 'Invites open in the game on raxdevlab.com.'));
    window.setTimeout(() => setNote(''), 3400);
  };
  const chooseLang = (l: Lang) => {
    setLang(l);
    shraniJezik(l);
  };

  const rank = COPY[lang].ranks[Progress.getRankIndex(profile.xp)];
  const pct = Math.round(Progress.getRankProgress(profile.xp).pct * 100);
  const back1 = { ['--slika' as string]: `url(${domov})`, ['--slika-siroko' as string]: `url(${domovSiroko})` };

  return (
    <div className="stage">
      {playing && (
        <Suspense fallback={<KockeCez />}>
          {playing === 'chess' && <ChessGame lang={lang} friends={friends} resume={resume} onHome={back} />}
          {playing === 'puzzles' && <ChessPuzzles lang={lang} onHome={back} />}
        </Suspense>
      )}

      {/* ostane v strani tudi med igro, da je v njej vedno isti gumb RX Portala */}
      <main className="domov kamen" style={{ ...back1, ...(playing ? { display: 'none' } : {}) }} inert={!!page || gate}>
        <div>
          <div className="vrh">
            <button type="button" className="znak-napis" aria-label={L(`${NAME}, začetni zaslon`, `${NAME}, start screen`)} onClick={() => { tap(); setGate(true); }}>
              <img className="ikona-igre" src={ikona} alt="" width={168} height={168} />
              <picture>
                <source media="(min-width: 900px)" srcSet={napisCel} />
                <img className="napis" src={napis} alt="" width={640} height={189} />
              </picture>
            </button>
            {shopOn && <Ikona label={L('Trgovina in menjalnica', 'Shop and exchange')} onClick={() => openRxShop()}><Gem size={23} /></Ikona>}
            <Ikona label={L('Nastavitve', 'Settings')} onClick={() => setSettings(true)}><Settings size={23} /></Ikona>
            <div data-rx-slot="" />
          </div>
          <div className="stopnja">
            {rank}
            <i><b style={{ width: `${Math.max(3, pct)}%` }} /></i>
          </div>
        </div>
        <div className="nacini">
          <div className="izberi">
            <Naslov>{L('Izberi šah', 'Choose chess')}</Naslov>
            <Gumb className="moji-kljuci" icon={<KljucIkona size={34} />} aria-label={L(`Ključi: ${Kljuci.vsi}`, `Keys: ${Kljuci.vsi}`)} onClick={() => setKeys(true)}>{String(Kljuci.vsi)}</Gumb>
          </div>
          {MODES.map((m, i) => (
            <Stone as="button" type="button" key={m.id} className="nacin" r={13} seed={200 + i} onClick={() => { tap(); buzz(10); setPage(m.id); }}>
              <Medaljon who={m.face} size={78} />
              <span>
                <h2>{MODE_NAME[m.id][sl ? 0 : 1]}</h2>
                {sl ? m.sl : m.en}
              </span>
              <ChevronRight size={24} />
              {m.id === 'army' && <span className="kmalu">{L('Kmalu', 'Soon')}</span>}
            </Stone>
          ))}
          <div className="dvoje">
            <Gumb icon={<Crown size={22} />} onClick={() => setMeet(true)}>{L('Figure', 'Pieces')}</Gumb>
            <Gumb icon={<Puzzle size={22} />} onClick={() => start('puzzles')}>{L('Uganke', 'Puzzles')}</Gumb>
          </div>
        </div>
      </main>

      {page && !playing && (
        <div className="kamen" style={back1}>
          <NacinStran key={page} lang={lang} mode={page} onBack={() => setPage(null)} onPlay={(f, old) => start('chess', f, old)} />
        </div>
      )}

      {gate && !playing && <Vstop lang={lang} onLang={chooseLang} awake={woke} onAwake={() => setWoke(true)} onPlay={() => { Snd.select(); Glasba.level(0.55); setGate(false); Povsod.unlock(); }} />}

      {meet && <Suspense fallback={<KockeCez />}><Studio lang={lang} onClose={() => setMeet(false)} /></Suspense>}

      {settings && (
        <div className="kamen">
          <Okno label={L('Nastavitve', 'Settings')} onClose={() => setSettings(false)}>
            <div className="glava">
              <h2>{L('Nastavitve', 'Settings')}</h2>
              <Ikona label={L('Zapri', 'Close')} onClick={() => setSettings(false)}><X size={24} /></Ikona>
            </div>
            <Izbira label="Jezik / Language" value={lang} options={JEZIKI.map((j) => [j.id, j.ime])} onChange={chooseLang} />
            <Stikalo title={L('Zvok in tresenje', 'Sound and vibration')} on={snd} onChange={(v) => { Snd.setEnabled(v); setSnd(v); }} />
            <Stikalo title={L('Glasba v jami', 'Cave music')} on={music} onChange={(v) => { Glasba.setOn(v); setMusic(v); }} />
            <div className="stevila">
              <div data-pit="9"><b>{profile.chessRating ?? 600}</b><span>{L('rejting', 'rating')}</span></div>
              <div data-pit="9"><b>{profile.gamesWon}</b><span>{L('zmag', 'wins')}</span></div>
              <div data-pit="9"><b>{profile.bestStreak}</b><span>{L('najdaljši niz', 'best streak')}</span></div>
            </div>
            <Gumb icon={<UserPlus size={22} />} onClick={invite}>{L('Povabi prijatelja', 'Invite a friend')}</Gumb>
            <a className="tiho" style={{ textAlign: 'center' }} href="https://raxdevlab.com/" target="_blank" rel="noopener noreferrer">{L('Več iger na raxdevlab.com', 'More games on raxdevlab.com')}</a>
          </Okno>
        </div>
      )}

      {keys && <div className="kamen"><KljuciOkno lang={lang} info onGo={() => setKeys(false)} onClose={() => setKeys(false)} /></div>}
      {/* skupna ponudba prijave počaka, dokler je v strani odprt dialog: ne sme čez začetek, partijo ali okna */}
      {(gate || playing || page || settings || meet || keys) && <dialog open aria-hidden="true" style={{ display: 'none' }} />}
      <Odklep />
      <MikPovsod lang={lang} quiet={playing === 'chess'} />
      {note && <div role="status" className="note">{note}</div>}
    </div>
  );
}
