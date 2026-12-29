import React from 'react';
import { Lock, Star } from 'lucide-react';
import { Lang } from '../../engine/i18n';
import { MatchReward, Progress } from '../../engine/progression';
import { Big, Sheet, tap } from '../../ui/ui';
import { Zn } from '../../components/Zn';
import { Trick, TRICKS } from './tricks';

export const trickId = (i: number): string => `t${i + 1}`;
export const trickTotal = (): number => TRICKS.reduce((n, _t, i) => n + Progress.trickStars(trickId(i)), 0);
/** Odklenjeni so vsi rešeni in še trije naprej, da se nihče ne zatakne. */
export const trickOpen = (i: number): boolean => i < 3 + TRICKS.filter((_t, k) => Progress.trickStars(trickId(k)) > 0).length;
export const nextTrick = (): number => {
  const i = TRICKS.findIndex((_t, k) => !Progress.trickStars(trickId(k)));
  return i < 0 ? 0 : i;
};

const Stars: React.FC<{ n: number; size: number }> = ({ n, size }) => (
  <span className="stars" aria-label={`${n}/3`}>
    {[1, 2, 3].map((k) => (
      <Star key={k} size={size} className={k <= n ? 'on' : ''} style={{ animationDelay: `${k * 0.16}s` }} />
    ))}
  </span>
);

export const TrickGrid: React.FC<{ lang: Lang; current: number; onPick: (i: number) => void; onClose: () => void }> = ({ lang, current, onPick, onClose }) => {
  const sl = lang === 'sl';
  return (
    <Sheet label={sl ? 'Trik udarci' : 'Trick shots'} onClose={onClose}>
      <h2>{sl ? 'Trik udarci' : 'Trick shots'}</h2>
      <p className="soft-t">
        {sl ? `${trickTotal()} od ${TRICKS.length * 3} zvezdic. V prvo dobiš tri.` : `${trickTotal()} of ${TRICKS.length * 3} stars. Solve it first try for three.`}
      </p>
      <div className="grid-t">
        {TRICKS.map((t, i) => {
          const open = trickOpen(i);
          return (
            <button key={i} disabled={!open} aria-pressed={i === current} aria-label={`${i + 1}. ${sl ? t.sl : t.en}`} onClick={() => { tap(); onPick(i); }}>
              <b>{open ? i + 1 : <Lock size={18} />}</b>
              <Stars n={Progress.trickStars(trickId(i))} size={13} />
            </button>
          );
        })}
      </div>
      <Big kind="soft" onClick={() => { tap(); onClose(); }}>{sl ? 'Zapri' : 'Close'}</Big>
    </Sheet>
  );
};

export const TrickDone: React.FC<{ lang: Lang; i: number; trick: Trick; stars: number; tries: number; reward: MatchReward; onNext: () => void; onAgain: () => void; onAll: () => void }> = ({ lang, i, trick, stars, tries, reward, onNext, onAgain, onAll }) => {
  const sl = lang === 'sl';
  const last = i >= TRICKS.length - 1;
  const poskus = tries === 2 ? 'dveh poskusih' : `${tries} poskusih`;
  return (
    <Sheet label={sl ? 'Uspelo' : 'Solved'}>
      <div className="end">
        <Stars n={stars} size={54} />
        <h2>{sl ? 'Uspelo!' : 'Solved!'}</h2>
        <p>{sl ? `${trick.sl}, ${tries === 1 ? 'v prvo.' : `po ${poskus}.`}` : `${trick.en}, ${tries === 1 ? 'on the first try.' : `after ${tries} tries.`}`}</p>
        {(reward.xp > 0 || reward.mrx > 0) && (
          <div className="got">
            {reward.xp > 0 && <b>+{reward.xp} XP</b>}
            {reward.mrx > 0 && <b><Zn t={`+${reward.mrx} mRX`} /></b>}
          </div>
        )}
        <Big onClick={() => { tap(); (last ? onAll : onNext)(); }}>{last ? (sl ? 'Vsi triki' : 'All tricks') : sl ? 'Naslednji trik' : 'Next trick'}</Big>
        <div className="row">
          <Big kind="soft" onClick={() => { tap(); onAgain(); }}>{stars < 3 ? (sl ? 'Po tri zvezdice' : 'Go for three stars') : sl ? 'Še enkrat' : 'Again'}</Big>
          {!last && <Big kind="soft" onClick={() => { tap(); onAll(); }}>{sl ? 'Vsi triki' : 'All tricks'}</Big>}
        </div>
      </div>
    </Sheet>
  );
};
