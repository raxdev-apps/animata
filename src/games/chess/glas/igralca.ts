import { nearer, Print } from '../uho/odtis';

/** Igralca ob isti napravi: prvi igra z belimi. Ime in glas ostaneta na tej napravi. */
export interface Player {
  name: string;
  prints: Print[];
}
export interface Duo {
  two: [Player, Player];
  /** potezo sprejme samo od tistega, ki je na vrsti */
  guard: boolean;
}
const KEY = 'raka-glas-igralca';
const MAX = 24;
export const PHRASES = 6;
const none = (): Duo => ({ two: [{ name: '', prints: [] }, { name: '', prints: [] }], guard: true });
export function loadDuo(): Duo {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null') as Duo | null;
    if (d?.two?.length === 2 && d.two.every((p) => typeof p.name === 'string' && Array.isArray(p.prints))) return d;
  } catch {
    /* začne prazno */
  }
  return none();
}
export function saveDuo(d: Duo): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
  } catch {
    /* brez shrambe velja do osvežitve */
  }
}
export const known = (p: Player): boolean => p.prints.length >= 4;
/** ali se glasova dovolj razlikujeta: vsak posnetek mora sam najti svojega igralca */
export function apart(d: Duo): boolean {
  const [a, b] = d.two;
  if (!known(a) || !known(b)) return false;
  const last = (l: Print[]) => l.slice(-PHRASES * 2);
  let ok = 0;
  let n = 0;
  for (const [p, q] of [[last(a.prints), last(b.prints)], [last(b.prints), last(a.prints)]])
    p.forEach((x, i) => {
      n++;
      if (nearer(x, p.filter((_, k) => k !== i), q) > 0) ok++;
    });
  return ok / n >= 0.83;
}
/** + je glas igralca k, - je glas drugega, okoli 0 ni gotovo */
export const sounds = (d: Duo, k: 0 | 1, x: Print): number => nearer(x, d.two[k].prints, d.two[1 - k].prints);
export function hearMore(d: Duo, k: 0 | 1, x: Print): void {
  // prvi posnetki ostanejo, da se glas med partijo ne premakne k drugemu
  const l = d.two[k].prints;
  d.two[k].prints = [...l.slice(0, PHRASES), ...l.slice(PHRASES).slice(-(MAX - PHRASES - 1)), x];
  saveDuo(d);
}
