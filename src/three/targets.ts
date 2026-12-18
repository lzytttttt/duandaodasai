import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type {
  KillTarget, StrengthTarget, SharpnessTarget, TestGrade, TestTargets as TestTargetSelection, TestId,
} from '../game/types';
import type { TextureLibrary } from './textures';
import { TEST_PLATFORM_TOP, TEST_STATIONS, TEST_Z } from './layout';
import { clamp01, easeInQuad, easeOutCubic, mulberry32, TAU } from './util';

type TargetId = KillTarget | StrengthTarget | SharpnessTarget;
type TargetKind = TestId;

const STATION_X: Record<TargetKind, number> = {
  kill: TEST_STATIONS.kill,
  strength: TEST_STATIONS.strength,
  sharpness: TEST_STATIONS.sharpness,
};

const KILL_IDS: KillTarget[] = ['bamboo', 'tatami', 'rope'];
const STRENGTH_IDS: StrengthTarget[] = ['steelBar', 'hardwood', 'ironPipe'];
const SHARPNESS_IDS: SharpnessTarget[] = ['sandbag', 'leather', 'ropeCoil'];

interface Kit {
  geos: THREE.BufferGeometry[];
}

function latheY(profile: ReadonlyArray<readonly [number, number]>, radial = 16): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  return new THREE.LatheGeometry(pts, radial);
}

function makeBambooTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const rng = mulberry32(424);
    const g = ctx.createLinearGradient(0, 0, 128, 0);
    g.addColorStop(0, '#7d6b36');
    g.addColorStop(0.3, '#b7a25a');
    g.addColorStop(0.55, '#cbb76b');
    g.addColorStop(0.8, '#a08a49');
    g.addColorStop(1, '#6e5c30');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 256);
    // node rings
    for (const y of [40, 122, 205]) {
      ctx.fillStyle = 'rgba(50,38,16,0.75)';
      ctx.fillRect(0, y - 3, 128, 6);
      ctx.fillStyle = 'rgba(240,225,160,0.35)';
      ctx.fillRect(0, y - 7, 128, 2.5);
    }
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = rng() < 0.5 ? `rgba(40,30,10,${0.05 + rng() * 0.15})` : `rgba(250,235,170,${0.04 + rng() * 0.12})`;
      ctx.fillRect(rng() * 128, rng() * 256, 1 + rng() * 1.4, 6 + rng() * 26);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function makeScuffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 64);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.shadowColor = 'rgba(255,255,255,0.9)';
    ctx.shadowBlur = 8;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(16, 46);
    ctx.quadraticCurveTo(58, 30, 112, 18);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(34, 52);
    ctx.quadraticCurveTo(70, 40, 98, 32);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------
interface Motion {
  obj: THREE.Object3D;
  basePos: THREE.Vector3;
  baseQuat: THREE.Quaternion;
  axis: THREE.Vector3;
  angle: number;
  axis2?: THREE.Vector3;
  angle2?: number;
  drop: THREE.Vector3;
  delay: number;
  dur: number;
  ease: 'in' | 'out';
}

abstract class TargetBase {
  readonly root = new THREE.Group();
  protected motions: Motion[] = [];
  protected pieces: Array<{ obj: THREE.Object3D; basePos: THREE.Vector3; baseQuat: THREE.Quaternion }> = [];
  protected elapsed = 0;
  protected animating = false;
  protected swayAmp = 0;
  protected swayT = 0;
  protected swayFreq = 5.4;
  protected swayDamp = 2.8;
  protected swayAxis = new THREE.Vector3(0, 0, 1);
  protected scuff: THREE.Mesh | null = null;
  protected cutMarks: THREE.Object3D[] = [];
  protected sandTime = 0;
  protected sandLocal = new THREE.Vector3();
  protected rng = mulberry32(17);
  readonly kind: TargetId;
  readonly testKind: TargetKind;

  constructor(kind: TargetId, testKind: TargetKind) {
    this.kind = kind;
    this.testKind = testKind;
    this.root.name = `target:${kind}`;
    this.root.visible = false;
  }

  protected register<T extends THREE.Object3D>(obj: T): T {
    this.pieces.push({ obj, basePos: obj.position.clone(), baseQuat: obj.quaternion.clone() });
    return obj;
  }

  protected addMotion(
    obj: THREE.Object3D, axis: THREE.Vector3, angle: number, drop: THREE.Vector3, delay: number, dur: number, ease: 'in' | 'out' = 'out',
    extra?: { axis: THREE.Vector3; angle: number },
  ): void {
    this.motions.push({
      obj,
      basePos: obj.position.clone(),
      baseQuat: obj.quaternion.clone(),
      axis: axis.clone().normalize(),
      angle,
      axis2: extra ? extra.axis.clone().normalize() : undefined,
      angle2: extra ? extra.angle : undefined,
      drop,
      delay,
      dur,
      ease,
    });
  }

  protected addSway(grade: TestGrade, amounts: Partial<Record<TestGrade, number>>, axis?: THREE.Vector3): void {
    const a = amounts[grade] ?? 0;
    this.swayAmp = a;
    this.swayT = 0;
    if (axis) this.swayAxis.copy(axis);
  }

  reset(): void {
    for (const p of this.pieces) {
      p.obj.position.copy(p.basePos);
      p.obj.quaternion.copy(p.baseQuat);
    }
    this.motions.length = 0;
    this.elapsed = 0;
    this.animating = false;
    this.swayAmp = 0;
    this.swayT = 0;
    this.root.quaternion.identity();
    for (const m of this.cutMarks) m.visible = false;
    if (this.scuff) this.scuff.visible = false;
    this.sandTime = 0;
  }

