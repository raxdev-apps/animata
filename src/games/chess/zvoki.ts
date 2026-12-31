import { Snd } from '../../engine/sound';
import { bytes } from '../../engine/bytes';
import mat from './assets/checkmate.mp3?url';
import at from './assets/kamen-zvoki.json';
import kamen from './assets/kamen-zvoki.mp3?url';

let load: Promise<void> | null = null;
let call: AudioBuffer | null = null;
/** Koraki, udarci in razbijanje kamna ter glas dvorane. */
export function stoneSounds(): void {
  load ??= Promise.all([bytes(kamen).then((b) => Snd.decode(b)), bytes(mat).then((b) => Snd.decode(b))])
    .then(([k, m]) => {
      if (k) Snd.setBank(k, at);
      call = m;
      if (!k || !m) load = null;
    })
    .catch(() => {
      load = null;
    });
}
/** »Checkmate« v angleščini za vse jezike. */
export function sayMate(): void {
  if (call && Snd.isEnabled()) Snd.clip(call, 0, call.duration, 0, 1.9);
  else Snd.gong();
}
