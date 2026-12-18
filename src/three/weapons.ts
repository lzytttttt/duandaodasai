import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { FinishStyle, GlowLevel, HandleLook, PatternTexture, WeaponKind } from '../game/types';
import type { TextureLibrary } from './textures';
import { clamp, clamp01, keyCurve, lerp, safeColor, smoothstep, TAU } from './util';

export type Key2 = readonly [number, number];

export interface WeaponMeta {
  kind: WeaponKind;
  bladeLen: number;
  frameLen: number;
  handleLen: number;
  bladeStartX: number;
  bladeEndX: number;
  guardX: number;
  centerY: (v: number) => number;
  edgeY: (v: number) => number;
  isAxe?: boolean;
}

export interface WeaponAppearance {
  kind: WeaponKind;
  pattern: PatternTexture;
  hamon: boolean;
  steelTint: string;
  glow: GlowLevel;
  handleVisible: boolean;
  look: HandleLook;
}

// ---------------------------------------------------------------------------
//  Sword blade definitions (local +X = blade direction, guard at -len/2, tip at +len/2)
// ---------------------------------------------------------------------------
interface SwordSpec {
  len: number;
  thickness: number;
  ridge: number;
  spine: Key2[];
  edge: Key2[];
  bend: (v: number) => number;
  fuller?: { u: number; half: number; v0: number; v1: number; depth: number };
  vSeg: number;
  uSeg: number;
}

const NO_BEND = (): number => 0;

const SWORDS: Record<Exclude<WeaponKind, 'vikingAxe'>, SwordSpec> = {
  bowie: {
    len: 0.34,
    thickness: 0.0088,
    ridge: 0.58,
    spine: [[0, 0.027], [0.2, 0.031], [0.45, 0.035], [0.6, 0.035], [0.72, 0.028], [0.84, 0.017], [0.93, 0.007], [1, 0]],
    edge: [[0, -0.029], [0.25, -0.032], [0.5, -0.036], [0.68, -0.039], [0.8, -0.036], [0.9, -0.025], [0.97, -0.010], [1, 0]],
    bend: NO_BEND,
    fuller: { u: 0.24, half: 0.11, v0: 0.06, v1: 0.4, depth: 0.35 },
    vSeg: 26,
    uSeg: 8,
  },
  katana: {
    len: 0.74,
    thickness: 0.0072,
    ridge: 0.6,
    spine: [[0, 0.016], [0.15, 0.0155], [0.75, 0.013], [0.92, 0.010], [0.97, 0.006], [1, 0]],
    edge: [[0, -0.018], [0.12, -0.017], [0.8, -0.0145], [0.93, -0.010], [0.975, -0.005], [1, 0]],
    bend: (v) => 0.05 * Math.pow(v, 1.9),
    vSeg: 44,
    uSeg: 8,
  },
  gladius: {
    len: 0.52,
    thickness: 0.0082,
    ridge: 0.5,
    spine: [[0, 0.030], [0.3, 0.032], [0.62, 0.036], [0.72, 0.035], [0.82, 0.030], [0.91, 0.019], [0.97, 0.008], [1, 0]],
    edge: [[0, -0.030], [0.3, -0.032], [0.62, -0.036], [0.72, -0.035], [0.82, -0.030], [0.91, -0.019], [0.97, -0.008], [1, 0]],
    bend: NO_BEND,
    fuller: { u: 0.22, half: 0.12, v0: 0.05, v1: 0.5, depth: 0.45 },
    vSeg: 36,
    uSeg: 8,
  },
  kukri: {
    len: 0.36,
    thickness: 0.0095,
    ridge: 0.5,
    spine: [[0, 0.019], [0.18, 0.022], [0.42, 0.03], [0.62, 0.036], [0.78, 0.03], [0.9, 0.018], [0.97, 0.007], [1, 0]],
    edge: [[0, -0.021], [0.15, -0.027], [0.34, -0.042], [0.56, -0.058], [0.74, -0.063], [0.87, -0.052], [0.95, -0.032], [1, 0]],
    bend: (v) => -0.085 * Math.pow(v, 2.1),
    vSeg: 30,
    uSeg: 8,
  },
  claymore: {
    len: 0.98,
    thickness: 0.0088,
    ridge: 0.52,
    spine: [[0, 0.029], [0.4, 0.027], [0.72, 0.023], [0.86, 0.018], [0.94, 0.010], [1, 0]],
    edge: [[0, -0.031], [0.4, -0.029], [0.72, -0.024], [0.86, -0.018], [0.94, -0.009], [1, 0]],
    bend: NO_BEND,
    fuller: { u: 0.27, half: 0.1, v0: 0.04, v1: 0.46, depth: 0.5 },
    vSeg: 48,
    uSeg: 8,
  },
  scimitar: {
    len: 0.8,
    thickness: 0.008,
    ridge: 0.55,
    spine: [[0, 0.019], [0.2, 0.023], [0.48, 0.03], [0.7, 0.035], [0.84, 0.03], [0.93, 0.018], [0.98, 0.006], [1, 0]],
    edge: [[0, -0.021], [0.2, -0.026], [0.48, -0.035], [0.68, -0.04], [0.82, -0.036], [0.92, -0.024], [0.975, -0.009], [1, 0]],
    bend: (v) => 0.17 * Math.pow(v, 1.9),
    vSeg: 46,
    uSeg: 8,
  },
  zweihander: {
    len: 1.25,
    thickness: 0.0092,
    ridge: 0.55,
    spine: [[0, 0.026], [0.3, 0.024], [0.7, 0.019], [0.86, 0.015], [0.94, 0.009], [1, 0]],
    edge: [[0, -0.026], [0.3, -0.024], [0.7, -0.020], [0.86, -0.015], [0.94, -0.008], [1, 0]],
    bend: NO_BEND,
    fuller: { u: 0.24, half: 0.09, v0: 0.04, v1: 0.55, depth: 0.55 },
    vSeg: 56,
    uSeg: 8,
  },
};

