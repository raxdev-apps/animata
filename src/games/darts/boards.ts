import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import klasicna from './assets/klasicna.webp';
import kolo from './assets/kolo.webp';
import modra from './assets/modra.webp';
import dvanajst from './assets/dvanajst.webp';
import lesDiff from './assets/les.webp';
import lesNor from './assets/les-nor.webp';
import deskeDiff from './assets/deske.webp';
import deskeNor from './assets/deske-nor.webp';
import dvorana from './assets/dvorana.hdr?url';
import { TAU, WheelId, WHEELS } from './dartsLogic';

/** Igralni polmer v prizoru. Modeli so narejeni z igralnim polmerom 1,70. */
export const BOARD_R = 2.05;
const K = BOARD_R / 1.7;

const load = new THREE.TextureLoader();
const tex = (url: string, srgb = true, repeat?: [number, number]): THREE.Texture => {
  const t = load.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
};

/** Odsevi prave biljardne dvorane (Poly Haven, CC0). */
export function loadHall(renderer: THREE.WebGLRenderer, done: (env: THREE.Texture) => void): void {
  const loader = new HDRLoader();
  const use = (t: THREE.DataTexture) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    const p = new THREE.PMREMGenerator(renderer);
    const rt = p.fromEquirectangular(t);
    t.dispose();
    p.dispose();
    done(rt.texture);
  };
  if (!dvorana.startsWith('data:')) return void loader.load(dvorana, use);
  // enodatotečna različica: slika je že v kodi, prenos ni potreben
  const raw = Uint8Array.from(atob(dvorana.slice(dvorana.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const r = loader.parse(raw.buffer) as unknown as { data: Uint16Array; width: number; height: number; type: THREE.TextureDataType };
  const t = new THREE.DataTexture(r.data, r.width, r.height, THREE.RGBAFormat, r.type);
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.flipY = true;
  t.needsUpdate = true;
  use(t);
}

export const wallMaterial = (): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ map: tex(deskeDiff, true, [5, 3.4]), normalMap: tex(deskeNor, false, [5, 3.4]), normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.62, metalness: 0, envMapIntensity: 0.6 });

const gold = (r = 0.24): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: 0xf0b648, roughness: r, metalness: 1, envMapIntensity: 1.5 });
const steel = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: 0xd4d7dc, roughness: 0.24, metalness: 1, envMapIntensity: 1.4 });
const lacquer = (): THREE.MeshPhysicalMaterial => new THREE.MeshPhysicalMaterial({ color: 0x0a0a0c, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });

/** Profil v enotah modela, zavrten okoli osi tarče. */
function lathe(pts: [number, number][], mat: THREE.Material, seg = 128): THREE.Mesh {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r * K, z * K)), seg);
  g.rotateX(Math.PI / 2);
  mat.side = THREE.DoubleSide;
  return new THREE.Mesh(g, mat);
}
const ring = (r: number, thick: number, z: number, mat: THREE.Material): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r * BOARD_R, thick, 8, 128), mat);
  m.position.z = z;
  return m;
};
/** Slika tarče, posneta naravnost od spredaj, se prilega vsaki ravni ploskvi. */
function project(g: THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / (2 * radius) + 0.5;
    uv[i * 2 + 1] = p.getY(i) / (2 * radius) + 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
const face = (url: string): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ map: tex(url), toneMapped: false, fog: false });

export interface Board {
  /** del, ki se vrti, in okvir, ki miruje */
  spin: THREE.Group;
  fixed: THREE.Group;
  /** višina površine na polmeru r (1 = rob igralnega polja) */
  z: (r: number) => number;
}

/** meje kolesa v igralnih polmerih */
export const INNER = 0.56;
export const POCKET = 0.795;
const FLOOR = -0.15 * K;

function crownShape(s: number): THREE.Shape {
  const h = s * 0.8;
  const sh = new THREE.Shape();
  sh.moveTo(-s / 2, -h / 2);
  sh.lineTo(s / 2, -h / 2);
  sh.lineTo(s * 0.56, h * 0.32);
  sh.lineTo(s * 0.24, -h * 0.02);
  sh.lineTo(0, h * 0.55);
  sh.lineTo(-s * 0.24, -h * 0.02);
  sh.lineTo(-s * 0.56, h * 0.32);
  sh.closePath();
  return sh;
}

