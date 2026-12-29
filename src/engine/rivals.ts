import type { Lang } from './i18n';

export type GameId = 'darts' | 'chess' | 'pool' | 'golf';

export interface Rival {
  id: string;
  sl: string;
  en: string;
  /** kratko ime na semaforju */
  slS: string;
  enS: string;
  /** tožilnik: »Izzovi ...« */
  slA: string;
  slT: string;
  enT: string;
  face: FaceSpec;
}
export interface FaceSpec {
  bg: string;
  skin: string;
  hair: string;
  style: 'bun' | 'short' | 'bald' | 'long' | 'curly' | 'mane';
  extra?: 'glasses' | 'mustache' | 'crown' | 'cap' | 'beard' | 'bow';
}

/** Vrstni red je težavnost: prvi je najlažji. */
export const RIVALS: Record<Exclude<GameId, 'golf'>, Rival[]> = {
  pool: [
    { id: 'pool1', sl: 'Špela Šus', en: 'Sally Smash', slS: 'Špela', enS: 'Sally', slA: 'Špelo', slT: 'Udari na moč in upa.', enT: 'Hits hard and hopes.', face: { bg: '#ff9d6c', skin: '#f6c9a4', hair: '#8a3b1c', style: 'bun' } },
    { id: 'pool2', sl: 'Vinko Varnost', en: 'Vince Safe', slS: 'Vinko', enS: 'Vince', slA: 'Vinka', slT: 'Redko zgreši lahek udarec.', enT: 'Rarely misses an easy one.', face: { bg: '#7cc7a4', skin: '#e9b48a', hair: '#54443a', style: 'short', extra: 'mustache' } },
    { id: 'pool3', sl: 'Mojster Kreda', en: 'Master Chalk', slS: 'Kreda', enS: 'Chalk', slA: 'Kredo', slT: 'Miza je njegov dom.', enT: 'The table is his home.', face: { bg: '#7fb0e8', skin: '#d99c70', hair: '#e8e2d8', style: 'bald', extra: 'beard' } },
  ],
  darts: [
    { id: 'rookie', sl: 'Rudi Ruleta', en: 'Rudy Roulette', slS: 'Rudi', enS: 'Rudy', slA: 'Rudija', slT: 'Meče po občutku.', enT: 'Throws on a feeling.', face: { bg: '#f7b955', skin: '#f3c19a', hair: '#c9571e', style: 'curly' } },
    { id: 'club', sl: 'Mirna Neža', en: 'Calm Nessa', slS: 'Neža', enS: 'Nessa', slA: 'Nežo', slT: 'Roka se ji nikoli ne trese.', enT: 'Her hand never shakes.', face: { bg: '#c9a6ea', skin: '#f6cfae', hair: '#33261f', style: 'long' } },
    { id: 'pro', sl: 'Baron Bull', en: 'Baron Bull', slS: 'Baron', enS: 'Baron', slA: 'Barona', slT: 'Lovi samo trojke.', enT: 'Only hunts trebles.', face: { bg: '#ef7f86', skin: '#e3a67c', hair: '#221a18', style: 'short', extra: 'glasses' } },
    { id: 'champion', sl: 'Kralj Leo', en: 'King Leo', slS: 'Leo', enS: 'Leo', slA: 'Lea', slT: 'Gostitelj kluba. Premagaj ga.', enT: 'The host of the club. Beat him.', face: { bg: '#5b3aa0', skin: '#f3b75a', hair: '#b8621b', style: 'mane', extra: 'crown' } },
  ],
  chess: [
    { id: 'chess1', sl: 'Kmet Karel', en: 'Pawn Paul', slS: 'Karel', enS: 'Paul', slA: 'Karla', slT: 'Rad menja figure.', enT: 'Loves to trade pieces.', face: { bg: '#a9c46c', skin: '#f2c39d', hair: '#7a5a34', style: 'short', extra: 'cap' } },
    { id: 'chess2', sl: 'Skaja Skakačica', en: 'Skye Knight', slS: 'Skaja', enS: 'Skye', slA: 'Skajo', slT: 'Napade, ko tega ne pričakuješ.', enT: 'Attacks when you least expect it.', face: { bg: '#f29bb7', skin: '#c98a62', hair: '#2b1d1a', style: 'bun', extra: 'bow' } },
    { id: 'chess4', sl: 'Lovka Lucija', en: 'Bishop Belle', slS: 'Lucija', enS: 'Belle', slA: 'Lucijo', slT: 'Vidi vsako diagonalo.', enT: 'Sees every diagonal.', face: { bg: '#8fb7e6', skin: '#f3cba6', hair: '#c9571e', style: 'long', extra: 'glasses' } },
    { id: 'chess3', sl: 'Velemojster Granit', en: 'Grandmaster Granite', slS: 'Granit', enS: 'Granite', slA: 'Granita', slT: 'Trd kot kamen.', enT: 'Hard as stone.', face: { bg: '#9aa3b5', skin: '#e8bd98', hair: '#c9c6c2', style: 'bald', extra: 'glasses' } },
    { id: 'chess5', sl: 'Kralj Leo', en: 'King Leo', slS: 'Leo', enS: 'Leo', slA: 'Lea', slT: 'Na tej plošči še ni izgubil krone.', enT: 'Has never lost his crown on this board.', face: { bg: '#5b3aa0', skin: '#f3b75a', hair: '#b8621b', style: 'mane', extra: 'crown' } },
  ],
};

export const rivalName = (r: Rival, lang: Lang): string => (lang === 'sl' ? r.sl : r.en);
export const rivalShort = (r: Rival, lang: Lang): string => (lang === 'sl' ? r.slS : r.enS);
