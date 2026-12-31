import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Crown, Mic, MoveUpRight, Shield, Snowflake, Swords, Users } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { RIVALS, rivalShort } from '../../engine/rivals';
import { firstUnbeaten, saveCfg } from '../../ui/ui';
import { Gumb, Ikona, Izbira, Stikalo, Stone, Tekmeci } from '../../ui/kamen/Kamen';
import type { Level } from './brain';
import { GlasOkno, StikaloGlasu } from './glas/Glas';
import { Povsod, useGlas, useUkazi } from './glas/povsod';
import { Kljuci } from '../../engine/kljuci';
import { KljucIkona, KljuciOkno, KljuciVrsta } from './KljuciOkno';
import { odkleni, pripraviOdklep } from './Odklep';
import { VDvoje } from './glas/VDvoje';
import { CHESS_KEY, ChessConfig, KIND_NAME, loadChess, MODE_NAME, unfinished } from './config';

const Studio = lazy(() => import('./studio/Studio'));
export type Mode = 'plain' | 'magic' | 'army';
type Row = [React.ReactNode, [string, string], [string, string]];
const RUNES: Row[] = [
  [<Snowflake size={21} />, ['Led', 'Ice'], ['nasprotnikova figura eno potezo miruje', 'an enemy piece skips one turn']],
  [<Shield size={21} />, ['Ščit', 'Shield'], ['tvoje figure eno potezo ni mogoče vzeti', 'your piece can’t be taken for one turn']],
  [<MoveUpRight size={21} />, ['Skok', 'Leap'], ['figura enkrat skoči kot skakač', 'a piece jumps once like a knight']],
  [<ArrowLeftRight size={21} />, ['Menjava', 'Swap'], ['dve tvoji figuri zamenjata mesti', 'two of your pieces trade places']],
];
const STEPS: Record<'plain' | 'army', Row[]> = {
  plain: [
    ['1', ['Izberi figuro', 'Pick a piece'], ['pokaže se, kaj zna in kam lahko gre', 'see what it does and where it can go']],
    ['2', ['Izberi polje', 'Pick a square'], ['figura gre tja sama in razbije nasprotnika', 'it walks there and smashes the enemy']],
    ['3', ['Šah mat', 'Checkmate'], ['zmaga, kdor kralju zapre vse izhode', 'leave the king no way out to win']],
  ],
  army: [
    ['1', ['Majhen začetek', 'Start small'], ['vse figure začnejo majhne in šibke', 'every piece starts small and weak']],
    ['2', ['Nadgradnja', 'Upgrade'], ['s kristali iz partije rastejo do levela 7', 'crystals from the match grow them to level 7']],
    ['3', ['Boj', 'Battle'], ['level je hkrati življenje in napad', 'the level is both life and attack']],
  ],
};
const ABOUT: Record<Mode, [string, string]> = {
  plain: ['Prava pravila, brez dodatkov. Šteje za rejting.', 'The real rules, no extras. Counts for your rating.'],
  magic: ['Vse kot navadni šah, zraven pa štirje dodatki. Vsak igralec lahko vsakega uporabi enkrat na partijo. Ne šteje za rejting.', 'Classic chess plus four extras. Each player may use each one once per game. Not rated.'],
  army: ['Ta način še izdelujeva. Pravila so že določena.', 'This mode is still being built. The rules are already set.'],
};

