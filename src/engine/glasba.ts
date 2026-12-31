import { bytes } from './bytes';
import { Snd } from './sound';
import hk from '../ui/vstop/hook.mp3?url';
import vojna from '../ui/vstop/vojna.mp3?url';
import boj from '../ui/vstop/boj.mp3?url';

/** Vojna: tema začetka in menijev. Boj: tiha napetost med partijo. Oboje je v istem tempu in tonu. */
export type Scene = 'vojna' | 'boj';
const PESEM: Record<Scene, string> = { vojna, boj };
const KEY = 'raka-glasba';
const LOOP = 38.4; // sekund; datoteka ima na obeh koncih po 0,2 s viška za gladek šiv
/** v hook.mp3 vojska pripravi prostor za zanko; takt je dolg 2,4 s */
const VSTOP = 5.9;
const TAKT = 2.4;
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
  private kind: Scene = 'vojna';
  private plays: Scene | null = null;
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
  public preload(): void {
    // udarec ob dotiku mora biti takoj, zato je pripravljen vnaprej; tema počaka na prvi dotik, prenos pa ne
    void bytes(hk).then((b) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(b)).then((b) => { this.punch = b; }, () => undefined);
    // tema je potrebna šele šest sekund po dotiku, zato ne tekmuje s prvo sliko
    window.setTimeout(() => void fetch(vojna).catch(() => undefined), 3000);
  }
  private punch: AudioBuffer | null = null;
  /** Pok kamna v istem trenutku kot dotik, po njem eksplozija, napis in vojska, ki prestopi v temo. */
  public strike(): void {
    const me = ++this.run;
    this.level(1);
    const o = this.out();
    if (!o) return;
    this.cut(0.2);
    const t = o.ctx.currentTime + 0.02;
    if (this.punch) {
      const s = o.ctx.createBufferSource();
      s.buffer = this.punch;
      const g = o.ctx.createGain();
      g.gain.value = 1.5;
      s.connect(g);
      g.connect(this.ear!);
      s.start(t);
    }
    this.plays = 'vojna';
    void buffer(vojna).then((b) => {
      if (!b || me !== this.run) return;
      let at = t + (this.punch ? VSTOP : 0.1);
      while (at < o.ctx.currentTime + 0.05) at += TAKT;
      this.start(b, at, this.punch ? 0.12 : 1.5, true);
    });
  }
  /** Zanka brez uvoda; če že igra, teče naprej. */
  public async loop(): Promise<void> {
    if (this.plays === this.kind && this.live.length) return;
    const me = ++this.run;
    const k = this.kind;
    this.plays = k;
    const b = await buffer(PESEM[k]);
    const o = this.out();
    if (!b || !o || me !== this.run) return;
    this.cut(1.6);
    this.start(b, o.ctx.currentTime + 0.05, 2.2, true);
  }
  /** menija in partija imata vsak svojo glasbo; preden se prvič oglasi, si samo zapomni */
  public scene(k: Scene): void {
    if (this.kind === k) return;
    this.kind = k;
    if (this.plays) void this.loop();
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

/** Dotik kamnite figure na začetnem zaslonu. */
export type Cry = 'vstane' | 'praska' | 'pristanek' | 'zerjavica';
export const cry = (k: Cry, vol = 1.3): void => void Snd.play(k, vol, 0.05);