  /** Emit sand while the bag is leaking. Returns true while active. */
  getSandPoint(out: THREE.Vector3): boolean {
    if (this.sandTime <= 0) return false;
    out.copy(this.sandLocal);
    this.root.localToWorld(out);
    return true;
  }

  protected showScuff(): void {
    if (this.scuff) this.scuff.visible = true;
  }

  update(dt: number): void {
    if (this.animating) {
      this.elapsed += dt;
      let allDone = true;
      const q = _q;
      for (const m of this.motions) {
        const raw = clamp01((this.elapsed - m.delay) / m.dur);
        const e = m.ease === 'in' ? easeInQuad(raw) : easeOutCubic(raw);
        m.obj.position.copy(m.basePos).addScaledVector(m.drop, e);
        q.setFromAxisAngle(m.axis, m.angle * e);
        m.obj.quaternion.copy(m.baseQuat).premultiply(q);
        if (m.axis2 && m.angle2 !== undefined) {
          q.setFromAxisAngle(m.axis2, m.angle2 * e);
          m.obj.quaternion.premultiply(q);
        }
        if (raw < 1) allDone = false;
      }
      if (allDone && this.swayAmp <= 0.0005) {
        this.animating = false;
      }
    }
    if (this.swayT >= 0 && (this.swayAmp > 0.0005 || this.swayT === 0)) {
      this.swayT += dt;
      const decay = Math.exp(-this.swayDamp * this.swayT);
      const angle = this.swayAmp * decay * Math.sin(this.swayFreq * this.swayT);
      this.root.quaternion.setFromAxisAngle(this.swayAxis, angle);
      if (decay < 0.02) this.swayAmp = 0;
    }
    if (this.sandTime > 0) this.sandTime -= dt;
  }

  abstract trigger(grade: TestGrade, score: number): void;
}

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

interface SharedMats {
  wood: THREE.MeshStandardMaterial;
  woodLight: THREE.MeshStandardMaterial;
  woodEnd: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  barSteel: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  leatherCut: THREE.MeshStandardMaterial;
  burlap: THREE.MeshStandardMaterial;
  tatami: THREE.MeshStandardMaterial;
  rope: THREE.MeshStandardMaterial;
  bamboo: THREE.MeshStandardMaterial;
  clothDark: THREE.MeshStandardMaterial;
  black: THREE.MeshBasicMaterial;
  gash: THREE.MeshBasicMaterial;
  scuff: THREE.MeshBasicMaterial;
}

function makeSharedMats(tex: TextureLibrary): SharedMats {
  const leatherMap = tex.leather.clone();
  leatherMap.repeat.set(1.4, 1.4);
  leatherMap.needsUpdate = true;
  const burlapMap = tex.burlap.clone();
  burlapMap.repeat.set(2, 1.4);
  burlapMap.needsUpdate = true;
  const tatamiMap = tex.tatami.clone();
  tatamiMap.repeat.set(1.5, 1.5);
  tatamiMap.needsUpdate = true;
  const ropeMap = tex.rope.clone();
  ropeMap.repeat.set(1, 2.2);
  ropeMap.needsUpdate = true;

  const std = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial(o);
  return {
    wood: std({ color: 0xd2bca2, map: tex.craftWood, roughness: 0.8, metalness: 0.02 }),
    woodLight: std({ color: 0xe8cfae, map: tex.craftWood, roughness: 0.72, metalness: 0.02 }),
    woodEnd: std({ color: 0xf2d9b8, map: tex.craftWood, roughness: 0.68, metalness: 0.02 }),
    iron: std({ color: 0x30343a, metalness: 0.9, roughness: 0.42, envMapIntensity: 1.1, bumpMap: tex.streak, bumpScale: 0.5 }),
    steel: std({ color: 0x9aa2ab, metalness: 0.95, roughness: 0.3, envMapIntensity: 1.3 }),
    barSteel: std({ color: 0xb6bec7, metalness: 0.96, roughness: 0.26, envMapIntensity: 1.35 }),
    leather: std({ color: 0xf0dcc4, map: leatherMap, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide }),
    leatherCut: std({ color: 0xffe8cc, map: leatherMap, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide }),
    burlap: std({ color: 0xc7b184, map: burlapMap, roughness: 0.95, metalness: 0.0 }),
    tatami: std({ color: 0xc9bf8a, map: tatamiMap, roughness: 0.88, metalness: 0.0 }),
    rope: std({ color: 0xc7a878, map: ropeMap, roughness: 0.92, metalness: 0.0 }),
    bamboo: std({ color: 0xd8c98d, map: makeBambooTexture(), roughness: 0.46, metalness: 0.02 }),
    clothDark: std({ color: 0x27332a, roughness: 0.9, metalness: 0.0 }),
    black: new THREE.MeshBasicMaterial({ color: 0x050403 }),
    gash: new THREE.MeshBasicMaterial({ color: 0x160d08, side: THREE.DoubleSide }),
    scuff: new THREE.MeshBasicMaterial({
      map: makeScuffTexture(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      opacity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      toneMapped: false,
    }),
  };
}

function rbox(w: number, h: number, d: number, r = 0.012): RoundedBoxGeometry {
  return new RoundedBoxGeometry(w, h, d, 2, r);
}

// ---------------------------------------------------------------------------
//  Bamboo bundle (kill)
// ---------------------------------------------------------------------------
class BambooTarget extends TargetBase {
  private readonly tops: THREE.Object3D[] = [];
  private readonly cutY = 1.12;

  constructor(m: SharedMats) {
    super('bamboo', 'kill');
    this.rng = mulberry32(101);
    const root = this.root;
    // base block
    const base = new THREE.Mesh(rbox(0.5, 0.1, 0.3, 0.018), m.wood);
    base.position.set(0, 0.05, 0);
    root.add(base);
    const offsets: Array<[number, number, number]> = [
      [-0.13, -0.055, 0.62], [0.0, -0.06, 0.7], [0.13, -0.055, 0.66],
      [-0.13, 0.055, 0.67], [0.0, 0.06, 0.64], [0.13, 0.055, 0.71], [0.0, 0.0, 0.6],
    ];
    const poleR = 0.043;
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oz, topExtra] = offsets[i];
      const topY = this.cutY + topExtra;
      const lowerGeo = new THREE.CylinderGeometry(poleR, poleR + 0.003, this.cutY - 0.1, 12, 1, false);
      const lower = new THREE.Mesh(lowerGeo, m.bamboo);
      lower.position.set(ox, 0.1 + (this.cutY - 0.1) / 2, oz);
      lower.castShadow = true;
      root.add(lower);
      const upperGeo = new THREE.CylinderGeometry(poleR * 0.97, poleR, topExtra, 12, 1, false);
      const upper = new THREE.Mesh(upperGeo, m.bamboo);
      upper.position.set(ox, this.cutY, oz);
      upper.castShadow = true;
      upper.userData.ox = ox;
      upper.userData.oz = oz;
      root.add(upper);
      this.tops.push(upper);
      this.register(upper);
    }
    // rope bindings (below the cut line)
    for (const y of [0.4, 0.9]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.045, 26, 1, true), m.rope);
      band.scale.set(0.19, 1, 0.115);
      band.position.set(0, y, 0);
      (band.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      root.add(band);
    }
    // scuff mark on the front
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.12), m.scuff);
    scuff.position.set(0.02, this.cutY, 0.112);
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const cuts = grade === 'perfect' ? 7 : grade === 'good' ? 5 : grade === 'ok' ? 2 : 0;
    const q = grade === 'perfect' ? 1 : grade === 'good' ? 0.85 : grade === 'ok' ? 0.6 : 0.4;
    const order = this.tops.slice().sort(() => this.rng() - 0.5);
    for (let i = 0; i < cuts; i++) {
      const top = order[i];
      const ox = top.userData.ox as number;
      const oz = top.userData.oz as number;
      const dir = ox < -0.02 ? -1 : ox > 0.02 ? 1 : this.rng() < 0.5 ? -1 : 1;
      const axis = this.rng() < 0.3 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const angle = (axis.x !== 0 ? dir : dir) * (0.7 + this.rng() * 0.9) * q;
      const drop = new THREE.Vector3(ox * 1.4 + dir * (0.1 + this.rng() * 0.28), -(this.cutY - 0.075), 0.06 + this.rng() * 0.34);
      this.addMotion(top, axis, angle, drop, i * 0.035, 0.55 + this.rng() * 0.25, 'in');
      void oz;
    }
    this.addSway(grade, { perfect: 0.012, good: 0.03, ok: 0.075, fail: 0.1 });
    if (grade === 'fail') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  Tatami roll (kill)
