import { makeBall, PoolBall, ShotInfo } from './poolLogic';

/** Vse postavitve so preverjene s fiziko igre in urejene od lažje k težji. Ob spremembi fizike jih je treba preveriti znova. */

/** Trik udarec: vse barvne krogle morajo pasti z enim udarcem. Bela in črne ostanejo na mizi. */
export interface Trick {
  sl: string;
  en: string;
  cue: [number, number];
  balls: [number, number, number][];
  /** preverjena rešitev za namig: smer v stopinjah, moč, višina zadetka */
  sol: [number, number, number];
}

export const setupTrick = (t: Trick): PoolBall[] => [makeBall(0, t.cue[0], t.cue[1]), ...t.balls.map(([n, x, y]) => makeBall(n, x, y))];

export type TrickFail = 'white' | 'black' | 'left';
export function trickResult(balls: PoolBall[], info: ShotInfo): 'ok' | TrickFail {
  if (info.potted.includes(0)) return 'white';
  if (info.potted.some((n) => n === 8 || n >= 20)) return 'black';
  return balls.some((b) => !b.in && b.n > 0 && b.n !== 8 && b.n < 20) ? 'left' : 'ok';
}

export const TRICKS: Trick[] = [
  {sl: "Ogrevanje", en: "Warm-up", cue: [127, 88], balls: [[1, 127, 32]], sol: [270, 0.3, 0]},
  {sl: "V vogal", en: "Into the corner", cue: [168, 41], balls: [[3, 222, 95]], sol: [45, 0.3, 0]},
  {sl: "Tanek rez", en: "Thin cut", cue: [112, 80], balls: [[5, 205, 88]], sol: [2.75, 0.85, 0]},
  {sl: "Med črnima", en: "Between the blacks", cue: [90, 64], balls: [[2, 190, 64], [8, 183, 52], [20, 183, 76]], sol: [4.5, 0.85, 0]},
  {sl: "Od gume", en: "Off the cushion", cue: [60, 30], balls: [[7, 150, 60], [8, 190, 85]], sol: [343.25, 0.7, 0]},
  {sl: "Ob gumi", en: "Along the rail", cue: [70, 48], balls: [[2, 160, 3.3]], sol: [192.75, 0.85, -0.6]},
  {sl: "Domov", en: "Homeward", cue: [65, 64], balls: [[5, 6.5, 120.5], [7, 6.5, 6.5]], sol: [133.375, 0.7, 0.6]},
  {sl: "Pred nosom", en: "In your face", cue: [73, 43], balls: [[4, 6.5, 120.5], [6, 6.5, 6.5], [8, 82, 43]], sol: [215.5, 0.6, 0]},
  {sl: "Blizu, daleč", en: "Near and far", cue: [61, 42], balls: [[4, 60, 24], [6, 6.5, 6.5]], sol: [253.5, 0.6, 0.6]},
  {sl: "Prvi par", en: "First pair", cue: [104, 92], balls: [[4, 247.5, 120.5], [6, 127, 122]], sol: [48, 0.5, 0.6]},
  {sl: "Vratarja", en: "Goalkeepers", cue: [60, 64], balls: [[3, 170, 64], [8, 212, 88], [20, 212, 40]], sol: [1.87, 0.5, 0.6]},
  {sl: "Desni zid", en: "Right wall", cue: [137, 39], balls: [[4, 247.5, 120.5], [6, 247.5, 6.5], [8, 190, 88]], sol: [339.25, 0.85, 0]},
  {sl: "Bumerang", en: "Boomerang", cue: [117, 43], balls: [[4, 6.5, 120.5], [6, 6.5, 6.5], [8, 205, 87], [20, 176, 96]], sol: [143.75, 0.7, 0]},
  {sl: "Zgoraj, spodaj", en: "High and low", cue: [71, 22], balls: [[2, 247.5, 120.5], [4, 247.5, 6.5], [8, 139, 32], [20, 161, 93]], sol: [31.75, 0.85, 0]},
  {sl: "Srednji dve", en: "Both middles", cue: [115, 105], balls: [[4, 127, 122], [6, 127, 5], [8, 164, 65]], sol: [65.5, 0.6, 0]},
  {sl: "Čez pol mize", en: "Half the table", cue: [46, 52], balls: [[3, 127, 122], [5, 247.5, 120.5]], sol: [39.25, 0.5, 0.6]},
  {sl: "Diagonala", en: "Diagonal", cue: [51, 22], balls: [[5, 247.5, 120.5], [7, 6.5, 6.5], [8, 151, 96], [20, 189, 45]], sol: [195.02, 0.85, 0.6]},
  {sl: "Z vrha na vrh", en: "Top to top", cue: [41, 28], balls: [[2, 6.5, 6.5], [4, 247.5, 6.5], [8, 92, 61]], sol: [205.75, 0.5, 0.6]},
  {sl: "Dolga pot", en: "Long way round", cue: [100, 99], balls: [[4, 6.5, 6.5], [6, 247.5, 6.5]], sol: [223.375, 0.85, 0.6]},
  {sl: "Urar", en: "Watchmaker", cue: [112, 61], balls: [[4, 6.5, 120.5], [6, 97, 58], [8, 67, 87]], sol: [212, 0.7, 0]},
  {sl: "Tesno", en: "Tight squeeze", cue: [110, 97], balls: [[5, 6.5, 120.5], [7, 102, 92], [8, 163, 42]], sol: [197.875, 0.4, 0.6]},
  {sl: "Raketa", en: "Rocket", cue: [93, 98], balls: [[2, 108, 79], [4, 127, 5]], sol: [301.125, 0.85, -0.6]},
  {sl: "Na slepo", en: "Blind spot", cue: [41, 80], balls: [[4, 113, 95], [6, 247.5, 120.5], [8, 126, 106], [20, 194, 26]], sol: [120.62, 0.7, 0]},
  {sl: "Mojstrovina", en: "Masterpiece", cue: [138, 31], balls: [[3, 6.5, 6.5], [5, 112, 41], [8, 153, 92], [20, 210, 23]], sol: [163.125, 0.5, 0.6]},
];
