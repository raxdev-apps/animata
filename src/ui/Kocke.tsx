import React from 'react';

/** Skupno nalaganje RAXDEVLAB (index.html, paket v raxdev-apps/projects). Tu se samo uporablja, nikoli spreminja. */
interface Rxl { hand: boolean; part: (f: number) => void; done: () => Promise<void> }
declare global {
  interface Window { RXL?: Rxl }
}
declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements { 'rx-kocke': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & { size?: number; class?: string } }
  }
}

/** Čez odprto stran, dokler se nalaga novo okno: stran potemni, dotiki počakajo. */
export const KockeCez: React.FC = () => <div className="kocke-cez"><Kocke size={84} sredi /></div>;

/** Mali znak: osem kock. Pokaže se šele po 0,3 s, da ob kratkem čakanju ne utripne. */
export const Kocke: React.FC<{ size: number; sredi?: boolean; label?: string }> = ({ size, sredi, label }) => <rx-kocke class={sredi ? 'kocke sredi' : 'kocke'} size={size} aria-label={label} />;
