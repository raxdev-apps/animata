import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { bytes } from '../../engine/bytes';
import bin from './assets/vojska.bin?url';
import marmor from './assets/marmor.webp';
import marmorNor from './assets/marmor-nor.webp';
import skala from './assets/skala.webp';
import skalaNor from './assets/skala-nor.webp';

/** Kamnita vojska: vsaka figura je iz trupa, glave in rok z orožjem, da se lahko giblje in udarja. */
export type Kind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
type Part = 'telo' | 'glava' | 'roke' | 'desna' | 'leva' | 'noge';

const images = import.meta.glob<string>('./assets/[pnbrqk]-[wkn].webp', { eager: true, import: 'default', query: '?url' });

interface Piece {
  p: [number, number];
  n?: [number, number];
  u?: [number, number];
  i: [number, number];
  lo: number[];
  hi: number[];
  o: number[];
}
export interface Chunk {
  geo: THREE.BufferGeometry;
  at: THREE.Vector3;
  size: number;
}
export interface Figure extends THREE.Group {
  userData: { sq: number; kind: Kind; white: boolean; seed: number };
}
export const partOf = (f: THREE.Object3D, n: Part): THREE.Object3D | undefined => f.children.find((c) => c.name === n);

const loader = new THREE.TextureLoader();
// slike kamna: dvorana se odkrije, ko so na figurah in tleh
let vTeku = false;
const cakajo = new Set<() => void>();
THREE.DefaultLoadingManager.onStart = () => void (vTeku = true);
THREE.DefaultLoadingManager.onLoad = () => {
  vTeku = false;
  cakajo.forEach((f) => f());
  cakajo.clear();
};
/** ko so vse slike tu, najpozneje pa čez ms: slaba povezava igre ne sme zapreti */
export const slikeTu = (ms = 5000): Promise<void> =>
  new Promise((ok) => {
    if (!vTeku) return ok();
    cakajo.add(ok);
    window.setTimeout(ok, ms);
  });
export function photo(url: string, srgb = true, repeat = 0): THREE.Texture {
  const t = loader.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 6;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

export class Army {
  private parts = {} as Record<Kind, { name: Part; geo: THREE.BufferGeometry; at: THREE.Vector3 }[]>;
  public chunks = {} as Record<Kind, Chunk[]>;
  private skins = new Map<string, THREE.MeshStandardMaterial>();
  /** notranjost kamna, ki se pokaže ob razbitju */
  public rubble: Record<'w' | 'k', THREE.MeshStandardMaterial>;
  private shadow: boolean;

  constructor(buf: ArrayBuffer, shadow: boolean) {
    this.shadow = shadow;
    const len = new DataView(buf).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as { figure: Record<Kind, Record<Part, Piece>>; kosi: Record<Kind, Piece[]> };
    const base = 4 + len;
    const geo = (e: Piece): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      const q = new Uint16Array(buf, base + e.p[0], e.p[1]);
      const n = e.p[1] / 4;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = e.lo[k] + (q[i * 4 + k] / 65535) * (e.hi[k] - e.lo[k]);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      if (e.n) {
        const s = new Int8Array(buf, base + e.n[0], e.n[1]);
        const nor = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) nor[i * 3 + k] = s[i * 4 + k] / 127;
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      }
      if (e.u) g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(buf, base + e.u[0], e.u[1]), 2, true));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, base + e.i[0], e.i[1]), 1));
      return g;
    };
    for (const k of Object.keys(head.figure) as Kind[]) {
      this.parts[k] = (Object.keys(head.figure[k]) as Part[]).map((name) => ({ name, geo: geo(head.figure[k][name]), at: new THREE.Vector3(...head.figure[k][name].o) }));
      this.chunks[k] = head.kosi[k].map((e) => {
        const g = toCreasedNormals(geo(e), 0.7);
        // tekstura po najmočnejši smeri ploskve
        const p = g.attributes.position;
        const n = g.attributes.normal;
        const uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          const x = Math.abs(n.getX(i));
          const y = Math.abs(n.getY(i));
          const z = Math.abs(n.getZ(i));
          uv[i * 2] = (x > y && x > z ? p.getZ(i) : p.getX(i)) * 1.3;
          uv[i * 2 + 1] = (y > x && y > z ? p.getZ(i) : p.getY(i)) * 1.3;
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        const at = new THREE.Vector3(...e.o);
        return { geo: g, at, size: Math.max(...e.hi.map((h, i) => h - e.lo[i])) / 2 };
      });
    }
    const rock = (d: string, n: string, color: THREE.Color, rough: number) => new THREE.MeshStandardMaterial({ map: photo(d, true, 1), normalMap: photo(n, false, 1), color, roughness: rough, metalness: 0 });
    this.rubble = {
      w: rock(marmor, marmorNor, new THREE.Color(1.25, 1.12, 0.92), 0.85),
      k: rock(skala, skalaNor, new THREE.Color(2.4, 2.3, 2.5), 0.7),
    };
  }

  private skin(k: Kind, white: boolean): THREE.MeshStandardMaterial {
    const c = white ? 'w' : 'k';
    let m = this.skins.get(k + c);
    if (!m) {
      const u = (x: string) => images[`./assets/${k}-${x}.webp`];
      m = new THREE.MeshStandardMaterial({
        map: photo(u(c)),
        normalMap: photo(u('n'), false),
        color: white ? new THREE.Color(0.94, 0.99, 1.14) : new THREE.Color(2.1, 2.1, 2.3),
        roughness: white ? 0.72 : 0.42,
        metalness: white ? 0 : 0.05,
        envMapIntensity: white ? 0.9 : 1.5,
      });
      this.skins.set(k + c, m);
    }
    return m;
  }

  public make(piece: string): Figure {
    const white = piece === piece.toUpperCase();
    const kind = piece.toLowerCase() as Kind;
    const g = new THREE.Group() as Figure;
    const mat = this.skin(kind, white);
    for (const p of this.parts[kind]) {
      const m = new THREE.Mesh(p.geo, mat);
      m.name = p.name;
      m.position.copy(p.at);
      m.castShadow = this.shadow;
      m.receiveShadow = this.shadow;
      g.add(m);
    }
    if (kind === 'b') {
      // luč v svetilki na palici
      const l = new THREE.Mesh(LAMP, LAMP_MAT);
      const hand = partOf(g, 'desna')!;
      l.position.set(0.32 / 1.62, 2.33 / 1.62, 0.395 / 1.62).sub(hand.position);
      hand.add(l);
    }
    g.rotation.order = 'YXZ'; // najprej smer, nato nagib v tej smeri
    g.userData = { sq: -1, kind, white, seed: Math.random() * 100 };
    return g;
  }
}
const LAMP = new THREE.SphereGeometry(0.034, 10, 8);
const LAMP_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.7, 0.6), toneMapped: false });

let cache: Promise<Army> | null = null;
export const loadArmy = (shadow: boolean): Promise<Army> => (cache ??= bytes(bin).then(
  (b) => new Army(b, shadow),
  (e) => {
    cache = null; // naslednjič poskusi znova
    throw e;
  }
));
