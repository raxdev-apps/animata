import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, CalendarDays, Flame, MoveUpRight, Settings, Shield, Snowflake, Users } from 'lucide-react';
import { COPY, Lang } from './engine/i18n';
import { ClubProfile, Progress } from './engine/progression';
import { RIVALS, rivalName } from './engine/rivals';
import { initRxShop, openRxShop, rxMatch, rxReady } from './engine/rxShop';
import { initRxCloudBridge } from './engine/rxCloud';
import { Snd } from './engine/sound';
import { RakaIcon } from './components/RakaLogo';
import { Zn } from './components/Zn';
import { HubScene } from './scenes/HubScene';
import { CHESS_KEY, ChessKind, KIND_NAME, loadChess } from './games/chess/config';
import { DARTS_DEF, DARTS_KEY, MODE_NAME } from './games/darts/config';
import type { ModeId } from './games/darts/dartsModes';
import { Face } from './ui/Face';
import { Big, buzz, firstUnbeaten, loadCfg, Round, saveCfg, Seg, Sheet, tap } from './ui/ui';

// vsaka igra se naloži šele, ko jo igralec odpre
const load = {
  darts: () => import('./games/darts/DartsGame'),
  chess: () => import('./games/chess/ChessGame'),
};
const ChessPuzzles = lazy(() => import('./games/chess/ChessPuzzles').then((m) => ({ default: m.ChessPuzzles })));
const DartsGame = lazy(() => load.darts().then((m) => ({ default: m.DartsGame })));
const ChessGame = lazy(() => load.chess().then((m) => ({ default: m.ChessGame })));

type Id = 'darts' | 'chess';
const ORDER: Id[] = ['darts', 'chess'];
const NAME: Record<Id, [string, string]> = {
  darts: ['Pikado', 'Darts'],
  chess: ['Šah', 'Chess'],
};

const Icon: React.FC<{ id: Id }> = ({ id }) => (
  <svg viewBox="0 0 40 40" aria-hidden="true">
    {id === 'darts' && (
      <g>
        <circle cx="20" cy="20" r="16" fill="#fff5e4" />
        <circle cx="20" cy="20" r="12" fill="#e0483f" />
        <circle cx="20" cy="20" r="7.5" fill="#fff5e4" />
        <circle cx="20" cy="20" r="3.4" fill="#e0483f" />
      </g>
    )}
    {id === 'chess' && (
      <path d="M11 35h19v-4l-3-3c0-9 1-19-9-22l-1-3-3 4C9 10 7 16 6 20l3 4 5-2 4-1c0 4-6 6-6 10l-1 0z" fill="#fff5e4" />
    )}
  </svg>
);

