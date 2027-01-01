import * as THREE from 'three';
import { applyOffset, fitView } from '../../engine/fitCamera';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Snd } from '../../engine/sound';
import { createStudioRenderer, isSoftwareGl, scheduleNextFrame, StudioContext } from '../../engine/threeUtils';
import { Army, Figure, Kind, loadArmy, slikeTu, partOf } from './army';
import { buildCavern, caveLight, Cavern, RIM, WATER } from './cavern';
import { carvedSigns } from './oznake';
import { flinch, GAIT, restPose, settle, Stage, strike, stride, duck, vault } from './choreo';
import { stoneSounds } from './zvoki';
import { ChessMove, ChessState, inCheck, isW, kingSq, ROOKHOP } from './chessEngine';
import { drawPiece } from './pieceArt';

interface Runner {
  fig: THREE.Object3D;
  from: number;
  to: number;
}
const SHARP_KEY = 'raka-chess-ostrina';
/** Poteza v teku: hoja, zamah, udarec, umiritev. */
interface Act {
  move: ChessMove;
  runners: Runner[];
  victimSq: number;
  victim: THREE.Object3D | null;
  quick: boolean;
  t: number;
  u: number;
  stage: 'turn' | 'walk' | 'wind' | 'after';
  dir: THREE.Vector3;
  home: THREE.Vector3;
  p0: THREE.Vector3;
  /** višina trdnjave, ki jo kralj preskoči */
  over?: number;
  pose?: Parameters<typeof settle>[2];
}
interface Shard {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  w: THREE.Vector3;
  size: number;
  life: number;
  rest: boolean;
}
interface Puff {
  s: THREE.Sprite;
  v: THREE.Vector3;
  t: number;
  max: number;
  size: number;
}

