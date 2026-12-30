import { rxOn } from '../../engine/rxShop';
import * as THREE from 'three';
import { applyOffset, FitGoal, fitView, Insets } from '../../engine/fitCamera';
import { Power } from './dartsModes';
import { buzz } from '../../ui/ui';
import { Snd } from '../../engine/sound';
import {
  createStudioRenderer,
  disposeSceneObjects,
  isSoftwareGl,
  scheduleNextFrame,
  StudioContext,
} from '../../engine/threeUtils';
import { Board, BOARD_R, buildBoard, buildDart, DartSkin, dartSkin, INNER, loadHall, POCKET, wallMaterial } from './boards';
import {
  DART_FLIGHT_HEX,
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
  /** form pove, kakšen je bil zamah: prazno pri nasprotniku */
  onThrow?: (form?: Form) => void;
}

/** zamah: q je odmik hitrosti od igralčeve običajne, dev odmik smeri v radianih */
export interface Form {
  q: number;
  dev: number;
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

/** najmanjša hitrost potega navzgor, ki šteje kot met (px na ms) */
const FLICK = 0.55;
/** let puščice v sekundah */
const FLIGHT = 0.26;

const HABIT_KEY = 'raka-flick';
function loadHabit(): Record<'touch' | 'mouse', { v: number; a: number; n: number }> {
  const def = { touch: { v: 1.6, a: 0, n: 0 }, mouse: { v: 2, a: 0, n: 0 } };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(HABIT_KEY) || '{}') };
  } catch {
    return def;
  }
}

export class DartsScene3D {
  private studio: StudioContext;
  private camera: THREE.PerspectiveCamera;
  private wheelGroup: THREE.Group;
  private board: Board | null = null;
  private boardId: WheelId | null = null;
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

  /** Kam igralec meri. Merek ostane, tudi ko prst dvigne, zato lahko nato vrže od koder koli. */
  private aimPt = { x: 0, y: 0 };
  private grip: { id: number; mouse: boolean; flick: boolean; log: { t: number; x: number; y: number; ax: number; ay: number }[] } | null = null;
  /** igralčeva običajna hitrost in smer zamaha; igra se mu sproti prilagaja */
  private habit: Record<'touch' | 'mouse', { v: number; a: number; n: number }> = loadHabit();
  private hand: THREE.Group | null = null;
  private handIdx = -1;
  private handAt = new THREE.Vector2(0, -0.55);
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

  private skins = new Map<string, DartSkin>();
  private active = true;
  private rafId = 0;
  private lastTs = performance.now();
  private resizeObs: ResizeObserver;
  private container: HTMLElement;
  private goal: FitGoal | null = null;
  private wallMat!: THREE.MeshStandardMaterial;
  private shadowPlane: THREE.Mesh | null = null;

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

    scene.add(this.buildWall());
    loadHall(renderer, (env) => {
      if (this.active) {
        scene.environment = env;
        scene.environmentIntensity = 0.75;
      }
    });

    // vrteči se del tarče; okvir doda setWheel
    this.wheelGroup = new THREE.Group();
    scene.add(this.wheelGroup);