// Axe head geometry (local +X = cutting direction, +Y = up along handle when displayed horizontally)
const AXE = {
  yAt: (v: number) => 0.035 + lerp(-0.215, 0.265, v),
  xBack: (v: number) => 0.15 + 0.09 * Math.pow(2 * v - 1, 2),
  xFront: (v: number) => 0.565 - 0.2 * Math.pow(2 * v - 1, 2),
};

export const WEAPON_META: Record<WeaponKind, WeaponMeta> = {
  bowie: {
    kind: 'bowie', bladeLen: 0.34, frameLen: 0.34, handleLen: 0.16, bladeStartX: -0.17, bladeEndX: 0.17, guardX: -0.17,
    centerY: NO_BEND, edgeY: (v) => keyCurve(SWORDS.bowie.edge, v),
  },
  katana: {
    kind: 'katana', bladeLen: 0.74, frameLen: 0.74, handleLen: 0.27, bladeStartX: -0.37, bladeEndX: 0.37, guardX: -0.37,
    centerY: SWORDS.katana.bend, edgeY: (v) => SWORDS.katana.bend(v) + keyCurve(SWORDS.katana.edge, v),
  },
  vikingAxe: {
    kind: 'vikingAxe', bladeLen: 0.52, frameLen: 0.62, handleLen: 0.84, bladeStartX: 0.14, bladeEndX: 0.565, guardX: 0.2,
    centerY: NO_BEND, edgeY: NO_BEND, isAxe: true,
  },
  gladius: {
    kind: 'gladius', bladeLen: 0.52, frameLen: 0.52, handleLen: 0.2, bladeStartX: -0.26, bladeEndX: 0.26, guardX: -0.26,
    centerY: NO_BEND, edgeY: (v) => keyCurve(SWORDS.gladius.edge, v),
  },
  kukri: {
    kind: 'kukri', bladeLen: 0.36, frameLen: 0.36, handleLen: 0.17, bladeStartX: -0.18, bladeEndX: 0.18, guardX: -0.18,
    centerY: SWORDS.kukri.bend, edgeY: (v) => SWORDS.kukri.bend(v) + keyCurve(SWORDS.kukri.edge, v),
  },
  claymore: {
    kind: 'claymore', bladeLen: 0.98, frameLen: 0.98, handleLen: 0.34, bladeStartX: -0.49, bladeEndX: 0.49, guardX: -0.49,
    centerY: NO_BEND, edgeY: (v) => keyCurve(SWORDS.claymore.edge, v),
  },
  scimitar: {
    kind: 'scimitar', bladeLen: 0.8, frameLen: 0.8, handleLen: 0.24, bladeStartX: -0.4, bladeEndX: 0.4, guardX: -0.4,
    centerY: SWORDS.scimitar.bend, edgeY: (v) => SWORDS.scimitar.bend(v) + keyCurve(SWORDS.scimitar.edge, v),
  },
  zweihander: {
    kind: 'zweihander', bladeLen: 1.25, frameLen: 1.25, handleLen: 0.4, bladeStartX: -0.625, bladeEndX: 0.625, guardX: -0.625,
    centerY: NO_BEND, edgeY: (v) => keyCurve(SWORDS.zweihander.edge, v),
  },
};

// ---------------------------------------------------------------------------
//  Build helpers
// ---------------------------------------------------------------------------
class BuildBag {
  readonly geos: THREE.BufferGeometry[] = [];
  readonly mats: THREE.Material[] = [];

  geometry<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  material<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  mesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0, y = 0, z = 0,
    rx = 0, ry = 0, rz = 0,
  ): THREE.Mesh {
    this.geometry(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
  }
}

function latheX(profile: ReadonlyArray<readonly [number, number]>, radial = 14, ovalZ = 1, segments = 20): THREE.LatheGeometry {
  const pts = profile.map(([x, r]) => new THREE.Vector2(Math.max(0.0006, r), x));
  const geo = new THREE.LatheGeometry(pts, radial);
  geo.rotateZ(-Math.PI / 2);
  geo.scale(1, 1, ovalZ);
  void segments;
  return geo;
}

function cylX(r0: number, r1: number, len: number, seg = 16): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, false);
  g.rotateZ(-Math.PI / 2);
  return g;
}

function torusX(radius: number, tube: number, radial = 7, tubular = 18): THREE.TorusGeometry {
  const g = new THREE.TorusGeometry(radius, tube, radial, tubular);
  g.rotateY(Math.PI / 2);
  return g;
}

function sphereGeo(r: number, sx = 1, sy = 1, sz = 1, seg = 16): THREE.SphereGeometry {
  const g = new THREE.SphereGeometry(r, seg, Math.max(8, seg - 4));
  g.scale(sx, sy, sz);
  return g;
}

