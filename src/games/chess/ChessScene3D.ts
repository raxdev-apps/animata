import * as THREE from 'three';
import { applyOffset, fitView } from '../../engine/fitCamera';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Snd } from '../../engine/sound';
import {
  createMarbleTexture,
  createStudioRenderer,
  createWalnutTexture,
  isSoftwareGl,
  scheduleNextFrame,
  StudioContext,
} from '../../engine/threeUtils';
import { ChessMove, ChessState, inCheck, isW, kingSq, ROOKHOP } from './chessEngine';
import { drawPiece } from './pieceArt';

interface ActiveAnim {
  move: ChessMove;
  movers: { mesh: THREE.Group; from: number; to: number; jump: boolean }[];
  victimSq: number;
  victimMesh: THREE.Group | null;
  victimWhite: boolean;
  t0: number;
  dur: number;
  struck: boolean;
  quick: boolean;
  p0: THREE.Vector3;
}

interface Shard {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
}

export type ChessCamPreset = 'classic' | 'overhead' | 'dramatic';

export class ChessScene3D {
  private studio: StudioContext;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private boardGroup = new THREE.Group();
  private pieceGroup = new THREE.Group();
  private markerGroup = new THREE.Group();
  private fxGroup = new THREE.Group();

  private tileMeshes: THREE.Mesh[] = [];
  private pieceMeshes: (THREE.Group | null)[] = Array(64).fill(null);

  private ivoryMat: THREE.MeshPhysicalMaterial;
  private obsidianMat: THREE.MeshPhysicalMaterial;
  private goldMat: THREE.MeshStandardMaterial;
  private bronzeMat: THREE.MeshStandardMaterial;
  private shardGeo = new THREE.DodecahedronGeometry(0.11, 0);

  private braziers: THREE.PointLight[] = [];
  private emberInst: THREE.InstancedMesh;
  private embers: { x: number; y: number; z: number; vy: number; ph: number; baseX: number; baseZ: number }[] = [];
  private dummy = new THREE.Object3D();

  private shards: Shard[] = [];
  private shockwave: { mesh: THREE.Mesh; life: number } | null = null;
  private anim: ActiveAnim | null = null;
  private onAnimDone: ((m: ChessMove) => void) | null = null;

  private flip = false;
  private hoveredSq = -1;
  private shake = 0;
  private hitstop = 0;
  private camPreset: ChessCamPreset = 'classic';
  private last: ChessState | null = null;
  private camGoalPos = new THREE.Vector3(0, 9.8, 10.6);
  private camGoalTarget = new THREE.Vector3(0, 0.2, 0.2);
  private camTransitioning = false;

  private active = true;
  private frameId = 0;
  private lastTime = performance.now();
  private ro: ResizeObserver;
  private onSquareClick: (sq: number) => void;
  private pointerDownPos = { x: 0, y: 0 };