// ---------------------------------------------------------------------------
class TatamiTarget extends TargetBase {
  private readonly leftHalf: THREE.Group;
  private readonly rightHalf: THREE.Group;

  constructor(m: SharedMats) {
    super('tatami', 'kill');
    this.rng = mulberry32(202);
    const root = this.root;
    // supports
    for (const x of [-0.38, 0.38]) {
      const post = new THREE.Mesh(rbox(0.09, 1.0, 0.1, 0.02), m.wood);
      post.position.set(x, 0.5, 0);
      post.castShadow = true;
      root.add(post);
      const foot = new THREE.Mesh(rbox(0.22, 0.07, 0.36, 0.02), m.wood);
      foot.position.set(x, 0.035, 0);
      root.add(foot);
    }
    const yc = 1.15;
    const buildHalf = (side: -1 | 1): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(side * 0.045, yc, 0);
      const len = 0.44;
      const rollGeo = new THREE.CylinderGeometry(0.145, 0.145, len, 26, 1, false);
      rollGeo.rotateZ(-Math.PI / 2);
      const roll = new THREE.Mesh(rollGeo, m.tatami);
      roll.position.x = side * 0.22;
      roll.castShadow = true;
      g.add(roll);
      // dark cloth end bands
      for (const bx of [side * 0.02, side * 0.42]) {
        const bandGeo = new THREE.CylinderGeometry(0.149, 0.149, 0.035, 26, 1, true);
        bandGeo.rotateZ(-Math.PI / 2);
        const band = new THREE.Mesh(bandGeo, m.clothDark);
        band.position.x = bx;
        (band.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
        g.add(band);
      }
      root.add(g);
      this.register(g);
      return g;
    };
    this.leftHalf = buildHalf(-1);
    this.rightHalf = buildHalf(1);
    // scuff
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.13), m.scuff);
    scuff.position.set(-0.04, yc, 0.152);
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const yc = 1.15;
    const fallLeft = this.leftHalf;
    const fallRight = this.rightHalf;
    const zAxis = new THREE.Vector3(0, 0, 1);
    if (grade === 'perfect') {
      this.addMotion(fallLeft, zAxis, 0.95, new THREE.Vector3(-0.3, -(yc - 0.06), 0.14), 0, 0.62, 'in');
      this.addMotion(fallRight, zAxis, -0.95, new THREE.Vector3(0.3, -(yc - 0.06), 0.18), 0.03, 0.66, 'in');
    } else if (grade === 'good') {
      this.addMotion(fallRight, zAxis, -0.9, new THREE.Vector3(0.3, -(yc - 0.06), 0.18), 0, 0.62, 'in');
      this.addMotion(fallLeft, zAxis, 0.22, new THREE.Vector3(-0.03, -0.03, 0.02), 0, 0.3, 'out');
    } else if (grade === 'ok') {
      this.addMotion(fallLeft, zAxis, 0.16, new THREE.Vector3(0, -0.015, 0), 0, 0.3, 'out');
      this.addMotion(fallRight, zAxis, -0.16, new THREE.Vector3(0, -0.015, 0), 0, 0.3, 'out');
    }
    this.addSway(grade, { perfect: 0.015, good: 0.04, ok: 0.085, fail: 0.11 });
    if (grade === 'fail') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  Thick rope between posts (kill)
