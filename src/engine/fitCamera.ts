import * as THREE from 'three';

/** Rob zaslona (px), ki ga zasedajo gumbi. Predmet se vedno prilega v prostor med njimi. */
export interface Insets {
  t: number;
  r: number;
  b: number;
  l: number;
}
export interface FitGoal {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  /** zamik slike v px, da je predmet na sredini prostega prostora */
  ox: number;
  oy: number;
}

const probe = new THREE.PerspectiveCamera();
const v = new THREE.Vector3();

function box(points: THREE.Vector3[], w: number, h: number) {
  let x0 = 1e9;
  let x1 = -1e9;
  let y0 = 1e9;
  let y1 = -1e9;
  for (const p of points) {
    v.copy(p).project(probe);
    if (v.z > 1) return null;
    const x = ((v.x + 1) / 2) * w;
    const y = ((1 - v.y) / 2) * h;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { x0, x1, y0, y1 };
}

/** Poišče najbližjo kamero v smeri `dir`, pri kateri so vse točke vidne med robovi. */
export function fitView(
  points: THREE.Vector3[],
  look: THREE.Vector3,
  dir: THREE.Vector3,
  fov: number,
  w: number,
  h: number,
  ins: Insets
): FitGoal {
  probe.fov = fov;
  probe.aspect = w / h;
  probe.near = 0.1;
  probe.far = 500;
  probe.updateProjectionMatrix();
  const n = dir.clone().normalize();
  const aw = Math.max(40, w - ins.l - ins.r);
  const ah = Math.max(40, h - ins.t - ins.b);
  let lo = 1;
  let hi = 200;
  let last: ReturnType<typeof box> = null;
  const at = (d: number) => {
    probe.position.copy(look).addScaledVector(n, d);
    probe.lookAt(look);
    probe.updateMatrixWorld();
    return box(points, w, h);
  };
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    const b = at(mid);
    if (b && b.x1 - b.x0 <= aw && b.y1 - b.y0 <= ah) hi = mid;
    else lo = mid;
  }
  last = at(hi);
  const cx = last ? (last.x0 + last.x1) / 2 : w / 2;
  const cy = last ? (last.y0 + last.y1) / 2 : h / 2;
  return {
    pos: look.clone().addScaledVector(n, hi),
    look: look.clone(),
    ox: cx - (ins.l + aw / 2),
    oy: cy - (ins.t + ah / 2),
  };
}

export function applyOffset(cam: THREE.PerspectiveCamera, w: number, h: number, ox: number, oy: number): void {
  cam.setViewOffset(w, h, ox, oy, w, h);
}