/** Build a closed, sharp-edged blade surface from a (u,v) parametrisation. u: spine/back (0) -> edge (1); v: guard -> tip. */
function buildBladeSurface(opts: {
  vSeg: number;
  uSeg: number;
  point: (u: number, v: number, out: THREE.Vector2) => void;
  thickness: (u: number, v: number) => number;
  uTile: number;
}): THREE.BufferGeometry {
  const { vSeg, uSeg, point, thickness, uTile } = opts;
  const U = uSeg;
  const L = 2 * U;
  const total = (vSeg + 1) * L;

  // loop layout: top side u=0..1 (z>0), then bottom side u=(U-1)/U..1/U (z<0)
  const loop: Array<{ u: number; side: number }> = [];
  for (let k = 0; k <= U; k++) loop.push({ u: k / U, side: 1 });
  for (let k = 1; k < U; k++) loop.push({ u: 1 - k / U, side: -1 });

  const px = new Float32Array(total);
  const py = new Float32Array(total);
  const pz = new Float32Array(total);
  const pv = new Float32Array(total);
  const tmp = new THREE.Vector2();
  for (let j = 0; j <= vSeg; j++) {
    const v = j / vSeg;
    for (let k = 0; k < L; k++) {
      const { u, side } = loop[k];
      point(u, v, tmp);
      const th = Math.max(0, thickness(u, v));
      const idx = j * L + k;
      px[idx] = tmp.x;
      py[idx] = tmp.y;
      pz[idx] = side * (th * 0.5);
      pv[idx] = u;
    }
  }

  const tri: number[] = [];
  const uvs: number[] = [];
  const pushTri = (ia: number, ib: number, ic: number, va: number, vb: number, vc: number): void => {
    tri.push(px[ia], py[ia], pz[ia], px[ib], py[ib], pz[ib], px[ic], py[ic], pz[ic]);
    uvs.push(va, pv[ia], vb, pv[ib], vc, pv[ic]);
  };

  for (let j = 0; j < vSeg; j++) {
    const vA = (j / vSeg) * uTile;
    const vB = ((j + 1) / vSeg) * uTile;
    for (let k = 0; k < L; k++) {
      const k2 = (k + 1) % L;
      const a0 = j * L + k;
      const a1 = j * L + k2;
      const b0 = (j + 1) * L + k;
      const b1 = (j + 1) * L + k2;
      pushTri(a0, a1, b1, vA, vA, vB);
      pushTri(a0, b1, b0, vA, vB, vB);
    }
  }

  // end caps (start & tip)
  for (const end of [0, 1]) {
    const ringBase = end === 0 ? 0 : vSeg * L;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < L; k++) {
      cx += px[ringBase + k]; cy += py[ringBase + k]; cz += pz[ringBase + k];
    }
    cx /= L; cy /= L; cz /= L;
    const vCap = end === 0 ? 0 : uTile;
    for (let k = 0; k < L; k++) {
      const k2 = (k + 1) % L;
      const ia = ringBase + k;
      const ib = ringBase + k2;
      if (end === 0) {
        tri.push(cx, cy, cz, px[ib], py[ib], pz[ib], px[ia], py[ia], pz[ia]);
        uvs.push(vCap, 0.5, vCap, 0.5, vCap, 0.5);
      } else {
        tri.push(cx, cy, cz, px[ia], py[ia], pz[ia], px[ib], py[ib], pz[ib]);
        uvs.push(vCap, 0.5, vCap, 0.5, vCap, 0.5);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildSwordBlade(spec: SwordSpec): THREE.BufferGeometry {
  const L = spec.len;
  const x0 = -L / 2;
  const tile = Math.max(0.7, L / 0.42);
  const point = (u: number, v: number, out: THREE.Vector2): void => {
    const yS = spec.bend(v) + keyCurve(spec.spine, v);
    const yE = spec.bend(v) + keyCurve(spec.edge, v);
    out.set(x0 + v * L, lerp(yS, yE, u));
  };
  const thickness = (u: number, v: number): number => {
    const T = spec.thickness * (1 - 0.5 * Math.pow(v, 2.2));
    let profile: number;
    if (u <= spec.ridge) profile = lerp(0.84, 1, smoothstep(0, 0.08, u));
    else profile = 1 - (u - spec.ridge) / (1 - spec.ridge);
    let th = T * Math.max(0, profile);
    const f = spec.fuller;
    if (f) {
      const fu = 1 - Math.min(1, Math.abs(u - f.u) / f.half);
      if (fu > 0) {
        const fv = smoothstep(f.v0, f.v0 + 0.06, v) * (1 - smoothstep(f.v1 - 0.06, f.v1, v));
        th *= 1 - f.depth * fu * fv;
      }
    }
    return th;
  };
  return buildBladeSurface({ vSeg: spec.vSeg, uSeg: spec.uSeg, point, thickness, uTile: tile });
}

function buildAxeHead(): THREE.BufferGeometry {
  const point = (u: number, v: number, out: THREE.Vector2): void => {
    const xb = AXE.xBack(v);
    const xf = AXE.xFront(v);
    out.set(lerp(xb, xf, u), AXE.yAt(v));
  };
  const thickness = (u: number, v: number): number => {
    const T = 0.046 * (0.42 + 0.58 * Math.sin(Math.PI * clamp01(v)));
    return T * Math.pow(1 - clamp01(u), 0.8);
  };
  return buildBladeSurface({ vSeg: 34, uSeg: 8, point, thickness, uTile: 1.2 });
}

// ---------------------------------------------------------------------------
//  Glow presets
// ---------------------------------------------------------------------------
const GLOW_CFG: Record<GlowLevel, { color: number; intensity: number; light: number; lightColor: number }> = {
  cold: { color: 0x000000, intensity: 0, light: 0, lightColor: 0xff7a22 },
  warm: { color: 0xff4a16, intensity: 0.5, light: 1.4, lightColor: 0xff5a1e },
  hot: { color: 0xff6e1a, intensity: 1.4, light: 5.2, lightColor: 0xff7424 },
  critical: { color: 0xffa53a, intensity: 2.5, light: 11, lightColor: 0xffa040 },
};

const PATTERN_ROUGH: Record<PatternTexture, number> = {
  plain: 0.26,
  fold: 0.3,
  twist: 0.29,
  canister: 0.34,
  damascus: 0.31,
  hamon: 0.24,
};

// ---------------------------------------------------------------------------
//  Handle materials & shared wrapping details
// ---------------------------------------------------------------------------
interface HandleMats {
  handle: THREE.MeshStandardMaterial;
  guard: THREE.MeshStandardMaterial;
  inlay: THREE.MeshStandardMaterial;
}

function makeHandleMats(look: HandleLook, textures: TextureLibrary, bag: BuildBag): HandleMats {
  const base = safeColor(look.handleColor, '#6b4a2e');
  const white = new THREE.Color(0xffffff);
  const hm = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.03, envMapIntensity: 0.8 });
  const style: FinishStyle = look.finishStyle;
  hm.map = textures.handleGrain;
  hm.color.copy(base);
  hm.bumpMap = textures.handleGrain;
  hm.bumpScale = 0.35;
  switch (style) {
    case 'none':
      hm.roughness = 0.78;
      break;
    case 'polish':
      hm.color.copy(base).lerp(white, 0.05);
      hm.roughness = 0.2;
      hm.metalness = 0.1;
      hm.envMapIntensity = 1.25;
      break;
    case 'wax':
      hm.roughness = 0.38;
      hm.envMapIntensity = 1.05;
      break;
    case 'leather':
      hm.map = textures.wrapLeather;
      hm.bumpMap = textures.wrapLeather;
      hm.bumpScale = 2.2;
      hm.color.copy(base).multiplyScalar(0.92);
      hm.roughness = 0.85;
      hm.bumpScale = 2.4;
      break;
    case 'cord':
      hm.map = textures.wrapCord;
      hm.bumpMap = textures.wrapCord;
      hm.bumpScale = 2.4;
      hm.color.copy(base).lerp(white, 0.04);
      hm.roughness = 0.9;
      break;
    case 'char':
      hm.map = textures.wrapChar;
      hm.bumpMap = textures.wrapChar;
      hm.bumpScale = 1.8;
      hm.color.copy(base).multiplyScalar(0.32);
      hm.roughness = 0.97;
      hm.envMapIntensity = 0.4;
      break;
    case 'inlay':
      hm.color.copy(base);
      hm.roughness = 0.28;
      hm.metalness = 0.12;
      hm.envMapIntensity = 1.3;
      break;
  }
  hm.side = THREE.DoubleSide;
  bag.material(hm);

  const guardCol = safeColor(look.guardColor, '#b08d57');
  const gm = new THREE.MeshStandardMaterial({
    color: guardCol.clone(),
    metalness: 0.93,
    roughness: 0.33,
    envMapIntensity: 1.25,
    bumpMap: textures.streak,
    bumpScale: 0.5,
  });
  bag.material(gm);

  const im = new THREE.MeshStandardMaterial({
    color: guardCol.clone().lerp(new THREE.Color(0xf3c76b), 0.5),
    metalness: 1,
    roughness: 0.2,
    envMapIntensity: 1.45,
  });
  bag.material(im);

  return { handle: hm, guard: gm, inlay: im };
}

function addGripWraps(
  bag: BuildBag, parent: THREE.Object3D, mats: HandleMats, style: FinishStyle,
  xFront: number, xButt: number, rMid: number, ovalZ: number,
): void {
  if (style !== 'leather' && style !== 'cord') return;
  const span = Math.max(0.05, xFront - xButt);
  const isCord = style === 'cord';
  const n = Math.max(3, Math.round(span / (isCord ? 0.024 : 0.03)));
  const tube = isCord ? 0.0021 : 0.003;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = xFront - span * t;
    const bulge = Math.sin(Math.PI * t) * 0.0012;
    const geo = torusX(rMid + bulge + 0.001, tube, 6, 18);
    geo.scale(1, 1, ovalZ);
    const m = bag.mesh(parent, geo, mats.handle, x, 0, 0);
    m.rotation.y = (i % 2 === 0 ? 1 : -1) * (isCord ? 0.26 : 0.14);
  }
}