// ---------------------------------------------------------------------------
class RopeTarget extends TargetBase {
  private readonly leftHalf: THREE.Group;
  private readonly rightHalf: THREE.Group;

  constructor(m: SharedMats) {
    super('rope', 'kill');
    this.rng = mulberry32(303);
    const root = this.root;
    const y = 1.24;
    for (const x of [-0.72, 0.72]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 1.44, 14), m.iron);
      post.position.set(x, 0.72, 0);
      post.castShadow = true;
      root.add(post);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.05, 18), m.iron);
      base.position.set(x, 0.025, 0);
      root.add(base);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), m.iron);
      knob.position.set(x, 1.47, 0);
      root.add(knob);
    }
    const halfLen = 0.64;
    const mkHalf = (side: -1 | 1): THREE.Group => {
      const g = new THREE.Group();
      const geo = new THREE.CylinderGeometry(0.058, 0.062, halfLen, 14, 1, false);
      geo.rotateZ(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, m.rope);
      mesh.castShadow = true;
      g.add(mesh);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 9), m.rope);
      knot.scale.set(0.8, 1, 1);
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.013, 7, 16), m.clothDark);
      wrap.rotation.y = Math.PI / 2;
      if (side < 0) {
        mesh.position.x = halfLen / 2;
        knot.position.x = halfLen - 0.01;
        wrap.position.x = halfLen - 0.14;
        g.position.set(-0.7, y, 0);
      } else {
        mesh.position.x = -halfLen / 2;
        knot.position.x = -halfLen + 0.01;
        wrap.position.x = -halfLen + 0.14;
        g.position.set(0.7, y, 0);
      }
      g.add(knot);
      g.add(wrap);
      root.add(g);
      this.register(g);
      return g;
    };
    this.leftHalf = mkHalf(-1);
    this.rightHalf = mkHalf(1);
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.11), m.scuff);
    scuff.position.set(0.14, y, 0.068);
    scuff.rotation.z = 0.25;
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const zAxis = new THREE.Vector3(0, 0, 1);
    if (grade === 'perfect') {
      this.addMotion(this.leftHalf, zAxis, -1.38, new THREE.Vector3(0.02, -0.04, 0.02), 0, 0.62, 'out');
      this.addMotion(this.rightHalf, zAxis, 1.38, new THREE.Vector3(-0.02, -0.04, 0.02), 0.04, 0.66, 'out');
    } else if (grade === 'good') {
      this.addMotion(this.rightHalf, zAxis, 1.2, new THREE.Vector3(-0.02, -0.03, 0.0), 0, 0.55, 'out');
      this.addMotion(this.leftHalf, zAxis, -0.32, new THREE.Vector3(0, -0.01, 0), 0, 0.3, 'out');
    } else if (grade === 'ok') {
      this.addMotion(this.leftHalf, zAxis, -0.2, new THREE.Vector3(0, -0.01, 0), 0, 0.3, 'out');
      this.addMotion(this.rightHalf, zAxis, 0.2, new THREE.Vector3(0, -0.01, 0), 0, 0.3, 'out');
    }
    this.addSway(grade, { perfect: 0.012, good: 0.035, ok: 0.07, fail: 0.09 });
    if (grade === 'fail') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  Steel bar on stands (strength)
// ---------------------------------------------------------------------------
class SteelBarTarget extends TargetBase {
  private readonly leftHalf: THREE.Group;
  private readonly rightHalf: THREE.Group;
  private readonly yBar = 1.13;
  private readonly halfLen = 0.29;

  constructor(m: SharedMats) {
    super('steelBar', 'strength');
    const root = this.root;
    for (const x of [-0.45, 0.45]) {
      const foot = new THREE.Mesh(rbox(0.2, 0.06, 0.28, 0.015), m.iron);
      foot.position.set(x, 0.03, 0);
      root.add(foot);
      const post = new THREE.Mesh(rbox(0.09, 1.06, 0.16, 0.02), m.iron);
      post.position.set(x, 0.59, 0);
      post.castShadow = true;
      root.add(post);
      const cradle = new THREE.Mesh(rbox(0.14, 0.06, 0.22, 0.015), m.steel);
      cradle.position.set(x, 1.1, 0);
      root.add(cradle);
    }
    const mkHalf = (side: -1 | 1): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(0, this.yBar, 0);
      const geo = rbox(this.halfLen * 2, 0.07, 0.046, 0.01);
      geo.translate(side * this.halfLen, 0, 0);
      const mesh = new THREE.Mesh(geo, m.barSteel);
      mesh.castShadow = true;
      g.add(mesh);
      root.add(g);
      this.register(g);
      return g;
    };
    this.leftHalf = mkHalf(-1);
    this.rightHalf = mkHalf(1);
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.12), m.scuff);
    scuff.position.set(0.0, this.yBar, 0.03);
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const theta = grade === 'perfect' ? 0.52 : grade === 'good' ? 0.28 : grade === 'ok' ? 0.1 : 0;
    if (theta > 0) {
      const drop = new THREE.Vector3(0, -Math.sin(theta) * this.halfLen * 2, 0);
      const zAxis = new THREE.Vector3(0, 0, 1);
      this.addMotion(this.leftHalf, zAxis, -theta, drop, 0, 0.26, 'out');
      this.addMotion(this.rightHalf, zAxis, theta, drop, 0, 0.26, 'out');
    }
    this.addSway(grade, { perfect: 0.006, good: 0.012, ok: 0.02, fail: 0.028 }, new THREE.Vector3(0, 1, 0));
    if (grade === 'fail' || grade === 'ok') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  Hardwood log (strength)
