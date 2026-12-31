import type { Lang } from '../../../engine/i18n';
import { bytes } from '../../../engine/bytes';
import type { ChessMove } from '../chessEngine';
import { BROWSER, EarState, IN_APP, note, Step } from '../glas/poslusaj';
import mreza from './posluh.bin?url';
import { Cmd, lexicon } from '../glas/ukazi';
import { Net, RATE } from './mreza';
import { Print, print } from './odtis';
import { Decoder, Found, spell } from './razvozlaj';

/** Lastno uho igre: mikrofon -> kdaj govoriš -> mreža -> ukaz. Vse na napravi, brez interneta in brez stroškov. */
let brain: Promise<{ net: Net; dec: Decoder }> | null = null;
export const loadBrain = () => (brain ??= bytes(mreza).then((b) => {
  const net = new Net(b);
  return { net, dec: new Decoder(net.tok) };
}));
export const canHear = (): boolean => !!navigator.mediaDevices?.getUserMedia && !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

const WORKLET = `registerProcessor('raka-uho', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(i) { const x = i[0][0]; if (x) for (const v of x) { this.b[this.n++] = v; if (this.n === 1024) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; }
});`;
const FRAME = 320; // 20 ms
/** pod SURE raje vpraša, pod DEAF pravi, da ni razumel */
export const SURE = -0.55;
export const DEAF = -1.0;
/** besede v menijih: na zaslonu jih je malo in nobena ničesar ne pokvari, zato sme biti ujemanje ohlapnejše */
export const WORD = -1.4;
/** mikrofon po koncu enega zaslona še trenutek počaka naslednjega, da brskalnik ne sprašuje znova */
let spare: { s: MediaStream; id: number } | null = null;

export class OwnEar {
  state: EarState = 'off';
  /** zadnji slišani glasovi, za učenje izgovorjave */
  raw = '';
  /** ali ob vsakem ukazu izmeri tudi, čigav je glas */
  prints = false;
  voice: Print | null = null;
  onStep: (s: Step) => void = () => undefined;
  /** glasnost od 0 do 1, za prikaz */
  onLevel: (v: number) => void = () => undefined;
  /** kaj je zdaj mogoče reči */
  scope: () => { legal: ChessMove[]; mode: 'all' | 'men' | 'none' } = () => ({ legal: [], mode: 'all' });
  /** ukazi zaslona, ki veljajo zraven potez (ali namesto njih, če je mode 'none') */
  words: () => Cmd[] = () => [];
  onWord: (c: Cmd) => void = () => undefined;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private nodes: AudioNode[] = [];
  private wanted = false;
  private opening = false;
  private dead = false;
  private left: number[] = [];
  private pos = 0;
  private prev = 0;
  private buf: Float32Array[] = [];
  private talk = false;
  private hot = 0;
  private cold = 0;
  private floor = -50;
  private peak = -90;
  private lp = 0;
  private x1 = 0;

  constructor(private lang: Lang, private onHeard: (texts: string[], final: boolean, unsure?: boolean) => void, private onState: (s: EarState) => void) {}

  want(on: boolean): void {
    if (on === this.wanted) return;
    this.wanted = on;
    this.clear();
    if (on) void this.open();
    else if (this.state === 'on') this.set('off');
  }
  wake(): void {
    this.set('off');
    if (this.wanted) void this.open();
  }
  reset(): void {
    this.clear();
  }
  end(): void {
    this.dead = true;
    this.wanted = false;
    this.nodes.forEach((n) => n.disconnect());
    this.nodes = [];
    const s = this.stream;
    if (s) {
      s.getAudioTracks()[0].onended = null;
      if (spare) {
        clearTimeout(spare.id);
        if (spare.s !== s) spare.s.getTracks().forEach((t) => t.stop());
      }
      spare = {
        s,
        id: window.setTimeout(() => {
          s.getTracks().forEach((t) => t.stop());
          spare = null;
        }, 2500),
      };
    }
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.set('off');
  }
  private clear(): void {
    this.buf = [];
    this.talk = false;
    this.hot = this.cold = 0;
  }
  private set(s: EarState): void {
    if (this.state === s) return;
    this.state = s;
    this.onState(s);
  }
  private async open(): Promise<void> {
    if (this.stream) {
      void this.ctx?.resume();
      return this.set('on');
    }
    if (this.opening) return;
    this.opening = true;
    void loadBrain();
    try {
      const kept = spare && spare.s.active && spare.s.getAudioTracks()[0]?.readyState === 'live' ? spare : null;
      if (kept) {
        clearTimeout(kept.id);
        spare = null;
      }
      const s = kept?.s ?? await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
      if (this.dead) return s.getTracks().forEach((t) => t.stop());
      this.stream = s;
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const c = new AC();
      this.ctx = c;
      void c.resume();
      const src = c.createMediaStreamSource(s);
      // pred redčenjem na 16 kHz odreže višje tone
      const cut = [0.54, 1.31].map((q) => {
        const f = c.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 7300;
        f.Q.value = q;
        return f;
      });
      const step = c.sampleRate / RATE;
      const tap = await this.tap(c, (x) => this.feed(x, step));
      if (this.dead) return this.end();
      const mute = c.createGain();
      mute.gain.value = 0;
      src.connect(cut[0]);
      cut[0].connect(cut[1]);
      cut[1].connect(tap);
      tap.connect(mute);
      mute.connect(c.destination);
      this.nodes = [src, ...cut, tap, mute];
      s.getAudioTracks()[0].onended = () => {
        this.stream = null;
        this.set('mic');
      };
      note(`mikrofon odprt (${BROWSER}, ${c.sampleRate} Hz, ${this.via})`);
      this.onStep(1);
      if (this.wanted) this.set('on');
    } catch (e) {
      const n = (e as DOMException).name;
      note(`! ${n} (${BROWSER})`);
      this.set(n === 'NotFoundError' || n === 'NotReadableError' || n === 'OverconstrainedError' ? 'mic' : IN_APP ? 'app' : 'denied');
    } finally {
      this.opening = false;
    }
  }

