import type { Lang } from '../../../engine/i18n';
import type { ChessMove } from '../chessEngine';
import type { Kind } from '../army';
import { apart, cuts } from '../glas/govor';
import { learn, mine, Slot, version } from '../glas/moj';
import SLOVAR from './slovar.json';

/** Iz verjetnosti glasov poišče ukaz, ki najbolje razloži slišano. Išče samo med ukazi, ki so v šahu smiselni. */
interface Words { men: Record<Kind, string[]>; files: string[][]; ranks: string[][]; to: string[]; take: string[]; frm: string[]; pre: string[]; say: Record<string, string[]> }
const BASE = SLOVAR as Record<Lang, Words>;
/** slovar skupaj z igralčevo izgovorjavo */
const book = (l: Lang): Words => {
  const w = BASE[l];
  const add = (b: string[], s: Slot) => [...b, ...mine(l, s).filter((x) => !b.includes(x))];
  return { ...w, men: Object.fromEntries(MEN.map((k) => [k, add(w.men[k], `?m${k}`)])) as Words['men'], files: w.files.map((b, i) => add(b, `?f${i}`)), ranks: w.ranks.map((b, i) => add(b, `?r${i}`)) };
};
const MEN: Kind[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const NAME: Record<Lang, { men: Record<Kind, string>; to: string; take: string }> = {
  sl: { men: { p: 'kmet', n: 'skakač', b: 'lovec', r: 'trdnjava', q: 'kraljica', k: 'kralj' }, to: 'na', take: 'vzame' },
  en: { men: { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }, to: 'to', take: 'takes' },
};
const at = (q: number) => 'abcdefgh'[q & 7] + ((q >> 3) + 1);

/** drevo izgovorjav, sploščeno v polja za hiter prelet */
interface Tree { tok: Int16Array; par: Int32Array; same: Uint8Array; ends: [number, number, number][]; labels: string[] }
export interface Found { text: string; score: number }
export interface Probs { p: Float32Array; T: number; V: number }

type Entry = [string, string, number]; // oznaka, izgovorjava, cena
/** predpone in končnice, iz katerih je sestavljen vsak ukaz */
interface Set1 { bare: Tree; to: Tree; take: Tree; men: Tree; sq: Tree; toSq: Tree; lone: Tree; say: Tree }

export class Decoder {
  private id = new Map<string, number>();
  private sets = new Map<Lang, Set1>();
  private at = 0;
  constructor(tok: string[]) {
    tok.forEach((t, i) => this.id.set(t, i + 1));
  }
  private tree(list: Entry[]): Tree {
    const tok = [0];
    const par = [-1];
    const kids: Map<number, number>[] = [new Map()];
    const labels: string[] = [];
    const ends: [number, number, number][] = [];
    for (const [t, w, cost] of list) {
      let x = 0;
      for (const c of w) {
        const v = this.id.get(c);
        if (v === undefined) continue;
        let y = kids[x].get(v);
        if (y === undefined) {
          y = tok.length;
          tok.push(v);
          par.push(x);
          kids.push(new Map());
          kids[x].set(v, y);
        }
        x = y;
      }
      let l = labels.indexOf(t);
      if (l < 0) l = labels.push(t) - 1;
      ends.push([x, l, cost]);
    }
    return { tok: Int16Array.from(tok), par: Int32Array.from(par), same: Uint8Array.from(tok, (v, i) => (i && tok[par[i]] === v ? 1 : 0)), ends, labels };
  }
  private set(lang: Lang): Set1 {
    if (this.at !== version) {
      this.sets.clear();
      this.at = version;
    }
    const old = this.sets.get(lang);
    if (old) return old;
    const w = book(lang);
    const cost = (i: number) => (i ? 0.35 : 0);
    const men = (pre: string[], post: string[], fee: (i: number, j: number) => number): Entry[] => MEN.flatMap((k) => pre.flatMap((a, i) => w.men[k].flatMap((m, n) => post.map((b, j): Entry => [k, a + m + b, cost(n) + fee(i, j)]))));
    const sq = (pre: string[], fee: number[]): Entry[] => pre.flatMap((a, i) => w.files.flatMap((F, f) => F.flatMap((x, n) => w.ranks.flatMap((R, r) => R.map((y, m): Entry => [String(r * 8 + f), a + x + y, fee[i] + cost(n) + cost(m)])))));
    const to = w.to[0];
    const s: Set1 = {
      bare: this.tree(men([''], [''], () => 0)),
      to: this.tree([...men([''], w.to, (_, j) => (j ? 0.5 : 0)), ...men(w.pre.slice(1), [to], () => 0.6), ...men([''], w.take.flatMap((t) => [t, t + to]), () => 0.4)]),
      take: this.tree(men([''], w.take, () => 0)),
      men: this.tree(men([''], [''], () => 0)),
      sq: this.tree(sq([''], [0])),
      toSq: this.tree(sq([to, ''], [0, 0.6])),
      lone: this.tree(sq(['', to], [0.6, 0.8])),
      say: this.tree(Object.entries(w.say).flatMap(([t, l]) => l.map((x, i): Entry => [t, x, cost(i)]))),
    };
    this.sets.set(lang, s);
    return s;
  }

  /** najboljše razlage; ocena 0 je popolno ujemanje */
  find(x: Probs, lang: Lang, legal: ChessMove[], mode: 'all' | 'men' = 'all'): Found[] {
    const other: Lang = lang === 'sl' ? 'en' : 'sl';
    const best = new Map<string, number>();
    const { p, T, V } = x;
    let free = 0;
    const quiet = new Float32Array(T + 1);
    for (let t = 0; t < T; t++) {
      let m = -Infinity;
      for (let v = 0; v < V; v++) m = Math.max(m, p[t * V + v]);
      free += m;
      quiet[t + 1] = quiet[t] + p[t * V];
    }
    const can = new Set(legal.map((m) => `${m.p.toLowerCase()}${m.t}`));
    const squares = new Set(legal.map((m) => m.t));
    const put = (text: string, score: number) => {
      if (score > (best.get(text) ?? -Infinity)) best.set(text, score);
    };
    for (const l of [lang, other]) {
      const fee = free + (l === lang ? 0 : 2.5);
      const S = this.set(l);
      const N = NAME[l];
      this.run(S.bare, x, quiet).last.forEach((v, k) => put(N.men[k as Kind], v - fee));
      if (mode === 'men') continue;
      this.run(S.say, x, quiet).last.forEach((v, k) => put(k, v - fee));
      // mogoče poteze imajo majhno prednost, a jasno izrečena nemogoča poteza ostane nemogoča
      this.run(S.lone, x, quiet).last.forEach((v, q) => put(at(+q), v - fee - (squares.has(+q) ? 0 : 1.6)));
      const heads = this.run(S.to, x, quiet, true).series;
      const takes = this.run(S.take, x, quiet, true).series;
      for (const k of MEN) {
        this.run(S.sq, x, heads.get(k)!).last.forEach((v, q) => put(`${N.men[k]} ${N.to} ${at(+q)}`, v - fee - (can.has(k + q) ? 0 : 1.6)));
        this.run(S.men, x, takes.get(k)!).last.forEach((v, z) => put(`${N.men[k]} ${N.take} ${N.men[z as Kind]}`, v - fee - (legal.some((m) => m.p.toLowerCase() === k && m.cap?.toLowerCase() === z) ? 0.3 : 1.9)));
      }
      if (l !== lang) continue;
      // »E2 na E4«: začetna polja, ki res zvenijo podobno, in samo prave poteze
      const from = this.run(S.sq, x, quiet, true);
      const top = [...new Set(legal.map((m) => m.f))].map((f) => ({ f, v: Math.max(...from.series.get(String(f))!.map((v, t) => v - quiet[t])) })).sort((a, b) => b.v - a.v).slice(0, 5);
      for (const { f } of top) {
        const r = this.run(S.toSq, x, from.series.get(String(f))!).last;
        for (const m of legal) if (m.f === f) put(`${at(f)} ${N.to} ${at(m.t)}`, (r.get(String(m.t)) ?? -1e9) - fee - 0.5);
      }
    }
    return [...best].map(([text, score]) => ({ text, score })).sort((a, b) => b.score - a.score).slice(0, 12);
  }

  private lists = new Map<string, Tree>();
  /** ukazi v menijih: seznam besed namesto šahovskih potez */
  pick(x: Probs, words: Entry[]): Found[] {
    const key = words.map((w) => w[0] + w[1]).join();
    let t = this.lists.get(key);
    if (!t) this.lists.set(key, (t = this.tree(words)));
    const { p, T, V } = x;
    let free = 0;
    const quiet = new Float32Array(T + 1);
    for (let i = 0; i < T; i++) {
      let m = -Infinity;
      for (let v = 0; v < V; v++) m = Math.max(m, p[i * V + v]);
      free += m;
      quiet[i + 1] = quiet[i] + p[i * V];
    }
    return [...this.run(t, x, quiet).last].map(([text, v]) => ({ text, score: v - free })).sort((a, b) => b.score - a.score);
  }

  /** Viterbi po drevesu. start[t]: ocena vsega, kar je bilo pred sličico t. */
  private run(tree: Tree, { p, T, V }: Probs, start: Float32Array, all = false): { last: Map<string, number>; series: Map<string, Float32Array> } {
    const { tok, par, same, ends, labels } = tree;
    const N = tok.length;
    let b = new Float32Array(N).fill(-1e9);
    let s = new Float32Array(N).fill(-1e9);
    let b2 = new Float32Array(N).fill(-1e9);
    let s2 = new Float32Array(N).fill(-1e9);
    const series = new Map<string, Float32Array>();
    const rows = labels.map((l) => {
      const a = new Float32Array(T + 1).fill(-1e9);
      if (all) series.set(l, a);
      return a;
    });
    for (let t = 0; t < T; t++) {
      const r = t * V;
      const blank = p[r];
      b[0] = start[t];
      for (let i = 1; i < N; i++) {
        const q = par[i];
        const e = p[r + tok[i]];
        const bq = b[q];
        const sq = s[q];
        const from = same[i] || bq > sq ? bq : sq;
        const si = s[i];
        const bi = b[i];
        s2[i] = (si > from ? si : from) + e;
        b2[i] = (bi > si ? bi : si) + blank;
      }
      [b, b2] = [b2, b];
      [s, s2] = [s2, s];
      if (all)
        for (const [i, l, c] of ends) {
          const v = (b[i] > s[i] ? b[i] : s[i]) - c;
          if (v > rows[l][t + 1]) rows[l][t + 1] = v;
        }
    }
    const last = new Map<string, number>();
    for (const [i, l, c] of ends) {
      const v = Math.max(b[i], s[i]) - c;
      if (v > (last.get(labels[l]) ?? -Infinity)) last.set(labels[l], v);
    }
    return { last, series };
  }
}
/** najverjetnejši glasovi brez slovarja, za dnevnik */
export function spell({ p, T, V }: Probs, tok: string[]): string {
  let o = '';
  let last = 0;
  for (let t = 0; t < T; t++) {
    let k = 0;
    for (let v = 1; v < V; v++) if (p[t * V + v] > p[t * V + k]) k = v;
    if (k && k !== last) o += tok[k - 1];
    last = k;
  }
  return o;
}

/** Učenje: igralec je prebral znano potezo, zapomni si, kako jo izgovori. */
export function adapt(raw: string, piece: Kind, sq: number, lang: Lang): number {
  const w = BASE[lang];
  const parts = [w.men[piece], w.to.slice(0, 1), w.files[sq & 7], w.ranks[sq >> 3]].map((l, i) => l.slice(0, i ? 1 : 4).sort((a, b) => apart(raw.slice(0, a.length), a) - apart(raw.slice(0, b.length), b))[0]);
  const want = parts.join('');
  if (raw.length < 5 || raw.length > want.length * 1.6 || apart(raw, want) > 0.5) return 0;
  const cut = cuts(raw, want);
  const slots: (Slot | null)[] = [`?m${piece}`, null, `?f${sq & 7}`, `?r${sq >> 3}`];
  const clash = (s: Slot, t: string) => (s[1] === 'm' ? MEN.some((k) => w.men[k].includes(t)) : (s[1] === 'f' ? w.files : w.ranks).some((l) => l.includes(t)));
  let to = 0;
  let from = 0;
  let got = 0;
  parts.forEach((p, i) => {
    to += p.length;
    const t = raw.slice(from, cut[to]);
    from = cut[to];
    const s = slots[i];
    if (!s || t === p || !t || (s[1] === 'm' && t.length < 3) || t.length > p.length + 3 || clash(s, t)) return;
    learn(lang, s, t);
    got++;
  });
  return got;
}
