import type { Lang } from '../../../engine/i18n';
import { Snd } from '../../../engine/sound';
import enIdx from '../assets/glas-en.json';
import enMp3 from '../assets/glas-en.mp3?url';
import slIdx from '../assets/glas-sl.json';
import slMp3 from '../assets/glas-sl.mp3?url';
import { bytes } from '../../../engine/bytes';

/** Igra govori: posnetki besed in polj, sestavljeni v stavek. Enako na vsaki napravi, brez glasov brskalnika. */
const SET: Record<Lang, { url: string; at: Record<string, number[]> }> = { sl: { url: slMp3, at: slIdx }, en: { url: enMp3, at: enIdx } };
const got: Partial<Record<Lang, Promise<AudioBuffer | null>>> = {};
let stop: (() => void) | null = null;
let until = 0;

export function loadVoice(lang: Lang): Promise<AudioBuffer | null> {
  return (got[lang] ??= bytes(SET[lang].url)
    .then((b) => Snd.decode(b))
    .then((b) => {
      if (!b) delete got[lang]; // zvok še ni odklenjen, naslednjič znova
      return b;
    })
    .catch(() => {
      delete got[lang];
      return null;
    }));
}
/** Pove zaporedje posnetkov. Obljuba se izpolni, ko utihne. */
export async function say(lang: Lang, keys: (string | undefined | null | false)[]): Promise<void> {
  hush();
  if (!Snd.isEnabled()) return;
  const me = (until = Date.now() + 8000);
  const buf = await loadVoice(lang);
  if (until !== me || !buf) {
    if (until === me) until = 0;
    return;
  }
  const parts = keys.flatMap((k) => (k && SET[lang].at[k] ? [SET[lang].at[k]] : []));
  let t = 0;
  const off = parts.map(([o, d]) => {
    const end = Snd.clip(buf, o, d + 0.03, t);
    t += d + 0.05;
    return end;
  });
  stop = () => off.forEach((f) => f());
  const mine = (until = Date.now() + t * 1000);
  await new Promise((ok) => setTimeout(ok, t * 1000));
  if (until === mine) stop = null;
}
export function hush(): void {
  stop?.();
  stop = null;
  until = 0;
}
export const speaking = (): boolean => Date.now() < until;