function addInlay(
  bag: BuildBag, parent: THREE.Object3D, mats: HandleMats,
  xFront: number, xButt: number, rMid: number, ovalZ: number,
): void {
  for (const t of [0.3, 0.72]) {
    const x = lerp(xFront, xButt, t);
    const geo = torusX(rMid + 0.0016, 0.0028, 6, 20);
    geo.scale(1, 1, ovalZ);
    bag.mesh(parent, geo, mats.inlay, x, 0, 0);
  }
  const xm = lerp(xFront, xButt, 0.5);
  const zf = rMid * ovalZ + 0.0012;
  for (const zs of [1, -1]) {
    const geo = new RoundedBoxGeometry(0.024, 0.024, 0.006, 2, 0.002);
    bag.mesh(parent, geo, mats.inlay, xm, 0, zs * zf, 0, 0, Math.PI / 4);
  }
}

// ---------------------------------------------------------------------------
//  Handle builders per weapon
// ---------------------------------------------------------------------------
interface HandleBuild {
  group: THREE.Group;
  mats: HandleMats;
}

function buildHandle(kind: WeaponKind, look: HandleLook, textures: TextureLibrary, bag: BuildBag): HandleBuild {
  const g = new THREE.Group();
  g.name = `handle:${kind}`;
  const mats = makeHandleMats(look, textures, bag);
  const H = mats.handle;
  const G = mats.guard;
  const style = look.finishStyle;

  if (kind === 'bowie') {
    const gx = WEAPON_META.bowie.guardX;
    bag.mesh(g, new RoundedBoxGeometry(0.026, 0.108, 0.036, 3, 0.011), G, gx - 0.013, 0, 0);
    bag.mesh(g, cylX(0.0195, 0.018, 0.018, 16), G, gx - 0.034, 0, 0);
    const xFront = gx - 0.044;
    const xButt = xFront - 0.142;
    bag.mesh(g, latheX([[xButt, 0.0186], [xButt + 0.03, 0.017], [xFront - 0.05, 0.0164], [xFront, 0.0174]], 14, 0.82), H);
    addGripWraps(bag, g, mats, style, xFront, xButt, 0.017, 0.82);
    addInlay(bag, g, mats, xFront, xButt, 0.017, 0.82);
    bag.mesh(g, sphereGeo(0.022, 1.0, 1.12, 0.86), G, xButt - 0.012, 0, 0);
    bag.mesh(g, cylX(0.0185, 0.0185, 0.008, 16), G, xButt - 0.002, 0, 0);
  } else if (kind === 'katana') {
    const gx = WEAPON_META.katana.guardX;
    bag.mesh(g, cylX(0.046, 0.046, 0.009, 28), G, gx - 0.006, 0, 0);
    bag.mesh(g, torusX(0.045, 0.0038, 8, 28), G, gx - 0.006, 0, 0);
    bag.mesh(g, cylX(0.031, 0.031, 0.0045, 22), mats.inlay, gx + 0.0015, 0, 0);
    bag.mesh(g, cylX(0.031, 0.031, 0.0045, 22), mats.inlay, gx - 0.0135, 0, 0);
    // habaki collar at the blade base
    bag.mesh(g, new RoundedBoxGeometry(0.042, 0.046, 0.015, 2, 0.004), G, gx + 0.024, 0.001, 0);
    const xFront = gx - 0.015;
    const xButt = xFront - 0.262;
    bag.mesh(g, latheX([[xButt, 0.0164], [xButt + 0.04, 0.0176], [lerp(xButt, xFront, 0.55), 0.0179], [xFront - 0.04, 0.0172], [xFront, 0.0164]], 16, 0.78), H);
    addGripWraps(bag, g, mats, style, xFront, xButt, 0.0172, 0.78);
    addInlay(bag, g, mats, xFront, xButt, 0.0172, 0.78);
    bag.mesh(g, latheX([[xButt - 0.026, 0.0105], [xButt - 0.018, 0.018], [xButt - 0.006, 0.0192], [xButt + 0.002, 0.0185]], 14, 0.78), G);
  } else if (kind === 'vikingAxe') {
    // the handle *is* the shaft; full-length lathe with a slight swell near the eye
    const xButt = -0.52;
    const xFront = 0.33;
    bag.mesh(g, latheX([[xButt, 0.0208], [xButt + 0.08, 0.019], [xButt + 0.22, 0.0196], [-0.05, 0.0208], [0.12, 0.0238], [0.24, 0.0248], [xFront, 0.0225]], 14, 0.92), H);
    addGripWraps(bag, g, mats, style, -0.37, xButt, 0.0198, 0.92);
    addInlay(bag, g, mats, -0.37, xButt, 0.0198, 0.92);
    // butt cap & iron collars
    bag.mesh(g, latheX([[xButt - 0.022, 0.011], [xButt - 0.016, 0.0205], [xButt - 0.002, 0.0222], [xButt + 0.012, 0.0216]], 14, 0.92), G);
    bag.mesh(g, torusX(0.0235, 0.003, 6, 18), G, 0.14, 0, 0);
  } else if (kind === 'gladius') {
    const gx = WEAPON_META.gladius.guardX;
    bag.mesh(g, new RoundedBoxGeometry(0.03, 0.114, 0.052, 3, 0.014), G, gx - 0.014, 0, 0);
    bag.mesh(g, cylX(0.0205, 0.019, 0.016, 16), G, gx - 0.035, 0, 0);
    const xFront = gx - 0.042;
    const xButt = xFront - 0.148;
    bag.mesh(g, latheX([[xButt, 0.0175], [xButt + 0.03, 0.0202], [lerp(xButt, xFront, 0.5), 0.022], [xFront - 0.03, 0.0204], [xFront, 0.0178]], 14, 0.82), H);
    addGripWraps(bag, g, mats, style, xFront, xButt, 0.0205, 0.82);
    addInlay(bag, g, mats, xFront, xButt, 0.0205, 0.82);
    bag.mesh(g, cylX(0.016, 0.017, 0.022, 14), G, xButt - 0.008, 0, 0);
    bag.mesh(g, sphereGeo(0.033, 0.95, 1.0, 0.82), G, xButt - 0.024, 0, 0);
  } else if (kind === 'kukri') {
    const gx = WEAPON_META.kukri.guardX;
    bag.mesh(g, new RoundedBoxGeometry(0.03, 0.056, 0.036, 3, 0.011), G, gx - 0.015, 0, 0);
    bag.mesh(g, cylX(0.018, 0.017, 0.012, 14), G, gx - 0.034, 0, 0);
    const xFront = gx - 0.036;
    const xButt = xFront - 0.13;
    bag.mesh(g, latheX([[xButt, 0.0172], [xButt + 0.03, 0.0195], [xFront - 0.045, 0.019], [xFront, 0.017]], 14, 0.86), H);
    addGripWraps(bag, g, mats, style, xFront, xButt, 0.0182, 0.86);
    addInlay(bag, g, mats, xFront, xButt, 0.0182, 0.86);
    bag.mesh(g, latheX([[xButt - 0.024, 0.010], [xButt - 0.018, 0.0205], [xButt - 0.004, 0.022], [xButt + 0.004, 0.018]], 14, 0.86), G);
  } else if (kind === 'claymore') {
    const gx = WEAPON_META.claymore.guardX;
    bag.mesh(g, new RoundedBoxGeometry(0.036, 0.064, 0.052, 3, 0.012), G, gx - 0.012, 0, 0);
    for (const s of [1, -1]) {
      bag.mesh(g, new RoundedBoxGeometry(0.03, 0.2, 0.028, 3, 0.012), G, gx + 0.018, s * 0.098, 0, 0, 0, -s * 0.36);
      bag.mesh(g, sphereGeo(0.019, 1, 1, 1, 14), G, gx + 0.054, s * 0.192, 0);
    }
    const xFront = gx - 0.034;
    const xButt = xFront - 0.3;
    bag.mesh(g, latheX([[xButt, 0.0163], [xButt + 0.05, 0.018], [lerp(xButt, xFront, 0.5), 0.0192], [xFront - 0.05, 0.0181], [xFront, 0.017]], 14, 0.86), H);
    addGripWraps(bag, g, mats, style, xFront, xButt, 0.018, 0.86);
    addInlay(bag, g, mats, xFront, xButt, 0.018, 0.86);
    bag.mesh(g, latheX([[xButt - 0.032, 0.013], [xButt - 0.024, 0.0195], [xButt - 0.006, 0.0205], [xButt + 0.004, 0.017]], 14, 0.86), G);
    bag.mesh(g, new THREE.TorusGeometry(0.031, 0.0105, 9, 22), G, xButt - 0.05, 0, 0);
  } else if (kind === 'scimitar') {
    const gx = WEAPON_META.scimitar.guardX;
    bag.mesh(g, new RoundedBoxGeometry(0.03, 0.06, 0.04, 3, 0.011), G, gx - 0.012, 0, 0);
    for (const s of [1, -1]) {
      bag.mesh(g, new RoundedBoxGeometry(0.026, 0.13, 0.024, 3, 0.01), G, gx + 0.004, s * 0.062, 0, 0, 0, -s * 0.28);
      bag.mesh(g, sphereGeo(0.016, 1, 1, 1, 12), G, gx + 0.022, s * 0.125, 0);
    }
    const xFront = gx - 0.032;
    const xButt = xFront - 0.153;
    bag.mesh(g, latheX([[xButt, 0.0155], [xButt + 0.035, 0.0172], [lerp(xButt, xFront, 0.5), 0.0202], [xFront - 0.035, 0.0192], [xFront, 0.017]], 14, 0.8), H);
    addGripWraps(bag, g, mats, style, xFront, xButt, 0.0185, 0.8);
    addInlay(bag, g, mats, xFront, xButt, 0.0185, 0.8);
    bag.mesh(g, latheX([[xButt - 0.046, 0.011], [xButt - 0.032, 0.022], [xButt - 0.016, 0.0235], [xButt + 0.004, 0.0165]], 14, 0.8), G);
    bag.mesh(g, new THREE.TorusGeometry(0.014, 0.004, 6, 16), G, xButt - 0.056, 0, 0);
  } else {
    // zweihander
    const gx = WEAPON_META.zweihander.guardX;
    bag.mesh(g, new RoundedBoxGeometry(0.042, 0.078, 0.056, 3, 0.014), G, gx - 0.014, 0, 0);
    for (const s of [1, -1]) {
      bag.mesh(g, new RoundedBoxGeometry(0.036, 0.3, 0.032, 3, 0.014), G, gx + 0.004, s * 0.15, 0, 0, 0, -s * 0.2);
      bag.mesh(g, sphereGeo(0.022, 1, 1, 1, 14), G, gx + 0.034, s * 0.297, 0);
      const ring = bag.mesh(g, new THREE.TorusGeometry(0.05, 0.009, 8, 22), G, gx - 0.004, s * 0.095, 0);
      ring.rotation.y = s * 0.4;
    }
    const xFront = gx - 0.04;
    const xButt = xFront - 0.35;
    bag.mesh(g, latheX([[xButt, 0.017], [xButt + 0.06, 0.019], [lerp(xButt, xFront, 0.5), 0.0202], [xFront - 0.06, 0.019], [xFront, 0.0175]], 14, 0.86), H);
    addGripWraps(bag, g, mats, style, xFront, xButt, 0.019, 0.86);
    addInlay(bag, g, mats, xFront, xButt, 0.019, 0.86);
    bag.mesh(g, latheX([[xButt - 0.086, 0.012], [xButt - 0.07, 0.026], [xButt - 0.045, 0.033], [xButt - 0.02, 0.026], [xButt + 0.004, 0.018]], 16, 0.9), G);
  }

  return { group: g, mats };
}

