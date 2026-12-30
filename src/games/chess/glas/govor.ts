import { applyMove, attacked, ChessMove, ChessState, genMoves, isW, kingSq } from '../chessEngine';
import type { Lang } from '../../../engine/i18n';
import { learn, mine, Slot } from './moj';

/** Razumevanje glasovnih ukazov. Prepoznavalnik vrne več različic slišanega; tu jih primerjamo s potezami, ki so v položaju sploh mogoče. */
export type Cmd = 'undo' | 'hint' | 'yes' | 'no' | 'ice' | 'shield' | 'leap' | 'swap';
export type Kind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Heard {
  text: string;
  /** figure po vrsti, kot so bile izgovorjene */
  men: Kind[];
  squares: number[];
  /** samo polovica polja: črka ali številka */
  file: number;
  rank: number;
  castle?: 'k' | 'q' | 'any';
  /** samo »mala« ali »velika« */
  wing?: 'k' | 'q';
  cmd?: Cmd;
  /** prva figura je izrečena pred poljem */
  lead: boolean;
  /** besede, ki jih ne poznamo */
  odd: string[];
}
export type Answer =
  | { do: 'play'; move: ChessMove }
  | { do: 'ask'; move: ChessMove }
  | { do: 'which'; moves: ChessMove[] }
  | { do: 'promo'; moves: ChessMove[] }
  | { do: 'no'; piece?: Kind; sq?: number; why: 'check' | 'rule' }
  | { do: 'cmd'; cmd: Cmd; squares: number[] }
  | { do: 'hold'; piece?: Kind; from?: number }
  | { do: 'what' }
  | { do: 'none' };
export interface Scene {
  s: ChessState;
  /** dovoljene poteze, s skoki kart vred */
  legal: ChessMove[];
  /** kar je bilo rečeno tik prej: figura ali polje, s katerega gre */
  held?: { piece?: Kind; from?: number };
  /** odprto vprašanje */
  open?: { move?: ChessMove; moves?: ChessMove[]; promo?: boolean };
}

