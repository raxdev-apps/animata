import { rxOn } from '../../engine/rxShop';
import * as THREE from 'three';
import { applyOffset, FitGoal, fitView, Insets } from '../../engine/fitCamera';
import { Power } from './dartsModes';
import { buzz } from '../../ui/ui';
import { Snd } from '../../engine/sound';
import {
  createStudioRenderer,
  createWalnutTexture,
  isSoftwareGl,
  scheduleNextFrame,
  StudioContext,
} from '../../engine/threeUtils';
import {
  buildWheelTexture,
  DART_FLIGHT_HEX,
  RIM,
  TAU,
  VenueId,
  VENUES,
  WheelId,
  WHEELS,
} from './dartsLogic';

export interface DartsSceneCallbacks {
  onDartImpact: (nx: number, ny: number, isAi: boolean) => void;
  /** napis polja pod merkom; prazen, ko igralec ne meri */
  label: (nx: number, ny: number) => string;
  /** ali naj bo ta met v počasnem posnetku */
  slow: (nx: number, ny: number) => boolean;
  onThrow?: () => void;
}

interface FlyingDart {
  mesh: THREE.Group;
  start: THREE.Vector3;
  end: THREE.Vector3;
  t: number;
  dur: number;
  isAi: boolean;
  playerIdx: number;
  slow: boolean;
}

interface StuckDart {
  mesh: THREE.Group;
  base: THREE.Quaternion;
  wobble: number;
  wobblePhase: number;
}

interface Spark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

/** let puščice v sekundah */
const FLIGHT = 0.26;
const BOARD_R = 2.05; // 3D scoring radius (outer rim is BOARD_R * RIM)

export class DartsScene3D {
  private studio: StudioContext;
  private camera: THREE.PerspectiveCamera;
  private wheelGroup: THREE.Group;
  private wheelFaceMesh: THREE.Mesh;
  private wheelWireGroup: THREE.Group;
  private cabinetGroup: THREE.Group;
  private aimGroup: THREE.Group;
  private aimDisc: THREE.Mesh;
  private aimEdge: THREE.Mesh;
  private impactGlow: THREE.Mesh;
  private impactGlowMat: THREE.MeshBasicMaterial;
  private keyLight: THREE.SpotLight;
  private rimLight: THREE.PointLight;
  private ambientInst: THREE.InstancedMesh;
  private ambientData: { x: number; y: number; z: number; sp: number; ph: number }[] = [];

  private callbacks: DartsSceneCallbacks;
  private wheelId: WheelId = 'roulette';
  private venueId: VenueId = 'lounge';
  private activePlayerIdx = 0;

  private rot = 0;
  private spinning = false;
  private spinSpeed = 3;
  private wind = 0; // -1..1 horizontal drift
  private locked = false;

  // Focus slow-mo state
  private focusActive = false;

  // merjenje: krog se umirja, nato začne roka drhteti
  private aim: { x: number; y: number; t: number; ticked: boolean } | null = null;
  private last = { x: 0, y: 0 };
  private swayTime = 0;
  private pace = 1;
  private hold = 0;
  private camLook = new THREE.Vector3();
  private camPos = new THREE.Vector3(0, 0, 9);
  private fov = 40;
  private offMul = 1;
  private shiver = new THREE.Quaternion();
  private powerGroup = new THREE.Group();
  private powers: Power[] = [];
  private insets: Insets = { t: 128, r: 8, b: 86, l: 8 };
  public labelEl: HTMLElement | null = null;
  private raycaster = new THREE.Raycaster();
  private boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  // Entities
  private flying: FlyingDart | null = null;
  private stuck: StuckDart[] = [];
  private sparks: Spark[] = [];
  private impactGlowAlpha = 0;
  private shake = 0;

  private wheelTextures = new Map<WheelId, THREE.CanvasTexture>();
  private active = true;
  private rafId = 0;
  private lastTs = performance.now();
  private resizeObs: ResizeObserver;
  private container: HTMLElement;
  private goal: FitGoal | null = null;
  private wallMat!: THREE.MeshStandardMaterial;

  constructor(container: HTMLElement, callbacks: DartsSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.studio = createStudioRenderer(container, VENUES.lounge.bgHex, 0.012);
    const { scene, renderer } = this.studio;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 60);
    this.camera.position.set(0, 0.15, 7.6);
    this.camera.lookAt(0, 0.05, 0);

    // Warm Golden Hour Club Lighting
    const hemi = new THREE.HemisphereLight(0xffe6c4, 0x24160e, 0.72);
    scene.add(hemi);