// ---------------------------------------------------------------------------
//  WeaponRig
// ---------------------------------------------------------------------------
export class WeaponRig {
  readonly group = new THREE.Group();
  private readonly inner = new THREE.Group();
  private readonly bladeRoot = new THREE.Group();
  private handleRoot: THREE.Group | null = null;
  private readonly light: THREE.PointLight;

  private readonly textures: TextureLibrary;
  private bladeBag = new BuildBag();
  private handleBag = new BuildBag();
  private bladeMat: THREE.MeshStandardMaterial;
  private handleMat: THREE.MeshStandardMaterial | null = null;

  meta: WeaponMeta = WEAPON_META.bowie;
  private kind: WeaponKind | null = null;
  private handleKey = '';
  private glowBase = 0;
  private glowLight = 0;
  private lightColor = 0xff7a22;
  private heatFlash = 0;
  private pattern: PatternTexture = 'plain';
  private emissiveOn = false;

  private wobbleLeft = 0;
  private wobbleDur = 0.55;
  private wobbleAmp = 0;

  constructor(textures: TextureLibrary) {
    this.textures = textures;
    this.group.name = 'weaponRig';
    this.inner.name = 'weaponInner';
    this.group.add(this.inner);
    this.inner.add(this.bladeRoot);
    this.bladeRoot.name = 'bladeRoot';
    this.bladeMat = new THREE.MeshStandardMaterial({
      color: 0xd0d4d8,
      metalness: 0.95,
      roughness: 0.28,
      envMapIntensity: 1.35,
    });
    this.light = new THREE.PointLight(0xff7a22, 0, 4.5, 2);
    this.light.position.set(0, 0.06, 0.22);
    this.inner.add(this.light);
  }

