/* RAXDEV ekonomija (mRX · RX · 💎). Trgovina, menjalnica in nakupi so v skupni /assets/rx-cloud/rx-shop.js.
   Cene morajo biti enake kot v tabeli rx_shop_items (app 'rakagame'). Oprema spremeni samo videz, nikoli igre. */
import type { Lang } from './i18n';
import kljuc from '../games/chess/assets/kljuc-p.webp';
import { Kljuci, PAKETI } from './kljuci';
import { Progress } from './progression';

interface ShopItem {
  id: string;
  gem: number;
  once?: boolean;
  days?: number;
  toggle?: boolean;
  icon: string;
  t: Record<'sl' | 'en', [string, string]>;
  wait?: Record<'sl' | 'en', string>;
  ready?: () => true | string;
  give?: () => void;
}
interface ShopApi {
  open: (k?: string) => void;
  earn: (n: number) => number;
  has: (id: string) => boolean;
  active: (id: string) => boolean;
  big: (id: string) => void;
}
interface ShopLib {
  init: (o: Record<string, unknown> & { items: ShopItem[] }) => ShopApi;
  cloudSeen: (key: string, snap: Record<string, string>) => void;
  cloudJoin: (key: string, cloud: Record<string, string>, local: Record<string, string>) => Record<string, string>;
  reread?: (key: string) => void;
}
type RxWindow = Window & { RXShop?: ShopLib; RX_ECONOMY_APP?: unknown; RX_WALLET_SRC?: string; RX_TEST?: unknown };

const svg = (b: string) => `<svg viewBox="0 0 54 54">${b}</svg>`;
let shop: ShopApi | null = null;
const listeners = new Set<() => void>();

export const RX_KEY = 'rakagame_rx1';
export const rxShopLib = (): ShopLib | undefined => (window as unknown as RxWindow).RXShop;

export function initRxShop(lang: () => Lang, say: (m: string) => void): void {
  const w = window as unknown as RxWindow;
  if (shop || !w.RXShop) return;
  w.RX_ECONOMY_APP = {
    sl: ['mRX zaslužiš z vsako odigrano partijo, za zmago več. Igra dveh na isti napravi prinese manj.', 'Ena partija porabi en ključ. Vsak dan ob polnoči dobiš 3, dodatni ključ stane 1 💎 ali en ogled oglasa. Uganke so brezplačne. Prednosti v igri ne moreš kupiti.', 'Za najvišjo stopnjo dobiš 10 💎.'],
    en: ['You earn mRX with every match you play, and more when you win. Two players on one device earn less.', 'One game uses one key. You get 3 every day at midnight, an extra key costs 1 💎 or one ad. Puzzles are free. You can’t buy an advantage.', 'The top rank gives you 10 💎.'],
  };
  try {
    shop = w.RXShop.init({
      app: 'rakagame', key: RX_KEY, lang, walletSrc: w.RX_WALLET_SRC, test: w.RX_TEST, toast: say,
      theme: { bg: '#1a120c', head: '#2a1d13', card: '#2b1f16', dim: '#3d2d20', ink: '#faf3e6', soft: '#cdb99e', acc: '#e8b95b', acci: '#1a1007', accd: '#9a6e20', ok: '#5eeaa8' },
      onChange: () => listeners.forEach((f) => f()),
      items: [
        ...(['kljuc', 'trije_kljuci'] as const).map((id) => ({
          id, gem: PAKETI[id], icon: `<img src="${new URL(kljuc, location.href).href}" alt="" style="width:100%;height:100%;object-fit:contain">`,
          t: { sl: [id === 'kljuc' ? '1 ključ' : '3 ključi', 'En ključ odklene eno partijo. Kupljeni počakajo, dokler jih ne porabiš.'], en: [id === 'kljuc' ? '1 key' : '3 keys', 'One key unlocks one game. Bought keys wait until you use them.'] } as ShopItem['t'],
          wait: { sl: '3 brezplačni vsak dan ob polnoči', en: '3 free ones every day at midnight' },
          give: () => Kljuci.dodaj(PAKETI[id]),
        })),
        { id: 'resi_niz', gem: 1, icon: svg('<path d="M28 5c3 9 14 13 14 27a15 15 0 0 1-30 0c0-7 4-11 7-14 1 4 3 6 5 6 1-6 0-12 4-19z" fill="#f59e42"/><path d="M27 26c2 5 7 7 7 13a7 7 0 0 1-14 0c0-5 5-7 7-13z" fill="#ffe39c"/>'),
          t: { sl: ['Reši niz zmag', 'Niz, ki ga je prekinil zadnji poraz, se nadaljuje.'], en: ['Save your win streak', 'The streak your last loss ended goes on.'] },
          wait: { sl: 'nov niz začneš z naslednjo zmago', en: 'your next win starts a new streak' },
          ready: () => Progress.lostStreak() >= 2 || (lang() === 'sl' ? 'Zdaj nimaš prekinjenega niza.' : 'You have no broken streak right now.'),
          give: () => Progress.restoreStreak() },
      ],
    });
  } catch (e) {
    shop = null;
    console.warn('RXShop', e);
  }
}
export const rxOn = (id: string): boolean => !!shop?.active(id);
export const rxReady = (): boolean => !!shop;
export const openRxShop = (id = 'shop'): void => shop?.open(typeof id === 'string' ? id : 'shop');
/** Odigrana partija. Vrne, koliko mRX je res dodanih (skupna trgovina omeji uro in dan). Najvišja stopnja je enkratni velik dosežek. */
export function rxMatch(mrx: number, topRank: boolean): number {
  const got = shop?.earn(mrx) ?? 0;
  if (topRank) shop?.big('najvisja_stopnja');
  return got;
}
