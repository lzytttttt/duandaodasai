import * as THREE from 'three';
import type { FinaleOutcome, TestGrade, TimingGrade } from '../game/types';
import type { TextureLibrary } from './textures';
import type { WeaponRig } from './weapons';
import { clamp, clamp01, lerp, mulberry32, TAU } from './util';

type RGB = readonly [number, number, number];

const COLORS = {
  sparkHot: [3.4, 2.5, 1.25] as RGB,
  sparkOrange: [2.9, 1.2, 0.32] as RGB,
  sparkRed: [1.6, 0.36, 0.08] as RGB,
  ember: [2.6, 0.95, 0.22] as RGB,
  emberDim: [1.3, 0.35, 0.08] as RGB,
  flash: [6.5, 3.6, 1.5] as RGB,
  flashRed: [3.0, 0.9, 0.25] as RGB,
  steam: [0.78, 0.8, 0.84] as RGB,
  steamLight: [0.93, 0.94, 0.96] as RGB,
  steamDim: [0.42, 0.44, 0.48] as RGB,
  smoke: [0.04, 0.035, 0.03] as RGB,
  smokeGrey: [0.1, 0.095, 0.09] as RGB,
  dust: [0.5, 0.64, 0.95] as RGB,
  dustWarm: [0.95, 0.6, 0.32] as RGB,
  gold: [2.8, 1.85, 0.5] as RGB,
  goldDeep: [2.0, 1.1, 0.22] as RGB,
  silver: [1.7, 1.9, 2.2] as RGB,
  star: [2.6, 2.4, 2.0] as RGB,
  starCool: [1.7, 2.1, 2.6] as RGB,
  sand: [1.2, 1.0, 0.62] as RGB,
  wood: [1.7, 1.0, 0.45] as RGB,
  bamboo: [1.1, 1.0, 0.5] as RGB,
  leather: [0.75, 0.45, 0.2] as RGB,
  steelChip: [2.4, 2.1, 1.7] as RGB,
  waterDrop: [1.2, 1.35, 1.6] as RGB,
};

export interface SpawnOpts {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  size0: number; size1: number;
  c0: RGB; c1?: RGB;
  alpha0?: number; alpha1?: number;
  gravity?: number; drag?: number; turb?: number;
}

interface PoolConfig {
  max: number;
  texture: THREE.Texture;
  blending: THREE.Blending;
  opacity?: number;
  renderOrder?: number;
}

const POINT_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
uniform float uPixelScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(0.15, -mv.z);
  gl_PointSize = clamp(aSize * uPixelScale / d, 0.0, 900.0);
  vColor = aColor;
  vAlpha = aAlpha;
}
`;

const POINT_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (vAlpha <= 0.002) discard;
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha * uOpacity;
  if (a <= 0.003) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
}
`;

class ParticlePool {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  private readonly max: number;
  private cursor = 0;
  private anyAlive = false;
  private readonly px: Float32Array; private readonly py: Float32Array; private readonly pz: Float32Array;
  private readonly vx: Float32Array; private readonly vy: Float32Array; private readonly vz: Float32Array;
  private readonly life: Float32Array; private readonly maxLife: Float32Array;
  private readonly s0: Float32Array; private readonly s1: Float32Array;
  private readonly a0: Float32Array; private readonly a1: Float32Array;
  private readonly grav: Float32Array; private readonly drag: Float32Array; private readonly turb: Float32Array;
  private readonly c0r: Float32Array; private readonly c0g: Float32Array; private readonly c0b: Float32Array;
  private readonly c1r: Float32Array; private readonly c1g: Float32Array; private readonly c1b: Float32Array;
  private readonly alive: Uint8Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly geo: THREE.BufferGeometry;