// ---------------------------------------------------------------------------
class HardwoodTarget extends TargetBase {
  private readonly leftHalf: THREE.Group;
  private readonly rightHalf: THREE.Group;
  private readonly logH = 1.36;
  private readonly baseY = 0.08;

  constructor(m: SharedMats) {
    super('hardwood', 'strength');
    const root = this.root;
    const base = new THREE.Mesh(rbox(0.56, 0.085, 0.46, 0.02), m.wood);
    base.position.set(0, 0.0425, 0);
    base.castShadow = true;
    root.add(base);
    for (const x of [-0.3, 0.3]) {
      const strap = new THREE.Mesh(rbox(0.06, 0.1, 0.5, 0.015), m.iron);
      strap.position.set(x, 0.06, 0);
      root.add(strap);
    }
    const mkHalf = (side: -1 | 1): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(0, this.baseY, 0);
      const thetaStart = side > 0 ? 0 : Math.PI;
      const geo = new THREE.CylinderGeometry(0.172, 0.185, this.logH, 16, 1, false, thetaStart, Math.PI);
      geo.translate(0, this.logH / 2, 0);
      const half = new THREE.Mesh(geo, m.woodLight);
      half.castShadow = true;
      half.receiveShadow = true;
      g.add(half);
      // flat split face (fresh pale wood)
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.008, this.logH, 0.35), m.woodEnd);
      face.position.set(side * 0.004, this.logH / 2, 0);
      g.add(face);
      // top half-disc end grain
      const top = new THREE.Mesh(new THREE.CircleGeometry(0.171, 16, side > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI), m.woodEnd);
      top.rotation.x = -Math.PI / 2;
      top.position.set(0, this.logH + 0.002, 0);
      g.add(top);
      root.add(g);
      this.register(g);
      return g;
    };
    this.leftHalf = mkHalf(-1);
    this.rightHalf = mkHalf(1);
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.12), m.scuff);
    scuff.position.set(0.0, 1.12, 0.192);
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const zAxis = new THREE.Vector3(0, 0, 1);
    const xAxis = new THREE.Vector3(1, 0, 0);
    if (grade === 'perfect') {
      this.addMotion(this.rightHalf, zAxis, -0.34, new THREE.Vector3(0.2, -0.02, 0.03), 0, 0.45, 'out', { axis: xAxis, angle: -0.1 });
      this.addMotion(this.leftHalf, zAxis, 0.34, new THREE.Vector3(-0.2, -0.02, 0.03), 0.02, 0.45, 'out', { axis: xAxis, angle: 0.1 });
    } else if (grade === 'good') {
      this.addMotion(this.rightHalf, zAxis, -0.15, new THREE.Vector3(0.075, 0, 0), 0, 0.36, 'out');
      this.addMotion(this.leftHalf, zAxis, 0.15, new THREE.Vector3(-0.075, 0, 0), 0, 0.36, 'out');
    } else if (grade === 'ok') {
      this.addMotion(this.rightHalf, zAxis, -0.04, new THREE.Vector3(0.015, 0, 0), 0, 0.3, 'out');
      this.addMotion(this.leftHalf, zAxis, 0.04, new THREE.Vector3(-0.015, 0, 0), 0, 0.3, 'out');
    }
    this.addSway(grade, { perfect: 0.006, good: 0.02, ok: 0.045, fail: 0.075 });
    if (grade === 'fail') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  Iron pipe (strength)
// ---------------------------------------------------------------------------
class IronPipeTarget extends TargetBase {
  private readonly leftHalf: THREE.Group;
  private readonly rightHalf: THREE.Group;
  private readonly yPipe = 1.12;
  private readonly halfLen = 0.3;

  constructor(m: SharedMats) {
    super('ironPipe', 'strength');
    const root = this.root;
    for (const x of [-0.46, 0.46]) {
      const foot = new THREE.Mesh(rbox(0.2, 0.06, 0.26, 0.015), m.wood);
      foot.position.set(x, 0.03, 0);
      root.add(foot);
      const post = new THREE.Mesh(rbox(0.1, 1.04, 0.18, 0.02), m.wood);
      post.position.set(x, 0.58, 0);
      post.castShadow = true;
      root.add(post);
      const cap = new THREE.Mesh(rbox(0.14, 0.07, 0.24, 0.02), m.iron);
      cap.position.set(x, 1.075, 0);
      root.add(cap);
    }
    const mkHalf = (side: -1 | 1): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(0, this.yPipe, 0);
      const geo = new THREE.CylinderGeometry(0.06, 0.06, this.halfLen, 20, 1, false);
      geo.rotateZ(-Math.PI / 2);
      geo.translate(side * this.halfLen * 0.5, 0, 0);
      const pipe = new THREE.Mesh(geo, m.steel);
      pipe.castShadow = true;
      g.add(pipe);
      // flange & dark hollow end
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.035, 20), m.iron);
      flange.rotation.z = -Math.PI / 2;
      flange.position.x = side * (this.halfLen - 0.018);
      g.add(flange);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.048, 16), m.black);
      hole.position.x = side * (this.halfLen + 0.001);
      hole.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(hole);
      root.add(g);
      this.register(g);
      return g;
    };
    this.leftHalf = mkHalf(-1);
    this.rightHalf = mkHalf(1);
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.11), m.scuff);
    scuff.position.set(0.0, this.yPipe, 0.066);
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const theta = grade === 'perfect' ? 0.42 : grade === 'good' ? 0.23 : grade === 'ok' ? 0.09 : 0;
    if (theta > 0) {
      const drop = new THREE.Vector3(0, -Math.sin(theta) * this.halfLen, 0);
      const zAxis = new THREE.Vector3(0, 0, 1);
      this.addMotion(this.leftHalf, zAxis, -theta, drop, 0, 0.26, 'out');
      this.addMotion(this.rightHalf, zAxis, theta, drop, 0, 0.26, 'out');
    }
    this.addSway(grade, { perfect: 0.006, good: 0.012, ok: 0.02, fail: 0.03 }, new THREE.Vector3(0, 1, 0));
    if (grade === 'fail' || grade === 'ok') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  Hanging sandbag (sharpness)
