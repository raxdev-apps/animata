/* Ključi za čarovniški šah, enako kot življenja v SkiTriglave: vsak dan ob polnoči so trije, partija porabi enega.
   Ko zmanjkajo, igralec v skupni trgovini kupi 3 ključe za 3 diamante (izdelek 'trije_kljuci', plača in odšteje samo strežnik).
   Dnevni se ob polnoči obnovijo na tri, kupljeni ostanejo, dokler jih ne porabi. Ključ se porabi šele z igralčevo prvo potezo. */
import { Progress } from './progression';

export const NA_DAN = 3;
export const PAKET = 3;
export const CENA = 3;
const IZDELEK = 'trije_kljuci';
export type Placilo = 'spent' | 'insufficient' | 'signin' | 'busy' | 'error' | 'unknown' | 'limit';
interface AppShop {
  use: (item: string) => Promise<Placilo>;
  used: (item: string) => void;
  onChange: (f: () => void) => void;
}
interface Lib {
  app?: (id: string) => AppShop;
  wallet?: () => Promise<unknown>;
  balance?: () => { gems: number } | null;
  signedIn?: () => boolean;
  invites?: (device: string | null, seen: (d: { m1?: number; m2?: number }) => void) => Promise<unknown>;
}
const lib = (): Lib | undefined => (window as unknown as { RXShop?: Lib }).RXShop;
const app = (): AppShop | null => lib()?.app?.('rakagame') ?? null;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
let hooked = false;
/** Preizkusna stran nima prijave, zato ima tam igralec namišljene diamante. V objavljeni igri tega ni. */
let demo: number | null = import.meta.env.VITE_TEST && !location.hostname.endsWith('raxdevlab.com') ? 4 : null;

export const Kljuci = {
  /** minute za povabilo; pravi vrednosti pove strežnik */
  m1: 5,
  m2: 15,
  get danes(): number {
    return Math.max(0, NA_DAN - Progress.keys().used);
  },
  get kupljeni(): number {
    return Progress.keys().extra;
  },
  get vsi(): number {
    return this.danes + this.kupljeni;
  },
  /** prva poteza: najprej gredo dnevni */
  porabi(): void {
    if (this.danes > 0) Progress.setKeys(1, 0);
    else if (this.kupljeni > 0) Progress.setKeys(0, -1);
  },
  dodaj(): void {
    Progress.setKeys(0, PAKET);
  },
  get demo(): number | null {
    return demo;
  },
  /** diamanti v denarnici; null, dokler se nalaga */
  get diamanti(): number | null {
    return demo ?? lib()?.balance?.()?.gems ?? null;
  },
  get trgovina(): boolean {
    return demo !== null || !!app();
  },
  get prijavljen(): boolean {
    return demo !== null || !!lib()?.signedIn?.();
  },
  /** Plača in odšteje samo strežnik. Ključi so vpisani, preden pozabimo oznako nakupa, zato se isti nakup nikoli ne plača dvakrat. */
  async kupi(): Promise<Placilo> {
    if (demo !== null) {
      if (demo < CENA) return 'insufficient';
      demo -= CENA;
      this.dodaj();
      return 'spent';
    }
    const a = app();
    if (!a) return 'error';
    const r = await a.use(IZDELEK);
    if (r === 'spent') {
      this.dodaj();
      a.used(IZDELEK);
    }
    return r;
  },
  /** samo na preizkusni strani: prijatelj je odigral dogovorjene minute */
  demoPrijatelj(): void {
    if (demo !== null) demo += 5;
    tell();
  },
  /** Denarnica in minute za povabilo s strežnika. */
  spremljaj(f: () => void): () => void {
    subs.add(f);
    const a = app();
    if (a && demo === null) {
      if (!hooked) {
        hooked = true;
        a.onChange(tell);
      }
      if (this.prijavljen)
        void lib()?.wallet?.().then(() => {
          tell();
          return lib()?.invites?.(null, (d) => { this.m1 = d.m1 || this.m1; this.m2 = d.m2 || this.m2; });
        }).then(tell, tell);
    }
    return () => void subs.delete(f);
  },
};

/** Do polnoči na igralčevi uri, na primer »5 h 12 min«. */
export function doPolnoci(now = new Date()): string {
  const m = Math.max(1, Math.ceil((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}
/** tožilnik (imaš): 1 ključ, 2 ključa, 3 ključe, 5 ključev */
export function kljucev(n: number, sl: boolean): string {
  if (!sl) return `${n} ${n === 1 ? 'key' : 'keys'}`;
  const m = n % 100;
  return `${n} ${m === 1 ? 'ključ' : m === 2 ? 'ključa' : m === 3 || m === 4 ? 'ključe' : 'ključev'}`;
}