  constructor(scene: THREE.Scene, cfg: PoolConfig, name: string) {
    const max = cfg.max;
    this.max = max;
    this.px = new Float32Array(max); this.py = new Float32Array(max); this.pz = new Float32Array(max);
    this.vx = new Float32Array(max); this.vy = new Float32Array(max); this.vz = new Float32Array(max);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max); this.a1 = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.turb = new Float32Array(max);
    this.c0r = new Float32Array(max); this.c0g = new Float32Array(max); this.c0b = new Float32Array(max);
    this.c1r = new Float32Array(max); this.c1g = new Float32Array(max); this.c1b = new Float32Array(max);
    this.alive = new Uint8Array(max);

    const geo = new THREE.BufferGeometry();
    this.geo = geo;
    this.posAttr = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aColor', this.colAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: cfg.texture },
        uOpacity: { value: cfg.opacity ?? 1 },
        uPixelScale: { value: 600 },
      },
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: cfg.blending,
    });
    this.material = material;
    const points = new THREE.Points(geo, material);
    points.name = `fx:${name}`;
    points.frustumCulled = false;
    points.renderOrder = cfg.renderOrder ?? 5;
    points.matrixAutoUpdate = false;
    this.points = points;
    scene.add(points);
  }

  spawn(o: SpawnOpts): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.px[i] = o.x; this.py[i] = o.y; this.pz[i] = o.z;
    this.vx[i] = o.vx; this.vy[i] = o.vy; this.vz[i] = o.vz;
    this.life[i] = o.life; this.maxLife[i] = o.life;
    this.s0[i] = o.size0; this.s1[i] = o.size1;
    this.a0[i] = o.alpha0 ?? 1; this.a1[i] = o.alpha1 ?? 0;
    this.grav[i] = o.gravity ?? 0; this.drag[i] = o.drag ?? 0; this.turb[i] = o.turb ?? 0;
    const c1 = o.c1 ?? o.c0;
    this.c0r[i] = o.c0[0]; this.c0g[i] = o.c0[1]; this.c0b[i] = o.c0[2];
    this.c1r[i] = c1[0]; this.c1g[i] = c1[1]; this.c1b[i] = c1[2];
    this.alive[i] = 1;
    this.anyAlive = true;
  }

  update(dt: number, time: number): void {
    if (!this.anyAlive) return;
    const { px, py, pz, vx, vy, vz, life, maxLife, s0, s1, a0, a1, grav, drag, turb, alive } = this;
    const posArr = this.posAttr.array as Float32Array;
    const colArr = this.colAttr.array as Float32Array;
    const sizeArr = this.sizeAttr.array as Float32Array;
    const alphaArr = this.alphaAttr.array as Float32Array;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (!alive[i]) {
        if (alphaArr[i] !== 0) {
          alphaArr[i] = 0;
          sizeArr[i] = 0;
        }
        continue;
      }
      life[i] -= dt;
      if (life[i] <= 0) {
        alive[i] = 0;
        alphaArr[i] = 0;
        sizeArr[i] = 0;
        continue;
      }
      any = true;
      const t = 1 - life[i] / maxLife[i];
      const d = Math.exp(-drag[i] * dt);
      vx[i] *= d;
      vz[i] *= d;
      vy[i] = vy[i] * d + grav[i] * dt;
      if (turb[i] !== 0) {
        const ph = i * 1.37 + time * 0.7;
        px[i] += Math.sin(time * 2.4 + ph) * turb[i] * dt;
        pz[i] += Math.cos(time * 2.0 + ph * 1.3) * turb[i] * dt;
        vy[i] += Math.sin(time * 3.1 + ph) * turb[i] * 0.35 * dt;
      }
      px[i] += vx[i] * dt;
      py[i] += vy[i] * dt;
      pz[i] += vz[i] * dt;
      // fade the tail, grow/shrink with a slight ease-out
      const ease = 1 - (1 - t) * (1 - t);
      const alpha = lerp(a0[i], a1[i], t);
      const size = lerp(s0[i], s1[i], ease);
      const i3 = i * 3;
      posArr[i3] = px[i]; posArr[i3 + 1] = py[i]; posArr[i3 + 2] = pz[i];
      colArr[i3] = lerp(this.c0r[i], this.c1r[i], t);
      colArr[i3 + 1] = lerp(this.c0g[i], this.c1g[i], t);
      colArr[i3 + 2] = lerp(this.c0b[i], this.c1b[i], t);
      sizeArr[i] = size;
      alphaArr[i] = alpha;
    }
    this.anyAlive = any;
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  clear(): void {
    this.alive.fill(0);
    this.anyAlive = true; // force one upload pass to hide everything
  }

  set pixelScale(v: number) {
    this.material.uniforms.uPixelScale.value = v;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}

