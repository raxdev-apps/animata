import type { Lang } from '../../../engine/i18n';
import { canHear, OwnEar } from '../uho/posluh';
import { canListen as webListen, Ear, EarState } from './poslusaj';

/** Katero uho posluša: lastno (brezplačno, na napravi) ali brskalnikovo (Google, Apple). */
export type Kinds = 'own' | 'web';
const KEY = 'raka-glas-uho';
export const engine = (): Kinds => {
  if (!canHear()) return 'web';
  try {
    return localStorage.getItem(KEY) === 'web' && webListen() ? 'web' : 'own';
  } catch {
    return 'own';
  }
};
export const setEngine = (k: Kinds) => {
  try {
    localStorage.setItem(KEY, k);
  } catch {
    /* velja lastno */
  }
};
export const canListen = (): boolean => canHear() || webListen();
export const canWeb = webListen;
export type AnyEar = Ear | OwnEar;
export function makeEar(lang: Lang, onHeard: (texts: string[], final: boolean, unsure?: boolean) => void, onState: (s: EarState) => void, scope?: OwnEar['scope'], duo = false): AnyEar {
  // brskalnik zvoka ne pokaže, zato dva glasova loči le lastno uho
  if (engine() === 'web' && !(duo && canHear())) return new Ear(lang, onHeard, onState);
  const e = new OwnEar(lang, onHeard, onState);
  if (scope) e.scope = scope;
  e.prints = duo;
  return e;
}
/** Ob vklopu enkrat vpraša za mikrofon, da se to ne zgodi šele sredi partije. */
export function askMic(lang: Lang): Promise<EarState> {
  return new Promise((ok) => {
    if (!canListen()) return ok('lang');
    let t = 0;
    const done = (s: EarState) => {
      clearTimeout(t);
      e.end();
      ok(s);
    };
    const e: AnyEar = makeEar(lang, () => undefined, (s) => s !== 'off' && done(s));
    t = window.setTimeout(() => done('denied'), 45000);
    e.want(true);
  });
}
