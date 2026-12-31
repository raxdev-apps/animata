import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import jama from './assets/jama.webp';
import jamaHdr from './assets/jama.hdr?url';
import marmor from './assets/marmor.webp';
import marmorNor from './assets/marmor-nor.webp';
import skala from './assets/skala.webp';
import skalaNor from './assets/skala-nor.webp';
import plosca from './assets/plosca.webp';
import zid from './assets/zid.webp';
import zidNor from './assets/zid-nor.webp';
import { photo } from './army';
import { bytes } from '../../engine/bytes';

const S = 1 / 1.62;
export const WATER = -1 * S;
/** kamniti rob okoli polj: sredina, zunanji rob in vrh */
export const RIM = { mid: 4.27, out: 4.52, top: 0.012 };

/** Odsevi jame na kamnu. */
export async function caveLight(renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const r = new HDRLoader().parse(await bytes(jamaHdr)) as unknown as { data: Uint16Array; width: number; height: number; type: THREE.TextureDataType };
  const t = new THREE.DataTexture(r.data, r.width, r.height, THREE.RGBAFormat, r.type);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.flipY = true;
  t.needsUpdate = true;
  const p = new THREE.PMREMGenerator(renderer);
  const rt = p.fromEquirectangular(t);
  t.dispose();
  p.dispose();
  return rt.texture;
}

const VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
/** Jama je izrisana vnaprej iz sredine plošče in se projicira na stene in gladino, zato ima pravo globino. */
const FRAG = /* glsl */ `
uniform sampler2D map;
uniform float time;
uniform float water;
varying vec3 vW;
void main() {
  vec3 c = vec3(0.0, ${(3 * S).toFixed(4)}, 0.0);
  vec3 d = vW - c;
  float mixw = 1.0;
  float R = ${(18.5 * S).toFixed(3)};
  if (water > 0.5) {
    // gladina: drobni valovi, odsev jame in temna globina
    vec2 q = vW.xz * 1.9;
    float a = sin(q.x * 1.7 + time * 0.9) + sin(q.y * 2.3 - time * 0.7) + sin((q.x + q.y) * 1.1 + time * 1.3) + 0.6 * sin(q.x * 5.1 - time * 1.9);
    float b = cos(q.y * 1.9 + time * 0.8) + cos(q.x * 2.1 + time * 0.6) + cos((q.x - q.y) * 1.3 - time) + 0.6 * cos(q.y * 5.7 + time * 1.6);
    vec3 n = normalize(vec3(a * 0.011, 1.0, b * 0.011));
    vec3 v = normalize(vW - cameraPosition);
    vec3 r = reflect(v, n);
    float A = dot(r.xz, r.xz);
    float B = dot(vW.xz, r.xz);
    float C = dot(vW.xz, vW.xz) - R * R;
    float k = (-B + sqrt(max(0.0, B * B - A * C))) / max(A, 1e-4);
    vec3 h = vW + r * min(k, 40.0);
    d = h - c;
    float f = 0.05 + 0.95 * pow(1.0 - max(0.0, dot(-v, n)), 4.0);
    mixw = clamp(f * 1.35 + 0.16, 0.0, 1.0);
  }
  d = normalize(d);
  vec2 uv = vec2(0.5 + atan(d.x, -d.z) / 6.2831853, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.14159265);
  vec3 col = texture2D(map, uv).rgb;
  if (water > 0.5) {
    float e = length(vW.xz);
    vec3 deep = mix(vec3(0.001, 0.010, 0.013), vec3(0.002, 0.026, 0.031), smoothstep(5.0, 11.0, e));
    col = deep + col * mixw;
    // ob bregu se gladina zlije s sliko jame
    vec3 o = normalize(vW - c);
    vec3 shore = texture2D(map, vec2(0.5 + atan(o.x, -o.z) / 6.2831853, 0.5 + asin(o.y) / 3.14159265)).rgb;
    // svetla pika na bregu bi se po ravni gladini razvlekla v črto
    float top = max(shore.r, max(shore.g, shore.b));
    shore *= min(1.0, 0.22 / max(top, 1e-3));
    col = mix(col, shore, smoothstep(R - 3.4, R - 0.3, e));
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const FIRE = /* glsl */ `
uniform float time;
uniform float seed;
varying vec2 vUv;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { return n(p) * 0.5 + n(p * 2.1) * 0.27 + n(p * 4.3) * 0.15 + n(p * 8.7) * 0.08; }
void main() {
  vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
  float t = time * 1.6 + seed;
  float w = fbm(vec2(p.x * 2.2 + seed, p.y * 2.6 - t * 1.7));
  p.x += (w - 0.5) * 0.9 * p.y;
  float body = 1.0 - abs(p.x) / (0.62 * (1.0 - p.y * 0.82) + 0.02);
  float f = clamp(body, 0.0, 1.0) * smoothstep(0.0, 0.10, p.y) * (1.25 - p.y);
  f *= 0.55 + 0.9 * fbm(vec2(p.x * 3.2, p.y * 3.4 - t * 2.6));
  float k = smoothstep(0.10, 0.75, f);
  vec3 c = mix(vec3(0.75, 0.10, 0.01), vec3(1.0, 0.47, 0.08), smoothstep(0.1, 0.45, k));
  c = mix(c, vec3(1.0, 0.86, 0.5), smoothstep(0.5, 1.0, k));
  gl_FragColor = vec4(c * k * 1.7, k);
}`;

export interface Cavern {
  group: THREE.Group;
  update: (t: number, cam: THREE.Camera) => void;
  /** pogled od zgoraj: mirna plošča brez ognja in odsevov, da se figure jasno berejo */
  plain: (on: boolean) => void;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, uv: number, seed: number, bevel = 0.02): THREE.BufferGeometry {
  // kvader s posnetimi zgornjimi robovi
  const a = w / 2;
  const b = d / 2;
  const v: number[] = [];
  const t: number[] = [];
  const r = (n: number) => Math.abs(Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453) % 1;
  const [ou, ov] = [r(1), r(2)];
  const turn = r(3) > 0.5;
  const quad = (p: number[][], n: 'y' | 'x' | 'z') => {
    const uvOf = ([px, py, pz]: number[]) => {
      const [m, k] = n === 'y' ? [px, pz] : n === 'x' ? [pz, py] : [px, py];
      return turn ? [k * uv + ou, m * uv + ov] : [m * uv + ou, k * uv + ov];
    };
    for (const i of [0, 1, 2, 0, 2, 3]) {
      v.push(p[i][0] + x, p[i][1] + y, p[i][2] + z);
      t.push(...uvOf(p[i]));
    }
  };
  const g = bevel;
  const ring = [[-a, -b], [a, -b], [a, b], [-a, b]];
  const inn = [[-a + g, -b + g], [a - g, -b + g], [a - g, b - g], [-a + g, b - g]];
  quad([[inn[3][0], 0, inn[3][1]], [inn[2][0], 0, inn[2][1]], [inn[1][0], 0, inn[1][1]], [inn[0][0], 0, inn[0][1]]], 'y');
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const n = i % 2 ? 'x' : 'z';
    quad([[ring[i][0], -g, ring[i][1]], [inn[i][0], 0, inn[i][1]], [inn[j][0], 0, inn[j][1]], [ring[j][0], -g, ring[j][1]]], n);
    quad([[ring[i][0], -h, ring[i][1]], [ring[i][0], -g, ring[i][1]], [ring[j][0], -g, ring[j][1]], [ring[j][0], -h, ring[j][1]]], n);
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  o.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2));
  o.computeVertexNormals();
  return o;
}

/** Kamni s svečkami na vodi, z odsevom pod gladino. */
function candles(): THREE.Group {
  const g = new THREE.Group();
  const stones: THREE.BufferGeometry[] = [];
  const wax: THREE.BufferGeometry[] = [];
  const fire: THREE.BufferGeometry[] = [];
  let k = 1;
  const r = () => (k = (k * 16807) % 2147483647) / 2147483647;
  const glow = new THREE.SpriteMaterial({ map: radial(), color: 0xff9a44, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 });
  const pool = new THREE.MeshBasicMaterial({ map: glow.map, color: 0xff8a34, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.42 });
  for (let c = 0; c < 16; c++) {
    const a = c * 0.3927 + r() * 0.16;
    const d = (12.4 + r() * 3.4) * S;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const q = 0.3 + r() * 0.34;
    const st = new THREE.IcosahedronGeometry(q, 2);
    const p = st.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const w = 1 + 0.16 * Math.sin(v.x * 9 + c) * Math.cos(v.z * 11 + c * 2) + 0.08 * Math.sin(v.y * 23 + v.x * 17);
      p.setXYZ(i, v.x * w, Math.min(v.y * 0.5 * w, 0.13), v.z * w);
    }
    st.computeVertexNormals();
    stones.push(st.translate(x, WATER + 0.02, z));
    const n = 3 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      const cx = x + (r() - 0.5) * q * 1.2;
      const cz = z + (r() - 0.5) * q * 1.2;
      const h = 0.08 + r() * 0.26;
      wax.push(new THREE.CylinderGeometry(0.032, 0.036, h, 9).translate(cx, WATER + 0.12 + h / 2, cz));
      for (const m of [1, -1]) {
        const f = new THREE.SphereGeometry(0.022, 8, 6).scale(1, 2.5, 1);
        fire.push(f.translate(cx, WATER + m * (0.12 + h + 0.055), cz));
      }
    }
    const s = new THREE.Sprite(glow);
    s.position.set(x, WATER + 0.38, z);
    s.scale.setScalar(1.7);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), pool);
    w.position.set(x, WATER + 0.012, z);
    g.add(s, w);
  }
  const rock = new THREE.MeshStandardMaterial({ color: 0x4a4036, roughness: 0.9, emissive: 0x2a1406, emissiveIntensity: 0.4 });
  g.add(
    new THREE.Mesh(mergeGeometries(stones), rock),
    new THREE.Mesh(mergeGeometries(wax), new THREE.MeshStandardMaterial({ color: 0xead2a0, roughness: 0.6, emissive: 0xc9752a, emissiveIntensity: 0.7 })),
    new THREE.Mesh(mergeGeometries(fire), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.9, 0.75), toneMapped: false }))
  );
  return g;
}
function radial(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,.9)');
  g.addColorStop(0.18, 'rgba(255,255,255,.38)');
  g.addColorStop(0.5, 'rgba(255,255,255,.09)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function buildCavern(shadow: boolean): Cavern {
  const group = new THREE.Group();
  const pano = photo(jama);
  pano.generateMipmaps = false;
  pano.minFilter = THREE.LinearFilter;
  pano.wrapS = THREE.RepeatWrapping;
  const mk = (water: number) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { map: { value: pano }, time: { value: 0 }, water: { value: water } }, side: water ? THREE.FrontSide : THREE.BackSide, toneMapped: false });
  const wallM = mk(0);
  const waterM = mk(1);
  // stena je blizu kapnikov ob bregu, zato se ti ob premiku kamere ne raztegnejo
  const R = 18.5 * S;
  const prof = [[R, WATER], [R * 1.02, 1.5], [R * 1.04, 4], [R * 0.98, 6.6], [R * 0.8, 8.8], [R * 0.5, 10.2], [R * 0.2, 10.8], [0.001, 10.9]].map(([r, y]) => new THREE.Vector2(r, y));
  const shell = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(40), 72), wallM);
  const lake = new THREE.Mesh(new THREE.CircleGeometry(40, 48), waterM);
  lake.rotation.x = -Math.PI / 2;
  lake.position.y = WATER;
  shell.renderOrder = lake.renderOrder = -5;
  const isles = candles();
  group.add(shell, lake, isles);

  // plošča iz brušenih kamnitih plošč
  const light: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const r = sq >> 3;
    const c = sq & 7;
    ((r + c) % 2 ? light : dark).push(box(0.988, 0.3, 0.988, c - 3.5, 0, 3.5 - r, 0.34, sq + 1, 0.018));
  }
  const slab = (d: string, n: string, color: THREE.Color, rough: number, ns: number, env = 1) =>
    new THREE.MeshStandardMaterial({ map: photo(d, true, 1), normalMap: photo(n, false, 1), normalScale: new THREE.Vector2(ns, ns), color, roughness: rough, metalness: 0, envMapIntensity: env });
  const add = (g: THREE.BufferGeometry[], m: THREE.Material) => {
    const x = new THREE.Mesh(mergeGeometries(g), m);
    x.receiveShadow = shadow;
    group.add(x);
    return x;
  };
  add(light, slab(plosca, marmorNor, new THREE.Color(1.12, 1.0, 0.8), 0.3, 0.16, 1.0));
  const darkM = slab(skala, skalaNor, new THREE.Color(1.5, 1.25, 1.2), 0.22, 0.35, 1.3);
  const darkPlain = slab(plosca, marmorNor, new THREE.Color(0.5, 0.33, 0.22), 0.8, 0.1, 0.6);
  const darkMesh = add(dark, darkM);

  // rob in stopnice do vode
  const edge: THREE.BufferGeometry[] = [];
  const steps: THREE.BufferGeometry[] = [];
  let s = 100;
  // en kamen na vrsto in linijo, da ima vsaka oznaka svojega
  const e = RIM.mid;
  const d = (RIM.out - e) * 2;
  for (const k of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      edge.push(box(0.986, 0.34, d, i - 3.5, RIM.top, k * e, 0.42, s++), box(d, 0.34, 0.986, k * e, RIM.top, i - 3.5, 0.42, s++));
    }
    for (const j of [-1, 1]) edge.push(box(d + 0.006, 0.34, d + 0.006, k * e, RIM.top, j * e, 0.42, s++));
  }
  for (let i = 0; i < 3; i++) {
    const q = RIM.out + 0.01 + 0.34 * (i + 1);
    const y = -0.17 - i * 0.17;
    const n = 7 + i;
    const w = (q * 2) / n;
    for (let j = 0; j < n; j++)
      for (const k of [-1, 1]) {
        steps.push(box(w - 0.012, 0.3, 0.42, -q + w * (j + 0.5), y, k * (q - 0.21), 0.3, s++, 0.03));
        steps.push(box(0.42, 0.3, w - 0.012, k * (q - 0.21), y, -q + w * (j + 0.5), 0.3, s++, 0.03));
      }
  }
  add(edge, slab(plosca, marmorNor, new THREE.Color(0.2, 0.175, 0.145), 0.5, 0.6)); // temnejši, da zlate oznake izstopijo
  add(steps, slab(plosca, marmorNor, new THREE.Color(0.26, 0.23, 0.18), 0.75, 0.8));

  // ognjišča v kotih
  const fires: THREE.Mesh[] = [];
  const lights: THREE.PointLight[] = [];
  const bowl = new THREE.LatheGeometry([[0.36, -0.75], [0.3, -0.55], [0.15, -0.42], [0.13, 0.3], [0.17, 0.62], [0.15, 0.7], [0.35, 0.92], [0.41, 1.04], [0.37, 1.04], [0.28, 0.96], [0.001, 0.95]].map(([r, y]) => new THREE.Vector2(r, y)), 36);
  const bowlM = slab(zid, zidNor, new THREE.Color(0.62, 0.5, 0.38), 0.8, 1);
  for (const [i, [x, z]] of ([[-5.3, -4.7], [5.3, -4.7], [-5.3, 4.7], [5.3, 4.7]] as const).entries()) {
    const b = new THREE.Mesh(bowl, bowlM);
    b.position.set(x, 0, z);
    b.castShadow = shadow;
    const f = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 1.35).translate(0, 0.62, 0),
      new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: FIRE, uniforms: { time: { value: 0 }, seed: { value: i * 7.3 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    );
    f.position.set(x, 0.95, z);
    fires.push(f);
    const l = new THREE.PointLight(0xff8f45, 11, 12, 1.8);
    l.position.set(x * 0.97, 1.75, z * 0.97);
    lights.push(l);
    group.add(b, f, l);
  }

  // mesečev snop skozi odprtino v stropu
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 4.6, 13, 40, 1, true),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(vec3(0.45, 0.62, 0.85) * e * 0.10 * smoothstep(0.0, 0.35, vUv.y), 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    })
  );
  beam.position.set(0.9, 6.4, -1.4);
  beam.rotation.set(-0.16, 0, -0.12);
  group.add(beam);

  // iskre in prah v zraku
  const N = 70;
  const pts = new Float32Array(N * 3);
  const seed = Array.from({ length: N }, () => [Math.random(), Math.random(), Math.random(), Math.random()]);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const motes = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffb066, size: 0.035, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
  motes.frustumCulled = false;
  group.add(motes);

  return {
    group,
    plain: (on) => {
      for (const o of [shell, lake, isles, beam, motes, ...fires]) o.visible = !on;
      darkMesh.material = on ? darkPlain : darkM;
    },
    update: (t, cam) => {
      waterM.uniforms.time.value = t;
      fires.forEach((f, i) => {
        (f.material as THREE.ShaderMaterial).uniforms.time.value = t;
        f.rotation.y = Math.atan2(cam.position.x - f.position.x, cam.position.z - f.position.z);
        lights[i].intensity = 10.5 + 1.9 * Math.sin(t * 9.3 + i * 2) * Math.sin(t * 5.1 + i) + 1.4 * Math.sin(t * 17 + i * 5);
      });
      for (let i = 0; i < N; i++) {
        const [a, b, c, d] = seed[i];
        const k = (t * (0.06 + d * 0.09) + a) % 1;
        const fire = i < 40;
        const h = i % 4;
        pts[i * 3] = fire ? (h % 2 ? 5.3 : -5.3) + Math.sin(t * 1.7 + a * 40) * 0.25 * k + (b - 0.5) * 0.4 : (b - 0.5) * 11;
        pts[i * 3 + 1] = fire ? 1.2 + k * 3 : 0.3 + k * 3.4;
        pts[i * 3 + 2] = fire ? (h > 1 ? 4.7 : -4.7) + Math.cos(t * 1.3 + c * 40) * 0.25 * k : (c - 0.5) * 11;
      }
      pg.attributes.position.needsUpdate = true;
    },
  };
}
