/** Lasten prepoznavalnik govora: majhna nevronska mreža, ki teče na napravi. Naučena je na računalniških glasovih, pozna samo glasove in ne pošilja ničesar nikamor. */
export const RATE = 16000;
const NF = 512;
const HOP = 160;
const WIN = 400;
const NM = 40;

const hz = (m: number) => 700 * (10 ** (m / 2595) - 1);
const ml = (f: number) => 2595 * Math.log10(1 + f / 700);
const EDGE = Array.from({ length: NM + 2 }, (_, i) => hz(ml(60) + ((ml(7600) - ml(60)) * i) / (NM + 1)));
const BANK = Array.from({ length: NM }, (_, i) => {
  const w: [number, number][] = [];
  for (let k = 0; k <= NF / 2; k++) {
    const f = (k * RATE) / NF;
    const v = Math.min((f - EDGE[i]) / (EDGE[i + 1] - EDGE[i]), (EDGE[i + 2] - f) / (EDGE[i + 2] - EDGE[i + 1]));
    if (v > 0) w.push([k, v]);
  }
  return w;
});
const HANN = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
const COS = Float64Array.from({ length: NF / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / NF));
const SIN = Float64Array.from({ length: NF / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / NF));
const REV = Uint16Array.from({ length: NF }, (_, i) => {
  let r = 0;
  for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b);
  return r;
});
function fft(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < NF; i++) {
    const j = REV[i];
    if (j > i) {
      const a = re[i];
      re[i] = re[j];
      re[j] = a;
    }
  }
  im.fill(0);
  for (let n = 2; n <= NF; n <<= 1) {
    const h = n >> 1;
    const s = NF / n;
    for (let i = 0; i < NF; i += n)
      for (let k = 0; k < h; k++) {
        const c = COS[k * s];
        const d = -SIN[k * s];
        const a = i + k;
        const b = a + h;
        const x = re[b] * c - im[b] * d;
        const y = re[b] * d + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
  }
}
/** zvok -> logaritem moči v 40 pasovih, brez povprečja (mikrofon in soba se tako odštejeta) */
export function features(x: Float32Array): { m: Float32Array; T: number } {
  const { m, T } = bands(x);
  for (let b = 0; b < NM; b++) {
    let s = 0;
    for (let t = 0; t < T; t++) s += m[b * T + t];
    s /= T;
    for (let t = 0; t < T; t++) m[b * T + t] = (m[b * T + t] - s) / 3;
  }
  return { m, T };
}
/** povprečna barva glasnejše polovice sličic */
export function loudSpectrum(x: Float32Array): Float32Array {
  const { m, T } = bands(x);
  const e = Array.from({ length: T }, (_, t) => {
    let s = 0;
    for (let b = 0; b < NM; b++) s += m[b * T + t];
    return s;
  });
  const cut = [...e].sort((a, b) => b - a)[Math.floor(T * 0.45)];
  const o = new Float32Array(NM);
  let n = 0;
  for (let t = 0; t < T; t++) {
    if (e[t] < cut) continue;
    n++;
    for (let b = 0; b < NM; b++) o[b] += m[b * T + t];
  }
  return o.map((v) => v / Math.max(1, n));
}
function bands(x: Float32Array): { m: Float32Array; T: number } {
  const T = Math.max(1, Math.floor((x.length - WIN) / HOP) + 1);
  const m = new Float32Array(NM * T);
  const re = new Float64Array(NF);
  const im = new Float64Array(NF);
  for (let t = 0; t < T; t++) {
    re.fill(0);
    for (let i = 0; i < WIN; i++) re[i] = (x[t * HOP + i] || 0) * HANN[i];
    fft(re, im);
    for (let b = 0; b < NM; b++) {
      let e = 0;
      for (const [k, w] of BANK[b]) e += w * (re[k] * re[k] + im[k] * im[k]);
      m[b * T + t] = Math.log(e + 1e-5);
    }
  }
  return { m, T };
}