  /** Current blade length (metres) used for framing. */
  get bladeLength(): number {
    return this.meta.frameLen;
  }

  get currentKind(): WeaponKind | null {
    return this.kind;
  }

  setAppearance(app: WeaponAppearance): void {
    if (app.kind !== this.kind) {
      this.kind = app.kind;
      this.meta = WEAPON_META[app.kind];
      this.rebuildBlade(app);
      this.handleKey = '\u0000';
    }
    const hk = app.handleVisible ? `${app.look.guardColor}|${app.look.handleColor}|${app.look.finishStyle}` : 'hidden';
    if (hk !== this.handleKey) {
      this.handleKey = hk;
      this.rebuildHandle(app);
    }
    this.applyBladeLook(app);
  }

  private rebuildBlade(app: WeaponAppearance): void {
    // remove old meshes (keep the point light)
    for (let i = this.bladeRoot.children.length - 1; i >= 0; i--) {
      this.bladeRoot.remove(this.bladeRoot.children[i]);
    }
    this.bladeBag.dispose();
    this.bladeBag = new BuildBag();
    const bag = this.bladeBag;
    const kind = app.kind;
    const bladeMat = bag.material(
      new THREE.MeshStandardMaterial({
        color: 0xd0d4d8,
        metalness: 0.95,
        roughness: 0.28,
        envMapIntensity: 1.35,
      }),
    );
    this.bladeMat = bladeMat;

    const trim = bag.material(
      new THREE.MeshStandardMaterial({
        color: 0x4a4d52,
        metalness: 0.92,
        roughness: 0.4,
        envMapIntensity: 1.1,
        bumpMap: this.textures.streak,
        bumpScale: 0.6,
      }),
    );

    let bladeGeo: THREE.BufferGeometry;
    if (kind === 'vikingAxe') {
      bladeGeo = buildAxeHead();
      bag.mesh(this.bladeRoot, bladeGeo, bladeMat);
      // eye / socket wrapping the shaft
      bag.mesh(this.bladeRoot, new RoundedBoxGeometry(0.118, 0.15, 0.066, 3, 0.016), trim, 0.243, 0.012, 0);
      // decorative bands on socket front
      for (const x of [0.208, 0.28]) {
        bag.mesh(this.bladeRoot, new RoundedBoxGeometry(0.012, 0.13, 0.07, 2, 0.004), trim, x, 0.012, 0);
      }
    } else {
      const spec = SWORDS[kind];
      bladeGeo = buildSwordBlade(spec);
      bag.mesh(this.bladeRoot, bladeGeo, bladeMat);
      if (kind === 'zweihander') {
        // leather-wrapped ricasso & parrying hooks
        const gx = WEAPON_META.zweihander.guardX;
        const leather = bag.material(
          new THREE.MeshStandardMaterial({
            color: 0x2c1c12,
            map: this.textures.wrapLeather,
            roughness: 0.86,
            metalness: 0.02,
            envMapIntensity: 0.5,
          }),
        );
        bag.mesh(this.bladeRoot, new RoundedBoxGeometry(0.17, 0.06, 0.028, 3, 0.008), leather, gx + 0.095, 0, 0);
        for (const [x, rz] of [[gx + 0.175, -0.55], [gx + 0.235, -0.55]] as Array<[number, number]>) {
          bag.mesh(this.bladeRoot, new RoundedBoxGeometry(0.014, 0.092, 0.022, 2, 0.005), trim, x, -0.05, 0, 0, 0, rz);
        }
      }
    }
    if (kind === 'katana') {
      // nothing extra on the blade itself (habaki lives with the handle)
    }

    this.emissiveOn = false;
    this.bladeMat.emissiveMap = null;
    this.pattern = app.pattern;
    this.bladeMat.userData.kind = kind;
  }

