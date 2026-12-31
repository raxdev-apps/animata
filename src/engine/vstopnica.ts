/* Vstopnica za čarovniški šah: ena partija = 1 diamant, prva je brezplačna.
   Plača in odšteje samo strežnik (rx_spend, izdelek 'carovniska_partija' v rx_shop_items). Plačana vstopnica počaka na napravi
   in se porabi šele z igralčevo prvo potezo, zato zaprta ali znova začeta partija brez poteze ne stane nič. */
import { Progress } from './progression';

export type Pay = 'spent' | 'insufficient' | 'signin' | 'busy' | 'error' | 'unknown' | 'limit';
interface AppShop {
  use: (item: string) => Promise<Pay>;
  used: (item: string) => void;
  prices: () => Promise<Record<string, { rx: number; gems: number }>>;
  onChange: (f: () => void) => void;
}
interface Lib {
  app?: (id: string) => AppShop;
  wallet?: () => Promise<unknown>;
  balance?: () => { gems: number } | null;
  signedIn?: () => boolean;
  invites?: (device: string | null, seen: (d: { m1?: number; m2?: number }) => void) => Promise<unknown>;
}
const ITEM = 'carovniska_partija';
const KEY = 'raka-vstopnica';
const lib = (): Lib | undefined => (window as unknown as { RXShop?: Lib }).RXShop;
const app = (): AppShop | null => lib()?.app?.('rakagame') ?? null;

/** Preizkusna stran nima prijave, zato ima tam igralec namišljene diamante. V objavljeni igri tega ni. */
let demo: number | null = import.meta.env.VITE_TEST && !location.hostname.endsWith('raxdevlab.com') ? 2 : null;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
let hooked = false;

class Ticket {
  public price = 1;
  public m1 = 5;
  public m2 = 15;
  public readonly demo = demo !== null;
  private n = ((): number => {
    try {
      return localStorage.getItem(KEY) === '1' ? 1 : 0;
    } catch {
      return 0;
    }
  })();
  private put(n: number): void {
    this.n = n;
    try {
      if (n) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch {
      /* velja do osvežitve */
    }
  }
  /** plačana ali brezplačna vstopnica že čaka */
  public get held(): boolean {
    return this.n > 0;
  }
  /** prva partija še ni bila odigrana */
  public get free(): boolean {
    return !Progress.getProfile().wizardTried;
  }
  public get gems(): number | null {
    return demo ?? lib()?.balance?.()?.gems ?? null;
  }
  public get ready(): boolean {
    return demo !== null || !!app();
  }
  public get signedIn(): boolean {
    return demo !== null || !!lib()?.signedIn?.();
  }
  public takeFree(): void {
    this.put(1);
  }
  /** Igralec je odigral prvo potezo: vstopnica je porabljena. */
  public use(): void {
    this.put(0);
    Progress.wizardTried();
  }
  public async buy(): Promise<Pay> {
    if (demo !== null) {
      if (demo < this.price) return 'insufficient';
      demo -= this.price;
      this.put(1);
      return 'spent';
    }
    const a = app();
    if (!a) return 'error';
    const r = await a.use(ITEM);
    if (r === 'spent') {
      this.put(1);
      a.used(ITEM); // šele ko je vstopnica shranjena
    }
    return r;
  }
  /** samo na preizkusni strani: prijatelj je odigral dogovorjene minute */
  public demoFriend(): void {
    if (demo !== null) demo += 5;
    tell();
  }
  /** Stanje denarnice, cena in minute za povabilo s strežnika. */
  public watch(f: () => void): () => void {
    subs.add(f);
    const a = app();
    if (a && demo === null) {
      if (!hooked) {
        hooked = true;
        a.onChange(tell);
      }
      void a.prices().then((p) => { if (p[ITEM]?.gems) this.price = p[ITEM].gems; tell(); }, () => undefined);
      if (this.signedIn) void lib()?.wallet?.().then(() => lib()?.invites?.(null, (d) => { this.m1 = d.m1 || this.m1; this.m2 = d.m2 || this.m2; })).then(tell, tell);
    }
    return () => void subs.delete(f);
  }
}
export const Vstopnica = new Ticket();