const words = (s: string) => s.trim().split(/\s+/);
interface Book {
  men: Record<Kind, string[]>;
  files: string[][];
  ranks: string[][];
  cmd: Record<Cmd, string[]>;
  castle: { word: string[]; short: string[]; long: string[] };
  fill: string[];
  /** kako se izgovori, za primerjavo po zvoku */
  say: { men: Record<Kind, string>; files: string[]; ranks: string[]; to: string };
}
const BOOK: Record<Lang, Book> = {
  sl: {
    men: {
      p: words('kmet kmeta kmit kmat kmejt kmiet kmetic kmetu kmeti kmetom kmete kmec kmed pesec pesak pjesak'),
      n: words('skakac skakaca skakoc konjic kojn kojna kuonj skakacu skakacem skakaci skakace skakal skakat kakac takac skakoc konj konja konjem konji'),
      b: words('lovec lovca lovc louc louca louvec lovek lovcu lovcem lovci lovce lovac lovec tekac tekaca laufer'),
      r: words('trdnjava trdnjavo trdnavca trnjava trnjavo turn turen trden trdnjave trdnjavi trdnava trdnavo tvrdjava tvrdava top topa'),
      q: words('kraljica kraljico kralica kralico kralca kralco krajlca krajlica kraljice kraljici dama damo dame'),
      k: words('kralj kralja krajl krajla krau kralju kraljem kral krali'),
    },
    files: [words('a ah aa ankaran'), words('b be beh bej bi bled'), words('c ce ceh cej ci tse celje'), words('d de deh dej di drava'), words('e eh ee i ej evropa'), words('f ef eff fala'), words('g ge geh gej dje dzi gorica'), words('h ha hah haa hash hrastnik')],
    ranks: [words('1 ena jena ejna ana en eno ene prva jedan'), words('2 dve dvej dvi dvie dveh dva dvo druga'), words('3 tri trej tr trij trije tretja'), words('4 stiri stier stire stri sterje stirih stirje stir cetrta cetiri'), words('5 pet pejt piet pit peta'), words('6 sest sejst siest sist sist sesta ses'), words('7 sedem sedn seden sedm siedem sedma sedam'), words('8 osem osn osm vosem vosm osen uosem osma osam')],
    cmd: { undo: words('razveljavi vrni nazaj nazej'), hint: words('namig pomoc pomagaj'), yes: words('ja jo jap seveda itak da tako potrdi potrjujem pravilno drzi'), no: words('ne ni napacno preklici narobe'), ice: words('led leda zaledeni zamrzni'), shield: words('scit scita zasciti'), leap: words('skok skoci'), swap: words('menjava menjavo zamenjaj menjaj') },
    castle: { word: words('rokada rokado rokade rohada rokira rosada'), short: words('mala malo kratka kratko majhna'), long: words('velika veliko dolga dolgo') },
    fill: words('na no nu u v tja gor dol gre naj dej daj pejt pejd pojdi pojd pel pelji nesi stavi postavi postav premakn prestav vrzi vrz bo bi hocem dobro ok premakni prestavi vzame vzemi jemlje zbije iz z s od do polje figura prosim in pa gremo potem mi moj moja mojo moji poteza se'),
    say: { men: { p: 'kmet', n: 'skakac', b: 'lovec', r: 'trdnjava', q: 'kraljica', k: 'kralj' }, files: words('a be ce de e ef ge ha'), ranks: words('ena dve tri stiri pet sest sedem osem'), to: 'na' },
  },
  en: {
    men: {
      p: words('pawn pawns pond porn pon fon paun spawn prawn quan quant point corn pun'),
      n: words('knight knights night nights nite horse nigh'),
      b: words('bishop bishops bishup biship'),
      r: words('rook rooks brook ruck rock rooke castle tower'),
      q: words('queen queens quin kween clean'),
      k: words('king kings kin'),
    },
    files: [words('a ay hey i eye alpha alfa'), words('b be bee bravo'), words('c see sea si charlie'), words('d dee the day delta'), words('e he ee echo'), words('f eff ef aff foxtrot'), words('g gee ji jee j golf'), words('h age aitch each ach hotel')],
    ranks: [words('1 one won first'), words('2 two too second'), words('3 three free tree third'), words('4 four for fore fourth'), words('5 five fife hive fifth'), words('6 six sex sick sixth'), words('7 seven seventh'), words('8 eight ate eighth')],
    cmd: { undo: words('undo back takeback'), hint: words('hint help'), yes: words('yes yeah yep correct confirm right'), no: words('no nope wrong cancel'), ice: words('ice freeze'), shield: words('shield protect'), leap: words('leap jump'), swap: words('swap switch') },
    castle: { word: words('castle castles castling'), short: words('kingside short small'), long: words('queenside long big') },
    fill: words('to on takes take captures from moves move goes go my please and then square piece'),
    say: { men: { p: 'pawn', n: 'nait', b: 'bishop', r: 'ruk', q: 'kwin', k: 'king' }, files: words('ei bi si di i ef dji eich'), ranks: words('wan tu tri for faiv siks seven eit'), to: 'tu' },
  },
};

export const plain = (t: string) =>
  t
    .toLowerCase()
    .replace(/đ/g, 'dj')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/(\d)(?=\d)/g, '$1 ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** cena zamenjave glasov, ki si jih mikrofon najraje pomeša */
const NEAR = ['bdgptk', 'csz', 'mn', 'fvs', 'aeo', 'eij', 'iu', 'ou', 'lrj', 'hk'];
const swapCost = (a: string, b: string) => (a === b ? 0 : NEAR.some((g) => g.includes(a) && g.includes(b)) ? 0.45 : 1);
export function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i * 0.8);
  for (let i = 1; i <= a.length; i++) {
    const next = [i * 0.8];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 0.8, next[j - 1] + 0.8, row[j - 1] + swapCost(a[i - 1], b[j - 1]));
    row = next;
  }
  return row[b.length] / Math.max(a.length, b.length, 1);
}

/** knjiga besed skupaj s tem, kar se je igra naučila od igralca */
const own = (lang: Lang, s: Slot, base: string[]) => {
  const m = mine(lang, s);
  return m.length ? [...base, ...m] : base;
};
function book(lang: Lang): Book {
  const k = BOOK[lang];
  return {
    ...k,
    men: Object.fromEntries((Object.entries(k.men) as [Kind, string[]][]).map(([p, l]) => [p, own(lang, `m${p}`, l)])) as Book['men'],
    files: k.files.map((l, i) => own(lang, `f${i}`, l)),
    ranks: k.ranks.map((l, i) => own(lang, `r${i}`, l)),
  };
}

