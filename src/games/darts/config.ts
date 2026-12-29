import type { AiLevelId, InOutMode, VenueId, WheelId } from './dartsLogic';
import type { ModeId } from './dartsModes';

export interface DartsConfig {
  mode: ModeId;
  vs: 'ai' | 'friends';
  count: 2 | 3 | 4;
  aiLevel: AiLevelId;
  start: 301 | 501;
  out: InOutMode;
  wheel: WheelId;
  spin: boolean;
  venue: VenueId;
}
export const DARTS_KEY = 'raka-darts-v4';
export const DARTS_DEF: DartsConfig = { mode: 'ruleta', vs: 'ai', count: 2, aiLevel: 'rookie', start: 301, out: 'straight', wheel: 'dart', spin: false, venue: 'lounge' };

export const MODE_NAME: Record<ModeId, [string, string]> = {
  ruleta: ['Ruleta', 'Roulette'],
  x01: ['Do nič', 'To zero'],
  cricket: ['Kriket', 'Cricket'],
  clock: ['Ura', 'Clock'],
  knock: ['Izpad', 'Knockout'],
};
export const MODE_SAY: Record<ModeId, [string, string]> = {
  ruleta: ['Napovej barvo in zadeni. Prava napoved podvoji točke, napačna jih razpolovi.', 'Call a colour and hit it. A right call doubles the points, a wrong one halves them.'],
  x01: ['Od 301 natanko do nič.', 'From 301 down to exactly zero.'],
  cricket: ['Trikrat zadeni vsako od 15 do 20 in sredino.', 'Hit every number from 15 to 20 and the bull three times.'],
  clock: ['Po vrsti od 1 do 20. Dvojna skoči za dve, trojna za tri.', 'One to twenty in order. A double moves two, a treble three.'],
  knock: ['Dosezi vsaj toliko kot prejšnji, sicer izgubiš življenje.', 'Match the turn before yours or lose a life.'],
};