function rouletteBoard(): Board {
  const spin = new THREE.Group();
  const fixed = new THREE.Group();
  const m = face(kolo);
  const g = gold();
  const lak = lacquer();
  const num = new THREE.Mesh(project(new THREE.RingGeometry(POCKET * BOARD_R, BOARD_R, 148, 1), BOARD_R), m);
  const floor = new THREE.Mesh(project(new THREE.RingGeometry(INNER * BOARD_R, POCKET * BOARD_R, 148, 1), BOARD_R), m);
  floor.position.z = FLOOR;
  spin.add(num, floor, lathe([[POCKET * 1.7, -0.15], [POCKET * 1.7, 0.002]], new THREE.MeshStandardMaterial({ color: 0x120c0c, roughness: 0.6, side: THREE.DoubleSide })));
  // pregrade med žepki
  const len = (POCKET - INNER) * BOARD_R + 0.01;
  const box = new THREE.BoxGeometry(len, 0.02, 0.172 * K);
  const frets = new THREE.InstancedMesh(box, g, 37);
  const thin = new THREE.InstancedMesh(new THREE.BoxGeometry((1 - POCKET) * BOARD_R, 0.009, 0.02), g, 37);
  const d = new THREE.Object3D();
  for (let i = 0; i < 37; i++) {
    const a = Math.PI / 2 - (i + 0.5) * (TAU / 37);
    d.rotation.z = a;
    let r = ((INNER + POCKET) / 2) * BOARD_R;
    d.position.set(Math.cos(a) * r, Math.sin(a) * r, FLOOR + 0.086 * K);
    d.updateMatrix();
    frets.setMatrixAt(i, d.matrix);
    r = ((1 + POCKET) / 2) * BOARD_R;
    d.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.002);
    d.updateMatrix();
    thin.setMatrixAt(i, d.matrix);
  }
  spin.add(frets, thin, ring(POCKET, 0.016, 0.006, g), ring(1, 0.02, 0.006, g));
  // sredina je pravi pikado: polja tečejo do trojnega obroča in bulla
  const inner = new THREE.Mesh(project(new THREE.CircleGeometry(INNER * BOARD_R, 148), BOARD_R), m);
  const wall2 = lathe([[INNER * 1.7, -0.15], [INNER * 1.7, 0]], new THREE.MeshStandardMaterial({ color: 0x120c0c, roughness: 0.6 }));
  const hair = new THREE.InstancedMesh(new THREE.BoxGeometry((INNER - 0.135) * BOARD_R, 0.0065, 0.024), g, 37);
  for (let i = 0; i < 37; i++) {
    const a = Math.PI / 2 - (i + 0.5) * (TAU / 37);
    const r = ((INNER + 0.135) / 2) * BOARD_R;
    d.rotation.z = a;
    d.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.004);
    d.updateMatrix();
    hair.setMatrixAt(i, d.matrix);
  }
  spin.add(inner, wall2, hair, ring(INNER, 0.014, 0.006, g), ring(0.475, 0.007, 0.008, g), ring(0.135, 0.008, 0.01, g), ring(0.062, 0.008, 0.01, g));

  // lesena skleda: osem kosov, letnice tečejo proti sredini
  const wood = new THREE.MeshPhysicalMaterial({ color: 0xc99f7a, map: tex(lesDiff, true, [8, 0.55]), normalMap: tex(lesNor, false, [8, 0.55]), roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.9 });
  fixed.add(lathe([[1.7085, -0.02], [1.734, 0.03], [2.159, 0.17]], wood, 192));
  fixed.add(lathe([[2.159, 0.17], [2.1675, 0.215], [2.193, 0.235], [2.27, 0.235], [2.295, 0.215]], lak, 160));
  fixed.add(lathe([[2.295, 0.2], [2.3, 0.245], [2.32, 0.26], [2.5245, 0.26], [2.55, 0.245], [2.56, 0], [2.56, -0.6]], gold(0.3), 192));
  const seam = new THREE.MeshStandardMaterial({ color: 0x24100a, roughness: 0.5 });
  const crownG = new THREE.ShapeGeometry(crownShape(0.2 * K));
  for (let k = 0; k < 8; k++) {
    const a = (TAU * k) / 8;
    const at = (o: THREE.Object3D, r: number, z: number, t: number) => {
      o.position.set(Math.cos(t) * r * BOARD_R, Math.sin(t) * r * BOARD_R, z);
      return o;
    };
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.25 * BOARD_R, 0.014, 0.02), seam);
    s.rotation.set(0, -0.32, 0);
    const sh = new THREE.Group();
    sh.add(s);
    sh.rotation.z = a + TAU / 16;
    fixed.add(at(sh, 1.142, 0.1 * K, a + TAU / 16));
    // odbijači, izmenično ležeči in stoječi
    const dia = new THREE.Mesh(new THREE.OctahedronGeometry(1), g);
    dia.scale.set(k % 2 ? 0.13 : 0.042, k % 2 ? 0.042 : 0.13, 0.05);
    dia.rotation.z = a;
    fixed.add(at(dia, 1.14, 0.1 * K, a));
    const c = new THREE.Mesh(crownG, lak);
    c.rotation.z = a + TAU / 16 - Math.PI / 2;
    fixed.add(at(c, 1.425, 0.2605 * K, a + TAU / 16));
  }
  return { spin, fixed, z: (r) => (r > 1 ? Math.min(0.26, (r - 1) * 0.55) * K : r >= POCKET || r < INNER ? 0 : FLOOR) };
}