interface Home {
  game: Id;
  mode: ModeId;
  chess: ChessKind;
}
const HOME_KEY = 'raka-home-v4';

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('rakagame-lang');
      if (saved === 'en' || saved === 'sl') return saved;
    } catch {
      /* privzeto slovensko */
    }
    return 'sl';
  });
  const sl = lang === 'sl';
  const [home, setHome] = useState<Home>(() => {
    const h = loadCfg<Home>(HOME_KEY, { game: 'darts', mode: 'ruleta', chess: 'game' });
    return (h.chess as string) === 'magic' ? { ...h, chess: 'game' } : h;
  });
  const [playing, setPlaying] = useState<Id | null>(null);
  const [settings, setSettings] = useState(false);
  const [snd, setSnd] = useState(() => Snd.isEnabled());
  const [profile, setProfile] = useState<ClubProfile>(() => Progress.getProfile());
  const [shopOn, setShopOn] = useState(false);
  const [note, setNote] = useState('');

  const hubMount = useRef<HTMLDivElement>(null);
  const hub = useRef<HubScene | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    initRxShop(
      () => (document.documentElement.lang === 'en' ? 'en' : 'sl'),
      (m) => {
        setNote(m);
        window.setTimeout(() => setNote(''), 3400);
      }
    );
    Progress.onResult = rxMatch;
    setShopOn(rxReady());
    initRxCloudBridge();
    return Progress.subscribe(setProfile);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // 3D salon živi samo na začetnem zaslonu: naenkrat je odprta ena 3D slika
  useEffect(() => {
    if (playing || !hubMount.current) return;
    const h = new HubScene(hubMount.current);
    h.focusGame(home.game, true);
    hub.current = h;
    return () => {
      h.dispose();
      hub.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const pick = useCallback((game: Id) => {
    setHome((h) => {
      const next = { ...h, game };
      saveCfg(HOME_KEY, next);
      return next;
    });
    hub.current?.focusGame(game);
    void load[game]();
  }, []);

  const step = (d: number) => {
    tap();
    buzz(8);
    pick(ORDER[(ORDER.indexOf(home.game) + d + ORDER.length) % ORDER.length]);
  };

  const [extras, setExtras] = useState(() => loadChess().magic);
  const [friends, setFriends] = useState(false);
  const play = (withFriends = false) => {
    setFriends(withFriends);
    Snd.init();
    Snd.select();
    buzz(14);
    setPlaying(home.game);
  };

  const back = useCallback(() => {
    setPlaying(null);
    setExtras(loadChess().magic);
    setProfile(Progress.getProfile());
  }, []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (playing || settings || e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const chooseLang = (l: Lang) => {
    setLang(l);
    try {
      localStorage.setItem('rakagame-lang', l);
    } catch {
      /* velja do osvežitve */
    }
  };

  const g = home.game;
  const rival = RIVALS[g][firstUnbeaten(RIVALS[g])];
  const allBeaten = RIVALS[g].every((r) => Progress.hasBeaten(r.id));
  const rank = COPY[lang].ranks[Progress.getRankIndex(profile.xp)];
  const pct = Math.round(Progress.getRankProgress(profile.xp).pct * 100);

  return (
    <div className="stage">
      {playing && (
        <Suspense fallback={null}>
          {playing === 'chess' && (home.chess === 'puzzles' && !friends ? <ChessPuzzles lang={lang} onHome={back} /> : <ChessGame lang={lang} friends={friends} onHome={back} />)}
          {playing === 'darts' && <DartsGame lang={lang} friends={friends} onExit={back} />}
        </Suspense>
      )}

      {!playing && (
        <div
          ref={hubMount}
          className="gl"
          style={{ touchAction: 'pan-y' }}
          onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
          onPointerUp={(e) => {
            const s = swipe.current;
            swipe.current = null;
            if (!s) return;
            const dx = e.clientX - s.x;
            if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(e.clientY - s.y)) step(dx < 0 ? 1 : -1);
            else if (Math.abs(dx) < 8 && Math.abs(e.clientY - s.y) < 8) play();
          }}
        />
      )}

      {/* ostane v strani tudi med igro, da je v njej vedno isti gumb RX Portala */}
      <div className="home" style={playing ? { display: 'none' } : undefined}>
        <div style={{ pointerEvents: 'none' }}>
          <div className="hbar" style={{ pointerEvents: 'auto' }}>
            <div className="logo">
              <RakaIcon className="w-10 h-10 shrink-0" />
              <span>
                <b>RAKAGAME</b>
                <small>by RAXDEV</small>
              </span>
            </div>
            {shopOn && (
              <Round label={sl ? 'Trgovina in menjalnica' : 'Shop and exchange'} onClick={() => { tap(); openRxShop(); }}>
                <Zn t="💎" />
              </Round>
            )}
            <Round label={sl ? 'Nastavitve' : 'Settings'} onClick={() => { tap(); setSettings(true); }}>
              <Settings size={21} />
            </Round>
            <div data-rx-slot="" />
          </div>
          <div className="rank">
            <span>{rank}</span>
            <span>{profile.streak >= 2 && <><Flame size={16} /> {profile.streak} {sl ? 'zapored' : 'in a row'}</>}</span>
            <div className="xp"><i style={{ width: `${pct}%` }} /></div>
          </div>
        </div>

        <div className="pick">
          <h1>{NAME[g][sl ? 0 : 1]}</h1>
          {g === 'chess' && home.chess === 'puzzles' ? (
            <div className="vs">
              <span className="cal"><CalendarDays size={26} /></span>
              <span>
                <b>{sl ? 'Dnevna uganka' : 'Daily puzzle'}</b>
                {Progress.dailyDone() ? (sl ? 'Danes je rešena. Čaka te zbirka matov.' : 'Solved for today. The collection awaits.') : sl ? 'Danes te še čaka.' : 'Still waiting for you today.'}
              </span>
            </div>
          ) : (
            <div className="vs">
              <Face f={rival.face} size={48} mood={allBeaten ? 'sad' : 'ok'} />
              <span>
                <b>{rivalName(rival, lang)}</b>
                {allBeaten ? (sl ? 'Premagal si že vse. Hoče revanšo.' : 'You beat them all. Time for a rematch.') : sl ? rival.slT : rival.enT}
              </span>
            </div>
          )}
          {g === 'darts' && (
            <Seg<ModeId>
              label={sl ? 'Način' : 'Mode'}
              value={home.mode}
              options={(['ruleta', 'x01', 'cricket', 'clock'] as ModeId[]).map((m) => [m, m === 'x01' ? '301' : MODE_NAME[m][sl ? 0 : 1]])}
              onChange={(mode) => {
                const next = { ...home, mode };
                setHome(next);
                saveCfg(HOME_KEY, next);
                saveCfg(DARTS_KEY, { ...loadCfg(DARTS_KEY, DARTS_DEF), mode, start: 301 });
              }}
            />
          )}
          {g === 'chess' && (
            <Seg<ChessKind>
              label={sl ? 'Način' : 'Mode'}
              value={home.chess}
              options={(['game', 'clock', 'puzzles'] as ChessKind[]).map((m) => [m, KIND_NAME[m][sl ? 0 : 1]])}
              onChange={(chess) => {
                const next = { ...home, chess };
                setHome(next);
                saveCfg(HOME_KEY, next);
                if (chess !== 'puzzles') saveCfg(CHESS_KEY, { ...loadChess(), kind: chess });
              }}
            />
          )}
          {g === 'chess' && home.chess !== 'puzzles' && (
            <button
              className="extras"
              role="switch"
              aria-checked={extras}
              onClick={() => {
                tap();
                buzz(8);
                setExtras(!extras);
                saveCfg(CHESS_KEY, { ...loadChess(), magic: !extras });
              }}
            >
              <span className="ic" aria-hidden="true"><i className="card-ice"><Snowflake size={17} /></i><i className="card-shield"><Shield size={17} /></i><i className="card-leap"><MoveUpRight size={17} /></i><i className="card-swap"><ArrowLeftRight size={17} /></i></span>
              <span className="tx"><b>{sl ? 'Dodatki' : 'Extras'}</b>{sl ? 'vsak enkrat na partijo' : 'each once per game'}</span>
              <em />
            </button>
          )}
          <div className="row">
            <Big onClick={() => play()}>{sl ? 'Igraj' : 'Play'}</Big>
            <Big kind="soft" className="pal" aria-label={sl ? 'Igraj z družbo' : 'Play with friends'} title={sl ? 'Igraj z družbo' : 'Play with friends'} onClick={() => play(true)}>
              <Users size={25} />
            </Big>
          </div>
          <nav className="tabs" aria-label={sl ? 'Igre' : 'Games'}>
            {ORDER.map((id) => (
              <button key={id} aria-pressed={id === g} onClick={() => { tap(); buzz(8); pick(id); }}>
                <Icon id={id} />
                {NAME[id][sl ? 0 : 1]}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {settings && (
        <Sheet label={sl ? 'Nastavitve' : 'Settings'} onClose={() => setSettings(false)}>
          <h2>{sl ? 'Nastavitve' : 'Settings'}</h2>
          <Seg label="Jezik / Language" value={lang} options={[['sl', 'Slovensko'], ['en', 'English']]} onChange={chooseLang} />
          <Seg
            label={sl ? 'Zvok in tresenje' : 'Sound and vibration'}
            value={snd ? 1 : 0}
            options={[[1, sl ? 'Zvok vklopljen' : 'Sound on'], [0, sl ? 'Zvok izklopljen' : 'Sound off']]}
            onChange={(v) => {
              Snd.setEnabled(!!v);
              setSnd(!!v);
            }}
          />
          <dl className="stats">
            <div><dd>{profile.gamesWon}</dd><dt>{sl ? 'zmag' : 'wins'}</dt></div>
            <div><dd>{profile.bestStreak}</dd><dt>{sl ? 'najdaljši niz' : 'best streak'}</dt></div>
            <div><dd>{profile.chessRating ?? 600}</dd><dt>{sl ? 'šahovski rejting' : 'chess rating'}</dt></div>
          </dl>
          <Big onClick={() => { tap(); setSettings(false); }}>{sl ? 'Končano' : 'Done'}</Big>
          <p className="soft-t" style={{ textAlign: 'center' }}>
            <a href="https://raxdevlab.com/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
              {sl ? 'Več iger na raxdevlab.com' : 'More games on raxdevlab.com'}
            </a>
          </p>
        </Sheet>
      )}

      {note && <div role="status" className="note">{note}</div>}
    </div>
  );
}
