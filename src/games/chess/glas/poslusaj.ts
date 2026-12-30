import type { Lang } from '../../../engine/i18n';

/** Uho: ovoj okoli prepoznavanja govora v brskalniku. Posluša samo, kadar je igralec na potezi. */
interface Alt { transcript: string; confidence: number }
interface Result { isFinal: boolean; length: number; [i: number]: Alt }
interface Rec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: Result } }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onnomatch: (() => void) | null;
}
const Maker = (): (new () => Rec) | undefined => {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition || w.webkitSpeechRecognition;
};
export const canListen = (): boolean => !!Maker();
const ua = navigator.userAgent;
const APPLE = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const EDGE = /Edg\//.test(ua);
export const BROWSER = EDGE ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox/.test(ua) ? 'Firefox' : /SamsungBrowser/.test(ua) ? 'Samsung' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '?';
const PHONE = APPLE || /Android/.test(ua);

/** off: ne posluša, on: posluša, sleep: utihnil po dolgi tišini, ostalo so napake */
export type EarState = 'off' | 'on' | 'sleep' | 'denied' | 'net' | 'lang' | 'mic' | 'dead' | 'edge';
/** do kod pride zvok: 1 mikrofon je odprt, 2 sliši zvok, 3 sliši govor, 4 dobi besedilo */
export type Step = 0 | 1 | 2 | 3 | 4;
/** kar je igra slišala, za preizkus */
const LOG = 'raka-glas-slisano';
export let earLog: string[] = [];
try {
  earLog = JSON.parse(localStorage.getItem(LOG) || '[]');
} catch {
  /* prazen */
}
export const note = (t: string) => {
  if (!import.meta.env.VITE_TEST) return;
  if (earLog[earLog.length - 1] === t) return;
  earLog.push(t);
  if (earLog.length > 60) earLog.shift();
  try {
    localStorage.setItem(LOG, JSON.stringify(earLog));
  } catch {
    /* samo do osvežitve */
  }
};

export class Ear {
  state: EarState = 'off';
  private rec: Rec | null = null;
  private wanted = false;
  private timer = 0;
  private empty = 0;
  private code: string;
  private guard = 0;
  onStep: (s: Step) => void = () => undefined;
  /** Applov prepoznavalnik slovenščine nima; hrvaški sliši ista imena figur in polj */
  private spare: string | null;

