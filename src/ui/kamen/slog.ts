import { useSyncExternalStore } from 'react';

/** Videz gumbov in plošč. Vklesani kamen riše klesar, ostali so navaden CSS s pravim, ostrim besedilom. */
export type Slog = 'gladek' | 'marmor' | 'steklo' | 'kamen';
export const SLOGI: [Slog, string, string][] = [['gladek', 'Gladek', 'Smooth'], ['marmor', 'Marmor', 'Marble'], ['steklo', 'Steklo', 'Glass'], ['kamen', 'Kamen', 'Stone']];
const KEY = 'raka-slog';
const read = (): Slog => {
  try {
    const v = import.meta.env.VITE_TEST ? localStorage.getItem(KEY) : null;
    return SLOGI.some(([k]) => k === v) ? (v as Slog) : 'gladek';
  } catch {
    return 'gladek';
  }
};
let now = read();
const subs = new Set<() => void>();
const show = () => (document.documentElement.dataset.slog = now);
show();
export const slog = () => now;
export function setSlog(v: Slog): void {
  now = v;
  show();
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* velja do osvežitve */
  }
  subs.forEach((f) => f());
}
export const useSlog = (): Slog => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), slog);