export function read(text: string, lang: Lang): Heard {
  const k = book(lang);
  const t = plain(text).split(' ').filter(Boolean);
  const h: Heard = { text, men: [], squares: [], file: -1, rank: -1, lead: false, odd: [] };
  const idx = (list: string[][], w: string) => list.findIndex((l) => l.includes(w));
  const man = (w: string): Kind | undefined => {
    const all = Object.entries(k.men) as [Kind, string[]][];
    const hit = all.find(([, l]) => l.includes(w));
    if (hit) return hit[0];
    if (w.length < 4) return undefined;
    // podobna beseda, a samo, če je ena figura očitno najbližja
    const best = all.map(([p, l]) => [p, Math.min(...l.filter((x) => !['tekac', 'kakac', 'takac', 'skakoc'].includes(x)).map((x) => apart(w, x)))] as [Kind, number]).sort((a, b) => a[1] - b[1]);
    return best[0][1] < 0.3 && best[1][1] - best[0][1] > 0.08 ? best[0][0] : undefined;
  };
  let short = false;
  let long = false;
  let castle = false;
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    const f = idx(k.files, w);
    const r = t[i + 1] === undefined ? -1 : idx(k.ranks, t[i + 1]);
    if (f >= 0 && r >= 0) {
      if (h.men.length && !h.squares.length) h.lead = true;
      h.squares.push(r * 8 + f);
      i++;
      continue;
    }
    // zlepljeno: »naef«, »nae«, »befour«
    const glued = w.length > 2 && r >= 0 && w.startsWith(k.say.to) ? idx(k.files, w.slice(k.say.to.length)) : -1;
    if (glued >= 0) {
      if (h.men.length && !h.squares.length) h.lead = true;
      h.squares.push(r * 8 + glued);
      i++;
      continue;
    }
    if (lang === 'en' && w === 'before') {
      h.squares.push(25);
      if (h.men.length) h.lead = true;
      continue;
    }
    if (k.castle.short.includes(w)) {
      short = true;
      continue;
    }
    if (k.castle.long.includes(w)) {
      long = true;
      continue;
    }
    if (k.castle.word.includes(w) && !(lang === 'en' && t.slice(i + 1).some((x, j) => idx(k.files, x) >= 0 && idx(k.ranks, t[i + 2 + j] ?? '') >= 0))) {
      castle = true;
      continue;
    }
    const c = (Object.entries(k.cmd) as [Cmd, string[]][]).find(([, l]) => l.includes(w));
    if (c) {
      h.cmd ??= c[0];
      continue;
    }
    const m = man(w);
    if (m) {
      h.men.push(m);
      continue;
    }
    if (k.fill.includes(w)) continue;
    if (f >= 0 && w.length > 0 && (w.length > 1 || t.length > 1 || lang === 'sl')) {
      h.file = f;
      continue;
    }
    const n = idx(k.ranks, w);
    if (n >= 0) {
      h.rank = n;
      continue;
    }
    h.odd.push(w);
  }
  if (short !== long) h.wing = long ? 'q' : 'k';
  if (castle) h.castle = long && !short ? 'q' : short && !long ? 'k' : 'any';
  return h;
}

const kindOf = (p: string) => p.toLowerCase() as Kind;
/** več različic iste poteze (pretvorba) je en premik */
const trips = (l: ChessMove[]) => [...new Map(l.map((m) => [m.f * 64 + m.t, m])).values()];

/** Zakaj figura tja ne more: ker je kralj v šahu, ali ker se tako ne premika. */
function whyNot(s: ChessState, piece: Kind | undefined, sq: number | undefined, from = -1): 'check' | 'rule' {
  const w = s.t === 'w';
  const bad = genMoves(s).filter((m) => (sq === undefined || m.t === sq) && (!piece || kindOf(m.p) === piece) && (from < 0 || m.f === from));
  return bad.some((m) => {
    const n = applyMove(s, m);
    return attacked(n.b, kingSq(n.b, w), !w);
  })
    ? 'check'
    : 'rule';
}

