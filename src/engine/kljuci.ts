/* Ključi za čarovniški šah, enako kot življenja v SkiTriglave: vsak dan ob polnoči so trije, partija porabi enega.
   Ko zmanjkajo, igralec v skupni trgovini kupi 3 ključe za 3 diamante (izdelek 'trije_kljuci', plača in odšteje samo strežnik).
   Dnevni se ob polnoči obnovijo na tri, kupljeni ostanejo, dokler jih ne porabi. Ključ se porabi šele z igralčevo prvo potezo. */
import { Progress } from './progression';

export const NA_DAN = 3;
export const PAKET = 3;
export const CENA = 3;
interface Lib {
  invites?: (device: string | null, seen: (d: { m1?: number; m2?: number }) => void) => Promise<unknown>;
  signedIn?: () => boolean;
}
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
  /** samo na preizkusni strani */
  demoKupi(): void {
    if (demo === null || demo < CENA) return;
    demo -= CENA;
    this.dodaj();
  },
  demoPrijatelj(): void {
    if (demo !== null) demo += 5;
  },
  minute(done: () => void): void {
    const l = (window as unknown as { RXShop?: Lib }).RXShop;
    if (demo !== null || !l?.invites || !l.signedIn?.()) return;
    void l.invites(null, (d) => { this.m1 = d.m1 || this.m1; this.m2 = d.m2 || this.m2; }).then(done, () => undefined);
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
