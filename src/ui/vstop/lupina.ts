/** Kamnita lupina okoli speče figure: ob dotiku razpoka, med kosi se pokaže črni konj, nato se razleti. */
type P = [number, number];
interface Kos { c: P; x: number; y: number; w: number; h: number; kamen: HTMLCanvasElement; rob: HTMLCanvasElement; vx: number; vy: number; z: number; va: number; nagib: number; r: number }
interface Rez { p: P[]; d: number }
const N = 58;
/** kdaj udari srce v posnetku; ob vsakem udarcu razpoke skočijo naprej */
export const UTRIPI = [0, 0.3, 0.52, 0.71, 0.86, 0.97, 1.04];
const nov = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
};
/** poligon odreže s simetralo med a in b, ostane stran pri a */
function odrezi(poly: P[], a: P, b: P): P[] {
  const nx = b[0] - a[0];
  const ny = b[1] - a[1];
  const k = nx * (a[0] + b[0]) * 0.5 + ny * (a[1] + b[1]) * 0.5;
  const out: P[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const dp = nx * p[0] + ny * p[1] - k;
    const dq = nx * q[0] + ny * q[1] - k;
    if (dp <= 0) out.push(p);
    if (dp * dq < 0) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  });
  return out;
}
export class Lupina {
  private kosi: Kos[] = [];
  private rezi: Rez[] = [];
  private dim: HTMLCanvasElement;
  private dimi: { a: number; v: number; r: number; q: number; w: number }[] = [];
  private iskre: { a: number; v: number; l: number; t: number; g: number }[] = [];
  private izvor: P = [0.5, 0.6];