function one(h: Heard, x: Scene, lang: Lang): Answer {
  const { say } = BOOK[lang];
  const names = Object.fromEntries((Object.keys(say.men) as Kind[]).map((k) => [k, [say.men[k], say.men[k] + say.to]])) as Record<Kind, string[]>;
  const { legal, s } = x;
  const own = (sq: number) => s.b[sq] !== '.' && isW(s.b[sq]) === (s.t === 'w');
  const settle = (l: ChessMove[], become?: Kind): Answer | null => {
    const t = trips(l);
    if (!t.length) return null;
    if (t.length > 1) return { do: 'which', moves: t };
    const all = l.filter((m) => m.f === t[0].f && m.t === t[0].t);
    if (!all[0].promo) return { do: 'play', move: all[0] };
    const p = become && all.find((m) => kindOf(m.promo!) === become);
    return p ? { do: 'play', move: p } : { do: 'promo', moves: all };
  };

  // odgovor na odprto vprašanje
  if (x.open?.promo && x.open.moves && h.men.length && !h.squares.length) {
    const m = x.open.moves.find((y) => kindOf(y.promo!) === h.men[0]);
    if (m) return { do: 'play', move: m };
  }
  if (x.open?.moves && !x.open.promo && !(h.lead && h.squares.length > 1)) {
    const from = x.open.moves.filter((m) => (h.squares.length ? h.squares.includes(m.f) : (h.file < 0 || (m.f & 7) === h.file) && (h.rank < 0 || m.f >> 3 === h.rank) && (h.file >= 0 || h.rank >= 0)));
    const man = !h.squares.length && h.men.length ? x.open.moves.filter((m) => kindOf(m.p) === h.men[0]) : [];
    const got = settle(from.length ? from : man);
    if (got && got.do !== 'which') return got;
  }
  if (h.wing && !h.castle && x.open?.moves?.some((m) => m.castle)) h.castle = h.wing;
  if (h.cmd === 'yes' && x.open?.move) return { do: 'play', move: x.open.move };
  if (h.castle) {
    const l = legal.filter((m) => m.castle && (h.castle === 'any' || (h.castle === 'k') === ((m.t & 7) === 6)));
    return settle(l) ?? { do: 'no', piece: 'k', why: attacked(s.b, kingSq(s.b, s.t === 'w'), s.t !== 'w') ? 'check' : 'rule' };
  }
  if (h.cmd && !(h.men.length && h.squares.length)) return { do: 'cmd', cmd: h.cmd, squares: h.squares };
  if (h.cmd && ['ice', 'shield', 'swap'].includes(h.cmd)) return { do: 'cmd', cmd: h.cmd, squares: h.squares };

  const piece = h.men[0] ?? (h.squares.length ? x.held?.piece : undefined);
  if (h.squares.length) {
    let to = h.squares[h.squares.length - 1];
    let from = h.squares.length > 1 ? h.squares[0] : x.held?.from ?? -1;
    let l = legal.filter((m) => m.t === to && (from < 0 || m.f === from) && (!piece || kindOf(m.p) === piece));
    if (!l.length && from >= 0 && h.squares.length === 1) {
      from = -1;
      l = legal.filter((m) => m.t === to && (!piece || kindOf(m.p) === piece));
    }
    const become = h.men[1];
    if (l.length) {
      // samo polje, brez figure: po šahovskem zapisu je to kmet
      const pawns = piece ? [] : l.filter((m) => kindOf(m.p) === 'p');
      if (!piece && h.odd.length && !x.held) {
        // besede pred poljem ne poznamo: katera od možnih figur zveni najbolj podobno
        const said = h.odd.join('');
        const near = trips(l).map((m) => ({ m, c: Math.min(...names[kindOf(m.p)].map((n) => apart(said, n))) })).sort((a, b) => a.c - b.c);
        if (near.length === 1 || near[1].c - near[0].c > 0.08) return { do: 'ask', move: near[0].m };
        return near.length < 5 ? { do: 'which', moves: near.map((y) => y.m) } : { do: 'what' };
      }
      return settle(pawns.length ? pawns : l, become)!;
    }
    // »E2« ali »kmet E2«: s tega polja bo šla figura
    if (h.squares.length === 1 && own(to) && (!piece || kindOf(s.b[to]) === piece) && legal.some((m) => m.f === to)) return { do: 'hold', from: to, piece: kindOf(s.b[to]) };
    return { do: 'no', piece, sq: to, why: whyNot(s, piece, to, from) };
  }
  if (h.men.length > 1) {
    // »lovec vzame skakača«
    const l = legal.filter((m) => kindOf(m.p) === h.men[0] && m.cap && kindOf(m.cap) === h.men[1]);
    if (l.length) return settle(l)!;
  }
  if (piece && (h.file >= 0 || h.rank >= 0)) {
    const t = trips(legal.filter((m) => kindOf(m.p) === piece && (h.file < 0 || (m.t & 7) === h.file) && (h.rank < 0 || m.t >> 3 === h.rank)));
    if (t.length === 1) return { do: 'ask', move: t[0] };
    // »na a tri« se pogosto zlije v »na tri«, zato manjkajoča črka najverjetneje pomeni A
    const a = h.file < 0 ? t.filter((m) => !(m.t & 7)) : [];
    if (a.length === 1) return { do: 'ask', move: a[0] };
    return { do: 'hold', piece };
  }
  if (piece) return { do: 'hold', piece };
  if (x.held?.piece && (h.file >= 0 || h.rank >= 0)) return { do: 'what' };
  return h.odd.length ? { do: 'none' } : h.file >= 0 || h.rank >= 0 ? { do: 'what' } : { do: 'none' };
}