  constructor(lang: Lang, private onHeard: (texts: string[], final: boolean) => void, private onState: (s: EarState) => void) {
    this.code = lang === 'en' ? 'en-US' : APPLE ? 'hr-HR' : 'sl-SI';
    this.spare = lang === 'sl' && !APPLE ? 'hr-HR' : null;
  }
  /** kličemo ob vsaki spremembi; sam poskrbi, da se ne začne dvakrat */
  want(on: boolean): void {
    if (on === this.wanted) return;
    this.wanted = on;
    clearTimeout(this.timer);
    if (!on) return this.drop();
    if (this.state === 'sleep') this.set('off'); // nova poteza, nova priložnost
    this.empty = 0;
    if (this.state === 'off' || this.state === 'on') this.begin();
  }
  /** dotik gumba: znova poskusi tudi po napaki ali tišini */
  wake(): void {
    this.empty = 0;
    this.set('off');
    clearTimeout(this.timer);
    if (this.wanted) this.begin();
  }
  /** zavrže, kar je v zraku, in začne na novo */
  reset(): void {
    this.drop();
    if (this.wanted && this.state === 'off') this.timer = window.setTimeout(() => this.begin(), 200);
  }
  end(): void {
    this.wanted = false;
    clearTimeout(this.timer);
    this.drop();
  }
  private set(s: EarState): void {
    if (this.state === s) return;
    this.state = s;
    this.onState(s);
  }
  private drop(): void {
    const r = this.rec;
    this.rec = null;
    clearTimeout(this.guard);
    if (r) {
      r.onstart = r.onend = r.onresult = r.onerror = r.onaudiostart = r.onsoundstart = r.onspeechstart = r.onnomatch = null;
      try {
        r.abort();
      } catch {
        /* že ustavljen */
      }
    }
    if (this.state === 'on') this.set('off');
  }
  private begin(): void {
    const M = Maker();
    if (!M || this.rec || !this.wanted) return;
    const r = new M();
    this.rec = r;
    r.lang = this.code;
    r.continuous = !PHONE;
    r.interimResults = true;
    r.maxAlternatives = 8;
    const t0 = Date.now();
    let any = false;
    let last = '';
    let bad: string | null = null;
    let step: Step = 0;
    const reach = (n: Step) => {
      if (n > step) step = n;
      this.onStep(step);
    };
    // nekateri brskalniki se ne oglasijo niti z napako
    this.guard = window.setTimeout(() => {
      if (this.rec !== r || this.state === 'on') return;
      note(`! brez odziva (${BROWSER}, ${this.code})`);
      this.drop();
      this.set(EDGE ? 'edge' : 'dead');
    }, 20000);
    r.onstart = () => {
      clearTimeout(this.guard);
      note(`začetek (${BROWSER}, ${this.code})`);
      this.set('on');
    };
    r.onaudiostart = () => reach(1);
    r.onsoundstart = () => reach(2);
    r.onspeechstart = () => reach(3);
    r.onnomatch = () => note('govor brez besedila');
    r.onresult = (e) => {
      if (this.rec !== r) return;
      any = true;
      this.empty = 0;
      reach(4);
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        const alts = Array.from({ length: x.length }, (_, k) => x[k].transcript.trim()).filter(Boolean);
        if (!alts.length) continue;
        last = x.isFinal ? '' : alts[0];
        if (x.isFinal) note(alts.join(' / '));
        this.onHeard(alts, x.isFinal);
        if (this.rec !== r) return;
      }
    };
    r.onerror = (e) => {
      note(`! ${e.error} (${BROWSER}, ${this.code}, korak ${step})`);
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      bad = e.error;
    };
    r.onend = () => {
      if (this.rec !== r) return;
      this.rec = null;
      clearTimeout(this.guard);
      // nekateri telefoni končajo brez dokončnega rezultata
      if (last && !bad) {
        note(`${last} (nedokončano)`);
        this.onHeard([last], true);
      }
      if (bad === 'language-not-supported' && this.spare) {
        this.code = this.spare;
        this.spare = null;
        bad = null;
      }
      if (bad) return this.set(EDGE && bad !== 'not-allowed' ? 'edge' : bad === 'network' ? 'net' : bad === 'audio-capture' ? 'mic' : bad === 'language-not-supported' ? 'lang' : 'denied');
      if (!any) this.empty++;
      // telefon ob vsakem začetku zapiska, zato po nekaj tihih poskusih počaka na dotik
      if (this.empty >= (PHONE ? 5 : Date.now() - t0 < 1500 ? 6 : 40)) return this.set('sleep');
      this.set('off');
      if (this.wanted) this.timer = window.setTimeout(() => this.begin(), PHONE ? 350 : 120);
    };
    try {
      r.start();
    } catch {
      this.rec = null;
      this.timer = window.setTimeout(() => this.begin(), 500);
    }
  }
}
/** Ob vklopu enkrat vpraša za mikrofon, da se to ne zgodi šele sredi partije. */
export function askMic(lang: Lang): Promise<EarState> {
  return new Promise((ok) => {
    if (!canListen()) return ok('lang');
    let t = 0;
    const done = (s: EarState) => {
      clearTimeout(t);
      e.end();
      ok(s);
    };
    const e = new Ear(lang, () => 0, (s) => s !== 'off' && done(s));
    t = window.setTimeout(() => done('denied'), 45000);
    e.want(true);
  });
}
