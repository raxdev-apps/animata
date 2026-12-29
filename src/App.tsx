import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Settings } from 'lucide-react';
import { COPY, Lang } from './engine/i18n';
import { ClubProfile, Progress } from './engine/progression';
import { RIVALS, rivalName } from './engine/rivals';
import { initRxShop, openRxShop, rxMatch, rxReady } from './engine/rxShop';
import { initRxCloudBridge } from './engine/rxCloud';
import { Snd } from './engine/sound';
import { RakaIcon } from './components/RakaLogo';
import { Zn } from './components/Zn';
import { HubGameId, HubScene } from './scenes/HubScene';
import { Face } from './ui/Face';
import { TRICKS } from './games/pool/tricks';
import { nextTrick, trickTotal } from './games/pool/TrickSheets';
import { Big, buzz, firstUnbeaten, loadCfg, Round, saveCfg, Seg, Sheet, tap } from './ui/ui';

// vsaka igra se naloži šele, ko jo igralec odpre
const load = {
  darts: () => import('./games/darts/DartsGame'),
  chess: () => import('./games/chess/ChessGame'),
  pool: () => import('./games/pool/PoolGame'),
  golf: () => import('./games/golf/GolfGame'),
};
const DartsGame = lazy(() => load.darts().then((m) => ({ default: m.DartsGame })));
const ChessGame = lazy(() => load.chess().then((m) => ({ default: m.ChessGame })));
const PoolGame = lazy(() => load.pool().then((m) => ({ default: m.PoolGame })));
const GolfGame = lazy(() => load.golf().then((m) => ({ default: m.GolfGame })));

const ORDER: HubGameId[] = ['pool', 'darts', 'golf', 'chess'];
const NAME: Record<HubGameId, [string, string]> = {
  pool: ['Biljard', 'Pool'],
  darts: ['Pikado', 'Darts'],
  golf: ['Golf', 'Golf'],
  chess: ['Šah', 'Chess'],
};

const Icon: React.FC<{ id: HubGameId }> = ({ id }) => (
  <svg viewBox="0 0 40 40" aria-hidden="true">
    {id === 'pool' && (
      <g>
        <circle cx="20" cy="20" r="16" fill="#33201a" />
        <circle cx="20" cy="17" r="8" fill="#fff5e4" />
        <text x="20" y="21.5" textAnchor="middle" fontSize="12" fontWeight="800" fill="#33201a">8</text>
      </g>
    )}
    {id === 'darts' && (
      <g>
        <circle cx="20" cy="20" r="16" fill="#fff5e4" />
        <circle cx="20" cy="20" r="12" fill="#e0483f" />
        <circle cx="20" cy="20" r="7.5" fill="#fff5e4" />
        <circle cx="20" cy="20" r="3.4" fill="#e0483f" />
      </g>
    )}
    {id === 'golf' && (
      <g>
        <ellipse cx="20" cy="33" rx="16" ry="4.5" fill="#8fd06c" />
        <path d="M17 33V5" stroke="#fff5e4" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M18 5l15 6-15 6z" fill="#ff7a59" />
      </g>
    )}
    {id === 'chess' && (
      <path d="M11 35h19v-4l-3-3c0-9 1-19-9-22l-1-3-3 4C9 10 7 16 6 20l3 4 5-2 4-1c0 4-6 6-6 10l-1 0z" fill="#fff5e4" />
    )}
  </svg>
);

interface Home {
  game: HubGameId;
  foot: boolean;
  tricks?: boolean;
}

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
  const [home, setHome] = useState<Home>(() => loadCfg<Home>('raka-home-v3', { game: 'pool', foot: false }));
  const [playing, setPlaying] = useState<HubGameId | null>(null);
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

  const pick = useCallback((game: HubGameId) => {
    setHome((h) => {
      const next = { ...h, game };
      saveCfg('raka-home-v3', next);
      return next;
    });
    hub.current?.focusGame(game);
    void load[game]();
  }, []);

  const step = (d: number) => {
    tap();
    buzz(8);
    pick(ORDER[(ORDER.indexOf(home.game) + d + 4) % 4]);
  };

  const play = () => {
    Snd.init();
    Snd.select();
    buzz(14);
    setPlaying(home.game);
  };

  const back = useCallback(() => {
    setPlaying(null);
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
  const canFoot = g === 'pool' || g === 'golf';
  const rival = g === 'golf' ? null : RIVALS[g][firstUnbeaten(RIVALS[g])];
  const allBeaten = g !== 'golf' && RIVALS[g].every((r) => Progress.hasBeaten(r.id));
  const rank = COPY[lang].ranks[Progress.getRankIndex(profile.xp)];
  const pct = Math.round(Progress.getRankProgress(profile.xp).pct * 100);
  const style = home.foot ? 'foot' : undefined;

  return (
    <div className="stage">
      {playing && (
        <Suspense fallback={null}>
          {playing === 'chess' && <ChessGame lang={lang} onHome={back} />}
          {playing === 'darts' && <DartsGame lang={lang} onExit={back} />}
          {playing === 'pool' && <PoolGame lang={lang} initialStyle={home.tricks ? 'cue' : style ?? 'cue'} tricks={home.tricks} onExit={back} />}
          {playing === 'golf' && <GolfGame lang={lang} initialStyle={style ?? 'club'} onExit={back} />}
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
          <div className="vs">
            {g === 'pool' && home.tricks ? (
              <span>
                <b>{sl ? `Trik ${nextTrick() + 1} od ${TRICKS.length}` : `Trick ${nextTrick() + 1} of ${TRICKS.length}`}</b>
                {sl ? `En udarec, vse krogle. Zvezdice: ${trickTotal()}.` : `One shot, every ball. Stars: ${trickTotal()}.`}
              </span>
            ) : rival ? (
              <>
                <Face f={rival.face} size={48} mood={allBeaten ? 'sad' : 'ok'} />
                <span>
                  <b>{rivalName(rival, lang)}</b>
                  {allBeaten ? (sl ? 'Premagal si že vse. Hoče revanšo.' : 'You beat them all. Time for a rematch.') : sl ? rival.slT : rival.enT}
                </span>
              </>
            ) : (
              <span>
                <b>{sl ? 'Tri luknje, en cilj' : 'Three holes, one goal'}</b>
                {sl ? 'Igrišče premagaš v paru ali bolje.' : 'Beat the course at par or better.'}
              </span>
            )}
          </div>
          {canFoot && (
            <Seg
              label={sl ? 'Kako igraš' : 'How you play'}
              value={g === 'pool' && home.tricks ? 2 : home.foot ? 1 : 0}
              options={[[0, sl ? 'S palico' : g === 'pool' ? 'With a cue' : 'With clubs'], [1, sl ? 'Z nogo' : 'With your foot'], ...(g === 'pool' ? ([[2, sl ? 'Triki' : 'Tricks']] as [number, string][]) : [])]}
              onChange={(v) => {
                const next = { ...home, foot: v === 2 ? home.foot : !!v, tricks: v === 2 };
                setHome(next);
                saveCfg('raka-home-v3', next);
              }}
            />
          )}
          <Big onClick={play}>{sl ? 'Igraj' : 'Play'}</Big>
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
            <div><dd>{profile.xp}</dd><dt>XP</dt></div>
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
