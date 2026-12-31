import * as THREE from 'three';
import { createStudioRenderer, isSoftwareGl, scheduleNextFrame, StudioContext } from '../../../engine/threeUtils';
import { stoneSounds } from '../zvoki';
import { Snd } from '../../../engine/sound';
import type { Lang } from '../../../engine/i18n';
import { Army, Figure, Kind, loadArmy, partOf, photo } from '../army';
import plosca from '../assets/plosca.webp';
import marmorNor from '../assets/marmor-nor.webp';
import { GAIT, restPose, settle, Stage, stride, strike } from '../choreo';
import { flinch } from '../choreo';

/** Studio: figura na odru, za njo arhitekturni načrt, narisan iz iste figure. */
export const HIGH = 1.45; // toliko metrov meri eno polje; iz tega so vse kote na načrtu
const BOX = { w: 1.7, h: 2.1 }; // kolikor sveta zajame ena risba
const WALL = { w: 6.4, h: 4.2, z: -1.9, y: 1.62 };
const DIR = new THREE.Vector3(0.9, 0, 0.44).normalize();

const QUAD = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** normale in globina -> bele črte */
const EDGE = `
varying vec2 u; uniform sampler2D t; uniform vec2 px;
vec4 s(vec2 d){ return texture2D(t, u + d * px); }
void main(){
  vec4 c = s(vec2(0.0)); float n = 0.0; float z = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 d = i == 0 ? vec2(1.3,0.0) : i == 1 ? vec2(0.0,1.3) : i == 2 ? vec2(-1.3,0.0) : vec2(0.0,-1.3);
    vec4 q = s(d); n += length(q.rgb - c.rgb); z += abs(q.a - c.a);
  }
  float line = smoothstep(0.24, 0.8, n) * 0.6 + smoothstep(0.03, 0.1, z);
  gl_FragColor = vec4(vec3(clamp(line, 0.0, 1.0)), step(0.001, c.a));
}`;
const WALL_VS = 'varying vec2 u; varying vec3 w; void main(){ u = uv; w = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const WALL_FS = `
varying vec2 u; varying vec3 w; uniform sampler2D a; uniform sampler2D b; uniform sampler2D ink; uniform float draw; uniform float lamp;
uniform vec4 ra; uniform vec4 rb;
float grid(vec2 p, float s, float t){ vec2 g = abs(fract(p / s - 0.5) - 0.5) * s; vec2 f = fwidth(p) * t; vec2 l = 1.0 - smoothstep(f * 0.5, f * 1.5, g); return max(l.x, l.y); }
vec2 view(sampler2D t, vec4 r, vec2 p, float cut){ vec2 q = (p - r.xy) / r.zw + 0.5; if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec2(0.0); vec4 e = texture2D(t, q); return vec2(e.r * step(q.y, cut), e.a * step(q.y, cut)); }
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
void main(){
  vec2 p = (u - 0.5) * vec2(${WALL.w.toFixed(2)}, ${WALL.h.toFixed(2)});
  vec3 col = mix(vec3(0.012,0.055,0.13), vec3(0.03,0.125,0.25), smoothstep(2.9, 0.2, length(p - vec2(-0.2, 0.5))));
  col *= 0.94 + 0.1 * h(floor(p * 260.0));
  col += vec3(0.16,0.36,0.52) * (grid(p, 0.1, 1.0) * 0.10 + grid(p, 0.5, 1.2) * 0.2);
  float k = clamp(draw * 1.25, 0.0, 1.0);
  vec2 v = view(a, ra, p, k) + view(b, rb, p, clamp(draw * 1.25 - 0.12, 0.0, 1.0));
  col += vec3(0.07,0.17,0.27) * min(v.y, 1.0) * 0.55;
  vec4 t = texture2D(ink, u);
  float show = smoothstep(0.0, 0.12, draw * 1.3 - u.x);
  col = mix(col, vec3(0.78,0.91,1.0), clamp(v.x * 0.92, 0.0, 1.0));
  col = mix(col, t.rgb / max(t.a, 0.001), t.a * show);
  float l = 0.5 + 1.05 * exp(-dot(p - vec2(0.0, 0.75), p - vec2(0.0, 0.75)) * 0.24);
  gl_FragColor = vec4(col * l * lamp, 1.0);
  #include <colorspace_fragment>
}`;

interface Bit { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; size: number; life: number; rest: boolean }
interface Puff { s: THREE.Sprite; v: THREE.Vector3; t: number; max: number; size: number }
type Act = { n: 'idle' } | { n: 'walk' | 'turn' | 'hit' | 'after' | 'back'; t: number; max: number };

export class Studio3D {
  private ctx: StudioContext;
  private cam = new THREE.PerspectiveCamera(27, 1, 0.1, 60);
  private army: Army | null = null;
  private fig: Figure | null = null;
  private foe: Figure | null = null;
  private wire: THREE.Group | null = null;
  private want: { k: Kind; white: boolean } | null = null;
  private size = new THREE.Vector3(1, 1.6, 1);
  private wall: THREE.ShaderMaterial;
  private rts: THREE.WebGLRenderTarget[] = [];
  private below = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  private above = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private scan: THREE.Mesh;
  private build = 0;
  private yaw = 0.5;
  private spin = 0.35;
  private drag: { x: number; id: number } | null = null;
  private act: Act = { n: 'idle' };
  private prev = 0;
  private home = new THREE.Vector3();
  private pose = { x: 0, z: 0, parts: new Map<THREE.Object3D, THREE.Euler>() };
  private bits: Bit[] = [];
  private puffs: Puff[] = [];
  private shake = 0;
  private slow = 0;
  private lamp = 0;
  private active = true;
  private id = 0;
  private last = performance.now();
  private ro: ResizeObserver;
  private pad = { b: 0, r: 0, t: 0 };
  private dot: THREE.Texture;
  /** kaj figura ravno počne, za gumbe */
  public onReady: () => void = () => undefined;
  public onBusy: (b: boolean) => void = () => undefined;

  constructor(private box: HTMLElement, private lang: Lang) {
    stoneSounds();
    this.ctx = createStudioRenderer(box, 0x050b14, 0);
    const { scene, renderer } = this.ctx;
    renderer.localClippingEnabled = true;
    renderer.toneMappingExposure = 1.05;
    scene.environmentIntensity = 0.32;

    const key = new THREE.SpotLight(0xffe2b8, 90, 14, 0.42, 0.7, 1.7);
    key.position.set(-2.6, 4.6, 3.4);
    key.target.position.set(0, 0.7, 0);
    if (!isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.bias = -0.0003;
      key.shadow.normalBias = 0.02;
      key.shadow.radius = 4;
    }
    const rim = new THREE.SpotLight(0x7cc8ff, 70, 12, 0.6, 0.8, 1.7);
    rim.position.set(2.9, 3.1, -1.5);
    rim.target.position.set(0, 0.9, 0);
    const front = new THREE.DirectionalLight(0xbfd8ff, 0.55);
    front.position.set(2, 1.6, 5);
    scene.add(key, key.target, rim, rim.target, front);

    // načrt na steni
    const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    blank.needsUpdate = true;
    this.wall = new THREE.ShaderMaterial({
      vertexShader: WALL_VS,
      fragmentShader: WALL_FS,
      toneMapped: false,
      uniforms: { a: { value: blank }, b: { value: blank }, ink: { value: blank }, draw: { value: 0 }, lamp: { value: 0 }, ra: { value: new THREE.Vector4() }, rb: { value: new THREE.Vector4() } },
    });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(WALL.w, WALL.h), this.wall);
    sheet.position.set(0, WALL.y, WALL.z);
    scene.add(sheet);

    // oder: brušen kamen z zlatim kotomerom
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.68, 0.09, 96), new THREE.MeshStandardMaterial({ map: photo(plosca, true, 2), normalMap: photo(marmorNor, false, 2), normalScale: new THREE.Vector2(0.25, 0.25), color: new THREE.Color(0.2, 0.19, 0.19), roughness: 0.34, metalness: 0 }));
    top.position.y = -0.045;
    top.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 3.3).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: this.dial(), transparent: true, depthWrite: false, roughness: 0.3, metalness: 0.6, emissive: 0xffb54a, emissiveIntensity: 0.12, polygonOffset: true, polygonOffsetFactor: -2 }));
    ring.position.y = 0.002;
    ring.receiveShadow = true;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0b1420, roughness: 0.55, metalness: 0.1 }));
    floor.position.y = -0.09;
    floor.receiveShadow = true;
    scene.add(top, ring, floor);

    this.scan = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.5, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    scene.add(this.scan);
    this.dot = this.soft();

    void loadArmy(!isSoftwareGl).then((a) => {
      if (!this.active) return;
      this.army = a;
      if (this.want) this.show(this.want.k, this.want.white);
      this.onReady();
    });
    box.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    this.ro = new ResizeObserver(() => this.fit());
    this.ro.observe(box);
    this.fit();
    this.tick();
  }

  private soft(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  /** zlat kotomer okoli figure */
  private dial(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const x = c.getContext('2d')!;
    x.translate(512, 512);
    x.strokeStyle = '#e9b65a';
    x.fillStyle = '#e9b65a';
    for (const [r, w] of [[478, 5], [430, 2], [236, 3]]) {
      x.lineWidth = w;
      x.beginPath();
      x.arc(0, 0, r, 0, 7);
      x.stroke();
    }
    for (let i = 0; i < 180; i++) {
      x.save();
      x.rotate((i * Math.PI) / 90);
      x.lineWidth = i % 15 ? 2 : 4;
      x.beginPath();
      x.moveTo(0, -430);
      x.lineTo(0, i % 15 ? -446 : -470);
      x.stroke();
      x.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  /** Prostor, ki ga zavzame napis: spodaj na telefonu, desno na širokem zaslonu. */
  public setPad(b: number, r: number, t: number): void {
    this.pad = { b, r, t };
    this.fit();
  }
  private fit(): void {
    const w = Math.max(1, this.box.clientWidth);
    const h = Math.max(1, this.box.clientHeight);
    this.ctx.renderer.setSize(w, h, false);
    const vw = Math.max(80, w - this.pad.r);
    const vh = Math.max(80, h - this.pad.b - this.pad.t);
    // v prostem delu mora biti vidna figura z risbama na obeh straneh
    const tan = Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2));
    const tall = h > w;
    const need = tall ? Math.max(2.3 * (h / vh), 1.98 * (h / w)) : Math.max(2.3 * (h / vh), 2.72 * (h / vw));
    const dist = need / (2 * tan);
    this.cam.aspect = w / h;
    this.cam.position.set(0, 1.28, dist);
    this.cam.setViewOffset(w, h, this.pad.r / 2, (this.pad.b - this.pad.t) / 2, w, h);
    this.cam.updateProjectionMatrix();
    this.eye.copy(this.cam.position);
    if (tall !== this.tall) {
      this.tall = tall;
      if (this.fig && this.rts.length) this.compose();
    }
  }
  private tall = false;
  private eye = new THREE.Vector3();

  public show(k: Kind, white: boolean): void {
    this.want = { k, white };
    if (!this.army) return;
    const { scene } = this.ctx;
    this.clear();
    if (this.fig) scene.remove(this.fig);
    if (this.wire) {
      scene.remove(this.wire);
      this.wire.traverse((o) => (o as THREE.LineSegments).geometry?.dispose());
    }
    const f = this.army.make(white ? k.toUpperCase() : k);
    restPose(f);
    this.size.copy(new THREE.Box3().setFromObject(f).getSize(this.size));
    this.blueprint(f);
    // isti kamen, le da ga ravnina razkriva od tal navzgor
    const wire = new THREE.Group();
    f.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.clippingPlanes = [this.below];
      mat.clipShadows = true;
      m.material = mat;
    });
    for (const p of f.children as THREE.Mesh[]) {
      const l = new THREE.LineSegments(new THREE.EdgesGeometry(p.geometry, 32), new THREE.LineBasicMaterial({ color: 0x8fd6ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, clippingPlanes: [this.above] }));
      l.position.copy(p.position);
      wire.add(l);
    }
    this.fig = f;
    this.wire = wire;
    scene.add(f, wire);
    this.home.set(0, 0, 0);
    this.build = 0;
    this.yaw = 0.42;
    this.spin = 0.35;
    this.act = { n: 'idle' };
    this.onBusy(true);
  }
  public height(): number {
    return this.army ? this.size.y : 0;
  }

  /** Iz modela nariše pogled spredaj in s strani in kote. */
  private blueprint(f: Figure): void {
    const { renderer } = this.ctx;
    const old = [renderer.toneMapping, renderer.localClippingEnabled] as const;
    renderer.toneMapping = THREE.NoToneMapping;
    const tmp = new THREE.Scene();
    tmp.background = null;
    tmp.add(f);
    const mat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 n; varying float z; void main(){ n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position,1.0); z = -p.z; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec3 n; varying float z; void main(){ gl_FragColor = vec4(normalize(n) * 0.5 + 0.5, clamp(1.0 - (z - 3.0) / 4.0, 0.05, 1.0)); }',
    });
    tmp.overrideMaterial = mat;
    const cam = new THREE.OrthographicCamera(-BOX.w / 2, BOX.w / 2, BOX.h / 2, -BOX.h / 2, 0.1, 12);
    const W = 850;
    const H = 1050;
    const raw = new THREE.WebGLRenderTarget(W, H, { samples: isSoftwareGl ? 0 : 4, type: THREE.HalfFloatType });
    const edge = new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader: EDGE, uniforms: { t: { value: raw.texture }, px: { value: new THREE.Vector2(1 / W, 1 / H) } }, depthTest: false });
    const flat = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), edge);
    quad.frustumCulled = false;
    flat.add(quad);
    const mid = BOX.h / 2 - 0.12;
    const from: [THREE.Vector3, THREE.Vector3][] = [[new THREE.Vector3(0, mid, 5), new THREE.Vector3(0, mid, 0)], [new THREE.Vector3(5, mid, 0), new THREE.Vector3(0, mid, 0)]];
    renderer.setClearColor(0x000000, 0);
    this.rts.forEach((r) => r.dispose());
    this.rts = from.map(([at, to]) => {
      cam.position.copy(at);
      cam.lookAt(to);
      renderer.setRenderTarget(raw);
      renderer.clear();
      renderer.render(tmp, cam);
      const out = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, depthBuffer: false });
      renderer.setRenderTarget(out);
      renderer.clear();
      renderer.render(flat, cam);
      return out;
    });
    renderer.setRenderTarget(null);
    renderer.toneMapping = old[0];
    tmp.remove(f);
    raw.dispose();
    mat.dispose();
    edge.dispose();
    quad.geometry.dispose();

    this.compose();
  }

  /** Razporedi risbe: pokonci sta ob glavi figure, ležeče stojita ob njej. */
  private compose(): void {
    const u = this.wall.uniforms;
    u.a.value = this.rts[0].texture;
    u.b.value = this.rts[1].texture;
    const t = this.tall;
    const s = t ? 0.54 : 0.86;
    const x = t ? 0.76 : 1.12;
    const base = (t ? 1.34 : 0.42) - WALL.y;
    const y = base + (BOX.h / 2 - 0.12) * s;
    u.ra.value.set(-x, y, BOX.w * s, BOX.h * s);
    u.rb.value.set(x, y, BOX.w * s, BOX.h * s);
    (u.ink.value as THREE.Texture).dispose();
    u.ink.value = this.ink(s, base, x);
  }

  /** kote, osi in napisi na načrtu */
  private ink(s: number, base: number, X: number): THREE.Texture {
    const T = this.tall;
    const z1 = T ? 0.085 : 0.115;
    const K = 400;
    const c = document.createElement('canvas');
    c.width = WALL.w * K;
    c.height = WALL.h * K;
    const x = c.getContext('2d')!;
    x.translate(c.width / 2, c.height / 2);
    const i = this.lang === 'sl' ? 0 : 1;
    const P = (a: number, b: number): [number, number] => [a * K, -b * K];
    const line = (a: number, b: number, d: number, e: number, w = 2.4, dash: number[] = []) => {
      x.lineWidth = w;
      x.setLineDash(dash);
      x.beginPath();
      x.moveTo(...P(a, b));
      x.lineTo(...P(d, e));
      x.stroke();
      x.setLineDash([]);
    };
    const text = (t: string, a: number, b: number, size: number, al: CanvasTextAlign = 'center', turn = 0, font = '"Alegreya Sans", sans-serif', w = 700) => {
      x.save();
      x.translate(...P(a, b));
      x.rotate(turn);
      x.font = `${w} ${size * K}px ${font}`;
      x.textAlign = al;
      x.textBaseline = 'middle';
      x.fillText(t, 0, 0);
      x.restore();
    };
    const m = (v: number) => `${(v * HIGH).toFixed(2).replace('.', i ? '.' : ',')} m`;
    const arrow = (a: number, b: number, dx: number, dy: number) => {
      x.beginPath();
      x.moveTo(...P(a, b));
      x.lineTo(...P(a - dx * 0.05 - dy * 0.016, b - dy * 0.05 - dx * 0.016));
      x.lineTo(...P(a - dx * 0.05 + dy * 0.016, b - dy * 0.05 + dx * 0.016));
      x.fill();
    };
    x.strokeStyle = x.fillStyle = 'rgba(200,230,255,.92)';
    const { x: w, y: h, z: d } = this.size;
    // tla in osi
    if (T) [-X, X].forEach((o) => line(o - 0.4, base, o + 0.4, base, 3));
    else line(-2.6, base, 2.6, base, 3.4);
    x.strokeStyle = 'rgba(255,196,96,.75)';
    for (const o of [-X, X]) line(o, base - 0.12, o, base + h * s + 0.16, 2, [26, 9, 5, 9]);
    x.strokeStyle = x.fillStyle = 'rgba(255,214,140,.96)';
    // višina ob levi risbi
    const hx = T ? -X + (w * s) / 2 + 0.1 : -X - (w * s) / 2 - 0.17;
    line(hx, base, hx, base + h * s);
    line(hx + (T ? 0.04 : -0.05), base + h * s, -X, base + h * s, 1.6);
    arrow(hx, base + h * s, 0, 1);
    arrow(hx, base, 0, -1);
    text(m(h), hx + (T ? 0.065 : -0.075), base + (h * s) / 2, z1, 'center', -Math.PI / 2);
    // širina in globina pod risbama
    for (const [o, v] of [[-X, w], [X, d]]) {
      const a = o - (v * s) / 2;
      const b = o + (v * s) / 2;
      const yy = base - 0.13;
      line(a, yy, b, yy);
      line(a, base, a, yy - 0.04, 1.6);
      line(b, base, b, yy - 0.04, 1.6);
      arrow(b, yy, 1, 0);
      arrow(a, yy, -1, 0);
      text(m(v), o, yy - 0.09, z1);
    }
    x.fillStyle = 'rgba(200,230,255,.86)';
    text(['spredaj', 'front'][i], -X, base + h * s + (T ? 0.13 : 0.25), z1);
    text(['s strani', 'side'][i], X, base + h * s + (T ? 0.13 : 0.25), z1);
    x.strokeStyle = 'rgba(200,230,255,.6)';
    x.lineWidth = 3;
    x.strokeRect(-WALL.w * K * 0.5 + 40, -WALL.h * K * 0.5 + 40, WALL.w * K - 80, WALL.h * K - 80);
    const t = new THREE.CanvasTexture(c);
    t.premultiplyAlpha = true;
    t.anisotropy = 8;
    return t;
  }

  // ── življenje ──
  public walk(): void {
    if (!this.fig || this.act.n !== 'idle' || this.build < 1) return;
    this.start('walk', this.fig.userData.kind === 'n' ? 1.15 : 2.3);
    this.onBusy(true);
  }
  public attack(): void {
    if (!this.fig || !this.army || this.act.n !== 'idle' || this.build < 1) return;
    this.start('turn', 0.7);
    const f = this.fig.userData;
    this.foe = this.army.make(f.white ? 'p' : 'P');
    this.foe.rotation.y = Math.atan2(-DIR.x, -DIR.z);
    this.ctx.scene.add(this.foe);
    this.onBusy(true);
  }
  private start(n: 'walk' | 'turn' | 'hit' | 'after' | 'back', max: number): void {
    this.act = { n, t: 0, max };
    this.prev = 0;
  }
  private clear(): void {
    if (this.foe) this.ctx.scene.remove(this.foe);
    this.foe = null;
    this.bits.forEach((b) => this.ctx.scene.remove(b.m));
    this.puffs.forEach((p) => this.ctx.scene.remove(p.s));
    this.bits = [];
    this.puffs = [];
  }
  private fx: Stage = {
    dust: (x, z, n, size = 0.7) => {
      for (let i = 0; i < n && this.puffs.length < 60; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: 0xa9b6c4, transparent: true, opacity: 0, depthWrite: false }));
        const a = Math.random() * 6.28;
        s.position.set(x + Math.cos(a) * 0.3, 0.06 + Math.random() * 0.1, z + Math.sin(a) * 0.3);
        this.ctx.scene.add(s);
        this.puffs.push({ s, v: new THREE.Vector3(Math.cos(a) * (0.3 + Math.random() * 0.6), 0.15 + Math.random() * 0.3, Math.sin(a) * (0.3 + Math.random() * 0.6)), t: 0, max: 0.7 + Math.random() * 0.8, size: size * (0.45 + Math.random() * 0.6) });
      }
    },
    shake: (a) => (this.shake = Math.max(this.shake, a * 0.6)),
    flash: () => undefined,
  };
  private smash(kind: Kind): void {
    const v = this.foe;
    if (!v || !this.army) return;
    this.ctx.scene.remove(v);
    this.foe = null;
    const mat = this.army.rubble[v.userData.white ? 'w' : 'k'];
    const force = { p: 1, n: 1.1, b: 1, r: 1.35, q: 1.15, k: 1.3 }[kind];
    for (const c of this.army.chunks[v.userData.kind]) {
      const m = new THREE.Mesh(c.geo, mat);
      m.position.copy(c.at).applyQuaternion(v.quaternion).add(v.position);
      m.quaternion.copy(v.quaternion);
      m.castShadow = !isSoftwareGl;
      this.ctx.scene.add(m);
      const high = Math.min(1.2, c.at.y);
      const p = (0.4 + high * 1.2) * force;
      const r = () => (Math.random() - 0.5) * 1.5;
      this.bits.push({ m, v: new THREE.Vector3(DIR.x * p + (m.position.x - v.position.x) * 4 + r(), (0.6 + Math.random() * 1.7) * (0.4 + high), DIR.z * p + (m.position.z - v.position.z) * 4 + r()), w: new THREE.Vector3(r(), r(), r()).multiplyScalar(6), size: c.size, life: 2.4 + Math.random() * 0.8, rest: false });
    }
    this.fx.dust(v.position.x, v.position.z, 18, 1.4);
    this.shake = 0.3 * force;
    this.slow = 0.5;
    Snd.chessSmash();
    Snd.rubble();
  }

  private live(dt: number, t: number): void {
    const f = this.fig!;
    const k = f.userData.kind;
    const a = this.act;
    if (a.n === 'idle') {
      // dih, pogled okoli in rahlo premikanje rok
      restPose(f);
      f.position.copy(this.home);
      f.scale.y = 1 + Math.sin(t * 1.7) * 0.006;
      const look = Math.sin(t * 0.55) * 0.5 + Math.sin(t * 0.23 + 2) * 0.5;
      partOf(f, 'glava')?.rotation.set(Math.sin(t * 0.9) * 0.035, look * (k === 'n' ? 0.1 : 0.3), 0);
      partOf(f, 'desna')?.rotation.set(Math.sin(t * 1.7) * 0.025, 0, Math.sin(t * 0.8) * 0.02);
      partOf(f, 'leva')?.rotation.set(Math.sin(t * 1.7 + 1) * 0.025, 0, 0);
      partOf(f, 'roke')?.rotation.set(Math.sin(t * 1.7) * 0.02, 0, 0);
      return;
    }
    a.t += dt;
    const u = Math.min(1, a.t / a.max);
    const end = u >= 1;
    const g = GAIT[k];
    const side = Math.atan2(DIR.x, DIR.z);
    const START = TMP.copy(DIR).multiplyScalar(k === 'n' ? (this.tall ? -0.78 : -1.05) : -0.42);
    const foeAt = TMP2.copy(DIR).multiplyScalar(k === 'n' ? 0.62 : -0.42 + g.reach);
    if (a.n === 'walk') {
      const ry = f.rotation.y;
      stride(f, u, this.prev, k === 'n' ? 2 : 3, this.fx);
      if (k === 'q') this.yaw += f.rotation.y - ry;
      f.position.x = this.home.x;
      f.position.z = this.home.z;
      if (end) this.finish();
    } else if (a.n === 'turn') {
      const e = THREE.MathUtils.smoothstep(u, 0, 1);
      restPose(f);
      if (this.prev === 0) {
        this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
        this.from = this.yaw;
      }
      this.yaw = THREE.MathUtils.lerp(this.from, side, e);
      f.position.copy(START).multiplyScalar(e);
      if (this.foe) {
        this.foe.position.copy(foeAt);
        this.foe.scale.setScalar(Math.max(0.001, THREE.MathUtils.smoothstep(u, 0.2, 0.9)));
      }
      if (end) this.start('hit', k === 'n' ? g.walk(2) : g.wind * 1.25);
    } else if (a.n === 'hit') {
      if (this.foe) flinch(this.foe, u, t, foeAt, DIR);
      if (k === 'n') {
        const p = stride(f, u, this.prev, 2, this.fx);
        f.position.x = THREE.MathUtils.lerp(START.x, foeAt.x, p);
        f.position.z = THREE.MathUtils.lerp(START.z, foeAt.z, p);
        if (u >= 0.84) this.smash(k);
      } else strike(f, u, this.prev, START, DIR);
      if (end) {
        this.smash(k);
        this.pose = { x: f.rotation.x, z: f.rotation.z, parts: new Map(f.children.map((c) => [c, c.rotation.clone()])) };
        this.at.copy(f.position);
        this.start('after', 1.5);
      }
    } else if (a.n === 'after') {
      const e = THREE.MathUtils.smoothstep(u, 0.45, 1);
      settle(f, Math.min(1, u * 2), this.pose);
      f.position.copy(this.at).multiplyScalar(1 - e);
      if (end) this.finish();
    }
    this.prev = u;
  }
  private from = 0;
  private at = new THREE.Vector3();
  private finish(): void {
    this.act = { n: 'idle' };
    this.spin = 0.35;
    this.onBusy(false);
  }

  private tick = (): void => {
    if (!this.active) return;
    const now = performance.now();
    const raw = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.slow = Math.max(0, this.slow - raw);
    const dt = raw * (this.slow > 0 ? 0.35 : 1);
    const t = now / 1000;
    this.lamp = Math.min(1, this.lamp + raw * 1.6);
    this.wall.uniforms.lamp.value = this.lamp;
    if (this.fig && this.wire) {
      const top = this.size.y + 0.05;
      if (this.build < 1) {
        this.build = Math.min(1, this.build + raw / 1.9);
        if (this.build >= 1) {
          Snd.stoneStep(0.9);
          this.onBusy(false);
        }
      }
      const e = THREE.MathUtils.smoothstep(this.build, 0.22, 1);
      const y = e * top;
      this.below.constant = this.build >= 1 ? 99 : y;
      this.above.constant = -y;
      this.wall.uniforms.draw.value = Math.min(1, this.build * 1.35);
      this.wire.visible = this.build < 1;
      for (const l of this.wire.children) ((l as THREE.LineSegments).material as THREE.LineBasicMaterial).opacity = 0.55 * Math.min(1, this.build * 6);
      this.scan.visible = this.build < 1 && this.build > 0.2;
      this.scan.position.y = y;
      this.scan.scale.setScalar(1 + 0.1 * Math.sin(t * 9));
      if (this.build >= 1) this.live(dt, t);
      if (!this.drag && (this.act.n === 'idle' || this.act.n === 'walk')) {
        this.yaw += this.spin * raw;
        this.spin += ((this.act.n === 'walk' ? 0.12 : 0.35) - this.spin) * Math.min(1, raw * 1.4);
      }
      this.fig.rotation.y = this.yaw;
      this.wire.rotation.y = this.yaw;
    }
    this.rubble(dt);
    this.cam.position.copy(this.eye);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - raw * 1.8);
      this.cam.position.x += (Math.random() - 0.5) * this.shake * 0.2;
      this.cam.position.y += (Math.random() - 0.5) * this.shake * 0.16;
    }
    this.cam.lookAt(0, 0.98, 0);
    this.ctx.renderer.render(this.ctx.scene, this.cam);
    scheduleNextFrame(this.ctx.renderer, this.tick, (id) => (this.id = id), () => this.active);
  };
  private rubble(dt: number): void {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.ctx.scene.remove(b.m);
        this.bits.splice(i, 1);
        continue;
      }
      if (b.life < 0.6) {
        b.m.position.y -= dt * 0.6;
        continue;
      }
      if (b.rest) continue;
      b.v.y -= 9.8 * dt;
      b.m.position.addScaledVector(b.v, dt);
      const w = b.w.length();
      if (w > 0.01) b.m.quaternion.premultiply(Q.setFromAxisAngle(TMP.copy(b.w).divideScalar(w), w * dt));
      const on = Math.hypot(b.m.position.x, b.m.position.z) < 1.62;
      const low = (on ? 0 : -0.09) + b.size * 0.42;
      if (b.m.position.y < low) {
        b.m.position.y = low;
        if (Math.abs(b.v.y) < 0.5) b.rest = true;
        b.v.y *= -0.3;
        b.v.x *= 0.6;
        b.v.z *= 0.6;
        b.w.multiplyScalar(0.55);
      }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.t += dt;
      const u = p.t / p.max;
      if (u >= 1) {
        this.ctx.scene.remove(p.s);
        p.s.material.dispose();
        this.puffs.splice(i, 1);
        continue;
      }
      p.v.multiplyScalar(1 - dt * 2.4);
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.size * (0.35 + u));
      p.s.material.opacity = 0.3 * Math.min(1, u * 9) * (1 - u) * (1 - u);
    }
  }

  private down = (e: PointerEvent) => {
    this.drag = { x: e.clientX, id: e.pointerId };
  };
  private move = (e: PointerEvent) => {
    if (this.drag?.id !== e.pointerId) return;
    const dx = e.clientX - this.drag.x;
    this.drag.x = e.clientX;
    if (this.act.n !== 'idle') return;
    this.yaw += dx * 0.011;
    this.spin = THREE.MathUtils.clamp(dx * 0.6, -6, 6);
  };
  private up = (e: PointerEvent) => {
    if (this.drag?.id === e.pointerId) this.drag = null;
  };
  public dispose(): void {
    this.active = false;
    cancelAnimationFrame(this.id);
    clearTimeout(this.id);
    this.box.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    this.ro.disconnect();
    this.rts.forEach((r) => r.dispose());
    (this.wall.uniforms.ink.value as THREE.Texture).dispose();
    this.dot.dispose();
    this.ctx.dispose();
  }
}
const TMP = new THREE.Vector3();
const TMP2 = new THREE.Vector3();
const Q = new THREE.Quaternion();