// ---------------------------------------------------------------------------
class SandbagTarget extends TargetBase {
  private readonly swing: THREE.Group;
  private bagLocalY = 0;
  private swingAmp = 0;
  private swingT = 0;

  constructor(m: SharedMats) {
    super('sandbag', 'sharpness');
    const root = this.root;
    const topY = 2.42;
    // frame
    for (const x of [-0.68, 0.68]) {
      const post = new THREE.Mesh(rbox(0.075, 2.46, 0.075, 0.015), m.wood);
      post.position.set(x, 1.23, 0);
      post.castShadow = true;
      root.add(post);
      const foot = new THREE.Mesh(rbox(0.26, 0.06, 0.5, 0.02), m.wood);
      foot.position.set(x, 0.03, 0);
      root.add(foot);
    }
    const bar = new THREE.Mesh(rbox(1.5, 0.085, 0.09, 0.02), m.wood);
    bar.position.set(0, topY + 0.02, 0);
    bar.castShadow = true;
    root.add(bar);
    const swing = new THREE.Group();
    swing.position.set(0, topY, 0);
    root.add(swing);
    this.swing = swing;
    this.register(swing);
    // handle & straps
    const bagLocalY = 1.33 - topY;
    this.bagLocalY = bagLocalY;
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.62, 10), m.iron);
    strap.position.set(0, -0.34, 0);
    swing.add(strap);
    for (const sx of [-0.14, 0.14]) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 8), m.rope);
      s.position.set(sx, bagLocalY + 0.46, 0);
      s.rotation.z = sx > 0 ? -0.45 : 0.45;
      swing.add(s);
    }
    // bag body
    const profile: Array<[number, number]> = [
      [0.035, -0.45], [0.14, -0.425], [0.19, -0.34], [0.203, -0.16], [0.2, 0.06], [0.185, 0.24], [0.155, 0.35], [0.1, 0.42], [0.05, 0.45],
    ];
    const bag = new THREE.Mesh(latheY(profile, 22), m.burlap);
    bag.position.set(0, bagLocalY, 0);
    bag.castShadow = true;
    swing.add(bag);
    // binding ropes & stencilled bands
    for (const [yy, rr] of [[bagLocalY + 0.19, 0.192], [bagLocalY - 0.29, 0.2]] as Array<[number, number]>) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, 0.04, 22, 1, true), m.rope);
      band.position.set(0, yy, 0);
      swing.add(band);
    }
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.016, 7, 16), m.rope);
    tie.rotation.x = Math.PI / 2;
    tie.position.set(0, bagLocalY + 0.46, 0);
    swing.add(tie);
    // gash mark (visible when cut)
    const gash = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.055), m.gash);
    gash.position.set(0.0, bagLocalY + 0.05, 0.208);
    gash.rotation.z = 0.42;
    gash.visible = false;
    swing.add(gash);
    this.cutMarks.push(gash);
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.12), m.scuff);
    scuff.position.set(0.0, bagLocalY + 0.05, 0.212);
    scuff.rotation.z = 0.3;
    scuff.visible = false;
    swing.add(scuff);
    this.scuff = scuff;
    this.sandLocal.set(0, bagLocalY + 0.02, 0.2);
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    this.swingAmp = grade === 'perfect' ? 0.38 : grade === 'good' ? 0.3 : grade === 'ok' ? 0.16 : 0.08;
    this.swingT = 0;
    if (grade === 'perfect' || grade === 'good') {
      for (const cm of this.cutMarks) cm.visible = true;
      this.sandTime = grade === 'perfect' ? 2.3 : 1.5;
    } else if (grade === 'fail') {
      this.showScuff();
    }
    this.animating = true;
    this.elapsed = 0;
  }

  override reset(): void {
    super.reset();
    this.swingAmp = 0;
    this.swingT = 0;
    this.swing.rotation.set(0, 0, 0);
  }

  override getSandPoint(out: THREE.Vector3): boolean {
    if (this.sandTime <= 0) return false;
    this.swing.updateWorldMatrix(true, false);
    out.copy(this.sandLocal);
    this.swing.localToWorld(out);
    return true;
  }

  override update(dt: number): void {
    super.update(dt);
    if (this.swingAmp > 0.0005) {
      this.swingT += dt;
      const decay = Math.exp(-0.62 * this.swingT);
      const a = this.swingAmp * decay * Math.sin(2.5 * this.swingT);
      this.swing.rotation.z = a;
      this.swing.rotation.x = a * 0.22;
      if (decay < 0.012) {
        this.swingAmp = 0;
        this.swing.rotation.set(0, 0, 0);
      }
    }
  }
}