function bristleBoard(id: WheelId): Board {
  const spin = new THREE.Group();
  const fixed = new THREE.Group();
  const R = 1.3306 * BOARD_R;
  spin.add(new THREE.Mesh(new THREE.CircleGeometry(R, 128), face(id === 'mini' ? dvanajst : id === 'blue' ? modra : klasicna)));
  const st = steel();
  const w = WHEELS[id];
  // prave žice čez sliko, da se pri bližnjem posnetku zasvetijo
  for (const r of [...new Set(w.bands.flatMap((b) => [b.r0, b.r1]))]) spin.add(ring(r, 0.0062, 0.008, st));
  for (const c of w.center) spin.add(ring(c.r, 0.008, 0.01, st));
  const n = w.order.length;
  const r0 = w.center[w.center.length - 1].r;
  const wires = new THREE.InstancedMesh(new THREE.BoxGeometry((1.018 - r0) * BOARD_R, 0.007, 0.022), st, n);
  const d = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 - ((i + 0.5) * TAU) / n;
    d.rotation.z = a;
    d.position.set((Math.cos(a) * (1.018 + r0) * BOARD_R) / 2, (Math.sin(a) * (1.018 + r0) * BOARD_R) / 2, 0.006);
    d.updateMatrix();
    wires.setMatrixAt(i, d.matrix);
  }
  spin.add(wires, lathe([[2.245, 0.012], [2.256, 0.03], [2.268, 0.02], [2.268, -0.38]], st));
  // penast ovratnik, svetlobni obroč in kovinski rob
  fixed.add(lathe([[2.272, -0.38], [2.272, 0.0], [2.3, 0.05], [2.43, 0.06], [2.45, 0.02]], new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.75, envMapIntensity: 0.7 })));
  fixed.add(lathe([[2.45, 0.02], [2.462, 0.07], [2.5, 0.075], [2.512, 0.02]], new THREE.MeshBasicMaterial({ color: 0xfff6e4, toneMapped: false, fog: false })));
  fixed.add(lathe([[2.512, -0.1], [2.514, 0.1], [2.53, 0.12], [2.59, 0.12], [2.61, 0.1], [2.61, -0.6]], new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.3, metalness: 1, envMapIntensity: 1.2 })));
  return { spin, fixed, z: (r) => (r < 1.33 ? 0 : 0.05) };
}

export const buildBoard = (id: WheelId): Board => (id === 'roulette' ? rouletteBoard() : bristleBoard(id));