    this.keyLight = new THREE.SpotLight(0xffdfad, 2.9, 24, Math.PI * 0.36, 0.55, 1.1);
    this.keyLight.position.set(0, 4.6, 5.2);
    this.keyLight.target.position.set(0, 0, 0);
    if (!isSoftwareGl) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.bias = -0.0005;
    }
    scene.add(this.keyLight);
    scene.add(this.keyLight.target);

    this.rimLight = new THREE.PointLight(0xf59e42, 1.5, 16);
    this.rimLight.position.set(-4.2, -1.5, 3.8);
    scene.add(this.rimLight);

    const fillRight = new THREE.PointLight(0xffe3b3, 0.9, 15);
    fillRight.position.set(4.2, 1.6, 3.5);
    scene.add(fillRight);

    // Build Mahogany & Brass Architectural Cabinet Backdrop
    this.cabinetGroup = this.buildCabinet(renderer);
    scene.add(this.cabinetGroup);

    // Build Spinning Wheel Group
    this.wheelGroup = new THREE.Group();
    scene.add(this.wheelGroup);

    const wheelTex = this.getWheelTexture('roulette');
    const faceGeo = new THREE.CircleGeometry(BOARD_R * RIM, 72);
    const faceMat = new THREE.MeshStandardMaterial({
      map: wheelTex,
      color: 0xd9d2cd,
      roughness: 0.96,
      metalness: 0,
      envMapIntensity: 0.25,
    });
    this.wheelFaceMesh = new THREE.Mesh(faceGeo, faceMat);
    this.wheelFaceMesh.receiveShadow = !isSoftwareGl;
    this.wheelGroup.add(this.wheelFaceMesh);

    // Thick wood cylinder backing for the spinning wheel
    const woodTex = createWalnutTexture(renderer, 1);
    const bodyGeo = new THREE.CylinderGeometry(BOARD_R * RIM, BOARD_R * RIM * 1.01, 0.24, 64);
    bodyGeo.rotateX(Math.PI / 2);
    const bodyMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.35,
      metalness: 0.08,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.z = -0.125;
    bodyMesh.castShadow = !isSoftwareGl;
    this.wheelGroup.add(bodyMesh);

    // 3D Beveled Brass Rim Torus
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe6bb62,
      roughness: 0.24,
      metalness: 0.88,
    });
    const outerBrass = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R * RIM, 0.055, 16, 72), brassMat);
    outerBrass.position.z = 0.015;
    this.wheelGroup.add(outerBrass);

    const innerBrass = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R, 0.022, 12, 72), brassMat);
    innerBrass.position.z = 0.012;
    this.wheelGroup.add(innerBrass);

    // Raised 3D Wire Rings for Double/Triple/Center
    this.wheelWireGroup = new THREE.Group();
    this.wheelGroup.add(this.wheelWireGroup);
    this.rebuildWheelWires('roulette');

    // Impact glow ring
    this.impactGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.impactGlow = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.24, 32), this.impactGlowMat);
    this.impactGlow.position.z = 0.03;
    scene.add(this.impactGlow);

    // 3D Aim Reticle & Tension Ring
    this.aimGroup = new THREE.Group();
    this.aimGroup.position.z = 0.06;
    this.aimGroup.visible = false;
    scene.add(this.aimGroup);

    const flat = (hex: number, opacity: number) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity, depthWrite: false, depthTest: false });
    this.aimDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), flat(0xffffff, 0.2));
    this.aimEdge = new THREE.Mesh(new THREE.RingGeometry(0.93, 1.03, 64), flat(0xffffff, 0.95));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.022, 20), flat(0xffffff, 1));
    this.aimGroup.add(this.aimDisc, this.aimEdge, dot);
    this.aimGroup.renderOrder = 10;
    this.wheelGroup.add(this.powerGroup);

    // Floating atmospheric particles (gold dust / embers / sunset wind / snow)
    const count = isSoftwareGl ? 36 : 85;
    const pGeo = new THREE.SphereGeometry(0.028, 6, 6);
    const pMat = new THREE.MeshBasicMaterial({
      color: VENUES.lounge.particleHex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.ambientInst = new THREE.InstancedMesh(pGeo, pMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const d = {
        x: (Math.random() - 0.5) * 11,
        y: (Math.random() - 0.5) * 7,
        z: -2 + Math.random() * 6,
        sp: 0.2 + Math.random() * 0.5,
        ph: Math.random() * TAU,
      };
      this.ambientData.push(d);
      dummy.position.set(d.x, d.y, d.z);
      dummy.updateMatrix();
      this.ambientInst.setMatrixAt(i, dummy.matrix);
    }
    this.ambientInst.instanceMatrix.needsUpdate = true;
    scene.add(this.ambientInst);

    // Bind pointer events
    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);

    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);
    this.handleResize();

    this.lastTs = performance.now();
    this.tick();
  }

  private buildCabinet(renderer: THREE.WebGLRenderer): THREE.Group {
    const g = new THREE.Group();
    const walnut = createWalnutTexture(renderer, 0);
    const woodMat = new THREE.MeshStandardMaterial({ map: walnut, roughness: 0.42, metalness: 0.06 });
    const darkFeltMat = this.wallMat = new THREE.MeshStandardMaterial({ color: 0x6b2a30, roughness: 0.95, metalness: 0.02 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xdfb154, roughness: 0.28, metalness: 0.84 });

    void woodMat;
    // stena iz pokončnih desk, barvo ji da prostor
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const x = c.getContext('2d')!;
    for (let i = 0; i < 4; i++) {
      const l = 205 + ((i * 37) % 40);
      x.fillStyle = `rgb(${l},${l},${l})`;
      x.fillRect(i * 128, 0, 128, 512);
      for (let k = 0; k < 26; k++) {
        x.fillStyle = `rgba(0,0,0,${0.03 + ((k * 13) % 7) * 0.008})`;
        x.fillRect(i * 128 + ((k * 41) % 122), 0, 1 + (k % 3), 512);
      }
      x.fillStyle = 'rgba(0,0,0,.55)';
      x.fillRect(i * 128, 0, 3, 512);
      x.fillStyle = 'rgba(255,255,255,.25)';
      x.fillRect(i * 128 + 3, 0, 2, 512);
    }
    const planks = new THREE.CanvasTexture(c);
    planks.wrapS = planks.wrapT = THREE.RepeatWrapping;
    planks.repeat.set(9, 5);
    planks.colorSpace = THREE.SRGBColorSpace;
    darkFeltMat.map = planks;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(44, 30), darkFeltMat);
    back.position.z = -0.75;
    back.receiveShadow = !isSoftwareGl;
    g.add(back);

    // črn ovratnik in svetlobni obroč kot v pravih dvoranah
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(BOARD_R * 1.23, BOARD_R * 1.27, 0.42, 72), new THREE.MeshStandardMaterial({ color: 0x1c1210, roughness: 0.9 }));
    collar.rotation.x = Math.PI / 2;
    collar.position.z = -0.3;
    collar.castShadow = !isSoftwareGl;
    g.add(collar);
    const light = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R * 1.25, 0.05, 12, 96), new THREE.MeshBasicMaterial({ color: 0xfff3d6, toneMapped: false }));
    light.position.z = 0.02;
    g.add(light);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R * 1.29, 0.035, 10, 96), brassMat);
    rim.position.z = -0.08;
    g.add(rim);
    // topel sij obroča na steni
    const gc = document.createElement('canvas');
    gc.width = gc.height = 256;
    const gx = gc.getContext('2d')!;
    const gr = gx.createRadialGradient(128, 128, 40, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,226,170,.85)');
    gr.addColorStop(0.45, 'rgba(255,205,140,.35)');
    gr.addColorStop(1, 'rgba(255,190,120,0)');
    gx.fillStyle = gr;
    gx.fillRect(0, 0, 256, 256);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_R * 5.4, BOARD_R * 5.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
    glow.position.z = -0.72;
    g.add(glow);

    return g;
  }

  private getWheelTexture(id: WheelId): THREE.CanvasTexture {
    let tex = this.wheelTextures.get(id);
    if (!tex) {
      tex = buildWheelTexture(this.studio.renderer, id);
      this.wheelTextures.set(id, tex);
    }
    return tex;
  }

  private rebuildWheelWires(id: WheelId): void {
    while (this.wheelWireGroup.children.length > 0) {
      const c = this.wheelWireGroup.children[0] as THREE.Mesh;
      this.wheelWireGroup.remove(c);
      c.geometry.dispose();
    }
    const w = WHEELS[id];
    const wireMat = new THREE.MeshStandardMaterial({ color: 0xf0ca72, roughness: 0.25, metalness: 0.9 });
    const radii = [...new Set(w.bands.flatMap((b) => [b.r0, b.r1]))];
    for (const r of radii) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R * r, 0.0085, 8, 64), wireMat);
      t.position.z = 0.012;
      this.wheelWireGroup.add(t);
    }
    for (const c of w.center) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R * c.r, 0.009, 8, 48), wireMat);
      t.position.z = 0.012;
      this.wheelWireGroup.add(t);
    }
  }

  private createDartMesh(playerIdx: number): THREE.Group {
    const g = new THREE.Group();
    const flightHex = DART_FLIGHT_HEX[playerIdx % DART_FLIGHT_HEX.length];

    const steelMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ed, roughness: 0.22, metalness: 0.95 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xe4b857, roughness: 0.26, metalness: 0.88 });
    const gold = playerIdx === 0 && rxOn('zlate_puscice'); // samo videz
    const gripMat = new THREE.MeshStandardMaterial({ color: gold ? 0xffd76a : 0x261d17, roughness: 0.55, metalness: 0.35 });
    const flightMat = new THREE.MeshStandardMaterial({
      color: gold ? 0xf0c24b : flightHex,
      roughness: gold ? 0.2 : 0.32,
      metalness: gold ? 0.75 : 0.2,
      side: THREE.DoubleSide,
    });

    // Orient dart along -Z (tip at z = 0 pointing into board at -Z, flights at +Z)
    // 1. Needle tip
    const needle = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.24, 10), steelMat);
    needle.rotation.x = -Math.PI / 2;
    needle.position.z = 0.12;
    g.add(needle);

    // 2. Knurled brass barrel
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.022, 0.36, 14), brassMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = 0.41;
    g.add(barrel);

    // 3. Three recessed grip bands
    for (let i = 0; i < 3; i++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 6, 16), gripMat);
      band.position.z = 0.32 + i * 0.08;
      g.add(band);
    }

    // 4. Slim stem shaft
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.34, 10), gripMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.74;
    g.add(shaft);

    // 5. Quad-fin aerodynamic flights
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.14, 0.05);
    finShape.lineTo(0.15, 0.24);
    finShape.lineTo(0.04, 0.29);
    finShape.lineTo(0, 0.26);
    finShape.closePath();
    const finGeo = new THREE.ShapeGeometry(finShape);
    for (let k = 0; k < 4; k++) {
      const fin = new THREE.Mesh(finGeo, flightMat);
      fin.rotation.y = Math.PI / 2;
      fin.rotation.x = -Math.PI / 2;
      const holder = new THREE.Group();
      holder.rotation.z = (k * Math.PI) / 2 + Math.PI / 4;
      holder.position.z = 0.84;
      holder.add(fin);
      g.add(holder);
    }
    g.scale.set(1.75, 1.75, 1.15); // debelejša, da se vidi tudi na telefonu

    return g;
  }

  public setWheel(id: WheelId): void {
    this.wheelId = id;
    const mat = this.wheelFaceMesh.material as THREE.MeshStandardMaterial;
    mat.map = this.getWheelTexture(id);
    mat.needsUpdate = true;
    const sc = WHEELS[id].scale;
    this.wheelGroup.scale.set(sc, sc, 1);
    this.rebuildWheelWires(id);
  }

  public setVenue(id: VenueId): void {
    this.venueId = id;
    const v = VENUES[id];
    this.studio.scene.background = new THREE.Color(v.bgHex);
    this.wallMat.color.setHex(v.bgHex).multiplyScalar(1.5);
    if (this.studio.scene.fog instanceof THREE.FogExp2) {
      this.studio.scene.fog.color.setHex(v.fogHex);
    }
    this.keyLight.color.setHex(v.keyHex);
    this.rimLight.color.setHex(v.rimHex);
    (this.ambientInst.material as THREE.MeshBasicMaterial).color.setHex(v.particleHex);
  }

  public setConfig(opts: {
    spinning?: boolean;
    spinSpeed?: number;
    wind?: number;
    activePlayerIdx?: number;
    locked?: boolean;
  }): void {
    if (opts.spinning !== undefined) this.spinning = opts.spinning;
    if (opts.spinSpeed !== undefined) this.spinSpeed = opts.spinSpeed;
    if (opts.wind !== undefined) this.wind = opts.wind;
    if (opts.activePlayerIdx !== undefined) this.activePlayerIdx = opts.activePlayerIdx;
    if (opts.locked !== undefined) this.locked = opts.locked;
  }

  /** Umirjena roka velja do naslednjega meta: kolo se upočasni, krog je manjši in ne drhti. */
  public triggerFocus(): boolean {
    if (this.focusActive || this.locked) return false;
    this.focusActive = true;
    return true;
  }

  public setInsets(i: Insets): void {
    this.insets = i;
    this.handleResize();
  }

  /** Žareča polja s presenečenji. */
  public setPowers(list: Power[]): void {
    this.powers = list;
    while (this.powerGroup.children.length) {
      const m = this.powerGroup.children[0] as THREE.Mesh;
      this.powerGroup.remove(m);
      m.geometry.dispose();
    }
    const w = WHEELS[this.wheelId];
    const seg = TAU / w.order.length;
    const HEX = { x2: 0xffc22e, dart: 0x4cf0a0, freeze: 0x6fd2ff } as const;
    const TXT = { x2: '×2', dart: '+1', freeze: '❄' } as const;
    for (const pw of list) {
      const mid = Math.PI / 2 - pw.idx * seg;
      const r0 = w.center[w.center.length - 1].r;
      // številka ostane vidna, zunanji in notranji del polja pa žarita
      const numIn = WHEELS[this.wheelId].numR - 0.07;
      const numOut = WHEELS[this.wheelId].numR + 0.07;
      for (const [a, b, o] of [[r0, numIn, 0.72], [numIn, numOut, 0.42], [numOut, 1, 0.95]]) {
        const mat = new THREE.MeshBasicMaterial({ color: HEX[pw.kind], transparent: true, opacity: o, depthWrite: false });
        const m = new THREE.Mesh(new THREE.RingGeometry(BOARD_R * a, BOARD_R * b, 10, 1, mid - seg / 2, seg), mat);
        m.position.z = 0.006;
        m.userData.o = o;
        this.powerGroup.add(m);
      }
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const x = c.getContext('2d')!;
      x.fillStyle = '#2b1712';
      x.beginPath();
      x.arc(64, 64, 60, 0, TAU);
      x.fill();
      x.fillStyle = '#' + HEX[pw.kind].toString(16).padStart(6, '0');
      x.font = '800 58px Rubik, sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(TXT[pw.kind], 64, 69);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const tag = new THREE.Mesh(new THREE.CircleGeometry(0.17, 28), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      tag.position.set(Math.cos(mid) * BOARD_R * 1.05, Math.sin(mid) * BOARD_R * 1.05, 0.09);
      tag.userData.tag = true;
      this.powerGroup.add(tag);
    }
  }

  private rate(): number {
    return this.spinning ? 0.08 + this.spinSpeed * 0.08 : 0;
  }

  /** Polmer kroga, v katerega bo padla puščica, v enotah tarče. */
  private spread(t: number): number {
    const calm = this.focusActive ? 0.55 : 1;
    const min = 0.034 * calm;
    if (t < 0.8) {
      const k = 1 - t / 0.8;
      return min + 0.17 * k * k;
    }
    if (t < 1.7 || this.focusActive) return min;
    return Math.min(0.17, min + (t - 1.7) * (0.05 + VENUES[this.venueId].sway));
  }

  public isFocusActive(): boolean {
    return this.focusActive;
  }

  public clearDarts(): void {
    for (const s of this.stuck) {
      this.wheelGroup.remove(s.mesh);
    }
    this.stuck = [];
    if (this.flying) {
      this.studio.scene.remove(this.flying.mesh);
      this.flying = null;
    }
  }

  public throwAiDart(localNx: number, localNy: number, sigma: number, timingErr: number, windComp: number): void {
    if (this.flying) return;
    // Predict wheel angle at impact (flight ~0.32s)
    const flightDur = FLIGHT;
    const rate = this.rate();
    const futureRot = this.rot + rate * (flightDur + (Math.random() - 0.5) * 2 * timingErr);

    // Local wheel coords -> world board coords at impact
    const sc = WHEELS[this.wheelId].scale;
    const wx = localNx * BOARD_R * sc;
    const wy = localNy * BOARD_R * sc;
    // wheelGroup.rotation.z = -rot => rotate (wx, wy) by -futureRot
    const c = Math.cos(-futureRot);
    const s = Math.sin(-futureRot);
    let tx = wx * c - wy * s;
    let ty = wx * s + wy * c;

    // Add Gaussian inaccuracy + uncompensated wind
    const gauss = () => {
      let u = 0;
      while (!u) u = Math.random();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * Math.random());
    };
    tx += gauss() * sigma * BOARD_R * sc + this.wind * (1 - windComp) * 0.42;
    ty += gauss() * sigma * BOARD_R * sc;

    this.launchDart(tx, ty, true);
  }

  /** Kam na vrtečem se kolesu bo puščica zadela, ko prileti. */
  private landing(x: number, y: number): [number, number] {
    const r = this.rot + this.rate() * FLIGHT;
    const sc = WHEELS[this.wheelId].scale * BOARD_R;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return [(x * c - y * s) / sc, (x * s + y * c) / sc];
  }

  private launchDart(targetX: number, targetY: number, isAi: boolean, aimed?: [number, number]): void {
    const mesh = this.createDartMesh(this.activePlayerIdx);
    const end = new THREE.Vector3(targetX, targetY, 0.02);
    const hit = this.landing(targetX, targetY);
    const slow = this.callbacks.slow(...hit) || (!!aimed && this.callbacks.slow(...aimed));
    // v počasnem posnetku je puščica v sliki od prvega trenutka
    const start = slow ? new THREE.Vector3(targetX * 0.6 - 0.1, targetY * 0.6 - 0.25, this.camPos.z - 3.4) : new THREE.Vector3(targetX * 0.25, -2.2, 6.4);
    mesh.position.copy(start);
    this.studio.scene.add(mesh);
    this.flying = { mesh, start, end, t: 0, dur: FLIGHT, isAi, playerIdx: this.activePlayerIdx, slow };
    this.focusActive = false;
    this.callbacks.onThrow?.();
    if (slow) Snd.focusIn();
  }

  private screenToBoard(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.studio.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const pt = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.boardPlane, pt);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.locked || this.flying || this.aim) return;
    const pt = this.screenToBoard(e.clientX, e.clientY);
    if (!pt) return;
    // merek je nad prstom, da polje ostane vidno; pri miški je točno na kazalcu
    const up = e.pointerType === 'mouse' ? 0 : 62 / this.pxPerUnit();
    this.aim = { x: pt.x, y: pt.y + up, t: 0, ticked: false };
    this.last = { x: e.clientX, y: e.clientY };
    this.aimGroup.visible = true;
    this.container.style.cursor = 'none';
  };

  private pxPerUnit(): number {
    const h = this.container.clientHeight;
    return h / (2 * Math.tan((this.fov * Math.PI) / 360) * Math.max(1, this.camPos.z));
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.aim) return;
    // ob približanju se merek premika počasneje kot prst, zato je natančnejši
    const k = (e.pointerType === 'mouse' ? 1 : 0.8) / this.pxPerUnit();
    this.aim.x += (e.clientX - this.last.x) * k;
    this.aim.y -= (e.clientY - this.last.y) * k;
    this.last = { x: e.clientX, y: e.clientY };
  };

  private endAim(): void {
    this.aim = null;
    this.aimGroup.visible = false;
    this.container.style.cursor = '';
    if (this.labelEl) this.labelEl.style.opacity = '0';
  }

  private tremble(): [number, number] {
    const v = VENUES[this.venueId].sway * BOARD_R * (this.focusActive ? 0 : 0.6);
    return [Math.sin(this.swayTime * 2.1) * v, Math.cos(this.swayTime * 1.65) * v];
  }

  private onPointerUp = (e: PointerEvent): void => {
    const a = this.aim;
    if (!a) return;
    const [sx, sy] = this.tremble();
    const x = a.x + sx;
    const y = a.y + sy;
    const r = this.spread(a.t) * BOARD_R;
    const calm = this.focusActive;
    this.endAim();
    if (this.locked || this.flying || e.type === 'pointercancel') return;
    if (Math.hypot(x, y) > BOARD_R * 1.7) return; // potegnjeno s tarče: met je preklican
    const q = Math.sqrt(Math.random()) * r;
    const w = Math.random() * TAU;
    const drift = this.wind * 0.42 * (calm ? 0.5 : 1);
    this.launchDart(x + Math.cos(w) * q + drift, y + Math.sin(w) * q, false, this.landing(x + drift, y));
  };

  private spawnSparks(pos: THREE.Vector3, colorHex: number): void {
    const count = isSoftwareGl ? 8 : 18;
    const geo = new THREE.SphereGeometry(0.025, 6, 6);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      const a = Math.random() * TAU;
      const sp = 1.2 + Math.random() * 2.8;
      this.studio.scene.add(m);
      this.sparks.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp, 1.2 + Math.random() * 1.8),
        life: 0,
        maxLife: 0.38 + Math.random() * 0.25,
      });
    }
  }

  /** Cela tarča je vedno vidna med semaforjem in gumbom. */
  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    const R = BOARD_R * 1.31;
    const pts = Array.from({ length: 16 }, (_, i) => new THREE.Vector3(Math.cos((i / 16) * TAU) * R, Math.sin((i / 16) * TAU) * R, 0));
    const ins = this.insets;
    this.goal = fitView(pts, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.09, 0.15, 1), 40, w, h, ins);
    this.camera.updateProjectionMatrix();
    this.studio.renderer.setSize(w, h, false);
    applyOffset(this.camera, w, h, this.goal.ox, this.goal.oy);
  }

  private tick = (): void => {
    if (!this.active) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTs) / 1000);
    this.lastTs = now;

    const want = this.flying?.slow ? 0.15 : this.focusActive ? 0.3 : 1;
    this.pace += (want - this.pace) * Math.min(1, dt * 14);
    this.swayTime += dt;
    if (this.spinning) this.rot = (this.rot + this.rate() * dt * this.pace) % TAU;
    this.wheelGroup.rotation.z = -this.rot;

    // merek: velikost kroga pove, kam lahko pade puščica
    if (this.aim) {
      const a = this.aim;
      a.t += dt;
      const [sx, sy] = this.tremble();
      const x = a.x + sx;
      const y = a.y + sy;
      const r = this.spread(a.t);
      const ready = a.t >= 0.74 && r < 0.05;
      this.aimGroup.position.set(x, y, 0.08);
      const R = r * BOARD_R;
      this.aimDisc.scale.setScalar(R);
      this.aimEdge.scale.setScalar(R);
      const hex = ready ? 0x4cf0a0 : a.t < 0.8 ? 0xfff5e4 : 0xff8a5a;
      (this.aimDisc.material as THREE.MeshBasicMaterial).color.setHex(hex);
      (this.aimEdge.material as THREE.MeshBasicMaterial).color.setHex(hex);
      if (ready && !a.ticked) {
        a.ticked = true;
        buzz(9);
        Snd.heartbeat();
      }
      if (this.labelEl) {
        const v = new THREE.Vector3(x, y, 0.08).project(this.camera);
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
        const txt = this.callbacks.label(...this.landing(x + this.wind * 0.42 * (this.focusActive ? 0.5 : 1), y));
        if (this.labelEl.textContent !== txt) this.labelEl.textContent = txt;
        this.labelEl.style.opacity = '1';
        this.labelEl.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h - Math.max(26, R * this.pxPerUnit() + 14)}px)`;
      }
    }

    // presenečenja rahlo utripajo
    this.powerGroup.children.forEach((c) => {
      if (c.userData.tag) c.rotation.z = this.rot;
      else ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = c.userData.o * (0.86 + 0.14 * Math.sin(now * 0.004));
    });

    // Update flying dart
    if (this.flying) {
      const f = this.flying;
      f.t += (dt * this.pace) / f.dur;
      const u = Math.min(1, f.t);
      const pos = new THREE.Vector3().lerpVectors(f.start, f.end, u);
      pos.y += Math.sin(u * Math.PI) * 0.65; // realistic parabolic loft
      f.mesh.position.copy(pos);

      // Pitch along trajectory tangent
      const uNext = Math.min(1, u + 0.04);
      const nextPos = new THREE.Vector3().lerpVectors(f.start, f.end, uNext);
      nextPos.y += Math.sin(uNext * Math.PI) * 0.65;
      f.mesh.lookAt(nextPos.clone().add(nextPos.clone().sub(pos).negate()));

      if (u >= 1) {
        this.studio.scene.remove(f.mesh);
        // Attach dart in wheel's local frame so it spins with the wheel!
        const localPt = this.wheelGroup.worldToLocal(f.end.clone());
        f.mesh.position.set(localPt.x, localPt.y, 0.01);
        // puščica visi rahlo navzven od sredine, da se vidi, čigava je
        const wx = f.end.x / BOARD_R;
        const wy = f.end.y / BOARD_R;
        const lean = new THREE.Vector3(0.1 + wx * 0.16 + (Math.random() - 0.5) * 0.12, 0.2 + wy * 0.1 + (Math.random() - 0.5) * 0.1, 1).normalize();
        lean.applyAxisAngle(new THREE.Vector3(0, 0, 1), this.rot); // iz prostora v koordinate kolesa
        f.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), lean);
        this.wheelGroup.add(f.mesh);
        this.stuck.push({ mesh: f.mesh, base: f.mesh.quaternion.clone(), wobble: 1, wobblePhase: 0 });

        // Impact glow & sparks
        this.impactGlow.position.set(f.end.x, f.end.y, 0.04);
        this.impactGlowAlpha = 1;
        this.shake = f.slow ? 0.2 : 0.08;
        this.spawnSparks(f.end, DART_FLIGHT_HEX[f.playerIdx % DART_FLIGHT_HEX.length]);

        const nx = localPt.x / BOARD_R;
        const ny = localPt.y / BOARD_R;
        if (f.slow) {
          this.hold = 0.7;
          Snd.focusOut();
        }
        const wasAi = f.isAi;
        this.flying = null;
        this.callbacks.onDartImpact(nx, ny, wasAi);
      }
    }

    // Spring wobble for stuck darts
    for (const s of this.stuck) {
      if (s.wobble > 0.01) {
        s.wobblePhase += dt * 36;
        s.wobble *= Math.exp(-dt * 7);
        this.shiver.setFromEuler(new THREE.Euler(Math.sin(s.wobblePhase) * 0.16 * s.wobble, Math.cos(s.wobblePhase * 0.8) * 0.1 * s.wobble, 0));
        s.mesh.quaternion.copy(s.base).multiply(this.shiver);
      }
    }

    // Impact glow decay
    if (this.impactGlowAlpha > 0) {
      this.impactGlowAlpha = Math.max(0, this.impactGlowAlpha - dt * 2.2);
      this.impactGlowMat.opacity = this.impactGlowAlpha * 0.85;
      const sc = 1 + (1 - this.impactGlowAlpha) * 2.2;
      this.impactGlow.scale.setScalar(sc);
    }

    // Sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        this.studio.scene.remove(sp.mesh);
        (sp.mesh.material as THREE.Material).dispose();
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vel.y -= 7.5 * dt;
      sp.mesh.position.addScaledVector(sp.vel, dt);
      const rem = 1 - sp.life / sp.maxLife;
      sp.mesh.scale.setScalar(rem);
      (sp.mesh.material as THREE.MeshBasicMaterial).opacity = rem;
    }

    // Ambient particles (drift with wind on Riviera or float softly)
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.ambientData.length; i++) {
      const p = this.ambientData[i];
      p.ph += dt * p.sp;
      if (this.venueId === 'yacht') {
        p.x += (this.wind * 2.8 + 0.4) * dt;
        if (p.x > 6) p.x = -6;
        if (p.x < -6) p.x = 6;
      } else if (this.venueId === 'alpine') {
        p.y -= p.sp * 0.7 * dt;
        p.x += Math.sin(p.ph) * 0.2 * dt;
        if (p.y < -3.8) p.y = 3.8;
      } else {
        p.y += Math.sin(p.ph) * 0.14 * dt;
      }
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.setScalar(0.65 + 0.35 * Math.sin(p.ph * 2));
      dummy.updateMatrix();
      this.ambientInst.setMatrixAt(i, dummy.matrix);
    }
    this.ambientInst.instanceMatrix.needsUpdate = true;

    // kamera: mirno pred tarčo, ob merjenju bliže, ob odločilnem metu za puščico
    const home = this.goal?.pos ?? new THREE.Vector3(0, 0, 9);
    const goalPos = new THREE.Vector3().copy(home);
    const goalLook = new THREE.Vector3(0, 0, 0);
    let fov = 40;
    let quick = 7;
    let off = 1;
    this.hold = Math.max(0, this.hold - dt);
    if (this.flying?.slow) {
      const d = this.flying.mesh.position;
      goalPos.set(d.x + 0.3, d.y + 0.8, d.z + 3.1);
      goalLook.copy(this.flying.end);
      quick = 16;
      off = 0;
    } else if (this.hold > 0) {
      const e = this.stuck[this.stuck.length - 1]?.mesh.getWorldPosition(new THREE.Vector3()) ?? goalLook;
      goalPos.set(e.x + 0.45, e.y + 0.6, 3.1);
      goalLook.copy(e);
      off = 0;
    } else if (this.aim) {
      fov = 27;
      goalLook.set(this.aim.x * 0.6, this.aim.y * 0.6, 0);
      goalPos.x += goalLook.x;
      goalPos.y += goalLook.y;
      quick = 5;
    }
    const kc = 1 - Math.exp(-dt * quick);
    this.camPos.lerp(goalPos, kc);
    this.camLook.lerp(goalLook, kc);
    this.fov += (fov - this.fov) * kc;
    this.offMul += (off - this.offMul) * kc;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 0.65);
    this.camera.fov = this.fov;
    this.camera.position.copy(this.camPos);
    this.camera.position.x += (Math.random() - 0.5) * this.shake;
    this.camera.position.y += (Math.random() - 0.5) * this.shake;
    this.camera.lookAt(this.camLook);
    applyOffset(this.camera, this.container.clientWidth, this.container.clientHeight, (this.goal?.ox ?? 0) * this.offMul, (this.goal?.oy ?? 0) * this.offMul);

    this.studio.renderer.render(this.studio.scene, this.camera);
    scheduleNextFrame(
      this.studio.renderer,
      this.tick,
      (id) => (this.rafId = id),
      () => this.active
    );
  };

  public dispose(): void {
    this.active = false;
    cancelAnimationFrame(this.rafId);
    clearTimeout(this.rafId);
    this.resizeObs.disconnect();
    const dom = this.studio.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.wheelTextures.forEach((t) => t.dispose());
    this.wheelTextures.clear();
    this.studio.dispose();
  }
}
