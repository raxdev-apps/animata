import { rxOn } from '../../engine/rxShop';
import * as THREE from 'three';
import { applyOffset, FitGoal, fitView } from '../../engine/fitCamera';
import {
  createContactShadowTexture,
  createFeltTexture,
  createPoolBallTexture,
  createStudioRenderer,
  createWalnutTexture,
  isSoftwareGl,
  scheduleNextFrame,
  StudioContext,
} from '../../engine/threeUtils';
import {
  BallGroup,
  getPoolParams,
  PoolBall,
  PoolStyle,
  NO_SPIN,
  pocketInLine,
  previewCue,
  rayCastAim,
  remainingInGroup,
  TABLE_L,
  Spin,
  TABLE_W,
  typeOfBall,
} from './poolLogic';

export type PoolCamMode = 'salon' | 'overhead';

export interface PoolSceneCallbacks {
  onAimChange: (angle: number) => void;
  onCueBallMoved: (x: number, y: number) => void;
  onAimEnd?: () => void;
}

const SCALE = 0.04; // 254 -> 10.16 world units, 127 -> 5.08 world units
const HALF_L = (TABLE_L * SCALE) / 2;
const HALF_W = (TABLE_W * SCALE) / 2;
/** globina odbojne gume med igralno ploskvijo in lesom */
const EDGE = 0.2;

export class PoolScene3D {
  private studio: StudioContext;
  private camera: THREE.PerspectiveCamera;
  private tableGroup: THREE.Group;
  private ballsGroup: THREE.Group;
  private strikerGroup: THREE.Group;
  private aimGroup: THREE.Group;

  private ballMeshes = new Map<number, { mesh: THREE.Mesh; shadow: THREE.Mesh; prevX: number; prevY: number }>();
  private aimLine: THREE.Mesh;
  private ghostRing: THREE.Mesh;
  private objLine: THREE.Mesh;
  private pathDots: THREE.InstancedMesh;
  private spin: Spin = NO_SPIN;
  private pocketGlow!: THREE.Mesh;
  private dummy = new THREE.Object3D();
  private bihRing: THREE.Mesh;

  private style: PoolStyle = 'cue';
  private camMode: PoolCamMode = 'salon';
  private ballsRef: PoolBall[] = [];
  private aimAngle = 0;
  private aimPower = 0;
  private phase: 'aim' | 'roll' | 'done' = 'aim';
  private ballInHand = false;
  private activeGroup: BallGroup = null;
  private isAiTurn = false;
  private strikeAnim = 0;

  private camPos = new THREE.Vector3(0, 7.6, 6.2);
  private camLook = new THREE.Vector3(0, 0, 0);
  private goal: FitGoal | null = null;
  private off = { x: 0, y: 0 };


  private raycaster = new THREE.Raycaster();
  private tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private dragMode: 'none' | 'aim' | 'place' = 'none';
  private shadowTex?: THREE.CanvasTexture;
  private lastAng = 0;
  private moved = 0;
  private downAt: [number, number] | null = null;

  private callbacks: PoolSceneCallbacks;
  private container: HTMLElement;
  private resizeObs: ResizeObserver;
  private active = true;
  private rafId = 0;
  private lastTs = performance.now();