interface Layer { c: number; i: number; k: number; w: Float32Array; b: Float32Array }
export class Net {
  tok: string[];
  private l: Record<string, Layer> = {};
  private n = 0;
  constructor(buf: ArrayBuffer) {
    const len = new DataView(buf).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as { tok: string[]; l: { n: string; s: number[] }[] };
    this.tok = h.tok;
    let p = 4 + len;
    for (const { n, s } of h.l) {
      const [c, i, k] = s;
      const sc = new Float32Array(buf, p, c);
      p += c * 4;
      const b = new Float32Array(buf, p, c);
      p += c * 4;
      const q = new Int8Array(buf, p, c * i * k);
      p += (q.length + 3) & ~3;
      const w = new Float32Array(q.length);
      for (let a = 0; a < q.length; a++) w[a] = q[a] * sc[Math.floor(a / (i * k))];
      this.l[n] = { c, i, k, w, b };
      if (n[0] === 'p') this.n++;
    }
  }
  /** logaritmi verjetnosti: T vrstic po toliko stolpcev, kolikor je glasov (0 je tišina) */
  run(x: Float32Array): { p: Float32Array; T: number; V: number } {
    const { m, T: T0 } = features(x);
    const s = this.l.s;
    const T = Math.floor((T0 + 1) / 2);
    const C = s.c;
    let a = new Float32Array(C * T);
    for (let o = 0; o < C; o++)
      for (let i = 0; i < s.i; i++)
        for (let k = 0; k < s.k; k++) {
          const w = s.w[(o * s.i + i) * s.k + k];
          for (let t = 0; t < T; t++) {
            const u = t * 2 + k - 2;
            if (u >= 0 && u < T0) a[o * T + t] += w * m[i * T0 + u];
          }
        }
    for (let o = 0; o < C; o++) for (let t = 0; t < T; t++) a[o * T + t] = Math.max(0, a[o * T + t] + s.b[o]);
    const d = new Float32Array(C * T);
    for (let n = 0; n < this.n; n++) {
      const D = this.l[`d${n}`];
      const P = this.l[`p${n}`];
      const h = D.k >> 1;
      d.fill(0);
      for (let o = 0; o < C; o++) {
        const at = o * T;
        for (let k = 0; k < D.k; k++) {
          const w = D.w[o * D.k + k];
          const sh = k - h;
          const from = Math.max(0, -sh);
          const to = Math.min(T, T - sh);
          for (let t = from; t < to; t++) d[at + t] += w * a[at + t + sh];
        }
        for (let t = 0; t < T; t++) d[at + t] += D.b[o];
      }
      const y = mul(P, d, T);
      for (let i = 0; i < y.length; i++) a[i] += y[i] > 0 ? y[i] : 0;
    }
    const o = mul(this.l.o, a, T);
    const V = this.l.o.c;
    const p = new Float32Array(T * V);
    for (let t = 0; t < T; t++) {
      let mx = -1e9;
      for (let v = 0; v < V; v++) mx = Math.max(mx, o[v * T + t]);
      let z = 0;
      for (let v = 0; v < V; v++) z += Math.exp(o[v * T + t] - mx);
      const lz = mx + Math.log(z);
      for (let v = 0; v < V; v++) p[t * V + v] = o[v * T + t] - lz;
    }
    return { p, T, V };
  }
}
/** množenje po štiri vhode hkrati, da je na telefonu dovolj hitro */
function mul(P: Layer, x: Float32Array, T: number): Float32Array {
  const y = new Float32Array(P.c * T);
  for (let o = 0; o < P.c; o++) {
    const at = o * T;
    const w = o * P.i;
    let i = 0;
    for (; i + 3 < P.i; i += 4) {
      const a = P.w[w + i];
      const b = P.w[w + i + 1];
      const c = P.w[w + i + 2];
      const d = P.w[w + i + 3];
      const p = i * T;
      const q = p + T;
      const r = q + T;
      const s = r + T;
      for (let t = 0; t < T; t++) y[at + t] += a * x[p + t] + b * x[q + t] + c * x[r + t] + d * x[s + t];
    }
    for (; i < P.i; i++) {
      const a = P.w[w + i];
      for (let t = 0; t < T; t++) y[at + t] += a * x[i * T + t];
    }
    for (let t = 0; t < T; t++) y[at + t] += P.b[o];
  }
  return y;
}