/** slišano kot en niz glasov: »kmet na E4« -> »kmetnaestiri« */
function sound(t: string, lang: Lang): string {
  const { say } = BOOK[lang];
  return plain(t)
    .split(' ')
    .map((w) => (/^[1-8]$/.test(w) ? say.ranks[+w - 1] : /^[a-h]$/.test(w) ? say.files[w.charCodeAt(0) - 97] : w))
    .join('');
}

/** Ko besede ne povedo dovolj: primerja celoten zvok z vsemi »figura na polje«. */
function bySound(texts: string[], x: Scene, lang: Lang): Answer | null {
  const { say } = BOOK[lang];
  const flat = (t: string) => sound(t, lang);
  const heard = texts.map(flat).filter((t) => t.length >= 5 && t.length < 26);
  if (!heard.length) return null;
  // možne poteze primerja tudi z igralčevo izgovorjavo, ostale samo z običajno (te služijo za primerjavo)
  const can = new Set(x.legal.map((m) => kindOf(m.p) + m.t));
  const score: { c: number; p: Kind; sq: number }[] = [];
  const near = (w: string) => Math.min(...heard.map((h, i) => (Math.abs(h.length - w.length) > 9 ? 1 : apart(h, w)) + i * 0.015));
  for (const p of ['p', 'n', 'b', 'r', 'q', 'k'] as Kind[])
    for (let sq = 0; sq < 64; sq++) {
      const f = sq & 7;
      const r = sq >> 3;
      const me = can.has(p + sq);
      const M = me ? [say.men[p], ...mine(lang, `m${p}`)] : [say.men[p]];
      const F = me ? [say.files[f], ...mine(lang, `f${f}`)] : [say.files[f]];
      const R = me ? [say.ranks[r], ...mine(lang, `r${r}`)] : [say.ranks[r]];
      let c = 1;
      for (const a of M) for (const b of F) for (const d of R) c = Math.min(c, near(a + say.to + b + d));
      score.push({ p, sq, c });
    }
  score.sort((a, b) => a.c - b.c);
  if (score[0].c > 0.27) return null;
  const move = (y: { p: Kind; sq: number }) => trips(x.legal.filter((m) => y.p === kindOf(m.p) && y.sq === m.t));
  // skoraj popolno ujemanje brez tekmeca: odigra brez vprašanja
  if (score[0].c < 0.07 && score[1].c - score[0].c > 0.08) {
    const l = move(score[0]);
    if (l.length === 1 && !l[0].promo) return { do: 'play', move: l[0] };
  }
  const fits = score.filter((y) => y.c < score[0].c + 0.07);
  const l = fits.flatMap(move);
  if (l.length === 1) return { do: 'ask', move: l[0] };
  return l.length > 1 && l.length < 4 ? { do: 'which', moves: l } : null;
}

