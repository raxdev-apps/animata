import { bytes } from './bytes';
import { Snd } from './sound';
import konjIdx from '../ui/vstop/konj.json';
import konj from '../ui/vstop/konj.mp3?url';
import ua from '../ui/vstop/uvod-a.mp3?url';
import ub from '../ui/vstop/uvod-b.mp3?url';
import uc from '../ui/vstop/uvod-c.mp3?url';
import hk from '../ui/vstop/hook.mp3?url';
import za from '../ui/vstop/zanka-a.mp3?url';
import zb from '../ui/vstop/zanka-b.mp3?url';
import zc from '../ui/vstop/zanka-c.mp3?url';

/** Trije vstopi. wake: kdaj se figura zbudi, to: kdaj uvod preide v zanko. */
export type Theme = 'a' | 'b' | 'c';
export const THEME: Record<Theme, { wake: number; to: number; intro: string; loop: string }> = {
  a: { wake: 2.6, to: 9, intro: ua, loop: za },
  b: { wake: 3.4, to: 9.6, intro: ub, loop: zb },
  c: { wake: 2, to: 11.6, intro: uc, loop: zc },
};
const KEY = 'raka-glasba';
const LOOP = 24; // sekund; datoteka ima na obeh koncih po 0,2 s viška za gladek šiv
const got = new Map<string, Promise<AudioBuffer | null>>();
const buffer = (url: string): Promise<AudioBuffer | null> => {
  const old = got.get(url);
  if (old) return old;
  const p = bytes(url).then((b) => Snd.decode(b)).catch(() => null);
  got.set(url, p);
  void p.then((b) => b || got.delete(url));
  return p;
};
class Player {
  private gain: GainNode | null = null;
  private ear: AnalyserNode | null = null;
  private wave = new Uint8Array(1024);
  private live: { s: AudioBufferSourceNode; g: GainNode }[] = [];
  private run = 0;
  private vol = 1;
  private smooth = 0;
  private theme: Theme | null = null;
  public on = ((): boolean => {
    try {
      return localStorage.getItem(KEY) !== 'off';
    } catch {
      return true;
    }
  })();

  private out(): { ctx: AudioContext; g: GainNode } | null {
    const b = Snd.bus();
    if (!b) return null;
    if (!this.gain) {
      this.gain = b.ctx.createGain();
      this.gain.gain.value = this.on ? this.vol * this.quiet : 0;
      this.ear = b.ctx.createAnalyser();
      this.ear.fftSize = 1024;
      this.gain.connect(this.ear);
      this.ear.connect(b.out);
    }
    return { ctx: b.ctx, g: this.gain };
  }
  private start(buf: AudioBuffer, at: number, fade: number, loop: boolean, from = 0): void {
    const o = this.out()!;
    const s = o.ctx.createBufferSource();
    const g = o.ctx.createGain();
    s.buffer = buf;
    if (loop) {
      s.loop = true;
      s.loopStart = 0.2;
      s.loopEnd = 0.2 + LOOP;
    }
    g.gain.setValueAtTime(fade ? 0 : 1, at);
    if (fade) g.gain.linearRampToValueAtTime(1, at + fade);
    s.connect(g);
    g.connect(o.g);
    s.start(at, loop ? 0.2 : from);
    this.live.push({ s, g });
  }
  private cut(fade: number): void {
    const t = Snd.bus()?.ctx.currentTime ?? 0;
    for (const { s, g } of this.live) {
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, fade / 3);
      s.stop(t + fade + 0.1);
    }
    this.live = [];
  }
  public preload(k: Theme): void {
    // udarec ob dotiku mora biti takoj, zato je pripravljen vnaprej; uvod počaka na prvi dotik, prenos pa ne
    void bytes(hk).then((b) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(b)).then((b) => { this.punch = b; }, () => undefined);
    void fetch(THEME[k].intro).catch(() => undefined);
  }
  private punch: AudioBuffer | null = null;
  /** Pok kamna v istem trenutku kot dotik, po njem eksplozija in napis. */
  public strike(): void {
    if (this.punch) Snd.clip(this.punch, 0, 5.2, 0, 1);
  }
  /** Uvod in za njim zanka. Uvod preskoči mirni začetek: figura se zbudi lead sekund po dotiku ob času tap. */
  public async enter(k: Theme, tap: number, lead: number): Promise<void> {
    const me = ++this.run;
    this.theme = k;
    this.level(1);
    const o = this.out();
    if (!o) return;
    this.cut(0.2);
    // slika ne čaka na zvok več kot pol sekunde
    const intro = await Promise.race([buffer(THEME[k].intro), new Promise<null>((ok) => setTimeout(() => ok(null), 600))]);
    if (me !== this.run) return;
    const at = o.ctx.currentTime + 0.04;
    const from = Math.max(0, THEME[k].wake - lead + (performance.now() - tap) / 1000 + 0.04);
    if (intro) this.start(intro, at, 0.25, false, from);
    void buffer(THEME[k].loop).then((b) => b && me === this.run && this.start(b, Math.max(o.ctx.currentTime + 0.05, intro ? at + THEME[k].to - from : 0), 2.6, true));
  }
  /** Samo zanka, brez uvoda; če že igra, teče naprej. */
  public async loop(k: Theme): Promise<void> {
    if (this.theme === k && this.live.length) return;
    const me = ++this.run;
    this.theme = k;
    const b = await buffer(THEME[k].loop);
    const o = this.out();
    if (!b || !o || me !== this.run) return;
    this.cut(1.6);
    this.start(b, o.ctx.currentTime + 0.05, 2.2, true);
  }
  private quiet = 1;
  /** ko igra posluša v menijih, je glasba le še v ozadju */
  public duck(on: boolean): void {
    const q = on ? 0.22 : 1;
    if (q === this.quiet) return;
    this.quiet = q;
    this.level(this.vol, 0.3);
  }
  /** 1 na začetku, tišje med partijo, 0 med igro na glas */
  public level(v: number, slow = 0.5): void {
    this.vol = v;
    const b = this.gain && Snd.bus();
    if (b && this.gain) this.gain.gain.setTargetAtTime(this.on ? v * this.quiet : 0, b.ctx.currentTime, slow);
  }
  public setOn(v: boolean): void {
    this.on = v;
    try {
      localStorage.setItem(KEY, v ? 'on' : 'off');
    } catch {
      /* velja do osvežitve */
    }
    this.level(this.vol, 0.1);
  }
  /** glasnost tega trenutka, 0 do 1; po njej utripa svetloba v kamnu */
  public pulse(): number {
    if (!this.ear) return 0;
    this.ear.getByteTimeDomainData(this.wave);
    let e = 0;
    for (const v of this.wave) e += ((v - 128) / 128) ** 2;
    this.smooth += (Math.min(1, Math.sqrt(e / this.wave.length) * 3.4) - this.smooth) * 0.16;
    return this.smooth;
  }
}
export const Glasba = new Player();

/** Oglašanje figure na začetnem zaslonu. */
export type Cry = keyof typeof konjIdx;
export const cryReady = (): void => void buffer(konj);
export async function cry(k: Cry, vol = 1.3): Promise<void> {
  const b = await buffer(konj);
  const a = (konjIdx as Record<string, number[]>)[k];
  if (b && Snd.isEnabled()) Snd.clip(b, a[0], a[1], 0, vol, 0.97 + Math.random() * 0.06);
}