  private rebuildHandle(app: WeaponAppearance): void {
    if (this.handleRoot) {
      this.inner.remove(this.handleRoot);
      this.handleRoot = null;
    }
    this.handleBag.dispose();
    this.handleBag = new BuildBag();
    this.handleMat = null;
    if (!app.handleVisible) return;
    const built = buildHandle(app.kind, app.look, this.textures, this.handleBag);
    this.handleRoot = built.group;
    this.handleMat = built.mats.handle;
    this.inner.add(built.group);
  }

  private applyBladeLook(app: WeaponAppearance): void {
    if (app.kind !== this.kind) return;
    this.pattern = app.pattern;
    const tex = this.textures.getBladeTexture(app.pattern, app.hamon);
    const m = this.bladeMat;
    let dirty = false;
    if (m.map !== tex) {
      m.map = tex;
      dirty = true;
    }
    m.roughness = PATTERN_ROUGH[app.pattern];
    const tint = safeColor(app.steelTint, '#b8c2cc');
    m.color.copy(tint).lerp(new THREE.Color(0xffffff), 0.1);

    const cfg = GLOW_CFG[app.glow];
    if (cfg.intensity > 0) {
      if (m.emissiveMap !== this.textures.heatMap) {
        m.emissiveMap = this.textures.heatMap;
        dirty = true;
      }
      m.emissive.setHex(cfg.color);
      this.emissiveOn = true;
      this.glowBase = cfg.intensity;
      this.glowLight = cfg.light;
      this.lightColor = cfg.lightColor;
    } else {
      if (m.emissiveMap !== null) {
        m.emissiveMap = null;
        dirty = true;
      }
      m.emissive.setRGB(0, 0, 0);
      this.emissiveOn = false;
      this.glowBase = 0;
      this.glowLight = 0;
    }
    if (dirty) m.needsUpdate = true;
  }