/** Stran enega načina: kako se igra, nastavitve in Igraj. */
export const NacinStran: React.FC<{ lang: Lang; mode: Mode; onBack: () => void; onPlay: (friends: boolean, resume?: boolean) => void }> = ({ lang, mode, onBack, onPlay }) => {
  const i = lang === 'sl' ? 0 : 1;
  const L = (a: string, b: string) => (i ? b : a);
  const [cfg, setCfg] = useState<ChessConfig>(() => ({ ...loadChess(), magic: mode === 'magic', vs: 'ai', lvl: (firstUnbeaten(RIVALS.chess) + 1) as Level }));
  const set = (n: Partial<ChessConfig>) => setCfg((c) => ({ ...c, ...n }));
  const [old] = useState(() => (mode === 'army' ? null : unfinished(mode === 'magic')));
  /** čarovniška partija čaka na ključ; vrednost pove, ali je v dvoje */
  const [gate, setGate] = useState<boolean | null>(null);
  const go = (friends: boolean) => {
    if (mode === 'magic' && !Kljuci.vsi) return setGate(friends);
    saveCfg(CHESS_KEY, { ...cfg, vs: friends ? 'friends' : 'ai' });
    if (mode === 'magic') odkleni(() => onPlay(friends));
    else onPlay(friends);
  };
  useEffect(() => { if (mode === 'magic') pripraviOdklep(); }, [mode]);
  const [meet, setMeet] = useState(false);
  const [talk, setTalk] = useState(false);
  const [duo, setDuo] = useState(false);
  const glas = useGlas().on;
  if (!!cfg.voice !== glas) set({ voice: glas });
  const free = !meet && !talk && !duo && gate === null;
  useUkazi(free, mode === 'army' ? ['close', 'home'] : ['play', ...(old ? (['resume'] as const) : []), 'duo', 'pieces', 'close'], (c) => {
    if (c === 'play') go(false);
    else if (c === 'resume' && old) onPlay(old.vs === 'friends', true);
    else if (c === 'duo') setDuo(true);
    else if (c === 'pieces') setMeet(true);
    else onBack();
  });
  const rows = mode === 'magic' ? RUNES : STEPS[mode];
  return (
    <>
    <div className="stran">
      <div className="vrsta">
        <Ikona label={L('Nazaj', 'Back')} onClick={onBack}><ArrowLeft size={25} /></Ikona>
        <h2>{MODE_NAME[mode][i]}</h2>
      </div>
      <Stone className="plosca" r={12} seed={61}>
        <h2>{L('Kako se igra', 'How to play')}</h2>
        <p>{ABOUT[mode][i]}</p>
        <ul className={`navodila ${mode === 'magic' ? '' : 'stevilke'}`}>
          {rows.map(([icon, t, d]) => (
            <li key={t[1]}>
              <Stone as="span" look="on" className="runa" r={99}>{typeof icon === 'string' ? <span>{icon}</span> : icon}</Stone>
              <span><b>{t[i]}</b>{d[i]}</span>
            </li>
          ))}
        </ul>
        {mode === 'magic' && <div className="kljuci-vrsta"><KljuciVrsta sl={!i} /><p>{L('Ključ odklene eno partijo. Vsak dan ob polnoči te čakajo 3 novi.', 'A key unlocks one game. 3 new ones are waiting every day at midnight.')}</p></div>}
        {mode !== 'army' && <Gumb icon={<Crown size={21} />} onClick={() => setMeet(true)}>{L('Predstavitev figur', 'Meet the pieces')}</Gumb>}
      </Stone>
      {mode !== 'army' && (
        <>
          <Stone className="plosca" r={12} seed={62}>
            <h2>{L('Nastavitve', 'Settings')}</h2>
            <Tekmeci lang={lang} list={RIVALS.chess} value={cfg.lvl - 1} side={cfg.side === 'w' ? 'k' : 'w'} onChange={(k) => set({ lvl: (k + 1) as Level })} />
            <Izbira label={L('Čas', 'Time')} value={cfg.kind} options={(['game', 'clock'] as const).map((k) => [k, KIND_NAME[k][i]])} onChange={(kind) => set({ kind })} />
            {cfg.kind === 'clock' && <Izbira label={L('Minute', 'Minutes')} value={cfg.mins} options={[[3, '3 min'], [5, '5 min'], [10, '10 min']]} onChange={(mins) => set({ mins })} />}
            <Izbira label={L('Tvoje figure', 'Your pieces')} value={cfg.side} options={[['w', L('Bele', 'White')], ['b', L('Črne', 'Black')]]} onChange={(side) => set({ side })} />
            <Stikalo title={L('Filmski dvoboji', 'Cinematic duels')} text={L('kamera se spusti k udarcu', 'the camera drops in on each strike')} on={cfg.film !== false} onChange={(film) => set({ film })} />
            <StikaloGlasu lang={lang} on={!!cfg.voice} ask={false} onChange={(v) => Povsod.set(v)} />
            <Gumb icon={<Mic size={20} />} onClick={() => setTalk(true)}>{L('Preizkusi glas', 'Test your voice')}</Gumb>
          </Stone>
          <div className="igraj">
            {old && <Gumb className="nadaljuj" onClick={() => onPlay(old.vs === 'friends', true)}>{old.vs === 'friends' ? L('Nadaljuj partijo v dvoje', 'Resume two-player game') : `${L('Nadaljuj partijo:', 'Resume:')} ${rivalShort(RIVALS.chess[old.lvl - 1], lang)}`}</Gumb>}
            <Gumb pri icon={mode === 'magic' ? <KljucIkona size={46} /> : <Swords size={29} />} onClick={() => go(false)}>{L('Igraj', 'Play')}</Gumb>
            <Ikona label={L('V dvoje na tej napravi', 'Two players on this device')} onClick={() => setDuo(true)}><Users size={31} /></Ikona>
          </div>
        </>
      )}
    </div>
    {meet && <Suspense fallback={null}><Studio lang={lang} side={cfg.side === 'w' ? 'w' : 'k'} onClose={() => setMeet(false)} /></Suspense>}
    {duo && <VDvoje lang={lang} voice={!!cfg.voice} onVoice={(v) => Povsod.set(v)} onPlay={() => go(true)} onClose={() => setDuo(false)} />}
    {gate !== null && <KljuciOkno lang={lang} onClose={() => setGate(null)} onGo={() => { setGate(null); go(gate); }} />}
    {talk && <GlasOkno lang={lang} onClose={() => setTalk(false)} />}
    </>
  );
};