  /** slika: cela figura brez sija, kvadratna */
  constructor(slika: HTMLCanvasElement) {
    const S = slika.width;
    const G = 72;
    const mali = nov(G, G);
    const mx = mali.getContext('2d', { willReadFrequently: true })!;
    mx.drawImage(slika, 0, 0, G, G);
    const alfa = mx.getImageData(0, 0, G, G).data;
    const poln = (x: number, y: number) => x > 0 && y > 0 && x < 1 && y < 1 && alfa[(Math.floor(y * G) * G + Math.floor(x * G)) * 4 + 3] > 120;
    // središča kosov: naključno po figuri, a ne preblizu skupaj
    const c: P[] = [];
    for (let i = 0; i < 6000 && c.length < N; i++) {
      const p: P = [Math.random(), Math.random()];
      const gosto = 0.034 + 0.05 * Math.hypot(p[0] - 0.5, p[1] - 0.52);
      if (poln(p[0], p[1]) && c.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > gosto)) c.push(p);
    }
    for (const a of c) {
      let poly: P[] = [[a[0] - 0.4, a[1] - 0.4], [a[0] + 0.4, a[1] - 0.4], [a[0] + 0.4, a[1] + 0.4], [a[0] - 0.4, a[1] + 0.4]];
      for (const b of c) if (b !== a) poly = odrezi(poly, a, b);
      if (poly.length < 3) continue;
      // robovi kosov so nazobčani, kot jih pusti skala
      const zob: P[] = [];
      poly.forEach((p, i) => {
        const q = poly[(i + 1) % poly.length];
        const [m, n] = p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]) ? [p, q] : [q, p];
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const h = (s: number) => ((Math.sin((m[0] * 91.7 + n[1] * 53.3 + s * 7.1) * 43.7) * 999) % 1) * 0.22 * d;
        const vmes = [0.28, 0.55, 0.8].map((t, j): P => [m[0] + (n[0] - m[0]) * t - ((n[1] - m[1]) / (d || 1)) * h(j), m[1] + (n[1] - m[1]) * t + ((n[0] - m[0]) / (d || 1)) * h(j)]);
        const pot = [m, ...vmes, n];
        if (m !== p) pot.reverse();
        zob.push(...pot.slice(0, -1));
        const sred = pot[2];
        if (d > 0.006 && poln(p[0], p[1]) && poln(q[0], q[1]) && poln(sred[0], sred[1]) && m === p) this.rezi.push({ p: pot, d: 0 });
      });
      const xs = zob.map((p) => p[0]);
      const ys = zob.map((p) => p[1]);
      const x = Math.max(0, Math.min(...xs));
      const y = Math.max(0, Math.min(...ys));
      const w = Math.min(1, Math.max(...xs)) - x;
      const h = Math.min(1, Math.max(...ys)) - y;
      if (w < 0.02 || h < 0.02) continue;
      const kamen = nov(w * S, h * S);
      const k = kamen.getContext('2d')!;
      const pot = () => {
        k.beginPath();
        zob.forEach((p, i) => k[i ? 'lineTo' : 'moveTo']((p[0] - x) * S, (p[1] - y) * S));
        k.closePath();
      };
      k.save();
      pot();
      k.clip();
      k.drawImage(slika, -x * S, -y * S);
      k.restore();
      // debelina kosa: temna senčna stran pod licem
      const rob = nov(w * S, h * S);
      const v = rob.getContext('2d')!;
      v.drawImage(kamen, 0, 0);
      v.globalCompositeOperation = 'source-in';
      v.fillStyle = '#2b241d';
      v.fillRect(0, 0, rob.width, rob.height);
      // odlomljen rob: svetla ploskev na strani luči
      k.globalCompositeOperation = 'source-atop';
      k.lineWidth = Math.max(1.5, S * 0.004);
      k.strokeStyle = 'rgba(214,201,182,.34)';
      pot();
      k.stroke();
      const dx = a[0] - 0.5;
      const dy = a[1] - 0.56;
      const l = Math.hypot(dx, dy) || 1;
      const naprej = Math.random() < 0.15;
      const moc = naprej ? 0.35 : 0.8 + Math.random() * 1.1;
      this.kosi.push({ c: a, x, y, w, h, kamen, rob, vx: (dx / l) * moc + (Math.random() - 0.5) * 0.5, vy: (dy / l) * moc - 0.5 - Math.random() * 0.45, z: naprej ? 1.6 + Math.random() * 3 : (Math.random() - 0.35) * 0.9, va: (Math.random() - 0.5) * 9, nagib: 2 + Math.random() * 7, r: Math.random() * 6 });
    }
    // najbližji kosi so narisani nazadnje
    this.kosi.sort((p, q) => p.z - q.z);
    this.dim = nov(128, 128);
    const d = this.dim.getContext('2d')!;
    for (let i = 0; i < 9; i++) {
      const px = 64 + (Math.random() - 0.5) * 44;
      const py = 64 + (Math.random() - 0.5) * 44;
      const g = d.createRadialGradient(px, py, 0, px, py, 26 + Math.random() * 14);
      g.addColorStop(0, 'rgba(178,158,134,.34)');
      g.addColorStop(1, 'rgba(150,130,108,0)');
      d.fillStyle = g;
      d.fillRect(0, 0, 128, 128);
    }
  }
  /** kje se je igralec dotaknil, v merah figure; od tam gredo razpoke */
  public zacni(x: number, y: number): void {
    this.izvor = [Math.max(0.2, Math.min(0.8, x)), Math.max(0.1, Math.min(0.92, y))];
    let max = 0.01;
    for (const r of this.rezi) {
      r.d = Math.hypot(r.p[2][0] - this.izvor[0], r.p[2][1] - this.izvor[1]);
      max = Math.max(max, r.d);
    }
    for (const r of this.rezi) r.d = (r.d / max) * 0.92 + Math.random() * 0.08;
    this.dimi = Array.from({ length: 38 }, () => ({ a: Math.random() * 6.28, v: 0.15 + Math.random() * 0.55, r: 0.12 + Math.random() * 0.2, q: Math.random() * 6, w: (Math.random() - 0.5) * 0.8 }));
    this.iskre = Array.from({ length: 46 }, () => ({ a: Math.random() * 6.28, v: 0.5 + Math.random() ** 2 * 2.4, l: 0.35 + Math.random() * 1.1, t: 0.7 + Math.random() * 2, g: Math.random() }));
  }
  /** kako daleč so razpoke, 0 do 1; skočijo ob vsakem utripu */
  public napredek(t: number): number {
    return UTRIPI.reduce((n, b, i) => n + (t > b ? (1 - Math.exp(-(t - b) * 16)) * [0.2, 0.17, 0.16, 0.15, 0.13, 0.11, 0.08][i] : 0), 0);
  }
  /** pred eksplozijo: kosi se razmikajo, med njimi je črna figura; x je že premaknjen na figuro */
  public pred(x: CanvasRenderingContext2D, s: number, t: number, sij: number): void {
    const p = this.napredek(t);
    for (const k of this.kosi) {
      const d = Math.hypot(k.c[0] - this.izvor[0], k.c[1] - this.izvor[1]) / 0.6;
      const o = Math.max(0, Math.min(1, (p - d * 0.85) * 3)) * (0.003 + 0.016 * p * p) * s * (0.5 + 0.5 * Math.abs(Math.sin(k.r * 5)));
      const l = Math.hypot(k.c[0] - 0.5, k.c[1] - 0.55) || 1;
      const tr = o * 0.5 * Math.sin(t * 90 + k.r * 9);
      x.drawImage(k.kamen, k.x * s + ((k.c[0] - 0.5) / l) * o + tr, k.y * s + ((k.c[1] - 0.55) / l) * o, k.w * s + 0.6, k.h * s + 0.6);
    }
    x.save();
    x.lineCap = 'round';
    x.lineJoin = 'round';
    const crte = (barva: string, debel: number, dx: number) => {
      x.strokeStyle = barva;
      x.lineWidth = Math.max(0.8, debel * s);
      x.beginPath();
      for (const r of this.rezi) {
        const u = Math.max(0, Math.min(1, (p - r.d) * 9 + 0.25));
        if (u <= 0) continue;
        const n = u * (r.p.length - 1);
        x.moveTo(r.p[0][0] * s + dx, r.p[0][1] * s + dx);
        for (let i = 1; i <= Math.ceil(n); i++) {
          const f = Math.min(1, n - i + 1);
          const [a, b] = [r.p[i - 1], r.p[i]];
          x.lineTo((a[0] + (b[0] - a[0]) * f) * s + dx, (a[1] + (b[1] - a[1]) * f) * s + dx);
        }
      }
      x.stroke();
    };
    // prava razpoka: osvetljen rob in globoka tema v njej
    crte('rgba(226,212,190,.34)', 0.0026 + 0.001 * p, Math.max(0.8, s * 0.0018));
    crte('rgba(12,9,7,.94)', 0.0016 + 0.0026 * p * p + 0.0012 * sij, 0);
    x.restore();
  }
  /** čas kosov: sunek, hip, ko obvisijo v zraku, nato jih udarec napisa požene naprej */
  private static cas(w: number): number {
    return w < 0.1 ? w * 1.9 : w < 0.32 ? 0.19 + (w - 0.1) * 0.2 : 0.234 + (w - 0.32) * 1.25;
  }
  public leti(w: number): boolean {
    return w >= 0 && w < 2.6;
  }
  /** dim za figuro */
  public ozadje(x: CanvasRenderingContext2D, s: number, w: number): void {
    if (w > 2.6) return;
    for (const d of this.dimi) {
      const k = 1 - Math.exp(-w * 3.2);
      const r = d.r * s * (0.5 + 1.5 * k + w * 0.25);
      x.save();
      x.globalAlpha = 0.85 * Math.min(1, w * 14) * Math.max(0, 1 - w / 2.6) ** 1.5;
      x.translate((0.5 + Math.cos(d.a) * d.v * k) * s, (0.6 + Math.sin(d.a) * d.v * k * 0.8 - w * 0.05) * s);
      x.rotate(d.q + d.w * w);
      x.drawImage(this.dim, -r, -r, r * 2, r * 2);
      x.restore();
    }
  }
  /** oblaček okoli podstavka, ko figura pristane */
  public prah(x: CanvasRenderingContext2D, nx: number, ny: number, s: number, u: number, n: number): void {
    for (let i = 0; i < 10; i++) {
      const a = n + i * 0.63;
      const k = 1 - Math.exp(-u * 4);
      const r = s * (0.05 + 0.09 * k);
      x.globalAlpha = 0.5 * Math.max(0, 1 - u / 1.4) ** 1.5;
      x.drawImage(this.dim, nx + Math.cos(a) * s * (0.12 + 0.24 * k) - r, ny + Math.sin(a) * s * 0.03 - s * 0.05 * k - r * 0.6, r * 2, r * 1.2);
    }
    x.globalAlpha = 1;
  }
  /** kosi lupine in iskre pred figuro */
  public po(x: CanvasRenderingContext2D, s: number, w: number): void {
    const t = Lupina.cas(w);
    for (const k of this.kosi) {
      const upor = (1 - Math.exp(-t * 1.5)) / 1.5;
      const vel = Math.max(0.15, 1 + k.z * upor * 1.5);
      const px = (k.c[0] + k.vx * upor * 1.25) * s;
      const py = (k.c[1] + k.vy * upor * 1.25 + 0.95 * t * t) * s;
      const a = vel > 1.9 ? Math.max(0, 1 - (vel - 1.9) / 0.9) : 1;
      if (a <= 0 || py > s * 1.7) continue;
      x.save();
      x.globalAlpha = a * Math.min(1, (2.6 - w) * 2);
      x.translate(px, py);
      x.rotate(k.va * t);
      x.scale(vel, vel * (0.45 + 0.55 * Math.abs(Math.cos(k.nagib * t))));
      const ox = (k.x - k.c[0]) * s;
      const oy = (k.y - k.c[1]) * s;
      const deb = 0.011 * s;
      for (const q of [1, 0.5]) x.drawImage(k.rob, ox + deb * q * Math.sin(k.va * t + 0.8), oy + deb * q * Math.cos(k.va * t + 0.8), k.w * s, k.h * s);
      x.drawImage(k.kamen, ox, oy, k.w * s, k.h * s);
      x.restore();
    }
    x.save();
    x.lineCap = 'round';
    for (const i of this.iskre) {
      const u = w / i.l;
      if (u >= 1) continue;
      const kje = (q: number): P => {
        const r = (i.v * (1 - Math.exp(-q * 2.6))) / 2.6 * 1.5;
        return [(0.5 + Math.cos(i.a) * r) * s, (0.56 + Math.sin(i.a) * r + 0.32 * q * q) * s];
      };
      const [ax, ay] = kje(t);
      const [bx, by] = kje(Math.max(0, t - 0.035));
      x.strokeStyle = `rgba(${Math.round(120 + 135 * (1 - u))},${Math.round(100 + 135 * (1 - u))},${Math.round(76 + 110 * (1 - u) * i.g)},${(1 - u) ** 1.2})`;
      x.lineWidth = i.t * (1 - u * 0.6);
      x.beginPath();
      x.moveTo(bx, by);
      x.lineTo(ax, ay);
      x.stroke();
    }
    x.restore();
  }
}
