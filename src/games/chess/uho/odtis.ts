import { loudSpectrum, RATE } from './mreza';

/** Glasovni odtis: višina in barva glasu. Dovolj, da igra loči dva igralca ob isti mizi; ni varnostno preverjanje in ne zapusti naprave. */
export type Print = number[];
const DIM = 13;

/** višina glasu v oktavah, mediana zvenečih delov */
function pitch(x: Float32Array): number {
  const N = 640;
  const all: number[] = [];
  let top = 0;
  for (let i = 0; i < x.length; i++) top = Math.max(top, Math.abs(x[i]));
  for (let at = 0; at + N * 2 < x.length; at += 480) {
    let e = 0;
    for (let i = 0; i < N; i += 2) e += x[at + i] ** 2;
    if (e / (N / 2) < (top * 0.06) ** 2) continue;
    let best = 0;
    let lag = 0;
    for (let k = Math.floor(RATE / 380); k <= RATE / 70; k++) {
      let c = 0;
      let f = 0;
      for (let i = 0; i < N; i += 2) {
        c += x[at + i] * x[at + i + k];
        f += x[at + i + k] ** 2;
      }
      const r = c / Math.sqrt(e * f + 1e-9);
      // pri enako dobrem ujemanju velja krajša perioda, sicer pade oktavo prenizko
      if (r > best * 1.04) {
        best = r;
        lag = k;
      }
    }
    if (best > 0.6) all.push(Math.log2(RATE / lag));
  }
  if (all.length < 4) return NaN;
  all.sort((a, b) => a - b);
  return all[all.length >> 1];
}
export function print(x: Float32Array): Print | null {
  const f = pitch(x);
  if (Number.isNaN(f)) return null;
  const m = loudSpectrum(x);
  const out = [f];
  for (let c = 1; c < DIM; c++) {
    let s = 0;
    for (let b = 0; b < m.length; b++) s += m[b] * Math.cos((Math.PI * c * (b + 0.5)) / m.length);
    out.push(s / m.length);
  }
  return out;
}
/** običajno nihanje istega glasu med povedmi */
const WIDE = [0.16, 0.34, 0.3, 0.26, 0.22, 0.2, 0.17, 0.15, 0.14, 0.13, 0.12, 0.11, 0.1];
const mean = (l: Print[]): Print => l[0].map((_, i) => l.reduce((s, p) => s + p[i], 0) / l.length);
/** koliko bolj zveni kot prvi (+) ali kot drugi (-); okoli 0 ni gotovo */
export function nearer(p: Print, a: Print[], b: Print[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const [A, B] = [mean(a), mean(b)];
  let s = 0;
  for (let i = 0; i < DIM; i++) s += ((p[i] - B[i]) ** 2 - (p[i] - A[i]) ** 2) / (2 * WIDE[i] ** 2) / (i ? 2.2 : 1);
  return s;
}
