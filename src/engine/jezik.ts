import type { Lang } from './i18n';

/** Jeziki igre na enem mestu. Nov jezik se doda sem, ko so prevedena vsa besedila in glasovni ukazi. */
export const JEZIKI: { id: Lang; ime: string; kratko: string }[] = [
  { id: 'sl', ime: 'Slovensko', kratko: 'SL' },
  { id: 'en', ime: 'English', kratko: 'EN' },
];
const KEY = 'rakagame-lang';
const ok = (v: string | null | undefined): Lang | null => JEZIKI.find((j) => j.id === (v ?? '').replace(/"/g, ''))?.id ?? null;

/** Igralčeva izbira, potem izbira z raxdevlab.com, sicer slovensko za naše in angleško za vse druge (isto pravilo kot raxdevlab.com). */
export function prviJezik(): Lang {
  try {
    const s = ok(localStorage.getItem(KEY)) ?? ok(localStorage.getItem('rx_lang'));
    if (s) return s;
  } catch {
    /* brez shrambe */
  }
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    /* star brskalnik */
  }
  const list = navigator.languages?.length ? navigator.languages : [navigator.language ?? ''];
  return zone === 'Europe/Ljubljana' || list.some((l) => /^sl\b/i.test(l)) ? 'sl' : 'en';
}

export function shraniJezik(l: Lang): void {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* velja do osvežitve */
  }
}