  constructor(container: HTMLElement, style: PoolStyle, callbacks: PoolSceneCallbacks) {
    this.container = container;
    this.style = style;
    this.callbacks = callbacks;

    this.studio = createStudioRenderer(container, style === 'foot' ? 0x23452b : 0x43261c, 0.02);
    const { scene, renderer } = this.studio;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 80);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // Warm Golden Salon / Sunlit Pitch Lighting
    const hemi = new THREE.HemisphereLight(style === 'foot' ? 0xfff2d6 : 0xffe8c2, 0x1f140d, 0.82);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffe7c2, 2.3);
    key.position.set(2.5, 11, 3.8);
    if (!isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -7;
      key.shadow.camera.right = 7;
      key.shadow.camera.top = 5;
      key.shadow.camera.bottom = -5;
      key.shadow.bias = -0.0006;
    }
    scene.add(key);

    const lamp1 = new THREE.PointLight(0xffd796, 1.8, 16);
    lamp1.position.set(-2.5, 4.6, 0);
    scene.add(lamp1);

    const lamp2 = new THREE.PointLight(0xffd796, 1.8, 16);
    lamp2.position.set(2.5, 4.6, 0);
    scene.add(lamp2);

    this.tableGroup = new THREE.Group();
    this.ballsGroup = new THREE.Group();
    this.strikerGroup = new THREE.Group();
    this.aimGroup = new THREE.Group();
    scene.add(this.tableGroup, this.ballsGroup, this.strikerGroup, this.aimGroup);

    // Build Aim Helpers
    // trakovi namesto črt: na ostrih telefonih je navadna črta komaj vidna
    const ribbon = (hex: number, opacity: number, wide: number) => {
      const geo = new THREE.PlaneGeometry(1, wide);
      geo.rotateX(-Math.PI / 2);
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity, depthWrite: false }));
    };
    this.aimLine = ribbon(0xfff5e4, 0.75, 0.035);
    this.objLine = ribbon(0x5dffb0, 0.95, 0.055);
    const dotGeo = new THREE.CircleGeometry(0.036, 12);
    dotGeo.rotateX(-Math.PI / 2);
    this.pathDots = new THREE.InstancedMesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xfff5e4, transparent: true, opacity: 0.85, depthWrite: false }), 14);
    this.pathDots.frustumCulled = false;
    this.pocketGlow = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.36, 36), new THREE.MeshBasicMaterial({ color: 0x5dffb0, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }));
    this.pocketGlow.rotation.x = -Math.PI / 2;
    this.aimGroup.add(this.aimLine, this.objLine, this.pathDots, this.pocketGlow);

    const brWorld = getPoolParams(style).br * SCALE;
    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(brWorld * 0.82, brWorld * 1.05, 32),
      new THREE.MeshBasicMaterial({ color: 0xfbf3e0, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.position.y = 0.015;
    this.aimGroup.add(this.ghostRing);

    this.bihRing = new THREE.Mesh(
      new THREE.RingGeometry(brWorld * 1.45, brWorld * 1.72, 32),
      new THREE.MeshBasicMaterial({ color: 0xf5c860, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    this.bihRing.rotation.x = -Math.PI / 2;
    this.bihRing.position.y = 0.02;
    this.bihRing.visible = false;
    this.aimGroup.add(this.bihRing);

    this.buildTable();
    this.buildStriker();

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);

    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);
    this.handleResize();

    this.lastTs = performance.now();
    this.tick();
  }

  private toWorld(x: number, y: number): [number, number] {
    return [x * SCALE - HALF_L, y * SCALE - HALF_W];
  }

  private fromWorld(wx: number, wz: number): [number, number] {
    return [(wx + HALF_L) / SCALE, (wz + HALF_W) / SCALE];
  }

  private buildTable(): void {
    while (this.tableGroup.children.length > 0) {
      this.tableGroup.remove(this.tableGroup.children[0]);
    }
    const { renderer } = this.studio;
    const foot = this.style === 'foot';
    const params = getPoolParams(this.style);
    const pr = params.pr * SCALE;
    const railW = foot ? 0.42 : 0.56;
    const railH = foot ? 0.3 : 0.34;

    // Floor beneath the table
    const floorMat = new THREE.MeshStandardMaterial({
      color: foot ? 0x2f5a38 : 0x5a3324,
      roughness: 0.85,
      metalness: 0.04,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.35;
    floor.receiveShadow = !isSoftwareGl;
    this.tableGroup.add(floor);

    // Table pedestal / mahogany apron & legs
    const blue = !foot && rxOn('modra_miza'); // samo videz
    const walnutTex = createWalnutTexture(renderer, 0);
    const railMat = foot
      ? new THREE.MeshStandardMaterial({ color: 0x1b3c70, roughness: 0.38, metalness: 0.16 })
      : new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.3, metalness: 0.08 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xe6bb60, roughness: 0.25, metalness: 0.88 });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: foot ? 0xedf2ef : blue ? 0x123f7d : 0x0d5c3f,
      roughness: 0.72,
      metalness: 0.02,
    });

    const underBox = new THREE.Mesh(
      new THREE.BoxGeometry(HALF_L * 2 + EDGE * 2 + railW * 1.5, 0.72, HALF_W * 2 + EDGE * 2 + railW * 1.5),
      railMat
    );
    underBox.position.y = -0.4;
    underBox.castShadow = !isSoftwareGl;
    this.tableGroup.add(underBox);

    // 4 sculpted legs
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.18, 1.85, 16), railMat);
        leg.position.set(sx * (HALF_L - 0.55), -1.45, sz * (HALF_W - 0.45));
        this.tableGroup.add(leg);
        const footCap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.14, 16), brassMat);
        footCap.position.set(sx * (HALF_L - 0.55), -2.28, sz * (HALF_W - 0.45));
        this.tableGroup.add(footCap);
      }
    }

    // Playing Surface Cloth / Turf
    const feltTex = createFeltTexture(renderer, foot ? 'turf' : blue ? 'royal' : 'emerald');
    feltTex.repeat.set(foot ? 2 : 1, 1);
    const surface = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF_L * 2 + 0.6, HALF_W * 2 + 0.6),
      new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.86, metalness: 0.02 })
    );
    surface.rotation.x = -Math.PI / 2;
    surface.receiveShadow = !isSoftwareGl;
    this.tableGroup.add(surface);

    // Markings on baize / turf
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: foot ? 0.65 : 0.18,
    });
    if (foot) {
      const midLine = new THREE.Mesh(new THREE.PlaneGeometry(0.05, HALF_W * 2), lineMat);
      midLine.rotation.x = -Math.PI / 2;
      midLine.position.y = 0.005;
      this.tableGroup.add(midLine);

      const centerRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.67, 48), lineMat);
      centerRing.rotation.x = -Math.PI / 2;
      centerRing.position.y = 0.005;
      this.tableGroup.add(centerRing);
    } else {
      const baulk = new THREE.Mesh(new THREE.PlaneGeometry(0.025, HALF_W * 2), lineMat);
      baulk.rotation.x = -Math.PI / 2;
      baulk.position.set(-HALF_L * 0.5, 0.005, 0);
      this.tableGroup.add(baulk);

      const spot = new THREE.Mesh(new THREE.CircleGeometry(0.04, 16), lineMat);
      spot.rotation.x = -Math.PI / 2;
      spot.position.set(HALF_L * 0.44, 0.005, 0);
      this.tableGroup.add(spot);
    }

    // Les: en kos z izrezi za luknje. Rob izreza je zunanji rob gume ali krog luknje, kar je dlje od sredine.
    const holeR = pr * 1.28;
    const ox = HALF_L + EDGE + railW;
    const oz = HALF_W + EDGE + railW;
    const frame = new THREE.Shape();
    const rr = 0.42;
    frame.moveTo(-ox + rr, -oz);
    frame.lineTo(ox - rr, -oz);
    frame.quadraticCurveTo(ox, -oz, ox, -oz + rr);
    frame.lineTo(ox, oz - rr);
    frame.quadraticCurveTo(ox, oz, ox - rr, oz);
    frame.lineTo(-ox + rr, oz);
    frame.quadraticCurveTo(-ox, oz, -ox, oz - rr);
    frame.lineTo(-ox, -oz + rr);
    frame.quadraticCurveTo(-ox, -oz, -ox + rr, -oz);
    const centers = params.pockets.map(([x, y]) => this.toWorld(x, y));
    const cut: THREE.Vector2[] = [];
    for (let i = 0; i < 900; i++) {
      const a = (i / 900) * Math.PI * 2;
      const c = Math.cos(a);
      const q = Math.sin(a);
      let r = Math.min((HALF_L + EDGE) / Math.max(1e-6, Math.abs(c)), (HALF_W + EDGE) / Math.max(1e-6, Math.abs(q)));
      for (const [wx, wz] of centers) {
        const m = wx * c + wz * q;
        const disc = holeR * holeR - (wx * wx + wz * wz - m * m);
        if (m > 0 && disc > 0) r = Math.max(r, m + Math.sqrt(disc));
      }
      cut.push(new THREE.Vector2(c * r, q * r));
    }
    frame.holes.push(new THREE.Path(cut));
    const flat = (shape: THREE.Shape, h: number, y: number, mat: THREE.Material, bevel: number) => {
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 });
      geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y + h;
      m.castShadow = m.receiveShadow = !isSoftwareGl;
      this.tableGroup.add(m);
    };
    walnutTex.repeat.set(0.22, 0.22);
    flat(frame, railH + 0.02, -0.08, railMat, 0.03);

    // guma sledi istim robovom, od katerih se krogle odbijajo
    const c0 = params.corner;
    const m0 = params.side;
    const L = TABLE_L;
    const W = TABLE_W;
    const e = EDGE / SCALE;
    const cushions: [number, number][][] = [];
    for (const [y, o] of [[0, -1], [W, 1]] as const) {
      cushions.push([[c0, y], [L / 2 - m0, y], [L / 2 - m0 + 1.1, y + o * e], [c0 - 3.75, y + o * e]]);
      cushions.push([[L / 2 + m0, y], [L - c0, y], [L - c0 + 3.75, y + o * e], [L / 2 + m0 - 1.1, y + o * e]]);
    }
    for (const [x, o] of [[0, -1], [L, 1]] as const) cushions.push([[x, c0], [x, W - c0], [x + o * e, W - c0 + 3.75], [x + o * e, c0 - 3.75]]);
    for (const poly of cushions) {
      const sh = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(...this.toWorld(x, y))));
      flat(sh, 0.2, 0, cushionMat, 0);
    }

    // Brass Corner Castings & Diamond Sights
    const diamondMat = new THREE.MeshStandardMaterial({
      color: foot ? 0xffffff : 0xf4d898,
      roughness: 0.3,
      metalness: 0.7,
    });
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      const dx = (i / 8) * HALF_L * 2 - HALF_L;
      for (const sz of [-1, 1]) {
        const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), diamondMat);
        d.scale.set(1.2, 0.25, 0.8);
        d.position.set(dx, railH - 0.02, sz * (HALF_W + EDGE + railW * 0.5));
        this.tableGroup.add(d);
      }
    }
    for (let i = 1; i < 4; i++) {
      const dz = (i / 4) * HALF_W * 2 - HALF_W;
      for (const sx of [-1, 1]) {
        const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), diamondMat);
        d.scale.set(0.8, 0.25, 1.2);
        d.position.set(sx * (HALF_L + EDGE + railW * 0.5), railH - 0.02, dz);
        this.tableGroup.add(d);
      }
    }

    // Luknje: temno dno in medeninast obroč na lesu
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x0a0605 });
    const rimMat = foot ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }) : brassMat;
    for (const [wx, wz] of centers) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(holeR * 1.02, 36), holeMat);
      hole.rotation.x = -Math.PI / 2;
      hole.position.set(wx, 0.012, wz);
      this.tableGroup.add(hole);
      const out = Math.atan2(Math.sign(Math.round(wz)) * 1, Math.abs(wx) < 0.5 ? 0 : Math.sign(wx));
      const span = Math.abs(wx) < 0.5 ? 1.5 : 2.35;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(holeR * 1.03, 0.035, 8, 30, span), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.rotation.z = out - span / 2;
      rim.position.set(wx, railH - 0.03, wz);
      this.tableGroup.add(rim);
    }
  }

  private buildStriker(): void {
    while (this.strikerGroup.children.length > 0) {
      this.strikerGroup.remove(this.strikerGroup.children[0]);
    }
    const foot = this.style === 'foot';
    if (!foot) {
      // Composite 5-part Maple & Ebony Billiard Cue pointing along +X (tip near origin, butt at -X)
      const tipMat = new THREE.MeshStandardMaterial({ color: 0x3b86d6, roughness: 0.85 });
      const ferruleMat = new THREE.MeshStandardMaterial({ color: 0xf7f0e2, roughness: 0.28 });
      const mapleMat = new THREE.MeshStandardMaterial({ color: 0xe6c490, roughness: 0.32 });
      const ebonyMat = new THREE.MeshStandardMaterial({ color: 0x26150c, roughness: 0.25 });
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xe4b856, roughness: 0.22, metalness: 0.9 });

      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.05, 12), tipMat);
      tip.rotation.z = Math.PI / 2;
      tip.position.x = -0.04;

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.14, 12), ferruleMat);
      ferrule.rotation.z = Math.PI / 2;
      ferrule.position.x = -0.135;

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.056, 2.2, 14), mapleMat);
      shaft.rotation.z = Math.PI / 2;
      shaft.position.x = -1.3;

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.06, 0.1, 14), brassMat);
      collar.rotation.z = Math.PI / 2;
      collar.position.x = -2.42;

      const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.082, 1.8, 16), ebonyMat);
      butt.rotation.z = Math.PI / 2;
      butt.position.x = -3.37;

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.12, 16), brassMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.x = -4.32;

      this.strikerGroup.add(tip, ferrule, shaft, collar, butt, cap);
      this.strikerGroup.rotation.z = -0.075; // realistic slight cue elevation
    } else {
      // Composite 3D Football Boot striker
      const upperMat = new THREE.MeshStandardMaterial({ color: 0xe84b5c, roughness: 0.35, metalness: 0.12 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0xfaf3e6, roughness: 0.4 });
      const soleMat = new THREE.MeshStandardMaterial({ color: 0x1b1a1e, roughness: 0.65 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6bb60, roughness: 0.25, metalness: 0.85 });

      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.1, 0.34), soleMat);
      sole.position.set(-0.46, 0.05, 0);

      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.3), upperMat);
      upper.position.set(-0.46, 0.19, 0);

      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), upperMat);
      toe.scale.set(1.3, 0.78, 0.94);
      toe.position.set(-0.08, 0.16, 0);

      const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.34, 14), upperMat);
      ankle.position.set(-0.72, 0.38, 0);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.32), stripeMat);
      stripe.position.set(-0.42, 0.21, 0);

      const stud1 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.07, 8), goldMat);
      stud1.position.set(-0.22, 0.0, 0.1);
      const stud2 = stud1.clone();
      stud2.position.z = -0.1;

      this.strikerGroup.add(sole, upper, toe, ankle, stripe, stud1, stud2);
    }
  }

  public setStyle(style: PoolStyle): void {
    if (this.style === style) return;
    this.style = style;
    this.studio.scene.background = new THREE.Color(style === 'foot' ? 0x23452b : 0x43261c);
    this.buildTable();
    this.buildStriker();
    // Rebuild ball meshes with updated radius & football/billiard textures
    this.ballMeshes.forEach(({ mesh, shadow }) => {
      this.ballsGroup.remove(mesh, shadow);
      mesh.geometry.dispose();
    });
    this.ballMeshes.clear();
    const brWorld = getPoolParams(style).br * SCALE;
    this.ghostRing.geometry.dispose();
    this.ghostRing.geometry = new THREE.RingGeometry(brWorld * 0.82, brWorld * 1.05, 32);
    this.bihRing.geometry.dispose();
    this.bihRing.geometry = new THREE.RingGeometry(brWorld * 1.45, brWorld * 1.72, 32);
  }

  public setCameraMode(mode: PoolCamMode): void {
    this.camMode = mode;
    this.frame();
  }

  public triggerStrikeAnim(): void {
    this.strikeAnim = 1;
  }

  public syncState(state: {
    balls: PoolBall[];
    aim: number;
    power: number;
    phase: 'aim' | 'roll' | 'done';
    ballInHand: boolean;
    activeGroup: BallGroup;
    isAiTurn: boolean;
    spin: Spin;
  }): void {
    this.spin = state.spin;
    this.ballsRef = state.balls;
    this.aimAngle = state.aim;
    this.aimPower = state.power;
    this.phase = state.phase;
    this.ballInHand = state.ballInHand;
    this.activeGroup = state.activeGroup;
    this.isAiTurn = state.isAiTurn;

    const brWorld = getPoolParams(this.style).br * SCALE;
    this.shadowTex ??= createContactShadowTexture();
    const shadowTex = this.shadowTex;
    if (this.ballMeshes.size > state.balls.length) {
      this.ballMeshes.forEach((e, n) => {
        if (!state.balls.some((b) => b.n === n)) e.mesh.visible = e.shadow.visible = false;
      });
    }

    for (const b of state.balls) {
      let entry = this.ballMeshes.get(b.n);
      if (!entry) {
        const tex = createPoolBallTexture(this.studio.renderer, b.n >= 20 ? 8 : b.n, this.style === 'foot');
        const mat = new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: this.style === 'foot' ? 0.38 : 0.12,
          metalness: 0.02,
          clearcoat: this.style === 'foot' ? 0.2 : 1.0,
          clearcoatRoughness: 0.08,
        });
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(brWorld, 24, 18), mat);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
        const shadow = new THREE.Mesh(
          new THREE.PlaneGeometry(brWorld * 2.6, brWorld * 2.6),
          new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.65, depthWrite: false })
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.008;
        this.ballsGroup.add(mesh, shadow);
        entry = { mesh, shadow, prevX: b.x, prevY: b.y };
        this.ballMeshes.set(b.n, entry);
      }

      if (b.in) {
        const u = b.sink;
        const x = b.x + (b.px - b.x) * u;
        const y = b.y + (b.py - b.y) * u;
        const [wx, wz] = this.toWorld(x, y);
        entry.mesh.visible = u < 0.98;
        entry.shadow.visible = false;
        entry.mesh.position.set(wx, brWorld * (1 - u * 2.2), wz);
        entry.mesh.scale.setScalar(Math.max(0.1, 1 - u * 0.45));
      } else {
        const [wx, wz] = this.toWorld(b.x, b.y);
        entry.mesh.visible = true;
        entry.shadow.visible = true;
        entry.mesh.scale.setScalar(1);
        entry.mesh.position.set(wx, brWorld, wz);
        entry.shadow.position.set(wx, 0.008, wz);

        // Realistic 3D quaternion rolling based on displacement
        const dx = (b.x - entry.prevX) * SCALE;
        const dz = (b.y - entry.prevY) * SCALE;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.0002 && dist < 1.2) {
          const axis = new THREE.Vector3(dz / dist, 0, -dx / dist).normalize();
          const q = new THREE.Quaternion().setFromAxisAngle(axis, dist / brWorld);
          entry.mesh.quaternion.premultiply(q);
        }
      }
      entry.prevX = b.x;
      entry.prevY = b.y;
    }

    this.updateAimVisuals();
  }

  private updateAimVisuals(): void {
    const cb = this.ballsRef[0];
    if (!cb || cb.in || this.phase === 'done') {
      this.aimGroup.visible = false;
      this.strikerGroup.visible = false;
      return;
    }

    const params = getPoolParams(this.style);
    const brWorld = params.br * SCALE;
    const [cx, cz] = this.toWorld(cb.x, cb.y);

    // Striker (Cue / Football Boot) placement
    const showStriker = this.phase === 'aim' || this.strikeAnim > 0.01;
    this.strikerGroup.visible = showStriker;
    if (showStriker) {
      const pullDist =
        this.strikeAnim > 0.01
          ? -brWorld * 0.4 * Math.sin(this.strikeAnim * Math.PI)
          : brWorld * 1.45 + this.aimPower * 1.35;
      const sx = cx - Math.cos(this.aimAngle) * pullDist;
      const sz = cz - Math.sin(this.aimAngle) * pullDist;
      this.strikerGroup.position.set(sx, brWorld * 1.05, sz);
      this.strikerGroup.rotation.y = -this.aimAngle;
    }

    if (this.phase !== 'aim') {
      this.aimGroup.visible = false;
      return;
    }

    this.aimGroup.visible = true;
    const rc = rayCastAim(this.ballsRef, this.aimAngle, params.br);
    const dx = Math.cos(this.aimAngle);
    const dy = Math.sin(this.aimAngle);
    const gx = cb.x + dx * rc.t;
    const gy = cb.y + dy * rc.t;
    const [gwx, gwz] = this.toWorld(gx, gy);

    this.lay(this.aimLine, cx + dx * brWorld, cz + dy * brWorld, gwx, gwz, 0.03);
    this.ghostRing.position.set(gwx, 0.02, gwz);

    let shown = 0;
    this.pocketGlow.visible = false;
    if (rc.ball) {
      const b = rc.ball;
      const [bwx, bwz] = this.toWorld(b.x, b.y);
      const nx = (b.x - gx) / (2 * params.br);
      const ny = (b.y - gy) / (2 * params.br);
      const cleared = this.activeGroup ? remainingInGroup(this.ballsRef, this.activeGroup) === 0 : false;
      const kind = typeOfBall(b.n);
      const legal = !this.activeGroup ? kind !== 'eight' : kind === this.activeGroup || (cleared && kind === 'eight');
      (this.objLine.material as THREE.MeshBasicMaterial).color.setHex(legal ? 0x5dffb0 : 0xff5a4a);
      this.objLine.visible = true;
      this.lay(this.objLine, bwx, bwz, bwx + nx * 1.5, bwz + ny * 1.5, 0.032);

      const hole = legal && !this.isAiTurn ? pocketInLine(this.ballsRef, b, nx, ny, params) : -1;
      if (hole >= 0) {
        const [hx, hz] = this.toWorld(...params.pockets[hole]);
        this.pocketGlow.visible = true;
        this.pocketGlow.position.set(hx, 0.3, hz);
      }

      // pot bele po trku, z upoštevano močjo in rotacijo
      if (!this.isAiTurn) {
        const path = previewCue(this.ballsRef, this.aimAngle, this.aimPower > 0.06 ? this.aimPower : 0.45, this.spin, params, 46);
        let next = 0;
        let len = 0;
        for (let i = 1; i < path.length && shown < 14; i++) {
          len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
          if (len < next) continue;
          next += 3.4;
          const [px, pz] = this.toWorld(path[i][0], path[i][1]);
          this.dummy.position.set(px, 0.034, pz);
          this.dummy.scale.setScalar(1 - shown * 0.05);
          this.dummy.updateMatrix();
          this.pathDots.setMatrixAt(shown++, this.dummy.matrix);
        }
        this.pathDots.instanceMatrix.needsUpdate = true;
      }
    } else {
      this.objLine.visible = false;
    }
    this.pathDots.count = shown;

    this.bihRing.visible = this.ballInHand && !this.isAiTurn;
    if (this.bihRing.visible) {
      this.bihRing.position.set(cx, 0.022, cz);
    }
  }

  private lay(m: THREE.Mesh, x0: number, z0: number, x1: number, z1: number, y: number): void {
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.scale.set(Math.max(0.001, Math.hypot(x1 - x0, z1 - z0)), 1, 1);
    m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  }

  private screenToTable(clientX: number, clientY: number): [number, number] | null {
    const rect = this.studio.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const pt = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.tablePlane, pt)) return null;
    return this.fromWorld(pt.x, pt.z);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'aim' || this.isAiTurn || !this.ballsRef.length) return;
    const hit = this.screenToTable(e.clientX, e.clientY);
    if (!hit) return;
    const [tx, ty] = hit;
    const cb = this.ballsRef[0];
    const br = getPoolParams(this.style).br;

    if (this.ballInHand && Math.hypot(tx - cb.x, ty - cb.y) < br * 4.5) {
      this.dragMode = 'place';
      return;
    }
    this.dragMode = 'aim';
    this.lastAng = Math.atan2(ty - cb.y, tx - cb.x);
    this.moved = 0;
    this.downAt = hit;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.dragMode === 'none' || this.phase !== 'aim' || this.isAiTurn) return;
    const hit = this.screenToTable(e.clientX, e.clientY);
    if (!hit) return;
    const [tx, ty] = hit;
    const cb = this.ballsRef[0];
    const br = getPoolParams(this.style).br;

    if (this.dragMode === 'place') {
      const nx = Math.max(br, Math.min(TABLE_L - br, tx));
      const ny = Math.max(br, Math.min(TABLE_W - br, ty));
      const blocked = this.ballsRef.some((o) => !o.in && o.n !== 0 && Math.hypot(o.x - nx, o.y - ny) < br * 2.08);
      if (!blocked) {
        this.callbacks.onCueBallMoved(nx, ny);
      }
      return;
    }
    // prst vrti smer okoli bele: miren premik je natančnejši od prstnega cilja
    const angle = Math.atan2(ty - cb.y, tx - cb.x);
    let d = angle - this.lastAng;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.lastAng = angle;
    this.moved += Math.abs(d);
    if (this.moved > 0.012) this.callbacks.onAimChange(this.aimAngle + d * 0.75);
  };

  private onPointerUp = (): void => {
    if (this.dragMode === 'aim' && this.moved <= 0.012 && this.downAt && this.phase === 'aim' && !this.isAiTurn) {
      const cb = this.ballsRef[0];
      this.callbacks.onAimChange(Math.atan2(this.downAt[1] - cb.y, this.downAt[0] - cb.x));
    }
    if (this.dragMode === 'aim' && this.moved > 0.012) this.callbacks.onAimEnd?.();
    this.dragMode = 'none';
  };

  /** Miza je vedno cela v sliki: pokonci na telefonu jo gledamo po dolgem, ležeče od strani. */
  private frame(snap = false): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const tall = h > w;
    const ex = HALF_L + 0.8;
    const ez = HALF_W + 0.8;
    const pts: THREE.Vector3[] = [];
    for (const x of [-ex, ex]) for (const z of [-ez, ez]) pts.push(new THREE.Vector3(x, 0.25, z));
    const over = this.camMode === 'overhead';
    const dir = tall
      ? new THREE.Vector3(over ? -0.001 : -0.42, 1, 0)
      : new THREE.Vector3(0, 1, over ? 0.001 : 0.82);
    const low = h < 500;
    const ins = tall ? { t: 74, r: 66, b: 22, l: 10 } : { t: low ? 62 : 80, r: 70, b: low ? 8 : 26, l: low ? 14 : 40 };
    this.goal = fitView(pts, new THREE.Vector3(0, 0, 0), dir, this.camera.fov, w, h, ins);
    const fog = this.studio.scene.fog as THREE.FogExp2 | null;
    if (fog) fog.density = 0.25 / this.goal.pos.length();
    if (snap) {
      this.camPos.copy(this.goal.pos);
      this.camLook.copy(this.goal.look);
      this.off = { x: this.goal.ox, y: this.goal.oy };
    }
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.studio.renderer.setSize(w, h, false);
    this.frame(true);
  }

  private tick = (): void => {
    if (!this.active) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTs) / 1000);
    this.lastTs = now;

    if (this.strikeAnim > 0) {
      this.strikeAnim = Math.max(0, this.strikeAnim - dt * 4.2);
      this.updateAimVisuals();
    }

    if (this.goal) {
      const k = 1 - Math.exp(-dt * 6);
      this.camPos.lerp(this.goal.pos, k);
      this.camLook.lerp(this.goal.look, k);
      this.off.x += (this.goal.ox - this.off.x) * k;
      this.off.y += (this.goal.oy - this.off.y) * k;
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      applyOffset(this.camera, this.container.clientWidth, this.container.clientHeight, this.off.x, this.off.y);
    }

    if (this.bihRing.visible) {
      const pulse = 1 + Math.sin(now * 0.006) * 0.08;
      this.bihRing.scale.setScalar(pulse);
    }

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
    this.studio.dispose();
  }
}
