/* RAXDEV ekonomija (mRX · RX · 💎). Trgovina, menjalnica in nakupi so v skupni /assets/rx-cloud/rx-shop.js.
   Cene morajo biti enake kot v tabeli rx_shop_items (app 'rakagame'). Oprema spremeni samo videz, nikoli igre. */
import type { Lang } from './i18n';
import { CENA, Kljuci, NA_DAN } from './kljuci';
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
    sl: ['mRX zaslužiš z vsako odigrano partijo, za zmago več. Igra dveh na isti napravi prinese manj.', 'Za čarovniški šah dobiš vsak dan ob polnoči 3 ključe, dodatni 3 stanejo 3 💎. Navadni šah in uganke so brezplačni. Prednosti v igri ne moreš kupiti.', 'Za najvišjo stopnjo dobiš 10 💎.'],
    en: ['You earn mRX with every match you play, and more when you win. Two players on one device earn less.', 'You get 3 keys for wizard chess every day at midnight, 3 extra keys cost 3 💎. Classic chess and puzzles are free. You can’t buy an advantage.', 'The top rank gives you 10 💎.'],
  };
  try {
    shop = w.RXShop.init({
      app: 'rakagame', key: RX_KEY, lang, walletSrc: w.RX_WALLET_SRC, test: w.RX_TEST, toast: say,
      theme: { bg: '#1a120c', head: '#2a1d13', card: '#2b1f16', dim: '#3d2d20', ink: '#faf3e6', soft: '#cdb99e', acc: '#e8b95b', acci: '#1a1007', accd: '#9a6e20', ok: '#5eeaa8' },
      onChange: () => listeners.forEach((f) => f()),
      items: [
        { id: 'trije_kljuci', gem: CENA, icon: svg('<g fill="none" stroke="#e8b95b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="35" r="9.500"/><path d="M25 28 44 9M37 16l7 7M30 23l5 5"/></g>'),
          t: { sl: ['3 ključi za čarovniški šah', 'Ena partija porabi en ključ. Kupljeni počakajo, dokler jih ne porabiš.'], en: ['3 wizard chess keys', 'One game uses one key. Bought keys wait until you use them.'] },
          wait: { sl: '3 brezplačni vsak dan ob polnoči', en: '3 free ones every day at midnight' },
          ready: () => Kljuci.vsi < NA_DAN || (lang() === 'sl' ? 'Danes imaš še vse ključe.' : 'You still have all your keys today.'),
          give: () => Kljuci.dodaj() },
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