/** Puščica: jeklena konica, narebren volfram, steblo in perje. Konica je v izhodišču, perje gleda proti igralcu. */
const parts: { mesh?: { tip: THREE.BufferGeometry; barrel: THREE.BufferGeometry; collar: THREE.BufferGeometry; stem: THREE.BufferGeometry; fin: THREE.BufferGeometry } } = {};
function dartParts() {
  if (parts.mesh) return parts.mesh;
  const L = (p: [number, number][], seg: number) => {
    const g = new THREE.LatheGeometry(p.map(([r, z]) => new THREE.Vector2(r, z)), seg);
    g.rotateX(Math.PI / 2);
    return g;
  };
  const b: [number, number][] = [[0.012, 0.35], [0.026, 0.38]];
  for (let z = 0.4; z < 0.78; z += 0.026) b.push([0.034, z], [0.034, z + 0.016], [0.0285, z + 0.0165], [0.0285, z + 0.0255]);
  b.push([0.034, 0.79], [0.034, 0.83], [0.027, 0.86]);
  const f = new THREE.Shape();
  f.moveTo(0, 1.08);
  f.lineTo(0.1, 1.16);
  f.lineTo(0.205, 1.3);
  f.lineTo(0.205, 1.56);
  f.quadraticCurveTo(0.2, 1.6, 0.15, 1.6);
  f.lineTo(0, 1.6);
  f.closePath();
  const fin = new THREE.ShapeGeometry(f, 6);
  const uv = fin.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 0.205, (uv.getY(i) - 1.08) / 0.52);
  fin.rotateX(Math.PI / 2);
  return (parts.mesh = {
    tip: L([[0.0005, 0], [0.011, 0.1], [0.0115, 0.36]], 12),
    barrel: L(b, 28),
    collar: L([[0.027, 0.86], [0.031, 0.862], [0.031, 0.882], [0.02, 0.885]], 24),
    stem: L([[0.02, 0.885], [0.022, 0.9], [0.017, 1], [0.019, 1.2], [0.012, 1.24]], 14),
    fin,
  });
}

export function flightTexture(hex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0, '#2a2028');
  g.addColorStop(0.24, hex);
  g.addColorStop(1, hex);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 256);
  x.fillStyle = '#fff6e4';
  x.fillRect(0, 74, 128, 12);
  // krona kluba
  x.beginPath();
  for (const [i, [px, py]] of ([[40, 52], [100, 52], [106, 24], [86, 38], [70, 16], [54, 38], [34, 24]] as const).entries()) i ? x.lineTo(px, py) : x.moveTo(px, py);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface DartSkin {
  metal: THREE.Material;
  flight: THREE.Material;
  steel: THREE.Material;
  brass: THREE.Material;
  dark: THREE.Material;
}
export function dartSkin(hex: string, allGold: boolean): DartSkin {
  return {
    metal: new THREE.MeshStandardMaterial({ color: allGold ? 0xffc24d : 0x8f9299, roughness: 0.26, metalness: 1, envMapIntensity: 1.6 }),
    flight: new THREE.MeshPhysicalMaterial({ map: flightTexture(allGold ? '#f0b83c' : hex), emissive: new THREE.Color(allGold ? '#f0b83c' : hex), emissiveIntensity: 0.28, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15, side: THREE.DoubleSide }),
    steel: steel(),
    brass: gold(0.2),
    dark: new THREE.MeshStandardMaterial({ color: 0x141418, roughness: 0.35 }),
  };
}
export function buildDart(s: DartSkin, shadow: boolean): THREE.Group {
  const p = dartParts();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(p.tip, s.steel), new THREE.Mesh(p.barrel, s.metal), new THREE.Mesh(p.collar, s.brass), new THREE.Mesh(p.stem, s.dark));
  for (let k = 0; k < 4; k++) {
    const f = new THREE.Mesh(p.fin, s.flight);
    f.rotation.z = (k * Math.PI) / 2 + Math.PI / 4;
    g.add(f);
  }
  g.traverse((o) => {
    o.castShadow = shadow;
  });
  g.scale.set(K * 1.32, K * 1.32, K * 0.98); // malenkost debelejša, da se vidi tudi na telefonu
  return g;
}