  /** Brief heat pulse (strike / quench), decays over ~0.4s. */
  flashHeat(amount: number): void {
    this.heatFlash = Math.max(this.heatFlash, amount);
  }

  /** Adds a decaying vibration (failed tests, heavy misses). */
  addWobble(amount: number): void {
    this.wobbleAmp = Math.max(this.wobbleAmp, amount);
    this.wobbleLeft = this.wobbleDur = 0.6;
  }

  /** Local-space point on the blade, optionally on the cutting edge. */
  bladePoint(frac: number, onEdge = false, out = new THREE.Vector3()): THREE.Vector3 {
    const meta = this.meta;
    if (meta.isAxe) {
      const v = clamp01(frac);
      out.set(lerp(0.16, 0.55, v), 0.04 + 0.0, 0.03);
      return out;
    }
    const v = clamp01(frac);
    const x = meta.bladeStartX + v * meta.bladeLen;
    const y = onEdge ? meta.edgeY(v) + 0.004 : meta.centerY(v);
    out.set(x, y, 0.035);
    return out;
  }

  bladePointWorld(frac: number, onEdge = false, out = new THREE.Vector3()): THREE.Vector3 {
    this.bladePoint(frac, onEdge, out);
    return this.inner.localToWorld(out);
  }

  /** World position where the guard meets the grip (for assembly sparks). */
  guardPointWorld(out = new THREE.Vector3()): THREE.Vector3 {
    out.set(this.meta.guardX - 0.01, 0, 0.03);
    return this.inner.localToWorld(out);
  }

  /** World-space center of the weapon (its pivot). */
  centerWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.inner.localToWorld(out.set(0, 0, 0));
  }

  update(dt: number, _time: number): void {
    if (this.heatFlash > 0.0005) {
      this.heatFlash *= Math.exp(-dt * 3.4);
    } else {
      this.heatFlash = 0;
    }
    if (this.emissiveOn) {
      this.bladeMat.emissiveIntensity = this.glowBase * (1 + this.heatFlash * 0.9);
      const flick = 0.9 + 0.1 * Math.sin(_time * 11.3) * Math.sin(_time * 5.1 + 1.2);
      this.light.color.setHex(this.lightColor);
      this.light.intensity = this.glowLight * (1 + this.heatFlash * 0.5) * flick;
    } else {
      this.bladeMat.emissiveIntensity = 0;
      this.light.intensity = 0;
    }
    // wobble
    if (this.wobbleLeft > 0) {
      this.wobbleLeft = Math.max(0, this.wobbleLeft - dt);
      const t = 1 - this.wobbleLeft / this.wobbleDur;
      const decay = (1 - t) * (1 - t);
      const a = this.wobbleDur * t;
      this.inner.rotation.z = Math.sin(a * 62) * decay * this.wobbleAmp;
      this.inner.rotation.x = Math.sin(a * 47 + 1.3) * decay * this.wobbleAmp * 0.65;
      this.inner.position.y = Math.sin(a * 39 + 0.4) * decay * this.wobbleAmp * 0.035;
      if (this.wobbleLeft <= 0) {
        this.wobbleAmp = 0;
        this.inner.rotation.set(0, 0, 0);
        this.inner.position.set(0, 0, 0);
      }
    }
  }

  dispose(): void {
    this.bladeBag.dispose();
    this.handleBag.dispose();
    this.bladeMat.dispose();
    this.light.dispose();
    this.group.clear();
    this.inner.clear();
  }
}

export const WEAPON_KINDS: WeaponKind[] = ['bowie', 'katana', 'vikingAxe', 'gladius', 'kukri', 'claymore', 'scimitar', 'zweihander'];

export { TAU };