// ---------------------------------------------------------------------------
//  Hanging leather sheet (sharpness)
// ---------------------------------------------------------------------------
class LeatherTarget extends TargetBase {
  private readonly lower: THREE.Group;

  constructor(m: SharedMats) {
    super('leather', 'sharpness');
    const root = this.root;
    // frame
    for (const x of [-0.56, 0.56]) {
      const post = new THREE.Mesh(rbox(0.06, 2.02, 0.06, 0.012), m.iron);
      post.position.set(x, 1.01, 0);
      post.castShadow = true;
      root.add(post);
      const foot = new THREE.Mesh(rbox(0.24, 0.055, 0.46, 0.018), m.iron);
      foot.position.set(x, 0.028, 0);
      root.add(foot);
    }
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.22, 12), m.iron);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0, 1.98, 0);
    root.add(rod);

    const makeSheet = (w: number, h: number, segX: number, segY: number, bend: number, curl: number): THREE.BufferGeometry => {
      const geo = new THREE.PlaneGeometry(w, h, segX, segY);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const fy = clamp01((h / 2 - y) / h);
        pos.setZ(i, bend * Math.sin(x * 4.4) + curl * fy * fy + 0.02 * Math.sin(x * 9.0 + y * 3.0));
      }
      geo.computeVertexNormals();
      return geo;
    };

    // upper part (fixed to rod): spans y 1.62..1.92
    const upper = new THREE.Mesh(makeSheet(0.64, 0.3, 10, 3, 0.035, 0.0), m.leather);
    upper.position.set(0, 1.77, 0.05);
    upper.castShadow = true;
    root.add(upper);
    // leather loops over the rod
    for (const x of [-0.26, -0.09, 0.09, 0.26]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.009, 6, 14), m.leather);
      loop.position.set(x, 1.98, 0.02);
      loop.rotation.y = Math.PI / 2;
      root.add(loop);
    }
    // lower part: pivots at the cut line y = 1.62
    const lower = new THREE.Group();
    lower.position.set(0, 1.62, 0.05);
    root.add(lower);
    this.lower = lower;
    this.register(lower);
    const lowerSheet = new THREE.Mesh(makeSheet(0.64, 0.64, 10, 8, 0.04, 0.06), m.leather);
    lowerSheet.position.set(0, -0.32, 0);
    lowerSheet.castShadow = true;
    lower.add(lowerSheet);
    // a horizontal tooling seam across the lower part
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.012, 0.012), m.leatherCut);
    seam.position.set(0, -0.42, 0.055);
    lower.add(seam);

    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.13), m.scuff);
    scuff.position.set(0.02, 1.63, 0.12);
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const xAxis = new THREE.Vector3(1, 0, 0);
    const zAxis = new THREE.Vector3(0, 0, 1);
    if (grade === 'perfect') {
      this.addMotion(this.lower, xAxis, -1.5, new THREE.Vector3(0.05, -1.44, 0.2), 0, 0.62, 'in');
    } else if (grade === 'good') {
      this.addMotion(this.lower, zAxis, 0.8, new THREE.Vector3(0.08, -0.3, 0.04), 0, 0.5, 'out', { axis: xAxis, angle: -0.35 });
    } else if (grade === 'ok') {
      this.addMotion(this.lower, zAxis, 0.14, new THREE.Vector3(0.01, -0.02, 0), 0, 0.34, 'out');
    }
    this.addSway(grade, { perfect: 0.01, good: 0.035, ok: 0.065, fail: 0.09 });
    if (grade === 'fail') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  Hanging rope coil (sharpness)
// ---------------------------------------------------------------------------
class RopeCoilTarget extends TargetBase {
  private readonly halves: Array<{ group: THREE.Group; loop: number; side: number }> = [];
  private readonly loopRadii = [0.28, 0.25, 0.22];
  private readonly loopY = 1.3;

  constructor(m: SharedMats) {
    super('ropeCoil', 'sharpness');
    const root = this.root;
    // wall-side post & arm
    const post = new THREE.Mesh(rbox(0.07, 2.06, 0.07, 0.015), m.wood);
    post.position.set(0.62, 1.03, -0.14);
    post.castShadow = true;
    root.add(post);
    const foot = new THREE.Mesh(rbox(0.3, 0.06, 0.48, 0.02), m.wood);
    foot.position.set(0.62, 0.03, -0.14);
    root.add(foot);
    const arm = new THREE.Mesh(rbox(0.76, 0.06, 0.075, 0.015), m.wood);
    arm.position.set(0.28, 1.98, -0.14);
    arm.castShadow = true;
    root.add(arm);
    const brace = new THREE.Mesh(rbox(0.05, 0.42, 0.05, 0.012), m.wood);
    brace.position.set(0.5, 1.78, -0.14);
    brace.rotation.z = 0.7;
    root.add(brace);
    // hook & binder rope
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 7, 16), m.iron);
    hook.position.set(0.02, 1.89, 0.0);
    root.add(hook);
    const binder = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.022, 8, 16), m.rope);
    binder.position.set(0.0, 1.77, 0.0);
    root.add(binder);

    const zOffsets = [0.06, 0.0, -0.06];
    for (let li = 0; li < 3; li++) {
      const r = this.loopRadii[li];
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(0, this.loopY + r, zOffsets[li]);
        const geo = new THREE.TorusGeometry(r, 0.034, 9, 22, Math.PI);
        const mesh = new THREE.Mesh(geo, m.rope);
        mesh.rotation.z = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        mesh.position.y = -r;
        mesh.castShadow = true;
        g.add(mesh);
        root.add(g);
        this.register(g);
        this.halves.push({ group: g, loop: li, side });
      }
    }
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.11), m.scuff);
    scuff.position.set(-0.05, 1.3, 0.105);
    scuff.visible = false;
    root.add(scuff);
    this.scuff = scuff;
  }

  trigger(grade: TestGrade, score: number): void {
    this.reset();
    void score;
    const zAxis = new THREE.Vector3(0, 0, 1);
    const xAxis = new THREE.Vector3(1, 0, 0);
    const loopsCut = grade === 'perfect' ? 3 : grade === 'good' ? 2 : grade === 'ok' ? 1 : 0;
    let idx = 0;
    for (const h of this.halves) {
      if (h.loop < loopsCut) {
        const first = h.loop;
        if (grade === 'ok') {
          this.addMotion(h.group, zAxis, h.side * -0.18, new THREE.Vector3(h.side * 0.02, -0.01, 0), 0, 0.3, 'out');
        } else {
          const dropY = -(this.loopY + this.loopRadii[h.loop] - 0.16);
          this.addMotion(
            h.group, xAxis, -1.1 - this.rng() * 0.35,
            new THREE.Vector3(h.side * (0.16 + this.rng() * 0.12), dropY + 0.28, 0.12 + this.rng() * 0.16),
            first * 0.03 + idx * 0.015, 0.6 + this.rng() * 0.12, 'in',
            { axis: zAxis, angle: h.side * -(0.4 + this.rng() * 0.4) },
          );
        }
      } else if (grade !== 'fail' && grade !== 'perfect') {
        // remaining loops lean slightly with the impact
        this.addMotion(h.group, zAxis, h.side * -0.06, new THREE.Vector3(0, 0, 0), 0, 0.3, 'out');
      }
      idx++;
    }
    this.addSway(grade, { perfect: 0.012, good: 0.035, ok: 0.075, fail: 0.1 });
    if (grade === 'fail') this.showScuff();
    this.animating = true;
    this.elapsed = 0;
  }
}

