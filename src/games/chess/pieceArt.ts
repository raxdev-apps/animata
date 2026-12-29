/** Lastne silhuete figur za ploščati pogled (viewBox 100 × 100). */
const BASE = 'M24 88h52a4 4 0 0 0 4-4v-3a5 5 0 0 0-5-5H25a5 5 0 0 0-5 5v3a4 4 0 0 0 4 4z';
const SHAPE: Record<string, string> = {
  p: `${BASE}M31 73h38c-2-9-9-13-10-24h3a4 4 0 0 0 0-8h-4a15 15 0 1 0-16 0h-4a4 4 0 0 0 0 8h3c-1 11-8 15-10 24z`,
  r: `${BASE}M29 73h42l-5-30h4a4 4 0 0 0 4-4V20a3 3 0 0 0-3-3h-7a3 3 0 0 0-3 3v5h-6v-5a3 3 0 0 0-3-3h-4a3 3 0 0 0-3 3v5h-6v-5a3 3 0 0 0-3-3h-7a3 3 0 0 0-3 3v19a4 4 0 0 0 4 4h4z`,
  n: `${BASE}M30 73h41c4-22 3-42-15-51l-3-9-9 9C31 28 24 40 19 49c-2 5 1 10 6 11 4 1 8-1 11-4 4-3 8-3 12-3-2 9-15 9-18 20z`,
  b: `${BASE}M32 73h36c-1-6-5-9-7-14h2a4 4 0 0 0 0-8h-1c6-5 8-12 5-19-2-5-6-9-10-13a7 7 0 1 0-14 0c-4 4-8 8-10 13-3 7-1 14 5 19h-1a4 4 0 0 0 0 8h2c-2 5-6 8-7 14z`,
  q: `${BASE}M29 73h42l8-41a5 5 0 1 0-6-1L62 45 57 24a6 6 0 1 0-14 0L38 45 27 31a5 5 0 1 0-6 1z`,
  k: `${BASE}M29 73h42l6-24c2-9-4-16-12-16-5 0-9 2-11 5v-9h5a4 4 0 0 0 0-8h-5v-5a4 4 0 0 0-8 0v5h-5a4 4 0 0 0 0 8h5v9c-2-3-6-5-11-5-8 0-14 7-12 16z`,
};
const DETAIL: Record<string, string> = {
  n: 'M42 36a3 3 0 1 0 .1 0z',
  b: 'M52 30h-4v7h-6v4h6v8h4v-8h6v-4h-6z',
};

export function drawPiece(piece: string, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  const white = piece === piece.toUpperCase();
  const t = piece.toLowerCase();
  x.scale(size / 100, size / 100);
  const p = new Path2D(SHAPE[t]);
  x.lineJoin = 'round';
  x.shadowColor = 'rgba(30,14,8,.45)';
  x.shadowBlur = size * 0.02;
  x.shadowOffsetY = size * 0.016;
  x.lineWidth = 7;
  x.strokeStyle = white ? '#3a241b' : '#f0d9b4';
  x.stroke(p);
  x.shadowColor = 'transparent';
  x.fillStyle = white ? '#fff8ea' : '#2b2029';
  x.fill(p);
  if (DETAIL[t]) {
    x.fillStyle = white ? '#3a241b' : '#f0d9b4';
    x.fill(new Path2D(DETAIL[t]));
  }
  return c;
}
