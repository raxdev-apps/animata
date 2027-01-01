import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Lang } from '../../../engine/i18n';
import { Glasba } from '../../../engine/glasba';
import { rxSpoken } from '../../../engine/rxCloud';
import { Snd } from '../../../engine/sound';
import type { ChessMove } from '../chessEngine';
import { CHESS_KEY, loadChess } from '../config';
import { canHear, OwnEar } from '../uho/posluh';
import type { EarState } from './poslusaj';
import { Cmd } from './ukazi';

/** Glas v celi igri: eno stikalo, eno uho. Vsak zaslon pove le, kateri ukazi pri njem kaj pomenijo. */
interface Layer {
  cmds: Cmd[];
  run: (c: Cmd) => void;
  /** zaslon s šahovnico: katere poteze so mogoče in kaj storiti s slišanim */
  board?: () => ChessMove[] | null;
  hear?: (texts: string[], unsure: boolean) => void;
}
export interface Look {
  on: boolean;
  state: EarState;
  /** nazadnje izrečen ukaz in trenutek, da se napis pokaže tudi ob ponovitvi */
  heard: { c: Cmd; at: number } | null;
  cmds: Cmd[];
}
class Everywhere {
  private layers: Layer[] = [];
  private subs = new Set<() => void>();
  private ear: OwnEar | null = null;
  private lang: Lang = 'sl';
  private unlocked = false;
  /** drug zaslon (partija, preizkus glasu) ima svoje uho */
  private guests = 0;
  look: Look = { on: false, state: 'off', heard: null, cmds: [] };
  level: (v: number) => void = () => undefined;

  constructor() {
    try {
      this.look.on = !!loadChess().voice && canHear();
    } catch {
      /* izklopljeno */
    }
    document.addEventListener('visibilitychange', () => this.sync());
  }
  subscribe = (f: () => void): (() => void) => {
    this.subs.add(f);
    return () => this.subs.delete(f);
  };
  snap = (): Look => this.look;
  private put(n: Partial<Look>): void {
    this.look = { ...this.look, ...n };
    this.subs.forEach((f) => f());
  }
  setLang(l: Lang): void {
    if (l === this.lang) return;
    this.lang = l;
    this.drop();
    this.sync();
  }
  /** mikrofon in zvok se odpreta šele po prvem dotiku zaslona */
  unlock(): void {
    this.unlocked = true;
    this.sync();
  }
  set(on: boolean): void {
    if (on === this.look.on) return;
    this.unlocked = true;
    try {
      localStorage.setItem(CHESS_KEY, JSON.stringify({ ...loadChess(), voice: on }));
    } catch {
      /* velja do osvežitve */
    }
    this.put({ on, state: 'off', heard: null });
    this.sync();
  }
  wake(): void {
    this.ear?.wake();
  }
  add(l: Layer): () => void {
    this.layers.push(l);
    this.put({ cmds: this.cmds() });
    return () => {
      this.layers = this.layers.filter((x) => x !== l);
      this.put({ cmds: this.cmds() });
    };
  }
  refresh(): void {
    this.put({ cmds: this.cmds() });
  }
  /** koliko zaslonov je odprtih drug nad drugim */
  depth = (): number => this.layers.length;
  private top = (): Layer | undefined => this.layers[this.layers.length - 1];
  cmds = (): Cmd[] => {
    const top = this.top();
    return top ? [...top.cmds, 'stop'] : [];
  };
  fire = (c: Cmd): void => {
    if (!this.look.on) return;
    this.put({ heard: { c, at: Date.now() } });
    Snd.select();
    rxSpoken();
    if (c === 'stop') return void setTimeout(() => this.set(false), 500);
    this.top()?.run(c);
  };
  guest(): () => void {
    this.guests++;
    this.sync();
    return () => {
      this.guests--;
      this.sync();
    };
  }
  /** uho gosta sporoči svoje stanje, da gumb kaže resnico */
  report(state: EarState): void {
    if (this.look.state !== state) this.put({ state });
  }
  private drop(): void {
    this.ear?.end();
    this.ear = null;
  }
  private sync(): void {
    const want = this.look.on && this.unlocked && !this.guests && canHear() && document.visibilityState === 'visible';
    if (!this.guests) Glasba.duck(this.look.on);
    if (!want) {
      if (this.ear) this.drop();
      if (!this.guests && this.look.state !== 'off') this.put({ state: 'off' });
      return;
    }
    if (this.ear) return;
    const e = new OwnEar(this.lang, (t, final, unsure) => final && this.top()?.hear?.(t, !!unsure), (state) => this.put({ state }));
    e.scope = () => {
      const legal = this.top()?.board?.();
      return legal ? { legal, mode: 'all' } : { legal: [], mode: 'none' };
    };
    e.words = this.cmds;
    e.onWord = this.fire;
    e.onLevel = (v) => this.level(v);
    this.ear = e;
    e.want(true);
  }
}
export const Povsod = new Everywhere();
export const useGlas = (): Look => useSyncExternalStore(Povsod.subscribe, Povsod.snap);

/** Ukazi tega zaslona. Dokler je odprt, veljajo samo njegovi. */
export function useUkazi(on: boolean, cmds: Cmd[], run: (c: Cmd) => void, board?: Layer['board'], hear?: Layer['hear']): void {
  const r = useRef({ run, board, hear });
  r.current = { run, board, hear };
  const key = cmds.join();
  useEffect(() => (on ? Povsod.add({ cmds: key ? (key.split(',') as Cmd[]) : [], run: (c) => r.current.run(c), board: () => r.current.board?.() ?? null, hear: (t, u) => r.current.hear?.(t, u) }) : undefined), [on, key]);
}
/** Zaslon s svojim ušesom. */
export function useGost(on = true): void {
  useEffect(() => (on ? Povsod.guest() : undefined), [on]);
}