    // sence puščic na zapečeni sliki tarče
    if (!isSoftwareGl) {
      const sh = new THREE.Mesh(new THREE.CircleGeometry(BOARD_R * 1.33, 64), new THREE.ShadowMaterial({ opacity: 0.42, depthWrite: false }));
      sh.position.z = 0.012;
      sh.receiveShadow = true;
      this.shadowPlane = sh;
      scene.add(sh);
    }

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
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.026, 20), flat(0xffffff, 1));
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

  private buildWall(): THREE.Group {
    const g = new THREE.Group();
    this.wallMat = wallMaterial();
    const back = new THREE.Mesh(new THREE.PlaneGeometry(40, 27), this.wallMat);
    back.position.z = -0.72;
    back.receiveShadow = !isSoftwareGl;
    g.add(back);
    // topel sij na steni in mehka senca okoli tarče
    const halo = (stops: [number, string][], size: number, blend: THREE.Blending, z: number) => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const x = c.getContext('2d')!;
      const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128);
      stops.forEach(([a, b]) => gr.addColorStop(a, b));
      x.fillStyle = gr;
      x.fillRect(0, 0, 256, 256);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: blend, fog: false }));
      m.position.z = z;
      g.add(m);
    };
    halo([[0, 'rgba(255,214,150,.55)'], [0.5, 'rgba(255,200,130,.24)'], [1, 'rgba(255,190,120,0)']], BOARD_R * 7, THREE.AdditiveBlending, -0.7);
    halo([[0, 'rgba(0,0,0,.9)'], [0.74, 'rgba(0,0,0,.75)'], [1, 'rgba(0,0,0,0)']], BOARD_R * 3.9, THREE.NormalBlending, -0.68);
    return g;
  }

  private createDartMesh(playerIdx: number): THREE.Group {
    const gold = playerIdx === 0 && rxOn('zlate_puscice'); // samo videz
    const hex = '#' + DART_FLIGHT_HEX[playerIdx % DART_FLIGHT_HEX.length].toString(16).padStart(6, '0');
    const key = gold ? 'gold' : hex;
    let skin = this.skins.get(key);
    if (!skin) this.skins.set(key, (skin = dartSkin(hex, gold)));
    return buildDart(skin, !isSoftwareGl);
  }

  public setWheel(id: WheelId): void {
    this.wheelId = id;
    const roulette = id === 'roulette';
    this.aimPt = { x: 0, y: BOARD_R * (roulette ? (INNER + POCKET) / 2 : 0.6) };
    if (this.boardId === id) return;
    if (this.board) {
      this.wheelGroup.remove(this.board.spin);
      this.studio.scene.remove(this.board.fixed);
      disposeSceneObjects(this.board.spin);
      disposeSceneObjects(this.board.fixed);
    }
    this.board = buildBoard(id);
    this.boardId = id;
    this.wheelGroup.add(this.board.spin);
    this.studio.scene.add(this.board.fixed);
    if (this.shadowPlane) this.shadowPlane.visible = !roulette;
    this.wheelGroup.add(this.powerGroup);
    this.handleResize();
  }

  public setVenue(id: VenueId): void {
    this.venueId = id;
    const v = VENUES[id];
    this.studio.scene.background = new THREE.Color(v.bgHex);
    this.wallMat.color.setHex(0xffffff).lerp(new THREE.Color(v.keyHex), 0.5).multiplyScalar(0.8);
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
    if (opts.locked !== undefined) {
      this.locked = opts.locked;
      if (opts.locked) this.grip = null;
    }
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
      // številka ostane vidna, žepek pod njo pa žari
      for (const [a, b, o, z] of [[0.135, INNER, 0.4, 0], [INNER, POCKET, 0.92, this.board?.z(0.6) ?? 0], [POCKET, 1, 0.42, 0]]) {
        const mat = new THREE.MeshBasicMaterial({ color: HEX[pw.kind], transparent: true, opacity: o, depthWrite: false, toneMapped: false });
        const m = new THREE.Mesh(new THREE.RingGeometry(BOARD_R * a, BOARD_R * b, 10, 1, mid - seg / 2, seg), mat);
        m.position.z = z + 0.008;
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
      tag.position.set(Math.cos(mid) * BOARD_R * 1.1, Math.sin(mid) * BOARD_R * 1.1, 0.26);
      tag.userData.tag = true;
      this.powerGroup.add(tag);
    }
  }

  private rate(): number {
    return this.spinning ? 0.08 + this.spinSpeed * 0.08 : 0;
  }

  public isFocusActive(): boolean {
    return this.focusActive;
  }

  public clearDarts(): void {
    for (const s of this.stuck) {
      s.mesh.removeFromParent();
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

  private launchDart(targetX: number, targetY: number, isAi: boolean, aimed?: [number, number], form?: Form): void {
    const mesh = this.createDartMesh(this.activePlayerIdx);
    const hit = this.landing(targetX, targetY);
    const r = Math.hypot(targetX, targetY) / (BOARD_R * WHEELS[this.wheelId].scale);
    const end = new THREE.Vector3(targetX, targetY, this.board?.z(r) ?? 0);
    const slow = this.callbacks.slow(...hit) || (!!aimed && this.callbacks.slow(...aimed));
    // iz roke; v počasnem posnetku je puščica v sliki od prvega trenutka
    const start = slow
      ? new THREE.Vector3(targetX * 0.6 - 0.1, targetY * 0.6 - 0.25, this.camPos.z - 3.4)
      : !isAi && this.hand?.visible
      ? this.hand.position.clone()
      : new THREE.Vector3(targetX * 0.25, -2.2, 6.4);
    mesh.position.copy(start);
    this.studio.scene.add(mesh);
    const quick = form ? THREE.MathUtils.clamp(1 - form.q * 0.5, 0.8, 1.3) : 1;
    this.flying = { mesh, start, end, t: 0, dur: FLIGHT * (this.spinning ? 1 : quick), isAi, playerIdx: this.activePlayerIdx, slow };
    this.focusActive = false;
    this.callbacks.onThrow?.(form);
    if (slow) Snd.focusIn();
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.locked || this.flying || this.grip) return;
    this.grip = { id: e.pointerId, mouse: e.pointerType === 'mouse', flick: false, log: [] };
    this.note(e);
  };

  private note(e: PointerEvent): void {
    this.grip!.log.push({ t: e.timeStamp, x: e.clientX, y: e.clientY, ax: this.aimPt.x, ay: this.aimPt.y });
    if (this.grip!.log.length > 60) this.grip!.log.shift();
  }

  private pxPerUnit(): number {
    const h = this.container.clientHeight;
    return h / (2 * Math.tan((this.fov * Math.PI) / 360) * Math.max(1, this.camPos.z));
  }

  /** Povprečna hitrost v zadnjih ms, v slikovnih pikah na ms. */
  private speed(ms: number): { x: number; y: number } {
    const l = this.grip!.log;
    const b = l[l.length - 1];
    let i = l.length - 1;
    while (i > 0 && b.t - l[i].t < ms) i--;
    const a = l[i];
    const dt = Math.max(8, b.t - a.t);
    return { x: (b.x - a.x) / dt, y: (a.y - b.y) / dt };
  }

  private onPointerMove = (e: PointerEvent): void => {
    const g = this.grip;
    if (!g || e.pointerId !== g.id) return;
    const l = g.log[g.log.length - 1];
    const dx = e.clientX - l.x;
    const dy = e.clientY - l.y;
    this.note(e);
    const v = this.speed(45);
    const was = g.flick;
    g.flick = v.y > FLICK * 0.8;
    if (g.flick) {
      if (!was) {
        // zamah se je začel: merek se vrne tja, kjer je bil pred njim
        const a = this.anchor();
        this.aimPt = { x: a.ax, y: a.ay };
      }
      return;
    }
    // prst premika merek počasneje, kot se premika sam, zato je merjenje natančno
    const k = 0.8 / this.pxPerUnit();
    const R = BOARD_R * 1.02;
    let x = this.aimPt.x + dx * k;
    let y = this.aimPt.y - dy * k;
    const d = Math.hypot(x, y);
    if (d > R) {
      x *= R / d;
      y *= R / d;
    }
    this.aimPt = { x, y };
  };

  /** Trenutek, ko se je prst začel hitro premikati navzgor. */
  private anchor(): { t: number; x: number; y: number; ax: number; ay: number } {
    const l = this.grip!.log;
    let i = l.length - 1;
    while (i > 0) {
      const dt = Math.max(1, l[i].t - l[i - 1].t);
      const v = (l[i - 1].y - l[i].y) / dt;
      if (v < FLICK * 0.45 && l[l.length - 1].t - l[i].t > 30) break;
      i--;
    }
    return l[i];
  }

  private tremble(): [number, number] {
    const v = VENUES[this.venueId].sway * BOARD_R * (this.focusActive ? 0.15 : 0.6);
    return [Math.sin(this.swayTime * 2.1) * v, Math.cos(this.swayTime * 1.65) * v];
  }

  /**
   * Met na flick. Merek pove, kam meriš, zamah pa odloči, kako blizu prileti:
   * hitrost premakne puščico gor ali dol, smer levo ali desno.
   */
  private onPointerUp = (e: PointerEvent): void => {
    const g = this.grip;
    if (!g || e.pointerId !== g.id) return;
    if (e.type === 'pointercancel' || this.locked || this.flying) {
      this.grip = null;
      return;
    }
    this.note(e);
    const v = this.speed(70);
    const speed = Math.hypot(v.x, v.y);
    if (v.y < FLICK || speed < FLICK) {
      this.grip = null; // samo merjenje, puščica ostane v roki
      return;
    }
    const from = this.anchor();
    this.grip = null;
    const kind = g.mouse ? 'mouse' : 'touch';
    const h = this.habit[kind];
    const angle = Math.atan2(e.clientX - from.x, Math.max(1, from.y - e.clientY));
    if (!h.n) h.v = THREE.MathUtils.clamp(speed, 0.9, 4.5); // prvi met pove, kako igralec meče
    const q = speed / h.v - 1;
    const dev = angle - h.a;
    // navado si zapomni počasi, zato mora biti zamah enakomeren
    const learn = h.n < 6 ? 0.3 : 0.1;
    h.v = THREE.MathUtils.clamp(h.v + (speed - h.v) * learn, 0.9, 4.5);
    h.a = THREE.MathUtils.clamp(h.a + (angle - h.a) * learn, -0.4, 0.4);
    h.n++;
    try {
      localStorage.setItem(HABIT_KEY, JSON.stringify(this.habit));
    } catch {
      // brez shrambe se navada nauči znova
    }
    const calm = this.focusActive ? 0.4 : 1;
    const soft = (x: number, dead: number) => Math.sign(x) * Math.max(0, Math.abs(x) - dead);
    const jitter = () => (Math.random() + Math.random() - 1) * 0.035 * calm;
    const ey = THREE.MathUtils.clamp(soft(q, 0.05) * 2.2, -1.9, 1.7) * calm + jitter();
    const ex = THREE.MathUtils.clamp(soft(dev, 0.025) * 2.6, -1.7, 1.7) * calm + jitter();
    const [sx, sy] = this.tremble();
    const drift = this.wind * 0.42 * (calm < 1 ? 0.5 : 1);
    const x = from.ax + sx + drift;
    const y = from.ay + sy;
    this.launchDart(x + ex, y + ey, false, undefined, { q, dev });
  };

  /** Puščica čaka spodaj v roki in sledi prstu. */
  private moveHand(on: boolean, dt: number): void {
    if (!on) {
      if (this.hand) this.hand.visible = false;
      return;
    }
    if (!this.hand || this.handIdx !== this.activePlayerIdx) {
      if (this.hand) this.studio.scene.remove(this.hand);
      this.hand = this.createDartMesh(this.activePlayerIdx);
      this.handIdx = this.activePlayerIdx;
      this.handAt.set(0, -1.3);
      this.studio.scene.add(this.hand);
    }
    this.hand.visible = true;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const rect = this.container.getBoundingClientRect();
    const l = this.grip?.log[this.grip.log.length - 1];
    // mirovanje: pod tarčo, nad gumbi
    const rest = new THREE.Vector2(0, h > w ? -0.44 : h < 500 ? -0.8 : -0.62);
    const goal = l ? new THREE.Vector2(((l.x - rect.left) / w) * 2 - 1, 1 - ((l.y - rect.top) / h) * 2) : rest;
    this.handAt.lerp(goal, 1 - Math.exp(-dt * (l ? 30 : 9)));
    const dir = new THREE.Vector3(this.handAt.x, this.handAt.y, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    const p = this.camera.position.clone().addScaledVector(dir, 5.6);
    this.hand.position.copy(p);
    // konica gleda proti merku, perje proti igralcu
    const to = new THREE.Vector3(this.aimPt.x, this.aimPt.y + 0.9, 0);
    this.hand.lookAt(p.clone().multiplyScalar(2).sub(to));
  }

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
    const R = BOARD_R * (this.wheelId === 'roulette' ? 1.5 : 1.47);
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

    // merek in puščica v roki
    const mine = !this.locked && !this.flying && !this.hold;
    this.aimGroup.visible = mine;
    this.container.style.cursor = mine && this.grip ? 'none' : '';
    if (mine) {
      const [sx, sy] = this.tremble();
      const x = this.aimPt.x + sx;
      const y = this.aimPt.y + sy;
      const surf = this.wheelId === 'roulette' ? 0.3 : 0.05;
      this.aimGroup.position.set(x, y, surf);
      const R = BOARD_R * (this.focusActive ? 0.03 : 0.05);
      this.aimDisc.scale.setScalar(R);
      this.aimEdge.scale.setScalar(R);
      const hex = this.focusActive ? 0x4cf0a0 : 0xfff5e4;
      (this.aimDisc.material as THREE.MeshBasicMaterial).color.setHex(hex);
      (this.aimEdge.material as THREE.MeshBasicMaterial).color.setHex(hex);
      if (this.labelEl) {
        const v = new THREE.Vector3(x, y, surf).project(this.camera);
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
        const txt = this.callbacks.label(...this.landing(x + this.wind * 0.42 * (this.focusActive ? 0.5 : 1), y));
        if (this.labelEl.textContent !== txt) this.labelEl.textContent = txt;
        this.labelEl.style.opacity = this.grip && !this.grip.flick ? '1' : '0';
        this.labelEl.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h - 24}px)`;
      }
    } else if (this.labelEl) this.labelEl.style.opacity = '0';
    this.moveHand(mine, dt);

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
        const rr = Math.hypot(localPt.x, localPt.y) / BOARD_R;
        f.mesh.position.set(localPt.x, localPt.y, f.end.z - 0.1);
        // puščica visi rahlo navzven od sredine, da se vidi, čigava je
        const wx = f.end.x / BOARD_R;
        const wy = f.end.y / BOARD_R;
        const lean = new THREE.Vector3(0.16 + wx * 0.2 + (Math.random() - 0.5) * 0.12, 0.34 + wy * 0.12 + (Math.random() - 0.5) * 0.1, 1).normalize();
        lean.applyAxisAngle(new THREE.Vector3(0, 0, 1), this.rot); // iz prostora v koordinate kolesa
        f.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), lean);
        if (rr > 1.02 && this.wheelId === 'roulette') {
          // les skodele miruje, zato puščica ostane tam, kjer je
          f.mesh.position.set(f.end.x, f.end.y, f.end.z - 0.1);
          f.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -this.rot));
          this.studio.scene.add(f.mesh);
        } else this.wheelGroup.add(f.mesh);
        this.stuck.push({ mesh: f.mesh, base: f.mesh.quaternion.clone(), wobble: 1, wobblePhase: 0 });

        // Impact glow & sparks
        this.impactGlow.position.set(f.end.x, f.end.y, f.end.z + 0.03);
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
    } else if (mine && this.grip && !this.grip.flick) {
      fov = 29;
      goalLook.set(this.aimPt.x * 0.55, this.aimPt.y * 0.55, 0);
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
    this.studio.dispose();
  }
}
