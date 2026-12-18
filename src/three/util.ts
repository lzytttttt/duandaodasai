import * as THREE from 'three';

export const TAU = Math.PI * 2;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(a: number, b: number, x: number): number {
  if (a === b) return x < a ? 0 : 1;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
}

export function easeInQuad(t: number): number {
  const x = clamp01(t);
  return x * x;
}

export function easeOutQuad(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) * (1 - x);
}

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function randRange(rng: () => number, a: number, b: number): number {
  return a + (b - a) * rng();
}

export function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
}

/** Piecewise-linear keyed curve lookup: keys = [[t, value], ...] sorted by t. */
export function keyCurve(keys: ReadonlyArray<readonly [number, number]>, t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a[0] && t <= b[0]) {
      const span = b[0] - a[0];
      const k = span <= 1e-8 ? 0 : (t - a[0]) / span;
      return a[1] + (b[1] - a[1]) * k;
    }
  }
  return last[1];
}

/** Safe CSS colour parser. Never throws, never spams the console for bad input. */
export function safeColor(input: string | null | undefined, fallback: string): THREE.Color {
  const c = new THREE.Color();
  const trySet = (s: string): boolean => {
    if (!s || typeof s !== 'string') return false;
    const v = s.trim();
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) || /^rgba?\(/i.test(v) || /^hsla?\(/i.test(v) || /^[a-z]{3,20}$/i.test(v)) {
      try {
        c.set(v);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  };
  if (input && trySet(input)) return c;
  c.set(fallback);
  return c;
}

/** Emissive steam/etc. helper: run a callback for every mesh inside root. */
export function forEachMesh(root: THREE.Object3D, cb: (mesh: THREE.Mesh, mat: THREE.Material) => void): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material;
    if (Array.isArray(mat)) mat.forEach((x) => cb(m, x));
    else cb(m, mat);
  });
}

/** Dispose all geometries, materials and textures under (and including) root. */
export function disposeHierarchy(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh || (o as THREE.Points).isPoints || (o as THREE.LineSegments).isLineSegments) {
      const geo = (mesh as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (geo) geo.dispose();
    }
    const holder = o as unknown as { material?: THREE.Material | THREE.Material[] };
    const mats = holder.material;
    if (mats) {
      if (Array.isArray(mats)) mats.forEach(disposeMaterial);
      else disposeMaterial(mats);
    }
  });
}

export function disposeMaterial(mat: THREE.Material): void {
  const m = mat as unknown as Record<string, unknown>;
  for (const key of Object.keys(m)) {
    const val = m[key];
    if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
      (val as THREE.Texture).dispose();
    }
  }
  mat.dispose();
}

/** Linear interpolation between two hex colours clamped to 0..1 (used for mood tints). */
export function mixHex(a: string, b: string, t: number): string {
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  ca.lerp(cb, clamp01(t));
  return `#${ca.getHexString()}`;
}
