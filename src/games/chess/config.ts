import type { Level } from './brain';

export type ChessKind = 'game' | 'clock' | 'magic' | 'puzzles';
export interface ChessConfig {
  kind: 'game' | 'clock' | 'magic';
  vs: 'ai' | 'friends';
  lvl: Level;
  side: 'w' | 'b';
  /** minute na igralca pri igri na uro */
  mins: 3 | 5 | 10;
  /** označi moje ogrožene figure */
  help: boolean;
  /** filmski dvoboji s kamero ali hitre poteze */
  film: boolean;
}
export const CHESS_KEY = 'raka-chess-v4';
export const CHESS_SAVE = 'raka-chess-save';
export const CHESS_DEF: ChessConfig = { kind: 'game', vs: 'ai', lvl: 1, side: 'w', mins: 5, help: true, film: true };
export const KIND_NAME: Record<ChessKind, [string, string]> = {
  game: ['Partija', 'Game'],
  clock: ['Na uro', 'Timed'],
  magic: ['Čarobni', 'Magic'],
  puzzles: ['Uganke', 'Puzzles'],
};
export const KIND_SAY: Record<ChessConfig['kind'], [string, string]> = {
  game: ['Pravi šah brez ure.', 'Real chess with no clock.'],
  clock: ['Vsak ima svojo uro. Za vsako potezo dobiš dve sekundi.', 'Each player has a clock. Every move adds two seconds.'],
  magic: ['Vsak ima štiri karte: led, ščit, skok in menjavo. Vsaka velja enkrat.', 'Each player has four cards: ice, shield, leap and swap. Each works once.'],
};