  constructor(private container: HTMLElement, onSquareClick: (sq: number) => void) {
    this.onSquareClick = onSquareClick;
    this.studio = createStudioRenderer(container, 0x3a2522, 0.016);
    const { scene, renderer } = this.studio;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this.camera.position.copy(this.camGoalPos);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = !isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minPolarAngle = 0.01;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 20;
    this.controls.enablePan = false;
    this.controls.target.copy(this.camGoalTarget);
    this.controls.addEventListener('start', () => {
      this.camTransitioning = false;
    });

    // Warm Golden Hall lighting
    const hemi = new THREE.HemisphereLight(0xd2def5, 0x3b2416, 0.72);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffe1b5, 2.2);
    key.position.set(8, 15, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const d = 7.5;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 35;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    scene.add(key);

    const rim = new THREE.DirectionalLight(0xffa756, 0.95);
    rim.position.set(-9, 7, -8);
    scene.add(rim);

    // Materials
    const ivoryTex = createMarbleTexture(renderer, 'ivory');
    const walnutTex = createWalnutTexture(renderer, 0);

    this.ivoryMat = new THREE.MeshPhysicalMaterial({
      map: ivoryTex,
      color: 0xfbf5e8,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
    });
    this.obsidianMat = new THREE.MeshPhysicalMaterial({
      color: 0x2a2430,
      roughness: 0.34,
      metalness: 0.08,
      clearcoat: 0.45,
      clearcoatRoughness: 0.18,
    });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xe8b95b,
      roughness: 0.22,
      metalness: 0.88,
    });
    this.bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xc98a4b,
      roughness: 0.28,
      metalness: 0.82,
    });

    this.buildBoard(walnutTex);
    scene.add(this.boardGroup);
    scene.add(this.pieceGroup, this.arrows, this.magic);
    scene.add(this.markerGroup);
    scene.add(this.fxGroup);

    // Rising embers from the two far braziers
    const emberCount = 26;
    const emberGeo = new THREE.SphereGeometry(0.04, 6, 6);
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.82 });
    this.emberInst = new THREE.InstancedMesh(emberGeo, emberMat, emberCount);
    this.emberInst.frustumCulled = false;
    const corners = [
      [-5.1, -5.1],
      [5.1, -5.1],
    ];
    for (let i = 0; i < emberCount; i++) {
      const [bx, bz] = corners[i % 2];
      this.embers.push({
        baseX: bx,
        baseZ: bz,
        x: bx,
        y: 0.9 + Math.random() * 2.6,
        z: bz,
        vy: 0.45 + Math.random() * 0.55,
        ph: Math.random() * Math.PI * 2,
      });
    }
    scene.add(this.emberInst);

    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(container);

    const el = renderer.domElement;
    // pred kamero, da lahko prijeta figura prepreči vrtenje
    this.container.addEventListener('pointerdown', this.onPointerDown, true);
    el.addEventListener('pointercancel', this.onPointerUp);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointermove', this.onPointerMove);

    this.tick();
  }

  private buildBoard(
    walnutTex: THREE.CanvasTexture
  ): void {
    // Table surface beneath the board
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(60, 60, 0.5, 48),
      new THREE.MeshStandardMaterial({ color: 0x3f2a26, roughness: 0.9, metalness: 0.05 })
    );
    floor.position.y = -0.82;
    floor.receiveShadow = true;
    this.boardGroup.add(floor);

    // Carved Walnut Outer Plinth Frame
    const frameMat = new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.36, metalness: 0.08 });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.58, 9.6), frameMat);
    plinth.position.y = -0.32;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.boardGroup.add(plinth);

    // Beveled brass rim inlay around the 8x8 playing field
    const trimGeoH = new THREE.BoxGeometry(8.22, 0.06, 0.1);
    const trimGeoV = new THREE.BoxGeometry(0.1, 0.06, 8.22);
    [-4.06, 4.06].forEach((z) => {
      const m = new THREE.Mesh(trimGeoH, this.goldMat);
      m.position.set(0, 0.0, z);
      this.boardGroup.add(m);
    });
    [-4.06, 4.06].forEach((x) => {
      const m = new THREE.Mesh(trimGeoV, this.goldMat);
      m.position.set(x, 0.0, 0);
      this.boardGroup.add(m);
    });

    // 4 Corner Warm Braziers (3-part composite torches)
    const brazierCoords = [
      [-5.1, -5.1],
      [5.1, -5.1],
    ];
    for (const [bx, bz] of brazierCoords) {
      const g = new THREE.Group();
      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.28, 0.9, 12),
        new THREE.MeshStandardMaterial({ color: 0x261f1d, roughness: 0.5, metalness: 0.65 })
      );
      stand.position.y = 0.0;
      g.add(stand);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.18, 0.24, 16), this.bronzeMat);
      bowl.position.y = 0.56;
      g.add(bowl);

      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffa438 })
      );
      core.scale.set(1, 0.65, 1);
      core.position.y = 0.68;
      g.add(core);

      g.position.set(bx, -0.1, bz);
      this.boardGroup.add(g);

      const light = new THREE.PointLight(0xff9d3b, 1.8, 12, 1.8);
      light.position.set(bx, 1.0, bz);
      this.boardGroup.add(light);
      this.braziers.push(light);
    }

    // 64 Honed Marble Tiles
    const tileGeo = new THREE.BoxGeometry(0.985, 0.08, 0.985);
    const lightTileMat = new THREE.MeshStandardMaterial({ color: 0xcda671, roughness: 0.62, metalness: 0, envMapIntensity: 0.5 });
    const darkTileMat = new THREE.MeshStandardMaterial({ color: 0x84492d, roughness: 0.62, metalness: 0, envMapIntensity: 0.5 });

    for (let sq = 0; sq < 64; sq++) {
      const r = sq >> 3;
      const c = sq & 7;
      const isLight = (r + c) % 2 === 1;
      const tile = new THREE.Mesh(tileGeo, isLight ? lightTileMat : darkTileMat);
      const [wx, wz] = this.sqWorld(sq);
      tile.position.set(wx, -0.04, wz);
      tile.receiveShadow = true;
      tile.userData.sq = sq;
      this.boardGroup.add(tile);
      this.tileMeshes.push(tile);
    }
  }

  private coords = new THREE.Group();
  /** a–h in 1–8 na okvirju, vedno obrnjeno k igralcu */
  private drawCoords(): void {
    if (!this.coords.children.length) {
      for (let i = 0; i < 16; i++) {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const x = c.getContext('2d')!;
        x.fillStyle = '#ffe2ad';
        x.font = '700 46px Rubik, sans-serif';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(i < 8 ? 'abcdefgh'[i] : String(i - 7), 32, 35);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
        m.rotation.order = 'YXZ';
        m.rotation.x = -Math.PI / 2;
        this.coords.add(m);
      }
      this.boardGroup.add(this.coords);
    }
    const k = this.flip ? -1 : 1;
    this.coords.children.forEach((m, i) => {
      if (i < 8) m.position.set(i - 3.5, 0.0, 4.42 * k);
      else m.position.set(-4.42 * k, 0.0, 3.5 - (i - 8));
      m.rotation.y = this.flip ? Math.PI : 0;
    });
  }

  private sqWorld(sq: number): [number, number] {
    const c = sq & 7;
    const r = sq >> 3;
    return [c - 3.5, 3.5 - r];
  }

  private models: Record<string, THREE.Group> = {};
  private flat = false;

  /** Figura je kopija predloge, zato se geometrija ne kopiči. */
  private createPieceMesh(piece: string): THREE.Group {
    const key = (this.flat ? 'f' : 's') + piece;
    const tpl = (this.models[key] ??= this.flat ? this.buildToken(piece) : this.buildPiece(piece));
    const g = tpl.clone();
    if (this.flat) g.rotation.y = this.flip ? Math.PI : 0;
    return g;
  }

  /** Pogled od zgoraj: jasne ploščate figure kot v šahovski knjigi. */
  private buildToken(piece: string): THREE.Group {
    const g = new THREE.Group();
    const tex = new THREE.CanvasTexture(drawPiece(piece, 256));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.98), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.05;
    m.renderOrder = 3;
    g.add(m);
    return g;
  }

  private buildPiece(piece: string): THREE.Group {
    const white = isW(piece);
    const type = piece.toLowerCase();
    const bodyMat = white ? this.ivoryMat : this.obsidianMat;
    const trimMat = white ? this.goldMat : this.bronzeMat;
    const g = new THREE.Group();

    const addLathe = (pts: [number, number][]) => {
      const vecs = pts.map(([r, y]) => new THREE.Vector2(r, y));
      const m = new THREE.Mesh(new THREE.LatheGeometry(vecs, 24), bodyMat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    };

    const addRing = (radius: number, y: number, tube = 0.025) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 24), trimMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      g.add(ring);
    };

    // Base trim ring on every piece
    addRing(0.35, 0.06, 0.022);

    if (type === 'p') {
      addLathe([
        [0, 0],
        [0.35, 0],
        [0.34, 0.12],
        [0.24, 0.22],
        [0.16, 0.55],
        [0.22, 0.63],
        [0.14, 0.68],
        [0, 0.68],
      ]);
      addRing(0.19, 0.62, 0.022);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 20), bodyMat);
      head.position.y = 0.84;
      head.castShadow = true;
      g.add(head);
    } else if (type === 'r') {
      addLathe([
        [0, 0],
        [0.38, 0],
        [0.36, 0.14],
        [0.27, 0.26],
        [0.22, 0.78],
        [0.3, 0.88],
        [0.3, 1.02],
        [0.2, 1.02],
        [0, 0.96],
      ]);
      addRing(0.25, 0.82, 0.025);
      // 6 carved battlements
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.1), bodyMat);
        merlon.position.set(Math.cos(a) * 0.24, 1.09, Math.sin(a) * 0.24);
        merlon.rotation.y = -a;
        merlon.castShadow = true;
        g.add(merlon);
      }
    } else if (type === 'n') {
      // Sculpted composite multi-part Knight
      addLathe([
        [0, 0],
        [0.38, 0],
        [0.36, 0.14],
        [0.28, 0.24],
        [0.25, 0.34],
        [0, 0.34],
      ]);
      addRing(0.27, 0.28, 0.024);

      // konjska glava iz ene same silhuete z zaobljenimi robovi
      const sh = new THREE.Shape();
      sh.moveTo(-0.24, 0);
      sh.bezierCurveTo(-0.32, 0.3, -0.3, 0.62, -0.1, 0.84);
      sh.lineTo(-0.08, 1.0);
      sh.lineTo(0.03, 0.88);
      sh.bezierCurveTo(0.14, 0.84, 0.2, 0.76, 0.27, 0.64);
      sh.bezierCurveTo(0.35, 0.54, 0.42, 0.5, 0.4, 0.4);
      sh.bezierCurveTo(0.36, 0.32, 0.27, 0.34, 0.2, 0.4);
      sh.bezierCurveTo(0.12, 0.44, 0.06, 0.42, 0.04, 0.38);
      sh.bezierCurveTo(0.06, 0.26, 0.22, 0.18, 0.23, 0);
      sh.closePath();
      const headGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.075, bevelSize: 0.05, bevelSegments: 4, curveSegments: 10 });
      headGeo.translate(0, 0, -0.06);
      headGeo.rotateY(-Math.PI / 2);
      const head = new THREE.Mesh(headGeo, bodyMat);
      head.position.set(0, 0.3, -0.03);
      head.scale.set(1, 1.02, 1);
      head.castShadow = true;
      g.add(head);
      [-1, 1].forEach((k) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), trimMat);
        eye.position.set(k * 0.135, 0.98, 0.09);
        g.add(eye);
      });

      g.rotation.y = white ? Math.PI - 0.7 : 0.7; // rahlo postrani, da je konj videti kot konj
    } else if (type === 'b') {
      addLathe([
        [0, 0],
        [0.37, 0],
        [0.35, 0.14],
        [0.25, 0.26],
        [0.16, 0.76],
        [0.25, 0.86],
        [0.16, 0.92],
        [0.23, 1.12],
        [0.12, 1.32],
        [0, 1.36],
      ]);
      addRing(0.23, 0.86, 0.025);
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 14), trimMat);
      finial.position.y = 1.42;
      g.add(finial);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.2), trimMat);
      slit.position.set(0, 1.17, 0.15);
      slit.rotation.x = -0.75;
      g.add(slit);
    } else if (type === 'q') {
      addLathe([
        [0, 0],
        [0.4, 0],
        [0.38, 0.16],
        [0.28, 0.28],
        [0.17, 0.86],
        [0.28, 0.98],
        [0.2, 1.06],
        [0.3, 1.34],
        [0.16, 1.38],
        [0, 1.36],
      ]);
      addRing(0.26, 0.98, 0.028);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.24, 8), bodyMat);
        spike.position.set(Math.cos(a) * 0.27, 1.42, Math.sin(a) * 0.27);
        g.add(spike);
        const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), trimMat);
        pearl.position.set(Math.cos(a) * 0.27, 1.56, Math.sin(a) * 0.27);
        g.add(pearl);
      }
      const crownOrb = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 16), trimMat);
      crownOrb.position.y = 1.48;
      g.add(crownOrb);
    } else if (type === 'k') {
      addLathe([
        [0, 0],
        [0.42, 0],
        [0.4, 0.16],
        [0.3, 0.3],
        [0.19, 0.94],
        [0.3, 1.06],
        [0.22, 1.16],
        [0.31, 1.46],
        [0.16, 1.54],
        [0, 1.56],
      ]);
      addRing(0.29, 1.06, 0.03);
      addRing(0.29, 1.44, 0.024);
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.32, 0.075), trimMat);
      crossV.position.y = 1.72;
      g.add(crossV);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.075, 0.075), trimMat);
      crossH.position.y = 1.77;
      g.add(crossH);
    }

    return g;
  }

  public syncBoard(
    state: ChessState,
    selectedSq: number,
    legalForSel: ChessMove[],
    lastMove: ChessMove | null,
    flip: boolean
  ): void {
    if (this.flip !== flip) {
      this.flip = flip;
      // brez prehoda: kamera pri pogledu od zgoraj ne more čez navpičnico
      this.applyCameraPreset(this.camPreset, false);
    }

    this.last = state;
    this.drawCoords();
    this.toppled = null;
    // figure postavi na novo
    for (let sq = 0; sq < 64; sq++) {
      const old = this.pieceMeshes[sq];
      if (old) {
        this.pieceGroup.remove(old);
        this.pieceMeshes[sq] = null;
      }
      const p = state.b[sq];
      if (p !== '.') {
        const mesh = this.createPieceMesh(p);
        const [wx, wz] = this.sqWorld(sq);
        mesh.position.set(wx, 0, wz);
        mesh.userData.sq = sq;
        this.pieceGroup.add(mesh);
        this.pieceMeshes[sq] = mesh;
      }
    }

    this.updateMarkers(state, selectedSq, legalForSel, lastMove);
  }

  private gSq = new THREE.PlaneGeometry(0.985, 0.985).rotateX(-Math.PI / 2);
  private gRing = new THREE.RingGeometry(0.36, 0.47, 36).rotateX(-Math.PI / 2);
  private gDot = new THREE.CircleGeometry(0.19, 28).rotateX(-Math.PI / 2);
  private mats: Record<string, THREE.MeshBasicMaterial> = {};
  private mat(color: number, opacity: number): THREE.MeshBasicMaterial {
    return (this.mats[`${color}/${opacity}`] ??= new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }));
  }

  public updateMarkers(state: ChessState, selectedSq: number, legalForSel: ChessMove[], lastMove: ChessMove | null, danger: number[] = [], pick: number[] = []): void {
    this.markerGroup.clear();
    const add = (geo: THREE.BufferGeometry, sq: number, color: number, opacity: number, y: number) => {
      const [wx, wz] = this.sqWorld(sq);
      const m = new THREE.Mesh(geo, this.mat(color, opacity));
      m.position.set(wx, y, wz);
      m.renderOrder = 1;
      this.markerGroup.add(m);
    };
    if (lastMove) {
      add(this.gSq, lastMove.f, 0xffc22e, 0.38, 0.012);
      add(this.gSq, lastMove.t, 0xffc22e, 0.55, 0.012);
    }
    if (inCheck(state)) {
      const k = kingSq(state.b, state.t === 'w');
      if (k >= 0) add(this.gSq, k, 0xee2f3a, 0.72, 0.014);
    }
    for (const sq of danger) add(this.gRing, sq, 0xff6a2a, 0.95, 0.02);
    for (const sq of pick) add(this.gSq, sq, 0x6fd2ff, 0.45, 0.018);
    if (selectedSq >= 0) add(this.gSq, selectedSq, 0x2fd08a, 0.75, 0.016);
    for (const m of legalForSel) {
      if (m.cap) add(this.gRing, m.t, 0xee2f3a, 0.95, 0.022);
      else add(this.gDot, m.t, 0x1fae70, 0.95, 0.022);
    }
  }

  private arrows = new THREE.Group();
  /** Puščice na plošči: namig, najboljša poteza, odigrana poteza. */
  public setArrows(list: { f: number; t: number; color: number }[]): void {
    this.arrows.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.arrows.clear();
    for (const a of list) {
      const [x0, z0] = this.sqWorld(a.f);
      const [x1, z1] = this.sqWorld(a.t);
      const len = Math.hypot(x1 - x0, z1 - z0);
      const sh = new THREE.Shape();
      const w = 0.1;
      sh.moveTo(-w, 0.12);
      sh.lineTo(-w, len - 0.44);
      sh.lineTo(-0.27, len - 0.44);
      sh.lineTo(0, len - 0.02);
      sh.lineTo(0.27, len - 0.44);
      sh.lineTo(w, len - 0.44);
      sh.lineTo(w, 0.12);
      sh.closePath();
      const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: 0.88, depthTest: false, side: THREE.DoubleSide, toneMapped: false }));
      m.rotation.x = -Math.PI / 2;
      const holder = new THREE.Group();
      holder.add(m);
      holder.rotation.y = Math.atan2(-(x1 - x0), -(z1 - z0));
      holder.position.set(x0, 0.06, z0);
      m.renderOrder = 6;
      this.arrows.add(holder);
    }
  }

  private magic = new THREE.Group();
  /** Led in ščit čarobnega šaha. */
  public setMagic(ice: number[], shield: number[]): void {
    this.magic.clear();
    for (const [list, color, geo] of [
      [ice, 0x9fe4ff, new THREE.BoxGeometry(0.86, 1.3, 0.86)],
      [shield, 0xffd257, new THREE.SphereGeometry(0.62, 20, 16)],
    ] as [number[], number, THREE.BufferGeometry][])
      for (const sq of list) {
        const [x, z] = this.sqWorld(sq);
        if (this.flat) {
          // od zgoraj: obarvano polje z obročem čez figuro
          for (const [fg, o, y] of [[this.gSq, 0.5, 0.045], [this.gRing, 1, 0.075]] as [THREE.BufferGeometry, number, number][]) {
            const q = new THREE.Mesh(fg, this.mat(color === 0x9fe4ff ? 0x35b6f2 : 0xffb400, o));
            q.position.set(x, y, z);
            q.renderOrder = y > 0.05 ? 5 : 2;
            this.magic.add(q);
          }
          continue;
        }
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0.1, emissive: color, emissiveIntensity: 0.25, depthWrite: false }));
        m.position.set(x, 0.62, z);
        this.magic.add(m);
      }
  }

  private toppled: { mesh: THREE.Group; t: number; dir: number } | null = null;
  /** Ob matu se kralj prevrne. */
  public toppleKing(sq: number): void {
    const mesh = this.pieceMeshes[sq];
    if (mesh && !this.flat) this.toppled = { mesh, t: 0, dir: Math.random() < 0.5 ? 1 : -1 };
  }

  /** 1 = običajno, manj = hitreje (igra na uro) */
  public pace = 1;
  public animateMove(state: ChessState, move: ChessMove, onDone: (m: ChessMove) => void): void {
    const dropped = this.dropped === move.f;
    this.dropped = -1;
    const moverMesh = this.pieceMeshes[move.f];
    if (!moverMesh) {
      onDone(move);
      return;
    }

    const movers: ActiveAnim['movers'] = [
      { mesh: moverMesh, from: move.f, to: move.t, jump: move.p.toLowerCase() === 'n' },
    ];
    if (move.castle) {
      const [rf, rt] = ROOKHOP[move.t];
      const rookMesh = this.pieceMeshes[rf];
      if (rookMesh) movers.push({ mesh: rookMesh, from: rf, to: rt, jump: false });
    }

    const victimSq = move.ep ? move.t + (isW(move.p) ? -8 : 8) : move.cap ? move.t : -1;
    const victimMesh = victimSq >= 0 ? this.pieceMeshes[victimSq] : null;
    const dist = Math.hypot((move.t & 7) - (move.f & 7), (move.t >> 3) - (move.f >> 3));

    this.anim = {
      move,
      movers,
      victimSq,
      victimMesh,
      victimWhite: move.cap ? isW(move.cap) : false,
      t0: performance.now(),
      dur: dropped ? 130 : (460 + dist * 75 + (move.cap ? 360 : 0)) * this.pace,
      struck: false,
      quick: dropped,
      p0: moverMesh.position.clone(),
    };
    this.onAnimDone = onDone;
    Snd.chessSlide();
  }

  private shatterAt(sq: number, victimWhite: boolean): void {
    const [wx, wz] = this.sqWorld(sq);
    const mat = victimWhite ? this.ivoryMat : this.obsidianMat;
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(this.shardGeo, i % 5 === 0 ? this.goldMat : mat);
      const s = 0.55 + Math.random() * 0.95;
      m.scale.set(s, s * (0.6 + Math.random() * 0.7), s);
      m.position.set(wx + (Math.random() - 0.5) * 0.35, 0.35 + Math.random() * 0.9, wz + (Math.random() - 0.5) * 0.35);
      const a = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 4.4;
      this.fxGroup.add(m);
      this.shards.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 3.4 + Math.random() * 4.5,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        life: 1.4 + Math.random() * 0.6,
      });
    }

    // Golden shockwave ring
    if (this.shockwave) this.fxGroup.remove(this.shockwave.mesh);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.34, 32),
      new THREE.MeshBasicMaterial({
        color: victimWhite ? 0xffe4a0 : 0xff9b4a,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(wx, 0.04, wz);
    this.fxGroup.add(ring);
    this.shockwave = { mesh: ring, life: 0.45 };

    this.shake = 0.48;
    this.hitstop = 0.055;
    Snd.chessSmash();
  }

  private bottom = 0;
  /** dodaten prostor spodaj, kadar je odprta analiza */
  public setBottom(px: number): void {
    if (this.bottom === px) return;
    this.bottom = px;
    this.applyCameraPreset(this.camPreset, true);
  }

  private off = { x: 0, y: 0 };
  private offGoal = { x: 0, y: 0 };

  /** Cela šahovnica je vedno v sliki. Pokonci na telefonu gledamo bolj od zgoraj, da so polja velika. */
  public applyCameraPreset(preset: ChessCamPreset, animate = true): void {
    this.camPreset = preset;
    const flat = preset === 'overhead';
    if (flat !== this.flat) {
      this.flat = flat;
      if (this.last) this.syncBoard(this.last, -1, [], null, this.flip);
    }
    const sign = this.flip ? -1 : 1;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const tall = h > w;
    const dir =
      preset === 'classic'
        ? new THREE.Vector3(0, tall ? 1.3 : 1, (tall ? 0.92 : 1.02) * sign)
        : preset === 'overhead'
        ? new THREE.Vector3(0, 1, 0.012 * sign)
        : new THREE.Vector3(0.62 * sign, tall ? 0.95 : 0.66, 0.8 * sign);
    const e = 4.35;
    const pts: THREE.Vector3[] = [];
    for (const x of [-e, e]) for (const z of [-e, e]) pts.push(new THREE.Vector3(x, 0, z), new THREE.Vector3(x * 0.86, flat ? 0 : 1.75, z * 0.86));
    const low = h < 500;
    const ins = tall ? { t: 88, r: 6, b: Math.max(150, this.bottom), l: 6 } : low ? { t: 56, r: 12, b: 6, l: 236 } : { t: 78, r: 20, b: Math.max(96, this.bottom), l: 20 };
    const g = fitView(pts, new THREE.Vector3(0, 0.1, 0), dir, this.camera.fov, w, h, ins);
    this.camGoalPos.copy(g.pos);
    this.camGoalTarget.copy(g.look);
    this.offGoal = { x: g.ox, y: g.oy };
    this.controls.maxDistance = g.pos.length() * 1.15;
    const fog = this.studio.scene.fog as THREE.FogExp2 | null;
    if (fog) fog.density = 0.22 / g.pos.length();
    if (!animate) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.off = { ...this.offGoal };
      this.camTransitioning = false;
    } else {
      this.camTransitioning = true;
    }
  }

  /** ali je polje cilj izbrane figure; tak dotik ima prednost pred figuro, ki polje zakriva */
  public isTarget: (sq: number) => boolean = () => false;

  private pickSquare(clientX: number, clientY: number): number {
    const p = this.boardPoint(clientX, clientY);
    if (p && Math.abs(p.x) < 4 && Math.abs(p.z) < 4) {
      const sq = Math.floor(4 - p.z) * 8 + Math.floor(p.x + 4);
      if (this.flat || this.isTarget(sq)) return sq;
    }
    const rect = this.studio.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hits = this.raycaster.intersectObjects([...this.pieceGroup.children, ...this.tileMeshes], true);
    for (const h of hits) {
      let cur: THREE.Object3D | null = h.object;
      while (cur) {
        if (typeof cur.userData.sq === 'number') return cur.userData.sq;
        cur = cur.parent;
      }
    }
    return -1;
  }

  /** ali igralec lahko prime figuro na tem polju */
  public canGrab: (sq: number) => boolean = () => false;
  private grab = -1;
  private dragging = false;
  private dropped = -1;
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private boardPoint(clientX: number, clientY: number, y = 0): THREE.Vector3 | null {
    const rect = this.studio.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.plane.constant = -y;
    return this.raycaster.ray.intersectPlane(this.plane, new THREE.Vector3());
  }

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    const sq = this.pickSquare(e.clientX, e.clientY);
    this.grab = sq >= 0 && !this.anim && this.canGrab(sq) ? sq : -1;
    this.dragging = false;
    // vrti se samo 3D pogled, in to le, če dotik ne začne na figuri
    this.controls.enabled = !this.flat && this.grab < 0 && !(sq >= 0 && this.pieceMeshes[sq]);
    if (this.grab >= 0) this.studio.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private onPointerUp = (e: PointerEvent) => {
    this.controls.enabled = true;
    const from = this.grab;
    this.grab = -1;
    if (this.dragging) {
      this.dragging = false;
      const p = this.boardPoint(e.clientX, e.clientY);
      const c = p ? Math.floor(p.x + 4) : -1;
      const r = p ? Math.floor(4 - p.z) : -1;
      const sq = c >= 0 && c < 8 && r >= 0 && r < 8 && e.type !== 'pointercancel' ? r * 8 + c : -1;
      if (sq >= 0 && sq !== from) {
        this.dropped = from;
        this.onSquareClick(sq);
        this.dropped = -1;
      }
      // če poteza ni stekla, gre figura nazaj na svoje polje
      const m = this.pieceMeshes[from];
      if (m && !this.anim) {
        const [x, z] = this.sqWorld(from);
        m.position.set(x, 0, z);
      }
      return;
    }
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 8 || e.type === 'pointercancel') return; // vrtenje pogleda
    const sq = this.pickSquare(e.clientX, e.clientY);
    if (sq >= 0) this.onSquareClick(sq);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.grab >= 0) {
      if (!this.dragging && Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y) > 9) {
        this.dragging = true;
        this.onSquareClick(this.grab);
      }
      const m = this.dragging ? this.pieceMeshes[this.grab] : null;
      const p = m && this.boardPoint(e.clientX, e.clientY, 0);
      if (m && p) m.position.set(THREE.MathUtils.clamp(p.x, -4.3, 4.3), 0.32, THREE.MathUtils.clamp(p.z, -4.3, 4.3));
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const sq = this.pickSquare(e.clientX, e.clientY);
    if (sq !== this.hoveredSq) {
      this.hoveredSq = sq;
      this.studio.renderer.domElement.style.cursor = sq >= 0 ? 'pointer' : 'grab';
    }
  };

  private onResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.studio.renderer.setSize(w, h, false);
    this.applyCameraPreset(this.camPreset, false);
  }

  private tick = (): void => {
    if (!this.active) return;
    const now = performance.now();
    const rawDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const t = now / 1000;

    let dt = rawDt;
    if (this.hitstop > 0) {
      this.hitstop -= rawDt;
      dt = 0;
    }

    // Flickering warm brazier firelight
    this.braziers.forEach((b, i) => {
      b.intensity = 1.65 + 0.35 * Math.sin(t * 9.5 + i * 2.1) * Math.sin(t * 5.2 + i);
    });

    // Embers drifting up
    for (let i = 0; i < this.embers.length; i++) {
      const em = this.embers[i];
      em.y += em.vy * rawDt;
      if (em.y > 3.6) em.y = 0.65;
      const lifeRatio = 1 - (em.y - 0.65) / 3.0;
      this.dummy.position.set(
        em.baseX + Math.sin(t * 2.2 + em.ph) * 0.22,
        em.y,
        em.baseZ + Math.cos(t * 1.9 + em.ph) * 0.22
      );
      this.dummy.scale.setScalar(Math.max(0.1, lifeRatio * 1.2));
      this.dummy.updateMatrix();
      this.emberInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.emberInst.instanceMatrix.needsUpdate = true;

    // Active move animation
    if (this.anim && dt > 0) {
      const a = this.anim;
      const u = Math.min(1, (now - a.t0) / a.dur);
      const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

      if (a.victimMesh && !a.struck && u >= (a.quick ? 0.5 : 0.76)) {
        a.struck = true;
        this.pieceGroup.remove(a.victimMesh);
        this.shatterAt(a.victimSq, a.victimWhite);
      }

      a.movers.forEach((mv, idx) => {
        const [x0, z0] = this.sqWorld(mv.from);
        const [x1, z1] = this.sqWorld(mv.to);
        if (idx === 0 && a.quick) {
          mv.mesh.position.lerpVectors(a.p0, new THREE.Vector3(x1, 0, z1), ease(u));
          return;
        }
        const isDuel = idx === 0 && !!a.victimMesh;
        let k = 0;
        let y = 0;
        if (isDuel) {
          const d = Math.hypot(x1 - x0, z1 - z0) || 1;
          const stop = Math.max(0, 1 - 0.6 / d);
          if (u < 0.58) k = ease(u / 0.58) * stop;
          else if (u < 0.7) k = stop;
          else if (u < 0.8) k = stop + (1.06 - stop) * ((u - 0.7) / 0.1);
          else k = 1.06 - 0.06 * ease((u - 0.8) / 0.2);
          y = mv.jump
            ? Math.sin(Math.PI * Math.min(1, u / 0.58)) * 1.25
            : u >= 0.58 && u < 0.72
            ? 0.32 * Math.sin(((u - 0.58) / 0.14) * Math.PI)
            : 0.08 * Math.sin(Math.PI * Math.min(1, u / 0.58));
        } else {
          k = ease(u);
          y = mv.jump ? Math.sin(Math.PI * u) * 1.25 : 0.14 * Math.sin(Math.PI * u);
        }
        mv.mesh.position.set(THREE.MathUtils.lerp(x0, x1, k), y, THREE.MathUtils.lerp(z0, z1, k));
      });

      if (u >= 1) {
        const finishedMove = a.move;
        const cb = this.onAnimDone;
        this.anim = null;
        this.onAnimDone = null;
        Snd.chessPlace();
        if (cb) cb(finishedMove);
      }
    }

    if (this.toppled && this.toppled.t < 1) {
      const k = this.toppled;
      const was = k.t;
      k.t = Math.min(1, k.t + rawDt * 1.5);
      const e = k.t * k.t;
      k.mesh.rotation.z = k.dir * e * Math.PI * 0.49;
      k.mesh.position.y = 0.36 * e;
      if (was < 1 && k.t >= 1) {
        this.shake = 0.3;
        Snd.chessPlace();
      }
    }

    // Rubble shards physics
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.life -= rawDt;
      if (s.life <= 0) {
        this.fxGroup.remove(s.mesh);
        this.shards.splice(i, 1);
        continue;
      }
      s.vy -= 14 * rawDt;
      s.mesh.position.x += s.vx * rawDt;
      s.mesh.position.y += s.vy * rawDt;
      s.mesh.position.z += s.vz * rawDt;
      s.mesh.rotation.x += s.rx * rawDt;
      s.mesh.rotation.y += s.ry * rawDt;
      if (s.mesh.position.y < 0.08) {
        s.mesh.position.y = 0.08;
        s.vy *= -0.34;
        s.vx *= 0.7;
        s.vz *= 0.7;
      }
      const sc = Math.min(1, s.life * 1.6);
      s.mesh.scale.setScalar(sc);
    }

    if (this.shockwave) {
      this.shockwave.life -= rawDt;
      if (this.shockwave.life <= 0) {
        this.fxGroup.remove(this.shockwave.mesh);
        this.shockwave = null;
      } else {
        const p = 1 - this.shockwave.life / 0.45;
        this.shockwave.mesh.scale.setScalar(1 + p * 4.5);
        (this.shockwave.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
      }
    }

    // Smooth camera preset transitions
    if (this.camTransitioning) {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.camGoalPos.x, 5.5, rawDt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.camGoalPos.y, 5.5, rawDt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.camGoalPos.z, 5.5, rawDt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.camGoalTarget.x, 5.5, rawDt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.camGoalTarget.y, 5.5, rawDt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.camGoalTarget.z, 5.5, rawDt);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.04) {
        this.camTransitioning = false;
      }
    }

    this.controls.update();
    const ko = 1 - Math.exp(-rawDt * 5.5);
    this.off.x += (this.offGoal.x - this.off.x) * ko;
    this.off.y += (this.offGoal.y - this.off.y) * ko;
    applyOffset(this.camera, this.container.clientWidth, this.container.clientHeight, this.off.x, this.off.y);

    // tresljaj ob udarcu velja samo za to sliko, kamera se ne sme trajno premakniti
    const rest = this.camera.position.clone();
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - rawDt * 2.2);
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.32;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.24;
    }

    this.studio.renderer.render(this.studio.scene, this.camera);
    this.camera.position.copy(rest);
    scheduleNextFrame(
      this.studio.renderer,
      this.tick,
      (id) => (this.frameId = id),
      () => this.active
    );
  };

  public dispose(): void {
    this.active = false;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    const el = this.studio.renderer.domElement;
    this.container.removeEventListener('pointerdown', this.onPointerDown, true);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointercancel', this.onPointerUp);
    this.ro.disconnect();
    this.controls.dispose();
    this.studio.dispose();
  }
}
