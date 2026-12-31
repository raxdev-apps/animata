import { loadCfg } from '../../ui/ui';
import type { Level } from './brain';

export type ChessKind = 'game' | 'clock' | 'puzzles';
export interface ChessConfig {
  kind: 'game' | 'clock';
  /** dodatki: led, ščit, skok in menjava, vsak enkrat na partijo; izbereš jih pred začetkom */
  magic: boolean;
  vs: 'ai' | 'friends';
  lvl: Level;
  side: 'w' | 'b';
  /** minute na igralca pri igri na uro */
  mins: 3 | 5 | 10;
  /** označi moje ogrožene figure */
  help: boolean;
  /** filmski dvoboji s kamero ali hitre poteze */
  film: boolean;
  /** ob dotiku pokaži podatke o figuri */
  info: boolean;
  /** mala šahovnica ob 3D pogledu */
  mini: boolean;
  /** dva igralca za istim zaslonom: k tistemu na potezi se obrne mala šahovnica, obe ali nobena */
  turn?: 'map' | 'both' | 'off';
  /** igra posluša glasovne ukaze */
  voice: boolean;
  /** nasprotnik svojo potezo pove na glas; privzeto je tiho */
  rival: boolean;
}
export const CHESS_KEY = 'raka-chess-v4';
export const CHESS_SAVE = 'raka-chess-save';
export const CHESS_DEF: ChessConfig = { kind: 'game', magic: false, vs: 'ai', lvl: 1, side: 'w', mins: 5, help: true, film: true, info: true, mini: true, voice: false, rival: false };
/** Prej je bil Čarobni šah svoj način, zdaj so dodatki stikalo pri vsaki partiji. */
export function tidy(c: ChessConfig): ChessConfig {
  return (c.kind as string) === 'magic' ? { ...c, kind: 'game', magic: true } : c;
}
/** Nedokončana partija tega načina, če obstaja. */
export function unfinished(magic: boolean): ChessConfig | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHESS_SAVE) || 'null');
    const c = v?.g?.hist?.length ? tidy(v.cfg) : null;
    return c && !!c.magic === magic ? c : null;
  } catch {
    return null;
  }
}
export const loadChess = (): ChessConfig => tidy(loadCfg(CHESS_KEY, CHESS_DEF));
export const KIND_NAME: Record<ChessKind, [string, string]> = {
  game: ['Brez ure', 'No clock'],
  clock: ['Na uro', 'Timed'],
  puzzles: ['Uganke', 'Puzzles'],
};
export const KIND_SAY: Record<ChessConfig['kind'], [string, string]> = {
  game: ['Pravi šah brez ure.', 'Real chess with no clock.'],
  clock: ['Vsak ima svojo uro. Za vsako potezo dobiš dve sekundi.', 'Each player has a clock. Every move adds two seconds.'],
};
export const MAGIC_SAY: [string, string] = ['Led, ščit, skok in menjava. Vsak igralec lahko vsakega uporabi enkrat na partijo.', 'Ice, shield, leap and swap. Each player may use each one once per game.'];
/** Načini na glavni strani. Vsi so v isti jami; razlikujejo se po pravilih. */
export const MODE_NAME: Record<'plain' | 'magic' | 'army', [string, string]> = {
  plain: ['Navadni šah', 'Classic chess'],
  magic: ['Čarovniški šah', 'Wizard chess'],
  army: ['Rastoča vojska', 'Rising army'],
};