// ---------------------------------------------------------------------------
//  TestTargets facade
// ---------------------------------------------------------------------------
export class TestTargets {
  readonly group = new THREE.Group();
  private readonly mats: SharedMats;
  private readonly byTest: Record<TargetKind, Map<TargetId, TargetBase>> = {
    kill: new Map(),
    strength: new Map(),
    sharpness: new Map(),
  };
  private readonly all: TargetBase[] = [];
  private selection: TestTargetSelection | null = null;
  private readonly sandOut = new THREE.Vector3();

  constructor(textures: TextureLibrary) {
    this.group.name = 'testTargets';
    this.mats = makeSharedMats(textures);
    const add = (t: TargetBase): void => {
      this.byTest[t.testKind].set(t.kind, t);
      this.all.push(t);
      t.root.position.set(STATION_X[t.testKind], TEST_PLATFORM_TOP, TEST_Z);
      this.group.add(t.root);
    };
    add(new BambooTarget(this.mats));
    add(new TatamiTarget(this.mats));
    add(new RopeTarget(this.mats));
    add(new SteelBarTarget(this.mats));
    add(new HardwoodTarget(this.mats));
    add(new IronPipeTarget(this.mats));
    add(new SandbagTarget(this.mats));
    add(new LeatherTarget(this.mats));
    add(new RopeCoilTarget(this.mats));
  }

  setSelection(sel: TestTargetSelection): void {
    const prev = this.selection;
    if (prev && prev.kill === sel.kill && prev.strength === sel.strength && prev.sharpness === sel.sharpness) return;
    const ids: TargetId[] = [sel.kill, sel.strength, sel.sharpness];
    for (const t of this.all) {
      const shouldShow = ids.includes(t.kind);
      if (t.root.visible !== shouldShow) {
        t.reset();
        t.root.visible = shouldShow;
      }
    }
    // reset targets whose selection changed even if they stayed visible under another kind (ids are distinct across kinds)
    this.selection = { kill: sel.kill, strength: sel.strength, sharpness: sel.sharpness };
  }

  resetAll(): void {
    for (const t of this.all) t.reset();
  }

  resetKind(testKind: TargetKind): void {
    for (const t of this.byTest[testKind].values()) t.reset();
  }

  trigger(testKind: TargetKind, grade: TestGrade, score: number): void {
    const id = this.selection ? this.selection[testKind] : (Array.from(this.byTest[testKind].keys())[0] as TargetId);
    const t = this.byTest[testKind].get(id);
    if (!t) return;
    t.root.visible = true;
    t.trigger(grade, score);
  }

  /** World position of the sand leak while a sandbag is sliced. */
  sandPoint(out: THREE.Vector3): boolean {
    const t = this.selected('sharpness');
    if (!t) return false;
    if (!t.getSandPoint(this.sandOut)) return false;
    out.copy(this.sandOut);
    return true;
  }

  /** World-space impact point for the selected target of a test kind. */
  hitPoint(testKind: TargetKind, out: THREE.Vector3): THREE.Vector3 {
    const t = this.selected(testKind);
    const x = STATION_X[testKind];
    const y = testKind === 'kill' ? 1.24 : testKind === 'strength' ? 1.14 : 1.34;
    void t;
    out.set(x, TEST_PLATFORM_TOP + y, TEST_Z + 0.14);
    return out;
  }

  selected(testKind: TargetKind): TargetBase | null {
    if (!this.selection) return null;
    return this.byTest[testKind].get(this.selection[testKind]) ?? null;
  }

  stationX(testKind: TargetKind): number {
    return STATION_X[testKind];
  }

  update(dt: number): void {
    for (const t of this.all) {
      if (t.root.visible) t.update(dt);
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) mat.dispose();
      }
    });
  }
}

export { KILL_IDS, STRENGTH_IDS, SHARPNESS_IDS };