/** poravnava: do katerega mesta v slišanem seže vsak znak pričakovanega */
export function cuts(h: string, want: string): number[] {
  const n = h.length;
  const m = want.length;
  const d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i && j ? 0 : (i + j) * 0.8)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j] + 0.8, d[i][j - 1] + 0.8, d[i - 1][j - 1] + swapCost(h[i - 1], want[j - 1]));
  const cut = new Array<number>(m + 1).fill(0);
  for (let i = n, j = m; i > 0 || j > 0; ) {
    cut[j] = Math.max(cut[j], i);
    if (i && j && Math.abs(d[i][j] - d[i - 1][j - 1] - swapCost(h[i - 1], want[j - 1])) < 1e-9) i--, j--;
    else if (j && Math.abs(d[i][j] - d[i][j - 1] - 0.8) < 1e-9) j--;
    else i--;
  }
  return cut;
}
/** Igralec je potrdil, kaj je hotel reči: zapomni si, kako je to zvenelo. Vrne, koliko novega se je naučila. */
export function teach(text: string, piece: Kind, sq: number, lang: Lang): number {
  const k = BOOK[lang];
  const { say } = k;
  const h = sound(text, lang);
  const parts = [say.men[piece], say.to, say.files[sq & 7], say.ranks[sq >> 3]];
  const want = parts.join('');
  if (h.length < 5 || h.length > want.length * 1.7 || apart(h, want) > 0.52) return 0;
  const cut = cuts(h, want);
  const slots: (Slot | null)[] = [`m${piece}`, null, `f${sq & 7}`, `r${sq >> 3}`];
  const taken = (w: string, s: Slot) => {
    const lists: [Slot, string[]][] = [...(Object.keys(k.men) as Kind[]).map((p) => [`m${p}`, [...k.men[p], ...mine(lang, `m${p}`)]] as [Slot, string[]]), ...k.files.map((l, i) => [`f${i}`, [...l, ...mine(lang, `f${i}`)]] as [Slot, string[]]), ...k.ranks.map((l, i) => [`r${i}`, [...l, ...mine(lang, `r${i}`)]] as [Slot, string[]])];
    return lists.some(([q, l]) => q[0] === s[0] && (q !== s || l.includes(w)) && l.includes(w)) || k.fill.includes(w) || Object.values(k.cmd).some((l) => l.includes(w));
  };
  let at = 0;
  let from = 0;
  let got = 0;
  parts.forEach((p, i) => {
    at += p.length;
    const w = h.slice(from, cut[at]);
    from = cut[at];
    const s = slots[i];
    if (!s || w === p || w.length < (s[0] === 'm' ? 3 : 1) || w.length > p.length + 4 || /\d/.test(w) || taken(w, s)) return;
    learn(lang, s, w);
    got++;
  });
  return got;
}
/** stavki, ki skupaj zajamejo vse figure, črke in številke */
export const LESSONS: [Kind, number][] = [['p', 8], ['n', 41], ['b', 26], ['r', 59], ['q', 36], ['k', 5], ['p', 54], ['n', 23]];

const same = (a: ChessMove, b: ChessMove) => a.f === b.f && a.t === b.t;
/** texts: različice slišanega, najverjetnejša prva */
function inOne(texts: string[], x: Scene, lang: Lang): Answer {
  const list = texts.slice(0, 8).map((t) => one(read(t, lang), x, lang));
  if (!list.length) return { do: 'none' };
  const top = list[0];
  const plays = list.flatMap((a) => (a.do === 'play' ? [a.move] : []));
  if (top.do === 'play') {
    // druga ali tretja različica pravi drugače: raje vpraša, kot da premakne narobe
    const other = list.slice(1, 3).find((a) => a.do === 'play' && !same(a.move, top.move));
    return other ? { do: 'which', moves: trips([top.move, (other as { move: ChessMove }).move]) } : top;
  }
  if (top.do === 'no') return plays.length ? { do: 'ask', move: plays[0] } : top;
  if (top.do === 'cmd' || top.do === 'which' || top.do === 'promo' || top.do === 'ask') return top;
  if (plays.length) return { do: 'play', move: plays[0] };
  const good = list.find((a) => a.do === 'which' || a.do === 'promo' || a.do === 'ask');
  if (good) return good;
  if (top.do === 'hold') return bySound(texts, x, lang) ?? top;
  return bySound(texts, x, lang) ?? list.find((a) => a.do === 'no' || a.do === 'hold' || a.do === 'what') ?? top;
}
/** Najprej v izbranem jeziku, potem še v drugem: slovensko in angleško se lahko meša. */
export function understand(texts: string[], x: Scene, lang: Lang): Answer {
  const a = inOne(texts, x, lang);
  if (a.do !== 'none' && a.do !== 'what') return a;
  const b = inOne(texts, x, lang === 'sl' ? 'en' : 'sl');
  return b.do === 'play' || b.do === 'no' || b.do === 'which' || b.do === 'promo' || (b.do === 'cmd' && b.cmd !== 'no') ? b : a;
}
/** ali je vmesni rezultat že cela, nedvoumna poteza */
export const whole = (text: string, x: Scene, lang: Lang): ChessMove | null => {
  const h = read(text, lang);
  if (!h.squares.length || h.odd.length || (!h.lead && h.squares.length < 2)) return null;
  const a = one(h, x, lang);
  return a.do === 'play' ? a.move : null;
};
export const squareName = (q: number) => 'ABCDEFGH'[q & 7] + ((q >> 3) + 1);