const TMP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const TMP2 = new THREE.Vector3();
const CRUMB = new THREE.DodecahedronGeometry(1, 0);
function softDot(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 6.28;
    const d = Math.random() * 30;
    const r = 16 + Math.random() * 22;
    const px = 64 + Math.cos(a) * d;
    const py = 64 + Math.sin(a) * d;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,.2)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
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

  private pieceMeshes: (THREE.Object3D | null)[] = Array(64).fill(null);
  private army: Army | null = null;
  private cavern: Cavern;
  private shards: Shard[] = [];
  private puffs: Puff[] = [];
  private puffTex = softDot();
  private glints: { mesh: THREE.Mesh; life: number }[] = [];
  private anim: Act | null = null;
  private onAnimDone: ((m: ChessMove) => void) | null = null;
  private clock = 0;
  private selected = -1;
  /** kamera se ob jemanju za hip približa dogajanju */
  private cine = 0;
  private cineAt = new THREE.Vector3();
  private cineDir = new THREE.Vector3(0, 0, -1);
  /** upočasnitev v trenutku udarca */
  private slow = 0;
  public onReady: () => void = () => {};

  private flip = false;
  private hoveredSq = -1;
  private shake = 0;
  private hitstop = 0;
  private camPreset: ChessCamPreset = 'classic';
  private last: ChessState | null = null;
  private camGoalPos = new THREE.Vector3(0, 9.8, 10.6);
  private camGoalTarget = new THREE.Vector3(0, 0.2, 0.2);
  private camTransitioning = false;
  private fill!: THREE.DirectionalLight;

  private active = true;
  private frameId = 0;
  private lastTime = performance.now();
  private ro: ResizeObserver;
  private onSquareClick: (sq: number) => void;
  private pointerDownPos = { x: 0, y: 0 };

  constructor(private container: HTMLElement, onSquareClick: (sq: number) => void) {
    stoneSounds();
    this.onSquareClick = onSquareClick;
    this.studio = createStudioRenderer(container, 0x0d0a09, 0);
    const { scene, renderer } = this.studio;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this.camera.position.copy(this.camGoalPos);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = !isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minPolarAngle = 0.01;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 20;
    this.controls.enablePan = false;
    this.controls.target.copy(this.camGoalTarget);
    this.controls.addEventListener('start', () => {
      this.camTransitioning = false;
    });

    // mesečina skozi strop, topla svetloba ognjev in odsevi jame
    scene.environmentIntensity = 0.35;
    void caveLight(renderer).then((env) => {
      if (!this.active) return env.dispose();
      scene.environment = env;
      scene.environmentIntensity = 0.8;
    });
    const key = new THREE.DirectionalLight(0xd6e4ff, 3.1);
    key.position.set(4.5, 14, -3.2);
    if (!isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      const c = key.shadow.camera;
      c.left = c.bottom = -6.6;
      c.right = c.top = 6.6;
      c.near = 4;
      c.far = 26;
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.025;
      key.shadow.radius = 3;
    }
    this.fill = new THREE.DirectionalLight(0xffcf9e, 0.8);
    this.fill.position.set(-3, 6, 9);
    this.full = renderer.getPixelRatio();
    try {
      // telefon, ki mu je bilo zadnjič prehudo, začne stopnjo pod polno ostrino in ne spet čisto na vrhu
      const was = Number(localStorage.getItem(SHARP_KEY)) || 0;
      if (was > 1 && !isSoftwareGl) this.sharpness(was - 1);
    } catch {
      // polna ostrina
    }
    if (import.meta.env.VITE_TEST) this.addGauge();
    scene.add(key, this.fill);

    this.cavern = buildCavern(!isSoftwareGl);
    this.boardGroup.add(this.cavern.group);
    scene.add(this.boardGroup, this.pieceGroup, this.arrows, this.magic, this.markerGroup, this.fxGroup);

    // dokler ni figur in kamna, je dvorana zastrta
    const zastor = document.createElement('div');
    zastor.className = 'zastor';
    zastor.innerHTML = '<rx-kocke class="kocke sredi" size="84"></rx-kocke>';
    container.appendChild(zastor);
    // če povezava vmes pade, poskuša, dokler se ne vrne
    const nalozi = (): unknown => this.active && loadArmy(!isSoftwareGl).then(vojska, () => window.setTimeout(nalozi, 2500));
    const vojska = (a: Army) => {
      if (!this.active) return;
      this.army = a;
      if (this.last) this.syncBoard(this.last, -1, [], null, this.flip);
      this.onReady();
      void slikeTu().then(() => {
        zastor.classList.add('gre');
        window.setTimeout(() => zastor.remove(), 350);
      });
    };
    nalozi();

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

  /** a–h in 1–8, vklesani v kamniti rob */
  private signs = carvedSigns(RIM.mid, RIM.top);

  private sqWorld(sq: number): [number, number] {
    const c = sq & 7;
    const r = sq >> 3;
    return [c - 3.5, 3.5 - r];
  }

  private tokens: Record<string, THREE.Group> = {};
  private flat = false;

  private createPieceMesh(piece: string): THREE.Object3D | null {
    if (this.flat) {
      const g = (this.tokens[piece] ??= this.buildToken(piece)).clone();
      g.rotation.y = this.flip ? Math.PI : 0;
      return g;
    }
    if (!this.army) return null;
    const f = this.army.make(piece);
    f.rotation.y = this.facing(isW(piece));
    return f;
  }
  /** beli gledajo proti črnim in obratno */
  private facing(white: boolean): number {
    return white ? Math.PI : 0;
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

  public syncBoard(
    state: ChessState,
    selectedSq: number,
    legalForSel: ChessMove[],
    lastMove: ChessMove | null,
    flip: boolean
  ): void {
    if (this.flip !== flip) {
      this.flip = flip;
      // brez prehoda: kamera pri pogledu od zgoraj ne more čez navpičnico, sicer obkroži šahovnico
      this.applyCameraPreset(this.camPreset, false);
      if (this.orbit && !this.flat && this.last) this.swing = Math.PI;
    }

    this.last = state;
    if (!this.signs.group.parent) this.boardGroup.add(this.signs.group);
    this.signs.face(flip);
    this.toppled = null;
    this.selected = selectedSq;
    // figure postavi na novo
    for (let sq = 0; sq < 64; sq++) {
      const old = this.pieceMeshes[sq];
      if (old) {
        this.pieceGroup.remove(old);
        this.pieceMeshes[sq] = null;
      }
      const p = state.b[sq];
      const mesh = p !== '.' ? this.createPieceMesh(p) : null;
      if (mesh) {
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

  public updateMarkers(state: ChessState, selectedSq: number, legalForSel: ChessMove[], lastMove: ChessMove | null, danger: number[] = [], pick: number[] = [], foe = false): void {
    this.markerGroup.clear();
    this.selected = selectedSq;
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
    if (selectedSq >= 0) add(this.gSq, selectedSq, foe ? 0xff8a3c : 0x2fd08a, 0.75, 0.016);
    for (const m of legalForSel) {
      if (m.cap) add(this.gRing, m.t, 0xee2f3a, 0.95, 0.022);
      else add(this.gDot, m.t, foe ? 0xff8a3c : 0x1fae70, 0.95, 0.022);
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

  private toppled: { mesh: THREE.Object3D; t: number; dir: number } | null = null;
  /** Ob matu se kralj prevrne. */
  public toppleKing(sq: number): void {
    const mesh = this.pieceMeshes[sq];
    if (mesh && !this.flat) this.toppled = { mesh, t: 0, dir: Math.random() < 0.5 ? 1 : -1 };
  }

  private finale = false;
  /** Šah mat: figura, ki drži kralja na muhi, stopi do njega in ga razbije. Na šahovnici se položaj ne spremeni. */
  public assault(state: ChessState, move: ChessMove, onDone: () => void): void {
    const pace = this.pace;
    this.pace = 1;
    this.finale = true;
    this.dropped = -1;
    if (!this.flat && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // kamera se približa kralju
      const [x, z] = this.sqWorld(move.t);
      this.camGoalPos.lerp(TMP.set(x, 0.6, z), 0.4);
      this.camGoalTarget.lerp(TMP.set(x, 0.5, z), 0.92);
      this.camTransitioning = true;
    }
    this.animateMove(state, { ...move, ep: undefined, castle: undefined, promo: undefined }, () => {
      this.pace = pace;
      this.finale = false;
      onDone();
    });
  }
  public wide(): void {
    this.applyCameraPreset(this.camPreset, true);
  }

  /** 1 = običajno, manj = hitreje (igra na uro) */
  public pace = 1;
  public animateMove(_state: ChessState, move: ChessMove, onDone: (m: ChessMove) => void): void {
    const dropped = this.dropped === move.f;
    this.dropped = -1;
    const fig = this.pieceMeshes[move.f];
    if (!fig) {
      onDone(move);
      return;
    }
    const runners: Runner[] = [{ fig, from: move.f, to: move.t }];
    if (move.castle) {
      const [rf, rt] = ROOKHOP[move.t];
      const rook = this.pieceMeshes[rf];
      if (rook) runners.push({ fig: rook, from: rf, to: rt });
    }
    const victimSq = move.ep ? move.t + (isW(move.p) ? -8 : 8) : move.cap ? move.t : -1;
    const [x0, z0] = this.sqWorld(move.f);
    const [x1, z1] = this.sqWorld(move.t);
    const dir = new THREE.Vector3(x1 - x0, 0, z1 - z0).normalize();
    this.anim = {
      move,
      runners,
      victimSq,
      victim: victimSq >= 0 ? this.pieceMeshes[victimSq] : null,
      quick: this.flat || (dropped && victimSq < 0 && !move.castle),
      t: 0,
      u: 0,
      stage: 'turn',
      dir,
      home: new THREE.Vector3(x0, 0, z0),
      p0: fig.position.clone(),
    };
    // figura, spuščena na nasprotnika, napade s svojega polja
    if (!this.anim.quick && !move.castle) fig.position.set(x0, 0, z0);
    if (move.castle && !this.flat && runners[1]) this.anim.over = new THREE.Box3().setFromObject(runners[1].fig).max.y;
    this.onAnimDone = onDone;
    if (this.flat) Snd.chessSlide();
  }

  private stageFx: Stage = {
    dust: (x, z, n, size = 0.7) => {
      for (let i = 0; i < n && this.puffs.length < 90; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffTex, color: 0xb9a688, transparent: true, opacity: 0, depthWrite: false }));
        const a = Math.random() * Math.PI * 2;
        s.position.set(x + Math.cos(a) * 0.3, 0.06 + Math.random() * 0.12, z + Math.sin(a) * 0.3);
        this.fxGroup.add(s);
        this.puffs.push({ s, v: new THREE.Vector3(Math.cos(a) * (0.35 + Math.random() * 0.6), 0.18 + Math.random() * 0.35, Math.sin(a) * (0.35 + Math.random() * 0.6)), t: 0, max: 0.7 + Math.random() * 0.8, size: size * (0.5 + Math.random() * 0.6) });
      }
    },
    shake: (a) => {
      this.shake = Math.max(this.shake, a);
    },
    flash: (x, y, z, hex, size) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      m.position.set(x, y, z);
      m.userData.size = size;
      this.fxGroup.add(m);
      this.glints.push({ mesh: m, life: 0.5 });
    },
  };

  /** Figura se razleti na svoje prave kose, vsak odleti po svoje in se skotali po plošči. */
  private shatter(sq: number, victim: THREE.Object3D, dir: THREE.Vector3, kind: Kind): void {
    this.pieceGroup.remove(victim);
    if (this.pieceMeshes[sq] === victim) this.pieceMeshes[sq] = null;
    const [x, z] = this.sqWorld(sq);
    if (this.flat || !this.army) {
      this.stageFx.flash(x, 0.08, z, 0xffc46a, 3.4);
      this.shake = 0.12;
      if (this.finale) Snd.kingFalls();
      else Snd.chessSmash();
      Snd.weapon(kind);
      return;
    }
    const v = victim as Figure;
    const mat = this.army.rubble[v.userData.white ? 'w' : 'k'];
    const force = { p: 1, n: 1.15, b: 1.05, r: 1.5, q: 1.2, k: 1.45 }[kind];
    const from = new THREE.Vector3();
    for (const c of this.army.chunks[v.userData.kind]) {
      const m = new THREE.Mesh(c.geo, mat);
      m.position.copy(c.at).applyQuaternion(victim.quaternion).add(victim.position);
      m.quaternion.copy(victim.quaternion);
      m.castShadow = !isSoftwareGl;
      this.fxGroup.add(m);
      from.set(m.position.x - x, 0, m.position.z - z);
      const high = Math.min(1.2, c.at.y);
      const p = (0.5 + high * 1.5) * force;
      const vel = new THREE.Vector3(dir.x * p * (0.7 + Math.random() * 1.3) + from.x * 5 + (Math.random() - 0.5) * 1.6, (0.6 + Math.random() * 1.9) * (0.4 + high) * force, dir.z * p * (0.7 + Math.random() * 1.3) + from.z * 5 + (Math.random() - 0.5) * 1.6);
      if (kind === 'r' || kind === 'n') vel.multiply(new THREE.Vector3(1.25, 0.7, 1.25)); // zdrobljena od zgoraj
      this.shards.push({ mesh: m, v: vel, w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(11), size: c.size, life: 2.3 + Math.random() * 0.7, rest: false });
    }
    // drobir
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(CRUMB, mat);
      m.scale.setScalar(0.012 + Math.random() * 0.03);
      m.position.set(x + (Math.random() - 0.5) * 0.4, 0.3 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.4);
      this.fxGroup.add(m);
      this.shards.push({ mesh: m, v: new THREE.Vector3(dir.x * 2 + (Math.random() - 0.5) * 5, 1 + Math.random() * 3.4, dir.z * 2 + (Math.random() - 0.5) * 5), w: new THREE.Vector3(8, 5, 9), size: 0.02, life: 1.6 + Math.random() * 0.8, rest: false });
    }
    this.stageFx.dust(x, z, 22, 1.7);
    this.shake = 0.42 * force;
    this.hitstop = 0.06;
    this.slow = this.pace < 1 ? 0 : 0.55;
    if (this.finale) {
      this.stageFx.flash(x, 0.08, z, 0xffc46a, 9);
      this.stageFx.flash(x, 0.5, z, 0xffe6ae, 5);
      this.stageFx.dust(x, z, 34, 2.6);
      this.shake = 0.95;
      this.hitstop = 0.14;
      this.slow = 1.3;
      Snd.kingFalls();
    } else Snd.chessSmash();
    Snd.weapon(kind);
    Snd.rubble();
  }

  private bottom = 0;
  /** ob menjavi igralca kamera obkroži šahovnico (dva igralca, en zaslon) */
  public orbit = false;
  private swing = 0;
  /** pokončni telefon z malo šahovnico: številke so na njej, zato gre velika čisto do roba zaslona */
  private close = false;
  /** dodaten prostor spodaj, kadar je odprta analiza */
  private side = 0;
  /** koliko prostora vzameta pult spodaj in mala tabla na levi */
  public setBottom(px: number, left = 0, close = false): void {
    if (this.bottom === px && this.side === left && this.close === close) return;
    this.bottom = px;
    this.close = close;
    this.side = left;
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
      this.cavern.plain(flat);
      if (this.last) this.syncBoard(this.last, -1, [], null, this.flip);
    }
    const sign = this.flip ? -1 : 1;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const tall = h > w;
    const dir =
      preset === 'classic'
        ? new THREE.Vector3(0, tall ? (this.close ? 1.24 : 1.12) : 0.86, (tall ? 1 : 1.1) * sign)
        : preset === 'overhead'
        ? new THREE.Vector3(0, 1, 0.012 * sign)
        : new THREE.Vector3(0.62 * sign, tall ? 0.95 : 0.66, 0.8 * sign);
    const e = RIM.out; // z vklesanimi oznakami vred
    const near = tall && this.close;
    const ex = near ? 4.05 : e;
    this.signs.digits(!near);
    const pts: THREE.Vector3[] = [];
    for (const x of [-ex, ex]) for (const z of [-e, e]) pts.push(new THREE.Vector3(x, 0, z), new THREE.Vector3(x * 0.86, flat ? 0 : 1.75, z * 0.86));
    const low = h < 500;
    const ins = tall ? { t: near ? 74 : 88, r: near ? 2 : 6, b: Math.max(150, this.bottom), l: near ? 2 : 6 } : low ? { t: 56, r: 64, b: 6, l: Math.max(236, this.side) } : { t: 78, r: 20, b: Math.max(96, this.bottom), l: Math.max(flat ? 20 : 170, this.side) };
    const g = fitView(pts, new THREE.Vector3(0, 0.1, 0), dir, this.camera.fov, w, h, ins);
    this.camGoalPos.copy(g.pos);
    this.camGoalTarget.copy(g.look);
    this.offGoal = { x: g.ox, y: g.oy };
    this.controls.maxDistance = g.pos.length() * 1.15;
    // pri črnih figurah pride topla svetloba z druge strani, vedno od igralca
    this.fill.position.set(-3 * sign, 6, 9 * sign);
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

  /** koliko dela ima grafika v eni sliki */
  public load(): Record<string, unknown> {
    const { renderer: r, scene } = this.studio;
    const by: Record<string, [number, number]> = {};
    scene.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry) return;
      const n = ((m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3) * ((m as THREE.InstancedMesh).count ?? 1);
      let top: THREE.Object3D = o;
      while (top.parent && top.parent !== scene) top = top.parent;
      const b = (by[`${top.type}${top.id}`] ??= [0, 0]);
      b[0]++;
      b[1] += Math.round(n);
    });
    return { calls: r.info.render.calls, tris: r.info.render.triangles, tex: r.info.memory.textures, px: r.getPixelRatio(), by };
  }

  /** sredina polja na zaslonu */
  public screenOf(sq: number): [number, number] {
    const r = this.studio.renderer.domElement.getBoundingClientRect();
    const p = this.boardGroup.localToWorld(new THREE.Vector3((sq & 7) - 3.5, 0.15, 3.5 - (sq >> 3))).project(this.camera);
    return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height];
  }

  private pickSquare(clientX: number, clientY: number): number {
    const p = this.boardPoint(clientX, clientY);
    const ground = p && Math.abs(p.x) < 4 && Math.abs(p.z) < 4 ? Math.floor(4 - p.z) * 8 + Math.floor(p.x + 4) : -1;
    if (ground >= 0 && (this.flat || this.isTarget(ground))) return ground;
    const rect = this.studio.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const found: number[] = [];
    for (const h of this.raycaster.intersectObjects(this.pieceGroup.children, true)) {
      let cur: THREE.Object3D | null = h.object;
      while (cur && !(typeof cur.userData.sq === 'number' && cur.userData.sq >= 0)) cur = cur.parent;
      if (cur && !found.includes(cur.userData.sq)) found.push(cur.userData.sq);
    }
    if (ground >= 0 && !found.includes(ground)) found.push(ground);
    // visoka figura spredaj zakrije nižjo za njo: prednost ima cilj, nato figura, ki se res lahko premakne
    return found.find((q) => this.isTarget(q)) ?? found.find((q) => this.canMove(q)) ?? found[0] ?? -1;
  }

  /** ali ima figura na tem polju kakšno potezo */
  public canMove: (sq: number) => boolean = () => false;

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

  /** Potek poteze: obrat, hoja, zamah, udarec, korak na osvojeno polje. */
  private play(a: Act, dt: number): void {
    const lead = a.runners[0];
    const [x1, z1] = this.sqWorld(a.move.t);
    const step = dt / this.pace;
    if (a.quick) {
      // pogled od zgoraj ali spust z vlečenjem
      const hop = !!a.move.castle && a.runners.length > 1;
      const dur = hop ? 0.55 : this.flat ? 0.26 : 0.14;
      a.t += step;
      const u = Math.min(1, a.t / dur);
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      for (const r of a.runners) {
        const [x0, z0] = this.sqWorld(r.from);
        const [x, z] = this.sqWorld(r.to);
        if (r === lead) r.fig.position.lerpVectors(a.p0, TMP.set(x1, 0, z1), e);
        else r.fig.position.set(THREE.MathUtils.lerp(x0, x, e), 0, THREE.MathUtils.lerp(z0, z, e));
      }
      if (hop) {
        // žeton kralja se dvigne in gre čez trdnjavo
        const s0 = (lead.fig.userData.s0 ??= lead.fig.scale.x) as number;
        lead.fig.scale.setScalar(s0 * (1 + 0.32 * Math.sin(u * Math.PI)));
        lead.fig.position.y = 0.5 * Math.sin(u * Math.PI);
      }
      if (a.victim && u >= 0.6) {
        this.shatter(a.victimSq, a.victim, a.dir, a.move.p.toLowerCase() as Kind);
        a.victim = null;
      }
      if (u >= 1) this.done(a);
      return;
    }
    if (a.move.castle && a.runners.length > 1) return this.castle(a, step);
    const fig = lead.fig as Figure;
    const kind = fig.userData.kind;
    const g = GAIT[kind];
    const [vx, vz] = a.victimSq >= 0 ? this.sqWorld(a.victimSq) : [x1, z1];
    const away = Math.hypot(vx - a.home.x, vz - a.home.z);
    const yaw = Math.atan2(vx - a.home.x, vz - a.home.z);
    const base = this.facing(fig.userData.white);
    const turnTo = (goal: number, u: number, start = base) => {
      let d = (goal - start) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      return start + d * u;
    };
    const hasStrike = !!a.victim && kind !== 'n';
    if (a.stage === 'turn') {
      a.t += step;
      const off = Math.abs(turnTo(yaw, 1) - base);
      const dur = 0.08 + off * 0.16;
      a.u = Math.min(1, a.t / dur);
      fig.rotation.y = turnTo(yaw, a.u);
      if (a.u >= 1) {
        a.stage = 'walk';
        a.t = a.u = 0;
      }
      return;
    }
    if (a.stage === 'walk') {
      // do nasprotnika ali kar na cilj
      const dist = hasStrike ? Math.max(0, away - g.reach) : Math.hypot(x1 - a.home.x, z1 - a.home.z);
      const dur = dist < 0.08 ? 0.05 : g.walk(dist);
      const prev = a.u;
      a.t += step;
      a.u = Math.min(1, a.t / dur);
      const nx = hasStrike ? (vx - a.home.x) / away : a.dir.x;
      const nz = hasStrike ? (vz - a.home.z) / away : a.dir.z;
      if (dist >= 0.08) {
        fig.rotation.y = turnTo(yaw, 1);
        if (kind === 'q') fig.rotation.y += prev * 0; // vrtinec doda koreografija
        const k = stride(fig, a.u, prev, dist, this.stageFx);
        if (kind === 'q') fig.rotation.y = turnTo(yaw, 1) + (a.u < 1 ? k * Math.PI * 2 : 0);
        fig.position.x = a.home.x + nx * dist * k;
        fig.position.z = a.home.z + nz * dist * k;
      }
      // rokada: trdnjava gre hkrati
      for (const r of a.runners.slice(1)) {
        const f = r.fig as Figure;
        const [rx, rz] = this.sqWorld(r.from);
        const [tx, tz] = this.sqWorld(r.to);
        const k = stride(f, a.u, prev, Math.hypot(tx - rx, tz - rz), this.stageFx);
        f.position.x = rx + (tx - rx) * k;
        f.position.z = rz + (tz - rz) * k;
      }
      if (a.victim && kind === 'n') {
        flinch(a.victim, a.u, this.clock, TMP.set(vx, 0, vz), a.dir);
        if (a.u >= 0.8) {
          this.shatter(a.victimSq, a.victim, a.dir, kind);
          a.victim = null;
        }
      }
      if (a.u >= 1) {
        a.t = a.u = 0;
        fig.position.y = 0;
        if (hasStrike) {
          a.stage = 'wind';
          a.home.copy(fig.position);
          a.dir.set(vx - fig.position.x, 0, vz - fig.position.z).normalize();
        } else this.toAfter(a, fig);
      }
      return;
    }
    if (a.stage === 'wind') {
      const prev = a.u;
      a.t += step;
      a.u = Math.min(1, a.t / g.wind);
      strike(fig, a.u, prev, a.home, a.dir);
      if (a.victim) flinch(a.victim, a.u, this.clock, TMP.set(vx, 0, vz), a.dir);
      if (a.u >= 1 && a.victim) {
        this.shatter(a.victimSq, a.victim, a.dir, kind);
        a.victim = null;
        this.toAfter(a, fig);
      }
      return;
    }
    // po udarcu: korak na osvojeno polje in obrat nazaj proti nasprotnikom
    a.t += step;
    const moved = Math.hypot(x1 - a.home.x, z1 - a.home.z);
    const dur = moved > 0.1 ? g.after : 0.22;
    const u = Math.min(1, a.t / dur);
    const e = u * u * (3 - 2 * u);
    if (a.pose) settle(fig, u, a.pose);
    fig.position.set(THREE.MathUtils.lerp(a.home.x, x1, e), moved > 0.1 ? Math.sin(u * Math.PI) * 0.06 : 0, THREE.MathUtils.lerp(a.home.z, z1, e));
    fig.rotation.y = turnTo(base, e, yaw);
    if (u >= 1) this.done(a);
  }

  /** Rokada: trdnjava pristopa do kralja, kralj jo z zaletom preskoči. */
  private castle(a: Act, step: number): void {
    const king = a.runners[0].fig as Figure;
    const rook = a.runners[1].fig as Figure;
    const [rx, rz] = this.sqWorld(a.runners[1].from);
    const [tx, tz] = this.sqWorld(a.runners[1].to);
    const [kx, kz] = this.sqWorld(a.move.t);
    const base = this.facing(king.userData.white);
    const yaw = Math.atan2(a.dir.x, a.dir.z);
    const turn = (f: Figure, from: number, to: number, u: number) => {
      f.rotation.y = from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * THREE.MathUtils.smoothstep(u, 0, 1);
    };
    const prev = a.u;
    a.t += step;
    if (a.stage === 'turn' || a.stage === 'walk') {
      const d = Math.hypot(tx - rx, tz - rz);
      a.stage = 'walk';
      a.u = Math.min(1, a.t / (GAIT.r.walk(d) * 0.9));
      turn(rook, base, yaw + Math.PI, Math.min(1, a.u * 5));
      const k = stride(rook, a.u, prev, d, this.stageFx);
      rook.position.x = rx + (tx - rx) * k;
      rook.position.z = rz + (tz - rz) * k;
      // kralj medtem pogleda proti njej; če ga je igralec vlekel, se vrne na svoje polje
      const b = THREE.MathUtils.smoothstep(a.u, 0, 0.3);
      king.position.lerpVectors(a.p0, a.home, b);
      turn(king, base, yaw, THREE.MathUtils.clamp((a.u - 0.25) / 0.5, 0, 1));
      if (a.u >= 1) {
        a.stage = 'wind';
        a.t = a.u = 0;
        rook.position.set(tx, 0, tz);
        king.position.copy(a.home);
        rook.rotation.x = rook.rotation.z = 0;
      }
      return;
    }
    if (a.stage === 'wind') {
      a.u = Math.min(1, a.t / 1.25);
      const k = vault(king, a.u, prev, a.over ?? 1.3, this.stageFx);
      king.position.x = a.home.x + (kx - a.home.x) * k;
      king.position.z = a.home.z + (kz - a.home.z) * k;
      duck(rook, a.u);
      if (a.u >= 1) {
        a.stage = 'after';
        a.t = a.u = 0;
      }
      return;
    }
    a.u = Math.min(1, a.t / 0.45);
    king.position.set(kx, 0, kz);
    turn(king, yaw, base, a.u);
    turn(rook, yaw + Math.PI, base, a.u);
    if (a.u >= 1) {
      restPose(rook);
      this.done(a);
    }
  }

  private toAfter(a: Act, fig: Figure): void {
    a.stage = 'after';
    a.t = a.u = 0;
    a.home.copy(fig.position);
    a.pose = { x: fig.rotation.x, z: fig.rotation.z, parts: new Map(fig.children.map((c) => [c, c.rotation.clone()])) };
  }

  private done(a: Act): void {
    const cb = this.onAnimDone;
    this.anim = null;
    this.onAnimDone = null;
    if (this.flat || a.quick) Snd.chessPlace();
    else restPose(a.runners[0].fig as Figure);
    if (a.move.promo) {
      const [x, z] = this.sqWorld(a.move.t);
      this.stageFx.flash(x, 0.05, z, 0xffe08a, 6);
      this.stageFx.dust(x, z, 12, 1.2);
      Snd.fanfare();
    }
    cb?.(a.move);
  }

  private gaps: number[] = [];
  private seen = 0;
  private warm = 0;
  private cuts = 0;
  private full = 1;
  /** Ostrina se ravna po telefonu: če slik ni dovolj, se slika malo zmehča, namesto da bi se zatikala. */
  private keepSmooth(now: number): void {
    const gap = now - this.seen;
    this.seen = now;
    // nalaganje in vrnitev v zavihek ne povesta nič o hitrosti telefona
    if (!this.army || document.hidden || gap > 400) {
      this.gaps.length = 0;
      this.warm = now + 2500;
      return;
    }
    if (now < this.warm) return;
    this.gaps.push(gap);
    if (this.gaps.length < 90) return;
    const g = this.gaps.sort((x, y) => x - y);
    const mid = g[45];
    this.gauge?.(mid, g[86]);
    this.gaps = [];
    if (isSoftwareGl || mid < 24 || this.cuts > 3) return;
    this.sharpness(this.cuts + 1);
    try {
      localStorage.setItem(SHARP_KEY, String(this.cuts));
    } catch {
      // naslednjič pač začne pri polni ostrini
    }
  }
  private sharpness(cuts: number): void {
    this.cuts = cuts;
    const r = this.studio.renderer;
    r.setPixelRatio(Math.max(0.9, this.full * Math.pow(0.8, cuts)));
  }

  /** Merilnik za preizkusno različico: slike na sekundo, ostrina in grafični čip. */
  private gauge: ((mid: number, slow: number) => void) | null = null;
  private addGauge(): void {
    const el = document.createElement('div');
    el.className = 'gauge';
    el.textContent = 'meri …';
    this.container.appendChild(el);
    const gl = this.studio.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const chip = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '').replace(/^ANGLE \(|\)$/g, '').split(',').slice(0, 2).join(',').slice(0, 44);
    this.gauge = (mid, slow) => {
      el.textContent = `${Math.round(1000 / mid)} slik/s, najmanj ${Math.round(1000 / slow)} · ostrina ${this.studio.renderer.getPixelRatio().toFixed(1).replace('.', ',')} · ${chip}`;
    };
  }

  /** Vojska ni nikoli čisto mirna: glave se ozirajo, izbrana figura se zbudi. */
  private idle(t: number, dt: number): void {
    if (this.flat) return;
    const k = 1 - Math.exp(-dt * 7);
    for (let sq = 0; sq < 64; sq++) {
      const f = this.pieceMeshes[sq] as Figure | null;
      if (!f || !f.userData.kind || this.toppled?.mesh === f) continue;
      if (this.anim && (this.anim.runners.some((r) => r.fig === f) || this.anim.victim === f)) continue;
      const on = sq === this.selected;
      const s = f.userData.seed;
      const h = partOf(f, 'glava');
      const look = Math.sin(t * 0.33 + s) * Math.sin(t * 0.21 + s * 1.7) * 0.32;
      if (h) {
        h.rotation.y += (look - h.rotation.y) * k;
        h.rotation.x += ((on ? -0.14 : 0) - h.rotation.x) * k;
      }
      if (sq === this.grab && this.dragging) continue;
      f.position.y += ((on ? 0.09 + Math.sin(t * 3.2) * 0.018 : 0) - f.position.y) * k;
      for (const n of ['roke', 'desna', 'leva', 'noge'] as const) {
        const a = partOf(f, n);
        if (a) a.rotation.x += ((on ? (n === 'desna' && f.userData.kind !== 'r' ? 0.12 : -0.2) : 0) - a.rotation.x) * k;
      }
    }
  }

  private frame = 0;
  private tick = (): void => {
    if (!this.active) return;
    const now = performance.now();
    // zasloni s 120 slikami na sekundo bi samo praznili baterijo, 60 je dovolj
    if (!isSoftwareGl && now - this.lastTime < 9.5) {
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }
    const rawDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const t = now / 1000;

    let dt = rawDt;
    if (this.hitstop > 0) {
      this.hitstop -= rawDt;
      dt = 0;
    }
    if (this.slow > 0) {
      this.slow -= rawDt;
      dt *= 0.32;
    }
    this.clock += dt;
    this.cavern.update(t, this.camera);
    if (this.anim && dt > 0) this.play(this.anim, dt);
    this.idle(t, rawDt);

    if (this.toppled && this.toppled.t < 1) {
      const k = this.toppled;
      const was = k.t;
      k.t = Math.min(1, k.t + rawDt * 1.15);
      const e = k.t * k.t * k.t;
      k.mesh.rotation.z = k.dir * e * Math.PI * 0.49;
      k.mesh.position.y = 0.3 * e;
      if (was < 1 && k.t >= 1) {
        this.shake = 0.42;
        this.stageFx.dust(k.mesh.position.x - k.dir * 0.7, k.mesh.position.z, 18, 1.3);
        Snd.stoneStep(2);
        Snd.rubble();
      }
    }

    // kosi kamna
    const q = new THREE.Quaternion();
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      const m = s.mesh;
      s.life -= dt;
      if (s.life <= 0) {
        this.fxGroup.remove(m);
        this.shards.splice(i, 1);
        continue;
      }
      if (s.life < 0.7) {
        // potonejo v ploščo
        m.position.y -= dt * 0.55;
        continue;
      }
      if (s.rest) continue;
      s.v.y -= 9.8 * dt;
      m.position.addScaledVector(s.v, dt);
      const w = s.w.length();
      if (w > 0.01) m.quaternion.premultiply(q.setFromAxisAngle(TMP.copy(s.w).divideScalar(w), w * dt));
      const on = Math.max(Math.abs(m.position.x), Math.abs(m.position.z)) < 5.1;
      const floor = on ? s.size * 0.42 : WATER;
      if (m.position.y < floor) {
        if (!on) {
          this.stageFx.flash(m.position.x, WATER + 0.02, m.position.z, 0x5fb7bd, 1.6);
          s.life = 0;
          continue;
        }
        m.position.y = floor;
        if (Math.abs(s.v.y) < 0.5) {
          s.rest = true;
          continue;
        }
        s.v.y *= -0.3;
        s.v.x *= 0.6;
        s.v.z *= 0.6;
        s.w.multiplyScalar(0.55);
      }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.t += dt;
      const u = p.t / p.max;
      if (u >= 1) {
        this.fxGroup.remove(p.s);
        p.s.material.dispose();
        this.puffs.splice(i, 1);
        continue;
      }
      p.v.multiplyScalar(1 - dt * 2.4);
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.size * (0.35 + u * 0.95));
      p.s.material.opacity = 0.34 * Math.min(1, u * 9) * (1 - u) * (1 - u);
    }
    for (let i = this.glints.length - 1; i >= 0; i--) {
      const g = this.glints[i];
      g.life -= rawDt;
      const u = 1 - g.life / 0.5;
      if (u >= 1) {
        this.fxGroup.remove(g.mesh);
        g.mesh.geometry.dispose();
        (g.mesh.material as THREE.Material).dispose();
        this.glints.splice(i, 1);
        continue;
      }
      g.mesh.scale.setScalar(1 + u * g.mesh.userData.size);
      (g.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.8;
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

    if (this.swing > 0) {
      // hitrejši začetek, mehak konec
      this.swing = Math.max(0, this.swing - rawDt * (0.25 + this.swing * 2.6));
      this.camera.position.copy(this.camGoalPos).applyAxisAngle(UP, this.swing);
      this.controls.target.copy(this.camGoalTarget).applyAxisAngle(UP, this.swing);
    }
    this.controls.update();
    const ko = 1 - Math.exp(-rawDt * 5.5);
    this.off.x += (this.offGoal.x - this.off.x) * ko;
    this.off.y += (this.offGoal.y - this.off.y) * ko;
    applyOffset(this.camera, this.container.clientWidth, this.container.clientHeight, this.off.x, this.off.y);

    // tresljaj ob udarcu velja samo za to sliko, kamera se ne sme trajno premakniti
    const rest = this.camera.position.clone();
    const act = this.anim;
    const hop = !!act?.over && act.stage !== 'after';
    const near = !!act && (!!act.victim || hop) && !this.flat && this.pace >= 1 && !act.quick;
    if (near && (hop || act.stage === 'turn')) this.cineDir.copy(act.dir);
    if (near && hop) this.cineAt.lerp(TMP.set(act.home.x + act.dir.x * 1.2, 1.05, act.home.z), act.t === 0 ? 1 : 0.2);
    else if (near) this.cineAt.lerp(TMP.set(act.home.x * 0.35 + this.sqWorld(act.victimSq)[0] * 0.65, 0.75, act.home.z * 0.35 + this.sqWorld(act.victimSq)[1] * 0.65), act.t === 0 ? 1 : 0.2);
    this.cine += ((near && act.stage !== 'turn' ? 1 : this.slow > 0 ? 1 : 0) - this.cine) * (1 - Math.exp(-rawDt * (near ? 3.2 : 2.2)));
    if (this.cine > 0.002) {
      // kamera se spusti ob stran dvoboja, na stran, kjer je že igralec, nato se vrne na isto mesto
      const k = this.cine * 0.9;
      const tall = this.container.clientHeight > this.container.clientWidth;
      const away = TMP2.set(rest.x, 0, rest.z).normalize();
      const side = Math.sign(this.cineDir.z * away.x - this.cineDir.x * away.z) || 1;
      TMP.set(this.cineDir.z * side * 0.9 + away.x * 0.6, 0, -this.cineDir.x * side * 0.9 + away.z * 0.6).normalize().multiplyScalar(tall ? 4.7 : 3.9);
      TMP.set(this.cineAt.x + TMP.x, tall ? 2.7 : 2.1, this.cineAt.z + TMP.z);
      this.camera.position.lerp(TMP, k);
      const look = TMP2.copy(this.controls.target).lerp(this.cineAt, this.cine * 0.94);
      this.camera.lookAt(look);
      applyOffset(this.camera, this.container.clientWidth, this.container.clientHeight, this.off.x * (1 - k), this.off.y * (1 - k));
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - rawDt * 2.2);
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.32;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.24;
    }

    // figure večinoma stojijo: sence se vsako sliko rišejo samo med potezo in vlečenjem
    const sm = this.studio.renderer.shadowMap;
    sm.autoUpdate = false;
    if (this.anim || this.shards.length || this.toppled || this.dragging || this.frame++ % 4 === 0) sm.needsUpdate = true;
    this.studio.renderer.render(this.studio.scene, this.camera);
    this.camera.position.copy(rest);
    this.keepSmooth(now);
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
