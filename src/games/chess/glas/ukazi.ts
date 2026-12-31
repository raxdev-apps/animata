import type { Lang } from '../../../engine/i18n';
import type { Kind } from '../army';
import SLOVAR from '../uho/slovar.json';

/** Glasovni ukazi zunaj šahovnice: beseda na zaslonu in njene izgovorjave v zapisu, ki ga pozna uho igre. */
export type Cmd = 'play' | 'again' | 'plain' | 'magic' | 'army' | 'pieces' | 'puzzles' | 'settings' | 'shop' | 'home' | 'close' | 'next' | 'review' | 'resume' | 'menu' | 'duo' | 'wake' | 'hit' | 'stop' | 'neigh' | 'walk' | `m${Kind}`;
type Plain = Exclude<Cmd, `m${Kind}`>;
const NAMES: Record<Kind, [string, string]> = { p: ['kmet', 'pawn'], n: ['skakač', 'knight'], b: ['lovec', 'bishop'], r: ['trdnjava', 'rook'], q: ['kraljica', 'queen'], k: ['kralj', 'king'] };
const P: Record<Plain, Record<Lang, [string, string[]]>> = {
  play: { sl: ['igraj', ['igraj', 'zaigraj', 'zatSni', 'zatSniva', 'igrajmo']], en: ['play', ['plei', 'stat']] },
  again: { sl: ['nova igra', ['novaigra', 'novapartija', 'Seenkrat', 'Seankrat']], en: ['new game', ['njugeim', 'plei@gen']] },
  plain: { sl: ['navadni šah', ['navadniSah', 'navad@nSah', 'navadni']], en: ['normal chess', ['nom@ltSes', 'klasiktSes']] },
  magic: { sl: ['čarovniški šah', ['tSarowniSkiSah', 'tSarobniSah', 'tSarowniSki']], en: ['wizard chess', ['wiz@dtSes', 'wiz@d']] },
  army: { sl: ['rastoča vojska', ['rastotSavojska', 'vojska']], en: ['growing army', ['gr@uinami', 'ami']] },
  pieces: { sl: ['figure', ['figure', 'pretstavifigure', 'fige']], en: ['pieces', ['pisiz']] },
  puzzles: { sl: ['uganke', ['uganke', 'uganka']], en: ['puzzles', ['paz@lz']] },
  settings: { sl: ['nastavitve', ['nastavitve', 'nastavitu']], en: ['settings', ['setinz']] },
  shop: { sl: ['trgovina', ['t@rgovina', 't@rgovino']], en: ['shop', ['Sop']] },
  home: { sl: ['domov', ['domow', 'damow']], en: ['home', ['h@um']] },
  close: { sl: ['zapri', ['zapri', 'nazaj', 'nazej']], en: ['close', ['kl@us', 'bak']] },
  next: { sl: ['naprej', ['naprej', 'nasledni', 'naslednja']], en: ['next', ['nekst']] },
  review: { sl: ['ključni trenutki', ['kljutSnitrenutki', 'trenutki']], en: ['key moments', ['kim@um@nts']] },
  resume: { sl: ['nadaljuj', ['nadaljuj', 'nadaljujpartijo', 'nadaluj']], en: ['continue', ['k@ntinju']] },
  menu: { sl: ['meni', ['meni', 'odprimeni']], en: ['menu', ['menju']] },
  duo: { sl: ['dva igralca', ['dvaigrawtsa', 'v@dvoje', 'udvoje']], en: ['two players', ['tuplei@z']] },
  wake: { sl: ['zbudi se', ['zbudise']], en: ['wake up', ['weikap']] },
  hit: { sl: ['udari', ['udari', 'napadi']], en: ['strike', ['straik']] },
  stop: { sl: ['ne poslušaj', ['neposluSaj', 'neposluSej']], en: ['stop listening', ['stoplis@nin']] },
  walk: { sl: ['hodi', ['hodi', 'hoja', 'premaknise']], en: ['walk', ['wok']] },
  neigh: { sl: ['skakač', ['skakatS', 'kon']], en: ['knight', ['nait']] },
};
const W = {
  ...P,
  ...Object.fromEntries((Object.keys(NAMES) as Kind[]).map((k) => [`m${k}`, { sl: [NAMES[k][0], SLOVAR.sl.men[k]], en: [NAMES[k][1], SLOVAR.en.men[k]] }])),
} as Record<Cmd, Record<Lang, [string, string[]]>>;
export const label = (c: Cmd, l: Lang): string => W[c][l][0];
/** ukazi, ki na tem zaslonu kaj pomenijo; angleški delujejo tudi v slovenščini, le da morajo biti jasnejši */
export function lexicon(cmds: Cmd[], l: Lang): [string, string, number][] {
  const o: Lang = l === 'sl' ? 'en' : 'sl';
  return cmds.flatMap((c) => [...W[c][l][1].map((w, i): [string, string, number] => [c, w, i ? 0.3 : 0]), ...W[c][o][1].map((w): [string, string, number] => [c, w, 2.5])]);
}
/** za prepoznavalnik brskalnika, ki vrne besedilo */
export function match(texts: string[], cmds: Cmd[]): Cmd | null {
  const t = texts.map((x) => x.toLowerCase());
  return cmds.find((c) => t.some((x) => x.includes(W[c].sl[0]) || x.includes(W[c].en[0]))) ?? null;
}