// ---------------------------------------------------------------------------
//  Confetti (instanced planes)
// ---------------------------------------------------------------------------
const CONFETTI_MAX = 560;

interface ConfettiData {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  wx: number; wy: number; wz: number;
  life: number; maxLife: number;
  phase: number; landed: boolean;
}

class ConfettiField {
  readonly mesh: THREE.InstancedMesh;
  private readonly data: ConfettiData[] = [];
  private readonly alive: Uint8Array;
  private readonly geo: THREE.PlaneGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly dummy = new THREE.Object3D();
  private cursor = 0;
  private anyAlive = false;
  private readonly rng = mulberry32(9911);
  private readonly color = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.geo = new THREE.PlaneGeometry(0.06, 0.032, 1, 1);
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.55,
      roughness: 0.32,
      side: THREE.DoubleSide,
      envMapIntensity: 1.4,
      emissive: new THREE.Color(0x221408),
      emissiveIntensity: 0.35,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, CONFETTI_MAX);
    this.mesh.name = 'fx:confetti';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.alive = new Uint8Array(CONFETTI_MAX);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < CONFETTI_MAX; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.color.setRGB(1, 1, 1));
      this.data.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, life: 0, maxLife: 1, phase: 0, landed: false });
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  spawn(origin: THREE.Vector3, count: number, palette: string[]): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % CONFETTI_MAX;
      const d = this.data[i];
      const r = this.rng;
      const ang = r() * TAU;
      const rad = Math.sqrt(r()) * 3.4;
      d.x = origin.x + Math.cos(ang) * rad;
      d.z = origin.z + Math.sin(ang) * rad * 0.55;
      d.y = origin.y + 2.4 + r() * 2.2;
      d.vx = (r() - 0.5) * 1.4;
      d.vy = -0.5 - r() * 1.2;
      d.vz = (r() - 0.5) * 0.9;
      d.rx = r() * TAU; d.ry = r() * TAU; d.rz = r() * TAU;
      d.wx = (r() - 0.5) * 12; d.wy = (r() - 0.5) * 10; d.wz = (r() - 0.5) * 9;
      d.maxLife = d.life = 4.2 + r() * 2.8;
      d.phase = r() * TAU;
      d.landed = false;
      this.alive[i] = 1;
      this.color.set(palette[Math.floor(r() * palette.length)]);
      this.mesh.setColorAt(i, this.color);
      this.anyAlive = true;
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number, floorY: number): void {
    if (!this.anyAlive) return;
    let any = false;
    for (let i = 0; i < CONFETTI_MAX; i++) {
      if (!this.alive[i]) continue;
      const d = this.data[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.alive[i] = 0;
        this.dummy.position.set(0, -50, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      any = true;
      if (!d.landed) {
        const flutter = Math.sin(d.phase + d.life * 5.2);
        d.vx += flutter * 0.9 * dt;
        d.vz += Math.cos(d.phase + d.life * 4.1) * 0.6 * dt;
        d.vy += -1.6 * dt;
        const drag = Math.exp(-1.1 * dt);
        d.vx *= drag; d.vz *= drag; d.vy *= drag;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;
        const floor = floorY + 0.015;
        if (d.y <= floor) {
          d.y = floor;
          d.landed = true;
          d.vx = d.vy = d.vz = 0;
          d.wx = d.wy = d.wz = 0;
        }
      }
      const scale = Math.min(1, d.life / 0.7, (d.maxLife - d.life) / 0.18 + 0.15);
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(d.rx, d.ry, d.rz);
      this.dummy.scale.setScalar(Math.max(0.001, scale));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.anyAlive = any;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.alive.fill(0);
    this.anyAlive = true;
    for (let i = 0; i < CONFETTI_MAX; i++) {
      this.dummy.position.set(0, -50, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
  }
}

// ---------------------------------------------------------------------------
//  FxSystem
// ---------------------------------------------------------------------------
export class FxSystem {
  private readonly rng = mulberry32(20261);
  private readonly sparks: ParticlePool;
  private readonly embers: ParticlePool;
  private readonly steam: ParticlePool;
  private readonly smoke: ParticlePool;
  private readonly dust: ParticlePool;
  private readonly stars: ParticlePool;
  private readonly gold: ParticlePool;
  private readonly confetti: ConfettiField;
  private readonly tmp = new THREE.Vector3();
  /** Global particle density multiplier (reduceMotion lowers this). */
  density = 1;
  private time = 0;
  private waves: Array<{ left: number; count: number; palette: string[]; origin: THREE.Vector3 }> = [];

  constructor(scene: THREE.Scene, textures: TextureLibrary) {
    this.sparks = new ParticlePool(scene, { max: 1600, texture: textures.glow, blending: THREE.AdditiveBlending, renderOrder: 8 }, 'sparks');
    this.embers = new ParticlePool(scene, { max: 520, texture: textures.glow, blending: THREE.AdditiveBlending, renderOrder: 7 }, 'embers');
    this.steam = new ParticlePool(scene, { max: 360, texture: textures.puff, blending: THREE.NormalBlending, renderOrder: 6 }, 'steam');
    this.smoke = new ParticlePool(scene, { max: 280, texture: textures.puffAlt, blending: THREE.NormalBlending, renderOrder: 6 }, 'smoke');
    this.dust = new ParticlePool(scene, { max: 260, texture: textures.glow, blending: THREE.AdditiveBlending, renderOrder: 4 }, 'dust');
    this.stars = new ParticlePool(scene, { max: 300, texture: textures.star, blending: THREE.AdditiveBlending, renderOrder: 9 }, 'stars');
    this.gold = new ParticlePool(scene, { max: 280, texture: textures.glow, blending: THREE.AdditiveBlending, renderOrder: 9 }, 'gold');
    this.confetti = new ConfettiField(scene);
  }

  private r(a: number, b: number): number {
    return a + (b - a) * this.rng();
  }

  private count(base: number): number {
    const n = Math.round(base * this.density * (0.55 + this.rng() * 0.45));
    return Math.max(1, n);
  }

  // ------------------------------------------------------------------ core bursts
  private sparkBurst(origin: THREE.Vector3, count: number, dir: THREE.Vector3, opts: { speed: number; spread: number; life: number; size: number; hot?: boolean }): void {
    const d = this.tmp.copy(dir).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const sp = opts.speed * (0.25 + 0.75 * Math.sqrt(this.rng()));
      const vx = d.x * sp + this.r(-opts.spread, opts.spread) * sp;
      const vy = d.y * sp + this.r(-opts.spread * 0.65, opts.spread) * sp + 0.35 * sp * (opts.hot ? 1 : 0.5);
      const vz = d.z * sp + this.r(-opts.spread, opts.spread) * sp;
      const hot = this.rng() < 0.45;
      this.sparks.spawn({
        x: origin.x + this.r(-0.02, 0.02), y: origin.y + this.r(0, 0.02), z: origin.z + this.r(-0.02, 0.02),
        vx, vy, vz,
        life: opts.life * (0.45 + this.rng() * 0.8),
        size0: opts.size * (0.6 + this.rng() * 0.8), size1: opts.size * 0.15,
        c0: hot ? COLORS.sparkHot : COLORS.sparkOrange,
        c1: hot ? COLORS.sparkRed : COLORS.sparkRed,
        alpha0: 1, alpha1: 0.2,
        gravity: -7.8, drag: 1.1, turb: 0.25,
      });
    }
    void up;
  }

  private flash(origin: THREE.Vector3, size: number, color: RGB, life = 0.13, light = false): void {
    this.sparks.spawn({
      x: origin.x, y: origin.y, z: origin.z, vx: 0, vy: 0.25, vz: 0,
      life, size0: size * 0.45, size1: size, c0: color, c1: color, alpha0: 1, alpha1: 0, gravity: 0, drag: 2,
    });
    if (light) {
      this.sparks.spawn({
        x: origin.x, y: origin.y, z: origin.z + 0.05, vx: 0, vy: 0.4, vz: 0,
        life: life * 1.6, size0: size * 0.9, size1: size * 1.8, c0: COLORS.flashRed, c1: COLORS.sparkRed, alpha0: 0.5, alpha1: 0, gravity: 0, drag: 2,
      });
    }
  }

  /** Hammer hit on the blade. */
  strike(origin: THREE.Vector3, dir: THREE.Vector3, quality: TimingGrade, strong = false): void {
    if (quality === 'miss') {
      this.sparkBurst(origin, this.count(5), dir, { speed: 1.2, spread: 0.8, life: 0.3, size: 0.018 });
      this.puffSmoke(origin, this.count(4), 0.35, 0.5);
      return;
    }
    const q = quality === 'perfect' ? 1 : 0.62;
    this.flash(origin, (strong ? 0.5 : 0.38) * (quality === 'perfect' ? 1.15 : 0.85), COLORS.flash, 0.14, true);
    this.sparkBurst(origin, this.count((strong ? 96 : 70) * q), dir, { speed: strong ? 5.6 : 4.8, spread: 0.72, life: 0.85, size: 0.032, hot: true });
    // a few slow, bright "pops"
    for (let i = 0; i < this.count(6 * q); i++) {
      this.sparks.spawn({
        x: origin.x + this.r(-0.03, 0.03), y: origin.y + this.r(0, 0.05), z: origin.z + this.r(-0.03, 0.03),
        vx: this.r(-0.8, 0.8), vy: this.r(0.6, 1.9), vz: this.r(-0.1, 0.9),
        life: this.r(0.5, 1.0), size0: 0.045, size1: 0.01, c0: COLORS.sparkHot, c1: COLORS.sparkRed, alpha0: 1, alpha1: 0, gravity: -4.5, drag: 0.8, turb: 0.4,
      });
    }
  }

  /** Small hit when assembling the guard / handle. */
  assemblyTap(origin: THREE.Vector3, quality: TimingGrade): void {
    if (quality === 'miss') {
      this.puffSmoke(origin, 2, 0.25, 0.35);
      return;
    }
    const q = quality === 'perfect' ? 1 : 0.6;
    this.flash(origin, 0.18, COLORS.flash, 0.1);
    this.sparkBurst(origin, this.count(16 * q), new THREE.Vector3(0.2, 0.7, 0.6), { speed: 2.4, spread: 0.9, life: 0.5, size: 0.022 });
  }

  /** Named-target impact sparks (metal-ish targets). */
  testImpact(origin: THREE.Vector3, grade: TestGrade, dir: THREE.Vector3): void {
    const q = grade === 'perfect' ? 1 : grade === 'good' ? 0.65 : grade === 'ok' ? 0.4 : 0.2;
    if (grade !== 'fail') this.flash(origin, 0.3 * q + 0.1, COLORS.flash, 0.12);
    this.sparkBurst(origin, this.count(54 * q), dir, { speed: 4.2, spread: 0.8, life: 0.75, size: 0.028, hot: true });
  }

  // ------------------------------------------------------------------ continuous emitters
  spawnEmbers(origin: THREE.Vector3, count: number, halfX: number, halfZ: number): void {
    for (let i = 0; i < count; i++) {
      const hot = this.rng() < 0.5;
      this.embers.spawn({
        x: origin.x + this.r(-halfX, halfX), y: origin.y + this.r(0, 0.12), z: origin.z + this.r(-halfZ, halfZ),
        vx: this.r(-0.35, 0.35), vy: this.r(0.55, 1.7), vz: this.r(-0.3, 0.5),
        life: this.r(1.6, 3.8), size0: this.r(0.018, 0.04), size1: 0.006,
        c0: hot ? COLORS.ember : COLORS.emberDim, c1: COLORS.sparkRed, alpha0: 1, alpha1: 0,
        gravity: 0.55, drag: 0.35, turb: 0.85,
      });
    }
  }

  spawnSmoke(origin: THREE.Vector3, count: number, scale: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      this.smoke.spawn({
        x: origin.x + this.r(-spread, spread), y: origin.y + this.r(0, 0.1), z: origin.z + this.r(-spread, spread),
        vx: this.r(-0.25, 0.25), vy: this.r(0.5, 1.3), vz: this.r(-0.2, 0.35),
        life: this.r(1.4, 2.8), size0: this.r(0.14, 0.24) * scale, size1: this.r(0.6, 1.0) * scale,
        c0: COLORS.smokeGrey, c1: COLORS.smoke, alpha0: 0.55, alpha1: 0, gravity: 0.25, drag: 1.1, turb: 0.35,
      });
    }
  }

  private puffSmoke(origin: THREE.Vector3, count: number, scale: number, spread: number): void {
    this.spawnSmoke(origin, count, scale + 0.2, spread);
  }

  spawnSteam(origin: THREE.Vector3, count: number, halfX: number, halfZ: number, power = 1): void {
    for (let i = 0; i < count; i++) {
      const big = this.rng() < 0.55;
      this.steam.spawn({
        x: origin.x + this.r(-halfX, halfX), y: origin.y + this.r(-0.02, 0.06), z: origin.z + this.r(-halfZ, halfZ),
        vx: this.r(-0.22, 0.22), vy: this.r(0.7, 1.7) * power, vz: this.r(-0.2, 0.35),
        life: this.r(1.5, 3.2), size0: (big ? this.r(0.22, 0.42) : this.r(0.1, 0.2)) * power, size1: (big ? this.r(0.9, 1.5) : this.r(0.45, 0.7)) * power,
        c0: big ? COLORS.steam : COLORS.steamLight, c1: COLORS.steamDim, alpha0: big ? 0.55 : 0.75, alpha1: 0,
        gravity: 0.55, drag: 1.15, turb: 0.42,
      });
    }
  }

  spawnWaterDrops(origin: THREE.Vector3, count: number, halfX: number, halfZ: number): void {
    for (let i = 0; i < count; i++) {
      this.sparks.spawn({
        x: origin.x + this.r(-halfX, halfX), y: origin.y, z: origin.z + this.r(-halfZ, halfZ),
        vx: this.r(-0.7, 0.7), vy: this.r(1.2, 2.9), vz: this.r(-0.5, 0.8),
        life: this.r(0.4, 0.8), size0: this.r(0.02, 0.04), size1: 0.008, c0: COLORS.waterDrop, c1: COLORS.steamDim, alpha0: 0.9, alpha1: 0,
        gravity: -6.5, drag: 0.5, turb: 0,
      });
    }
  }

  /** Continuous belt grinder spray. */
  spawnGrinderSparks(origin: THREE.Vector3, count: number, boost = 1): void {
    for (let i = 0; i < count; i++) {
      const sp = this.r(1.3, 4.4) * (0.6 + 0.5 * boost);
      const hot = this.rng() < 0.55;
      this.sparks.spawn({
        x: origin.x + this.r(-0.03, 0.03), y: origin.y + this.r(-0.03, 0.03), z: origin.z + this.r(-0.01, 0.03),
        vx: -0.5 * sp + this.r(-1.0, 1.0), vy: -0.25 * sp + this.r(-0.7, 1.1), vz: 0.72 * sp + this.r(-0.3, 0.7),
        life: this.r(0.35, 0.85), size0: this.r(0.018, 0.04), size1: 0.006,
        c0: hot ? COLORS.sparkHot : COLORS.sparkOrange, c1: COLORS.sparkRed, alpha0: 1, alpha1: 0.1,
        gravity: -5.6, drag: 0.9, turb: 0.15,
      });
    }
  }

  /** Slow floating dust mote (fades out over its lifetime). */
  spawnMote(rect: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }, warm = false): void {
    const life = this.r(4.5, 8.5);
    this.dust.spawn({
      x: this.r(rect.x0, rect.x1), y: this.r(rect.y0, rect.y1), z: this.r(rect.z0, rect.z1),
      vx: this.r(-0.05, 0.05), vy: this.r(-0.035, 0.045), vz: this.r(-0.04, 0.04),
      life, size0: this.r(0.014, 0.03), size1: this.r(0.03, 0.055),
      c0: warm ? COLORS.dustWarm : COLORS.dust, c1: warm ? COLORS.dustWarm : COLORS.dust,
      alpha0: 0.55, alpha1: 0, gravity: 0, drag: 0, turb: 0.12,
    });
  }

  spawnSand(origin: THREE.Vector3, count: number, dirX: number, dirZ: number): void {
    for (let i = 0; i < count; i++) {
      this.sparks.spawn({
        x: origin.x + this.r(-0.04, 0.04), y: origin.y + this.r(-0.03, 0.03), z: origin.z + this.r(-0.03, 0.03),
        vx: dirX * this.r(0.2, 1.2) + this.r(-0.25, 0.25), vy: this.r(-0.5, 0.5), vz: dirZ * this.r(0.2, 1.0) + this.r(-0.2, 0.2),
        life: this.r(0.5, 1.1), size0: this.r(0.016, 0.034), size1: 0.008, c0: COLORS.sand, c1: COLORS.sand, alpha0: 0.8, alpha1: 0,
        gravity: -3.2, drag: 0.3, turb: 0.2,
      });
    }
  }

  spawnDebris(origin: THREE.Vector3, count: number, colors: RGB[], speed: number, gravity = -6, size = 0.034): void {
    for (let i = 0; i < count; i++) {
      const c = colors[Math.floor(this.rng() * colors.length)];
      this.sparks.spawn({
        x: origin.x + this.r(-0.06, 0.06), y: origin.y + this.r(-0.04, 0.08), z: origin.z + this.r(-0.04, 0.08),
        vx: this.r(-1, 1) * speed, vy: this.r(0.1, 1.2) * speed * 0.8, vz: this.r(-0.4, 0.9) * speed,
        life: this.r(0.45, 1.0), size0: this.r(size * 0.6, size * 1.4), size1: size * 0.2, c0: c, c1: c, alpha0: 0.95, alpha1: 0.1,
        gravity, drag: 0.45, turb: 0.1,
      });
    }
  }

  /** Sparkles along the blade during polishing. */
  polish(rig: WeaponRig, intensity = 1): void {
    const n = this.count(26 * intensity);
    const p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const frac = this.rng();
      rig.bladePointWorld(frac, this.rng() < 0.55, p);
      p.z += this.r(-0.02, 0.08) + 0.04;
      p.x += this.r(-0.03, 0.03);
      p.y += this.r(-0.02, 0.04);
      const star = this.rng() < 0.65;
      this.stars.spawn({
        x: p.x, y: p.y, z: p.z, vx: this.r(-0.12, 0.12), vy: this.r(0.06, 0.35), vz: this.r(-0.05, 0.12),
        life: this.r(0.45, 1.1), size0: this.r(0.06, 0.13), size1: this.r(0.02, 0.05),
        c0: star ? COLORS.star : COLORS.gold, c1: star ? COLORS.silver : COLORS.goldDeep, alpha0: 1, alpha1: 0,
        gravity: 0.05, drag: 0.8, turb: 0.15,
      });
    }
    for (let i = 0; i < this.count(8 * intensity); i++) {
      rig.bladePointWorld(this.rng(), this.rng() < 0.4, p);
      this.gold.spawn({
        x: p.x + this.r(-0.05, 0.05), y: p.y + this.r(0, 0.06), z: p.z + this.r(0.02, 0.09),
        vx: this.r(-0.1, 0.1), vy: this.r(0.1, 0.4), vz: this.r(-0.05, 0.1),
        life: this.r(0.6, 1.3), size0: this.r(0.015, 0.03), size1: 0.006, c0: COLORS.gold, c1: COLORS.goldDeep, alpha0: 1, alpha1: 0,
        gravity: 0.08, drag: 0.7, turb: 0.2,
      });
    }
  }

  spawnGold(origin: THREE.Vector3, count: number, radius: number, up = 1, palette: 'gold' | 'silver' = 'gold'): void {
    for (let i = 0; i < count; i++) {
      const a = this.rng() * TAU;
      const rad = Math.sqrt(this.rng()) * radius;
      this.gold.spawn({
        x: origin.x + Math.cos(a) * rad, y: origin.y + this.r(-0.3, 1.6), z: origin.z + Math.sin(a) * rad * 0.6,
        vx: this.r(-0.25, 0.25), vy: this.r(0.05, 0.55) * up, vz: this.r(-0.2, 0.25),
        life: this.r(1.4, 3.2), size0: this.r(0.02, 0.05), size1: 0.008,
        c0: palette === 'gold' ? COLORS.gold : COLORS.silver, c1: palette === 'gold' ? COLORS.goldDeep : COLORS.silver, alpha0: 1, alpha1: 0,
        gravity: 0.12, drag: 0.5, turb: 0.35,
      });
    }
  }

  /** Confetti + gold dust celebration. */
  celebrate(origin: THREE.Vector3, outcome: FinaleOutcome): void {
    if (outcome === 'eliminated') return;
    const gold = ['#ffd45e', '#ffb347', '#fff0b8', '#ff8a3d', '#e3b04b', '#ffe08a'];
    const silver = ['#dfe8ff', '#b9c6d8', '#ffffff', '#ffd35a', '#9fb3cc'];
    const mixed = ['#ffd45e', '#ffb347', '#fff0b8', '#e33a2e', '#b3121f', '#ffe08a'];
    if (outcome === 'champion') {
      this.confetti.spawn(origin, this.count(240), mixed);
      this.waves = [
        { left: 0.55, count: this.count(140), palette: gold, origin: origin.clone() },
        { left: 1.15, count: this.count(160), palette: mixed, origin: origin.clone() },
        { left: 1.85, count: this.count(120), palette: gold, origin: origin.clone() },
      ];
      this.spawnGold(origin, this.count(70), 2.2, 1.4);
    } else {
      this.confetti.spawn(origin, this.count(120), silver);
      this.waves = [{ left: 0.8, count: this.count(70), palette: silver, origin: origin.clone() }];
      this.spawnGold(origin, this.count(24), 1.8, 1, 'silver');
    }
  }

  // ------------------------------------------------------------------ tick
  update(dt: number, pixelScale: number): void {
    this.time += dt;
    for (const p of [this.sparks, this.embers, this.steam, this.smoke, this.dust, this.stars, this.gold]) {
      p.pixelScale = pixelScale;
      p.update(dt, this.time);
    }
    this.confetti.update(dt, 0.02);
    // delayed confetti waves
    if (this.waves.length > 0) {
      for (const w of this.waves) {
        w.left -= dt;
        if (w.left <= 0) {
          this.confetti.spawn(w.origin, w.count, w.palette);
          w.left = 999;
        }
      }
      this.waves = this.waves.filter((w) => w.left < 900);
    }
  }

  clearTransient(): void {
    this.waves = [];
  }

  dispose(): void {
    this.sparks.dispose();
    this.embers.dispose();
    this.steam.dispose();
    this.smoke.dispose();
    this.dust.dispose();
    this.stars.dispose();
    this.gold.dispose();
    this.confetti.dispose();
  }
}

export { COLORS, clamp, clamp01 };
