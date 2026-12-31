import * as THREE from 'three';

/** Črke in številke, vklesane v kamniti rob plošče in zapolnjene z zlatom. Na vseh štirih straneh in vedno obrnjene k igralcu. */
const CELL = 128;
const N = 4;
const SIZE = CELL * N;
const SIGNS = 'ABCDEFGH12345678';

function blur(a: Float32Array, r: number): Float32Array {
  let src = a;
  for (let pass = 0; pass < 4; pass++) {
    const out = new Float32Array(src.length);
    const [step, line] = pass % 2 ? [SIZE, 1] : [1, SIZE];
    for (let l = 0; l < SIZE; l++) {
      let sum = 0;
      for (let i = -r; i < SIZE; i++) {
        if (i + r < SIZE) sum += src[l * line + (i + r) * step];
        if (i - r - 1 >= 0) sum -= src[l * line + (i - r - 1) * step];
        if (i >= 0) out[l * line + i * step] = sum / (2 * r + 1);
      }
    }
    src = out;
  }
  return src;
}
const canvas = (px: Uint8ClampedArray): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const x = c.getContext('2d')!;
  const d = x.createImageData(SIZE, SIZE);
  d.data.set(px);
  x.putImageData(d, 0, 0);
  return c;
};

/** barva (zlato v utoru, senca okoli), relief in sij */
function carve(): Record<'col' | 'nor' | 'glow', HTMLCanvasElement> {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.font = `900 ${CELL * 0.86}px Cinzel, serif`;
  [...SIGNS].forEach((s, i) => {
    const m = x.measureText(s);
    x.fillText(s, ((i % N) + 0.5) * CELL, (Math.floor(i / N) + 0.5) * CELL + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  });
  const px = x.getImageData(0, 0, SIZE, SIZE).data;
  const mask = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] / 255;
  const cut = blur(mask, 2);
  const wide = blur(mask, 5);
  const [col, nor, glow] = [0, 0, 0].map(() => new Uint8ClampedArray(mask.length * 4));
  const h = (i: number) => -(cut[i] * 0.7 + wide[i] * 0.5);
  for (let y = 0; y < SIZE; y++)
    for (let q = 0; q < SIZE; q++) {
      const i = y * SIZE + q;
      const k = mask[i];
      const gx = h(i + (q < SIZE - 1 ? 1 : 0)) - h(i - (q ? 1 : 0));
      const gy = h(i + (y < SIZE - 1 ? SIZE : 0)) - h(i - (y ? SIZE : 0));
      const v = new THREE.Vector3(-gx * 5, gy * 5, 1).normalize();
      const shade = Math.min(1, wide[i] * 1.8) * 0.75;
      [255 * k, 196 * k, 92 * k, 255 * Math.max(k, shade)].forEach((n, j) => (col[i * 4 + j] = n));
      [v.x, v.y, v.z].forEach((n, j) => (nor[i * 4 + j] = n * 127.5 + 127.5));
      [255 * k, 176 * k, 72 * k].forEach((n, j) => (glow[i * 4 + j] = n));
      nor[i * 4 + 3] = glow[i * 4 + 3] = 255;
    }
  return { col: canvas(col), nor: canvas(nor), glow: canvas(glow) };
}

function layout(mid: number, y: number, flip: boolean, digits: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const k = flip ? -1 : 1;
  const h = 0.25;
  const put = (i: number, x: number, z: number) => {
    const u = (i % N) / N;
    const v = 1 - Math.floor(i / N) / N;
    const p = [[-h, h, 0, 1], [h, h, 1, 1], [h, -h, 1, 0], [-h, -h, 0, 0]];
    for (const j of [0, 1, 2, 0, 2, 3]) {
      const [a, b, s, t] = p[j];
      pos.push(x + a * k, y, z + b * k);
      nor.push(0, 1, 0);
      uv.push(u + s / N, v - t / N);
    }
  };
  for (let i = 0; i < 8; i++)
    for (const s of [-1, 1]) {
      if (digits) put(i + 8, s * mid, 3.5 - i);
      else put(i, i - 3.5, s * mid);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** mid: razdalja sredine roba od središča plošče, y: vrh kamna */
export function carvedSigns(mid: number, y: number): { group: THREE.Group; face: (flip: boolean) => void; digits: (on: boolean) => void } {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.34, metalness: 0.35, emissive: 0xffffff, emissiveIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  let turned = false;
  let full = true;
  const sides = [false, true].flatMap((f) => [false, true].map((d) => {
    const m = new THREE.Mesh(layout(mid, y + 0.002, f, d), mat);
    m.receiveShadow = true;
    m.renderOrder = 1;
    group.add(m);
    return m;
  }));
  const show = () => sides.forEach((m, i) => (m.visible = i > 1 === turned && (full || i % 2 === 0)));
  show();
  group.visible = false;
  const font = document.fonts?.load(`900 ${CELL}px Cinzel`, 'A1') ?? Promise.resolve([]);
  void Promise.race([font, new Promise((ok) => setTimeout(ok, 2500))]).catch(() => 0).then(() => {
    const { col, nor, glow } = carve();
    const tex = (c: HTMLCanvasElement, rgb: boolean) => {
      const t = new THREE.CanvasTexture(c);
      if (rgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
    mat.map = tex(col, true);
    mat.normalMap = tex(nor, false);
    mat.emissiveMap = tex(glow, true);
    mat.needsUpdate = true;
    group.visible = true;
  });
  return {
    group,
    face: (flip) => {
      turned = flip;
      show();
    },
    digits: (on) => {
      full = on;
      show();
    },
  };
}
