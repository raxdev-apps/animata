import type { Lang } from '../../../engine/i18n';

/** Osebni posluh: kako prepoznavalnik sliši prav tega igralca. Shranjeno samo na tej napravi. */
export type Slot = `m${'p' | 'n' | 'b' | 'r' | 'q' | 'k'}` | `f${number}` | `r${number}`;
type Mine = Partial<Record<Slot, string[]>>;
const KEY = 'raka-glas-moj';
let all: Record<Lang, Mine> = { sl: {}, en: {} };
try {
  all = { ...all, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch {
  /* brez shrambe se uči samo do osvežitve */
}
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* glej zgoraj */
  }
};
export const mine = (lang: Lang, s: Slot): string[] => all[lang][s] ?? [];
export function learn(lang: Lang, s: Slot, w: string): void {
  const l = mine(lang, s).filter((x) => x !== w);
  all[lang][s] = [w, ...l].slice(0, 5);
  keep();
}
export function unlearn(lang: Lang): void {
  all[lang] = {};
  keep();
}
export const learned = (lang: Lang): number => Object.values(all[lang]).reduce((n, l) => n + (l?.length ?? 0), 0);