  /** Zajem teče v ločeni niti, da ga risanje 3D prizora ne prekinja. */
  private async tap(c: AudioContext, on: (x: Float32Array) => void): Promise<AudioNode> {
    if (c.audioWorklet) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      try {
        await c.audioWorklet.addModule(url);
        const n = new AudioWorkletNode(c, 'raka-uho', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
        n.port.onmessage = (e) => on(e.data as Float32Array);
        this.via = 'nit';
        return n;
      } catch {
        // stari brskalniki in stroga varnostna pravila: spodnja pot
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const n = c.createScriptProcessor(4096, 1, 1);
    n.onaudioprocess = (e) => on(e.inputBuffer.getChannelData(0));
    this.via = 'stran';
    return n;
  }
  private via = '';

  private feed(x: Float32Array, step: number): void {
    // linearno redčenje, položaj se prenese v naslednji kos
    while (this.pos < x.length) {
      const i = Math.floor(this.pos);
      const a = i ? x[i - 1] : this.prev;
      this.left.push(a + (x[i] - a) * (this.pos - i));
      this.pos += step;
    }
    this.pos -= x.length;
    this.prev = x[x.length - 1];
    while (this.left.length >= FRAME) this.frame(Float32Array.from(this.left.splice(0, FRAME)));
  }
  private frame(f: Float32Array): void {
    // glasnost brez brnenja pod 120 Hz
    let e = 0;
    for (let i = 0; i < f.length; i++) {
      this.lp = 0.954 * (this.lp + f[i] - this.x1);
      this.x1 = f[i];
      e += this.lp * this.lp;
    }
    const db = 10 * Math.log10(e / f.length + 1e-9);
    this.onLevel(Math.max(0, Math.min(1, (db + 62) / 45)));
    if (!this.wanted) return;
    this.buf.push(f);
    if (!this.talk) {
      this.floor = Math.max(-72, Math.min(db, this.floor + 0.03));
      if (this.buf.length > 16) this.buf.shift();
      this.hot = db > this.floor + 9 && db > -58 ? this.hot + 1 : Math.max(0, this.hot - 1);
      if (this.hot === 2) this.onStep(2);
      if (this.hot >= 4) {
        this.talk = true;
        this.peak = db;
        this.cold = 0;
        this.onStep(3);
      }
      return;
    }
    this.peak = Math.max(this.peak, db);
    this.cold = db < Math.max(this.floor + 6, this.peak - 26) ? this.cold + 1 : 0;
    const n = this.buf.length;
    if (this.cold >= 21 || n > 260) {
      const all = this.buf;
      const long = n - this.cold - 14;
      this.clear();
      if (long >= 5 && n <= 260) void this.hear(all);
      else if (n > 260) this.floor = Math.min(this.floor + 12, db); // stalen hrup
    }
  }
  private async hear(b: Float32Array[]): Promise<void> {
    const x = new Float32Array(b.length * FRAME);
    b.forEach((f, i) => x.set(f, i * FRAME));
    let m = 0;
    for (const v of x) m = Math.max(m, Math.abs(v));
    if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= 0.5 / m;
    const { net, dec } = await loadBrain();
    if (this.dead || !this.wanted) return;
    const t0 = performance.now();
    this.voice = this.prints ? print(x) : null;
    const p = net.run(x);
    const { legal, mode } = this.scope();
    const raw = spell(p, net.tok);
    this.raw = raw;
    const cmds = this.words();
    const w = cmds.length ? dec.pick(p, lexicon(cmds, this.lang)) : [];
    const sure = !!w.length && w[0].score / Math.max(8, raw.length) > WORD && w[0].score - (w[1]?.score ?? -99) > 3;
    const f = mode === 'none' ? [] : dec.find(p, this.lang, legal, mode);
    if (cmds.length) note(`${raw} = ${w.slice(0, 2).map((q) => `[${q.text}] ${q.score.toFixed(1)}`).join(' / ')}`);
    if (sure && (!f.length || w[0].score > f[0].score + 2)) {
      this.onStep(4);
      return this.onWord(w[0].text as Cmd);
    }
    if (mode === 'none') return;
    const rel = rate(f, raw);
    note(`${raw} = ${f.slice(0, 3).map((q) => `${q.text} ${q.score.toFixed(1)}`).join(' / ')} (${rel.toFixed(2)}, ${Math.round(performance.now() - t0)} ms)`);
    if (rel < DEAF) return this.onHeard([], true);
    this.onStep(4);
    this.onHeard(close(f), true, rel < bar(f[0].text));
  }
}
/** kratki ukazi in samo polje se v klepetu hitreje pojavijo po naključju, zato morajo biti bolj jasni */
const bar = (t: string) => (/^[a-h][1-8]$/.test(t) || !/[1-8]$/.test(t) ? -0.3 : SURE);
/** ocena na izgovorjen glas: 0 je popolno ujemanje */
export const rate = (f: Found[], raw: string): number => (f.length ? f[0].score / Math.max(12, raw.length) : -9);
/** najboljši in tisti, ki so mu zelo blizu */
export const close = (f: Found[]): string[] => f.filter((q) => q.score > f[0].score - 1.8).slice(0, 3).map((q) => q.text);
