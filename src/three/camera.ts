import * as THREE from 'three';
import type { ShotName } from '../game/types';
import { ANVIL, BENCH, FORGE, GRINDER, PEDESTAL, QUENCH, framingScale, type Zone } from './layout';
import { clamp, clamp01, easeInOutCubic, lerp, smoothstep, TAU } from './util';

export interface CameraCtx {
  frameLen: number;
  bladeLen: number;
  handleLen: number;
  hasHandle: boolean;
}

export interface ShotMood {
  warm: number;
  cool: number;
  reveal: number;
  test: number;
  gold: number;
  defeat: number;
}

export interface ShotBase {
  zone: Zone;
  posA: THREE.Vector3;
  posB?: THREE.Vector3;
  lookA: THREE.Vector3;
  lookB?: THREE.Vector3;
  fov: number;
  shiftX: number;
  shiftY: number;
  drift: number;
  parallax: number;
  cycle: number;
  trans: number;
  orbitAmp?: number;
  orbitSpeed?: number;
  mood: ShotMood;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function mood(p: Partial<ShotMood>): ShotMood {
  return { warm: 1, cool: 1, reveal: 0.15, test: 0.2, gold: 0, defeat: 0, ...p };
}

const SHOT_ORDER: ShotName[] = [
  'title', 'cast', 'forge', 'forgeStrike', 'heat', 'quench', 'grind', 'bench', 'assembly', 'weaponReveal',
  'finalForge', 'finalStrike', 'finalHeat', 'finalGrind', 'finalHandle', 'finalPolish',
  'testStage', 'testKill', 'testStrength', 'testSharpness', 'judging', 'victory', 'defeat',
];

export function shotZone(shot: ShotName): Zone {
  return shot.startsWith('test') ? 'test' : 'room';
}

export function buildShots(ctx: CameraCtx): Record<ShotName, ShotBase> {
  const k = framingScale(ctx.frameLen);
  const { frameLen, bladeLen, handleLen } = ctx;

  // --- station helpers ----------------------------------------------------
  const anvilLook = V(ANVIL.faceX + 0.02, 0.985, ANVIL.z + 0.02);
  const forgeLook = V(FORGE.hoverX - 0.06, FORGE.hoverY + 0.1, FORGE.hoverZ - 0.05);
  const quenchLook = V(QUENCH.x, 0.98, QUENCH.z);
  const grindLook = V(GRINDER.x - 0.02 - frameLen * 0.5 + 0.07, 1.16, -4.46);
  const benchLook = V(BENCH.x + 0.03, 1.0, BENCH.restZ + 0.1);
  const guardX = BENCH.x - bladeLen / 2;
  const assemblyLook = V(guardX - handleLen * 0.28, 1.02, BENCH.restZ + 0.06);
  const handleLook = V(guardX - handleLen * 0.5, 1.02, BENCH.restZ + 0.06);
  const polishLook = V(BENCH.x - frameLen * 0.04, 1.0, BENCH.restZ + 0.08);
  const revealLook = V(PEDESTAL.x + (ctx.hasHandle ? handleLen * 0.24 : 0), 1.44, PEDESTAL.z);
  const testLook = (x: number, y: number): THREE.Vector3 => V(x, y, -4.25);

  const shots: Record<ShotName, ShotBase> = {
    // ---------------------------------------------------------------- title
    title: {
      zone: 'room',
      posA: V(0.95, 2.5, 4.45), posB: V(0.25, 2.12, 3.72),
      lookA: V(-0.35, 1.78, -3.45), lookB: V(-0.28, 1.72, -3.6),
      fov: 46, shiftX: 0, shiftY: 0.02, drift: 0.8, parallax: 0.5, cycle: 20, trans: 2.4,
      mood: mood({ warm: 1.05, cool: 1.05, reveal: 0.5 }),
    },
    // ---------------------------------------------------------------- cast
    cast: {
      zone: 'room',
      posA: V(-0.05, 1.32, 2.75), posB: V(-0.3, 1.5, 2.25),
      lookA: V(-1.3, 1.12, -2.15), lookB: V(-1.38, 1.28, -2.8),
      fov: 40, shiftX: 0.12, shiftY: 0.01, drift: 1.0, parallax: 0.7, cycle: 16, trans: 2.0,
      mood: mood({ warm: 1.1, cool: 0.95, reveal: 0.2 }),
    },
    // ---------------------------------------------------------------- forge
    forge: {
      zone: 'room',
      posA: V(1.75, 1.78, 1.85), posB: V(1.15, 1.55, 1.15),
      lookA: V(-1.95, 1.06, -2.75), lookB: V(-1.8, 1.04, -2.65),
      fov: 42, shiftX: 0.13, shiftY: 0.0, drift: 0.9, parallax: 0.7, cycle: 15, trans: 1.8,
      mood: mood({ warm: 1.16, cool: 0.85, reveal: 0.1 }),
    },
    forgeStrike: {
      zone: 'room',
      posA: anvilLook.clone().add(V(0.98 * k, 0.68 * k, 1.72 * k)),
      posB: anvilLook.clone().add(V(0.82 * k, 0.6 * k, 1.55 * k)),
      lookA: anvilLook.clone(), lookB: anvilLook.clone().add(V(0.02, 0.02, 0)),
      fov: 35, shiftX: 0.13, shiftY: 0.0, drift: 0.5, parallax: 0.55, cycle: 11, trans: 1.7,
      mood: mood({ warm: 1.22, cool: 0.8, reveal: 0.08 }),
    },
    // ---------------------------------------------------------------- heat
    heat: {
      zone: 'room',
      posA: forgeLook.clone().add(V(1.6 * k, 0.44 * k, 2.35 * k)),
      posB: forgeLook.clone().add(V(1.3 * k, 0.36 * k, 2.0 * k)),
      lookA: forgeLook.clone(), lookB: forgeLook.clone().add(V(0.02, -0.02, 0)),
      fov: 37, shiftX: 0.13, shiftY: 0.0, drift: 0.5, parallax: 0.45, cycle: 12, trans: 1.8,
      mood: mood({ warm: 1.38, cool: 0.7, reveal: 0.06 }),
    },
    // ---------------------------------------------------------------- quench
    quench: {
      zone: 'room',
      posA: quenchLook.clone().add(V(0.92 * k, 0.58 * k, 2.0 * k)),
      posB: quenchLook.clone().add(V(0.7 * k, 0.5 * k, 1.8 * k)),
      lookA: quenchLook.clone(), lookB: quenchLook.clone().add(V(0, 0.02, 0)),
      fov: 37, shiftX: 0.13, shiftY: 0.0, drift: 0.5, parallax: 0.5, cycle: 12, trans: 1.8,
      mood: mood({ warm: 0.88, cool: 1.02, reveal: 0.1 }),
    },
    // ---------------------------------------------------------------- grind
    grind: {
      zone: 'room',
      posA: grindLook.clone().add(V(-1.12 * k, 0.34 * k, 1.95 * k)),
      posB: grindLook.clone().add(V(-0.95 * k, 0.28 * k, 1.7 * k)),
      lookA: grindLook.clone(), lookB: grindLook.clone().add(V(0.02, 0.0, 0)),
      fov: 35, shiftX: 0.13, shiftY: 0.0, drift: 0.45, parallax: 0.45, cycle: 11, trans: 1.8,
      mood: mood({ warm: 0.82, cool: 1.08, reveal: 0.1 }),
    },
    // ---------------------------------------------------------------- bench
    bench: {
      zone: 'room',
      posA: benchLook.clone().add(V(0.92 * k, 0.68 * k, 1.98 * k)),
      posB: benchLook.clone().add(V(0.74 * k, 0.56 * k, 1.74 * k)),
      lookA: benchLook.clone(), lookB: benchLook.clone().add(V(-0.03, 0, 0)),
      fov: 36, shiftX: 0.13, shiftY: 0.0, drift: 0.5, parallax: 0.55, cycle: 13, trans: 1.8,
      mood: mood({ warm: 0.92, cool: 1.0, reveal: 0.15 }),
    },
    assembly: {
      zone: 'room',
      posA: assemblyLook.clone().add(V(0.7 * k, 0.52 * k, 1.42 * k)),
      posB: assemblyLook.clone().add(V(0.58 * k, 0.46 * k, 1.24 * k)),
      lookA: assemblyLook.clone(), lookB: assemblyLook.clone(),
      fov: 33, shiftX: 0.13, shiftY: 0.0, drift: 0.45, parallax: 0.5, cycle: 11, trans: 1.6,
      mood: mood({ warm: 0.92, cool: 1.0, reveal: 0.15 }),
    },
    weaponReveal: {
      zone: 'room',
      posA: revealLook.clone().add(V(-0.42 * k, 0.16 * k, 2.2 * k)),
      posB: revealLook.clone().add(V(0.3 * k, 0.24 * k, 1.95 * k)),
      lookA: revealLook.clone(), lookB: revealLook.clone(),
      fov: 34, shiftX: 0.11, shiftY: 0.0, drift: 0.45, parallax: 0.55, cycle: 14, trans: 1.9,
      mood: mood({ warm: 0.96, cool: 1.06, reveal: 1.0 }),
    },
    // ---------------------------------------------------------------- final round
    finalForge: {
      zone: 'room',
      posA: anvilLook.clone().add(V(1.32 * k, 0.6 * k, 2.15 * k)),
      posB: anvilLook.clone().add(V(1.1 * k, 0.5 * k, 1.85 * k)),
      lookA: anvilLook.clone(), lookB: anvilLook.clone().add(V(0.02, 0.02, 0)),
      fov: 39, shiftX: 0.13, shiftY: 0.0, drift: 0.55, parallax: 0.55, cycle: 12, trans: 1.9,
      mood: mood({ warm: 1.24, cool: 0.82, reveal: 0.1 }),
    },
    finalStrike: {
      zone: 'room',
      posA: anvilLook.clone().add(V(0.86 * k, 0.42 * k, 1.5 * k)),
      posB: anvilLook.clone().add(V(0.72 * k, 0.4 * k, 1.32 * k)),
      lookA: anvilLook.clone(), lookB: anvilLook.clone().add(V(0.02, 0.02, 0)),
      fov: 33, shiftX: 0.13, shiftY: 0.0, drift: 0.45, parallax: 0.5, cycle: 10, trans: 1.7,
      mood: mood({ warm: 1.3, cool: 0.76, reveal: 0.08 }),
    },
    finalHeat: {
      zone: 'room',
      posA: forgeLook.clone().add(V(1.32 * k, 0.36 * k, 1.95 * k)),
      posB: forgeLook.clone().add(V(1.08 * k, 0.3 * k, 1.68 * k)),
      lookA: forgeLook.clone(), lookB: forgeLook.clone().add(V(0.02, -0.02, 0)),
      fov: 35, shiftX: 0.13, shiftY: 0.0, drift: 0.45, parallax: 0.4, cycle: 11, trans: 1.8,
      mood: mood({ warm: 1.45, cool: 0.65, reveal: 0.06 }),
    },
    finalGrind: {
      zone: 'room',
      posA: grindLook.clone().add(V(-0.95 * k, 0.28 * k, 1.62 * k)),
      posB: grindLook.clone().add(V(-0.82 * k, 0.24 * k, 1.42 * k)),
      lookA: grindLook.clone(), lookB: grindLook.clone().add(V(0.02, 0, 0)),
      fov: 33, shiftX: 0.13, shiftY: 0.0, drift: 0.4, parallax: 0.45, cycle: 11, trans: 1.7,
      mood: mood({ warm: 0.8, cool: 1.1, reveal: 0.1 }),
    },
    finalHandle: {
      zone: 'room',
      posA: handleLook.clone().add(V(0.62 * k, 0.48 * k, 1.28 * k)),
      posB: handleLook.clone().add(V(0.5 * k, 0.42 * k, 1.1 * k)),
      lookA: handleLook.clone(), lookB: handleLook.clone(),
      fov: 32, shiftX: 0.13, shiftY: 0.0, drift: 0.4, parallax: 0.5, cycle: 11, trans: 1.6,
      mood: mood({ warm: 0.94, cool: 1.0, reveal: 0.16 }),
    },
    finalPolish: {
      zone: 'room',
      posA: polishLook.clone().add(V(0.8 * k, 0.56 * k, 1.5 * k)),
      posB: polishLook.clone().add(V(0.64 * k, 0.48 * k, 1.3 * k)),
      lookA: polishLook.clone(), lookB: polishLook.clone().add(V(0.02, 0, 0)),
      fov: 32, shiftX: 0.13, shiftY: 0.0, drift: 0.4, parallax: 0.5, cycle: 11, trans: 1.6,
      mood: mood({ warm: 0.95, cool: 1.02, reveal: 0.22 }),
    },
    // ---------------------------------------------------------------- test bay
    testStage: {
      zone: 'test',
      posA: V(12.75, 2.75, 1.15), posB: V(13.0, 2.4, 0.45),
      lookA: V(13.45, 1.55, -4.6), lookB: V(13.45, 1.42, -4.4),
      fov: 42, shiftX: 0.11, shiftY: 0.0, drift: 0.8, parallax: 0.6, cycle: 18, trans: 1.8,
      mood: mood({ warm: 0.8, cool: 1.0, reveal: 0.06, test: 1.0 }),
    },
    testKill: {
      zone: 'test',
      posA: testLook(11.0, 1.34).add(V(0.58 * k, 0.55 * k, 3.95 * k)),
      posB: testLook(11.0, 1.34).add(V(0.45 * k, 0.48 * k, 3.7 * k)),
      lookA: testLook(11.0, 1.34), lookB: testLook(11.0, 1.34),
      fov: 34, shiftX: 0.11, shiftY: 0.0, drift: 0.5, parallax: 0.5, cycle: 12, trans: 1.5,
      mood: mood({ warm: 0.8, cool: 1.0, reveal: 0.06, test: 1.0 }),
    },
    testStrength: {
      zone: 'test',
      posA: testLook(13.45, 1.28).add(V(0.58 * k, 0.56 * k, 3.95 * k)),
      posB: testLook(13.45, 1.28).add(V(0.45 * k, 0.5 * k, 3.7 * k)),
      lookA: testLook(13.45, 1.28), lookB: testLook(13.45, 1.28),
      fov: 34, shiftX: 0.11, shiftY: 0.0, drift: 0.5, parallax: 0.5, cycle: 12, trans: 1.5,
      mood: mood({ warm: 0.8, cool: 1.0, reveal: 0.06, test: 1.0 }),
    },
    testSharpness: {
      zone: 'test',
      posA: testLook(15.9, 1.38).add(V(0.58 * k, 0.54 * k, 3.95 * k)),
      posB: testLook(15.9, 1.38).add(V(0.45 * k, 0.48 * k, 3.7 * k)),
      lookA: testLook(15.9, 1.38), lookB: testLook(15.9, 1.38),
      fov: 34, shiftX: 0.11, shiftY: 0.0, drift: 0.5, parallax: 0.5, cycle: 12, trans: 1.5,
      mood: mood({ warm: 0.8, cool: 1.0, reveal: 0.06, test: 1.0 }),
    },
    // ---------------------------------------------------------------- judging & ending
    judging: {
      zone: 'room',
      posA: V(0.62, 2.12, 3.95), posB: V(1.05, 2.02, 3.65),
      lookA: V(1.18, 1.4, 0.7), lookB: V(1.2, 1.4, 0.7),
      fov: 38, shiftX: 0.13, shiftY: 0.0, drift: 0.6, parallax: 0.6, cycle: 17, trans: 2.0,
      orbitAmp: 0.045, orbitSpeed: 0.16,
      mood: mood({ warm: 0.92, cool: 0.96, reveal: 0.85, test: 0.1 }),
    },
    victory: {
      zone: 'room',
      posA: V(1.5, 1.24, 3.5), posB: V(1.42, 1.52, 2.95),
      lookA: V(1.2, 1.5, 0.75), lookB: V(1.2, 1.55, 0.75),
      fov: 40, shiftX: 0.07, shiftY: 0.02, drift: 0.7, parallax: 0.55, cycle: 16, trans: 2.2,
      orbitAmp: 0.12, orbitSpeed: 0.2,
      mood: mood({ warm: 1.12, cool: 0.9, reveal: 1.0, gold: 1.0 }),
    },
    defeat: {
      zone: 'room',
      posA: anvilLook.clone().add(V(1.28 * k, 0.22 * k, 1.45 * k)),
      posB: anvilLook.clone().add(V(1.12 * k, 0.16 * k, 1.28 * k)),
      lookA: anvilLook.clone().add(V(0, 0.02, 0)), lookB: anvilLook.clone().add(V(0, 0.03, 0)),
      fov: 37, shiftX: 0.12, shiftY: 0.0, drift: 0.6, parallax: 0.5, cycle: 15, trans: 2.2,
      mood: mood({ warm: 0.34, cool: 1.36, reveal: 0.08, defeat: 1 }),
    },
  };
  return shots;
}

interface Pose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  shiftX: number;
  shiftY: number;
}

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();

export class CameraDirector {
  readonly camera: THREE.PerspectiveCamera;
  private shots: Record<ShotName, ShotBase>;
  private ctx: CameraCtx;
  private currentShot: ShotName | null = null;
  private zone: Zone = 'room';
  private ts = 0; // seconds since the current shot started
  private clock = 0;
  private transition: { from: Pose; t: number; dur: number } | null = null;
  private fade = { alpha: 0, dir: 0, pending: null as ShotName | null, rate: 1 / 0.42, hold: 0 };
  private shakeAmp = 0;
  private fovKick = 0;
  private pointerX = 0;
  private pointerY = 0;
  private smoothPX = 0;
  private smoothPY = 0;
  private reduceMotion = false;
  private width = 1;
  private height = 1;
  private aspect = 16 / 9;
  private lastShiftX = 999;
  private lastShiftY = 999;
  private lastFov = 0;
  private viewDirty = true;
  private phase = 0.0;
  /** called when the camera zone switches (at full fade) */
  onZoneSwitch: ((zone: Zone) => void) | null = null;
  /** called while a shot change commits (either at fade-in or at the start of a blend) */
  onShotCommit: ((shot: ShotName) => void) | null = null;

  constructor(camera: THREE.PerspectiveCamera, ctx: CameraCtx) {
    this.camera = camera;
    this.ctx = { ...ctx };
    this.shots = buildShots(ctx);
  }

  get current(): ShotName | null {
    return this.currentShot;
  }

  get zoneName(): Zone {
    return this.zone;
  }

  /** Mood target of the shot currently being rendered. */
  get mood(): ShotMood {
    return this.shots[this.currentShot ?? 'title'].mood;
  }

  get currentZone(): Zone {
    return shotZone(this.currentShot ?? 'title');
  }

  get isFading(): boolean {
    return this.fade.dir !== 0 || this.fade.alpha > 0.01;
  }

  get fadeAlpha(): number {
    return clamp01(this.fade.alpha);
  }

  get focusPoint(): THREE.Vector3 {
    if (!this.currentShot) return new THREE.Vector3(0, 1.4, 0);
    return this.basePose(this.shots[this.currentShot], this.ts).look;
  }

  setContext(ctx: CameraCtx): void {
    if (ctx.frameLen === this.ctx.frameLen && ctx.bladeLen === this.ctx.bladeLen && ctx.handleLen === this.ctx.handleLen && ctx.hasHandle === this.ctx.hasHandle) return;
    const prev = this.ctx;
    this.ctx = { ...ctx };
    this.shots = buildShots(ctx);
    if (!this.currentShot || this.fade.dir !== 0) return;
    // re-frame softly when the weapon changes size in a close-up shot
    const from = this.currentAppliedPose();
    this.transition = { from, t: 0, dur: Math.min(1.4, Math.max(0.9, this.shots[this.currentShot].trans * 0.75)) };
    void prev;
  }

  setReduceMotion(v: boolean): void {
    this.reduceMotion = v;
    if (v) this.shakeAmp = 0;
  }

  setPointer(nx: number, ny: number): void {
    this.pointerX = clamp(nx, -1, 1);
    this.pointerY = clamp(ny, -1, 1);
  }

  setViewport(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.aspect = this.width / this.height;
    this.viewDirty = true;
  }

  setShot(shot: ShotName): void {
    if (shot === this.currentShot && this.fade.dir === 0 && this.fade.pending === null) return;
    if (!this.currentShot) {
      // first shot: cut in from black
      this.currentShot = shot;
      this.zone = shotZone(shot);
      this.ts = 0;
      this.transition = null;
      this.fade.alpha = 1;
      this.fade.dir = -1;
      this.fade.pending = null;
      this.onZoneSwitch?.(this.zone);
      this.onShotCommit?.(shot);
      return;
    }
    const newZone = shotZone(shot);
    const curZone = this.currentShot ? shotZone(this.currentShot) : this.zone;
    if (newZone !== curZone) {
      // zone change: dip through black, then cut
      if (this.fade.pending === shot) return;
      this.fade.pending = shot;
      this.fade.dir = this.fade.alpha > 0.98 ? -1 : 1;
      this.fade.hold = 0;
      if (this.fade.alpha > 0.98) {
        // already black: commit immediately
        this.commitShot(shot);
        this.fade.dir = -1;
        this.fade.pending = null;
      }
      return;
    }
    // same zone: cancel a pending cross-zone change and blend
    if (this.fade.pending !== null) {
      this.fade.pending = null;
      if (this.fade.alpha < 0.5) this.fade.dir = -1;
    }
    if (this.fade.dir !== 0 && this.fade.alpha > 0.01) {
      // mid-fade same-zone change: remember it after fade completes
      this.fade.pending = shot;
      return;
    }
    if (shot === this.currentShot) return;
    const from = this.currentAppliedPose();
    this.currentShot = shot;
    this.ts = 0;
    this.zone = newZone;
    this.transition = { from, t: 0, dur: this.shots[shot].trans };
    this.onShotCommit?.(shot);
  }

  private commitShot(shot: ShotName): void {
    this.currentShot = shot;
    this.zone = shotZone(shot);
    this.ts = 0;
    this.transition = null;
    this.onZoneSwitch?.(this.zone);
    this.onShotCommit?.(shot);
  }

  /** current shot pose without drift/parallax/shake (used as the blend source). */
  private currentAppliedPose(): Pose {
    if (!this.currentShot) {
      return { pos: V(0, 2, 4), look: V(0, 1.4, -2), fov: 45, shiftX: 0, shiftY: 0 };
    }
    const base = this.shots[this.currentShot];
    const desired = this.basePose(base, this.ts);
    if (this.transition) {
      const u = easeInOutCubic(clamp01(this.transition.t / this.transition.dur));
      return this.blendPose(this.transition.from, desired, u);
    }
    return desired;
  }

  /** Blend between two camera poses along a gentle rising arc (avoids skating through props). */
  private blendPose(from: Pose, to: Pose, u: number): Pose {
    const arc = Math.sin(Math.PI * clamp01(u));
    return {
      pos: from.pos.clone().lerp(to.pos, u).addScaledVector(THREE.Object3D.DEFAULT_UP, arc * 0.26),
      look: from.look.clone().lerp(to.look, u),
      fov: lerp(from.fov, to.fov, u),
      shiftX: lerp(from.shiftX, to.shiftX, u),
      shiftY: lerp(from.shiftY, to.shiftY, u),
    };
  }

  private basePose(base: ShotBase, ts: number): Pose {
    const u = base.posB || base.lookB ? 0.5 - 0.5 * Math.cos((ts / base.cycle) * TAU) : 0;
    const pos: THREE.Vector3 = base.posA.clone();
    if (base.posB) pos.lerp(base.posB, u);
    const look: THREE.Vector3 = base.lookA.clone();
    if (base.lookB) look.lerp(base.lookB, u);
    if (base.orbitAmp) {
      const angle = base.orbitAmp * Math.sin(ts * (base.orbitSpeed ?? 0.2) + 0.4);
      _tmp.subVectors(pos, look);
      _tmp.applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle);
      pos.copy(look).add(_tmp);
    }
    return { pos, look, fov: base.fov, shiftX: base.shiftX, shiftY: base.shiftY };
  }

  /** Camera shake (strike, heavy impact). */
  addShake(amount: number): void {
    if (this.reduceMotion) return;
    this.shakeAmp = Math.min(0.14, this.shakeAmp + amount);
  }

  /** Quick lens kick (whoosh / weapon swing). */
  kick(amount: number): void {
    if (this.reduceMotion) return;
    this.fovKick = Math.min(4.5, this.fovKick + amount);
  }

  private updateFade(dt: number): void {
    if (this.fade.dir === 0) {
      if (this.fade.alpha > 0.001) {
        this.fade.alpha = Math.max(0, this.fade.alpha - dt * 1.4);
      }
      return;
    }
    this.fade.alpha += this.fade.dir * dt * this.fade.rate;
    if (this.fade.dir > 0 && this.fade.alpha >= 1) {
      this.fade.alpha = 1;
      this.fade.dir = 0;
      this.fade.hold = 0.06;
      const pending = this.fade.pending;
      this.fade.pending = null;
      if (pending) {
        this.commitShot(pending);
        // if the pending shot is still in the same zone as current (rare), no fade needed
        this.fade.dir = -1;
      } else {
        this.fade.dir = -1;
      }
    } else if (this.fade.dir < 0 && this.fade.alpha <= 0) {
      this.fade.alpha = 0;
      this.fade.dir = 0;
      // same-zone shot requested while fading: blend now
      if (this.fade.pending) {
        const shot = this.fade.pending;
        this.fade.pending = null;
        this.setShot(shot);
      }
    }
  }

  update(dt: number): void {
    this.clock += dt;
    this.ts += dt;
    this.updateFade(dt);

    const baseDef = this.shots[this.currentShot ?? 'title'];
    const desired = this.basePose(baseDef, this.ts);
    let pose: Pose;
    if (this.transition) {
      this.transition.t += dt;
      const u = easeInOutCubic(clamp01(this.transition.t / this.transition.dur));
      pose = this.blendPose(this.transition.from, desired, u);
      if (this.transition.t >= this.transition.dur) this.transition = null;
    } else {
      pose = desired;
    }

    const motion = this.reduceMotion ? 0 : 1;
    const driftScale = baseDef.drift * motion;
    const parScale = baseDef.parallax * motion;

    // smooth pointer
    const pLambda = 1 - Math.exp(-3.5 * dt);
    this.smoothPX += (this.pointerX - this.smoothPX) * pLambda;
    this.smoothPY += (this.pointerY - this.smoothPY) * pLambda;

    // build basis
    _fwd.subVectors(pose.look, pose.pos).normalize();
    _right.crossVectors(_fwd, THREE.Object3D.DEFAULT_UP).normalize();
    _up.crossVectors(_right, _fwd).normalize();

    // breathing drift
    const t = this.ts + this.phase;
    _tmp.set(0, 0, 0)
      .addScaledVector(_right, Math.sin(t * 0.31) * 0.045 + Math.sin(t * 0.53 + 1.1) * 0.018)
      .addScaledVector(_up, Math.sin(t * 0.23 + 1.7) * 0.034 + Math.sin(t * 0.41 + 0.3) * 0.012)
      .addScaledVector(_fwd, Math.sin(t * 0.17 + 0.9) * 0.03);
    pose.pos.addScaledVector(_tmp, driftScale);
    _tmp2.set(0, 0, 0)
      .addScaledVector(_right, Math.sin(t * 0.19 + 0.8) * 0.03)
      .addScaledVector(_up, Math.sin(t * 0.27 + 0.2) * 0.025);
    pose.look.addScaledVector(_tmp2, driftScale);

    // mouse parallax
    pose.pos.addScaledVector(_right, this.smoothPX * 0.16 * parScale).addScaledVector(_up, this.smoothPY * 0.09 * parScale);
    pose.look.addScaledVector(_right, this.smoothPX * 0.05 * parScale).addScaledVector(_up, this.smoothPY * 0.035 * parScale);

    // shake
    if (this.shakeAmp > 0.0002) {
      this.shakeAmp *= Math.exp(-6.2 * dt);
      const s = this.shakeAmp;
      const ct = this.clock;
      const n1 = Math.sin(ct * 67.3) * 0.6 + Math.sin(ct * 91.7 + 1.3) * 0.4;
      const n2 = Math.sin(ct * 71.9 + 0.7) * 0.6 + Math.sin(ct * 83.1 + 2.1) * 0.4;
      const n3 = Math.sin(ct * 59.3 + 1.9) * 0.7 + Math.sin(ct * 77.7) * 0.3;
      const n4 = Math.sin(ct * 63.1 + 0.2) * 0.6 + Math.sin(ct * 89.3 + 1.1) * 0.4;
      pose.pos.addScaledVector(_right, n1 * s).addScaledVector(_up, n2 * s);
      pose.look.addScaledVector(_right, n3 * s * 1.5).addScaledVector(_up, n4 * s * 1.3);
    } else {
      this.shakeAmp = 0;
    }

    // fov kick decay
    this.fovKick *= Math.exp(-5.0 * dt);
    if (Math.abs(this.fovKick) < 0.01) this.fovKick = 0;

    // responsive framing: shift the subject left only on wide layouts
    const wide = smoothstep(1.02, 1.5, this.aspect);
    let shiftX = pose.shiftX * wide;
    let shiftY = pose.shiftY;
    if (this.aspect < 1.0) shiftY -= 0.045;
    if (this.reduceMotion) {
      // no change to framing; drift & shake already removed
    }
    // add a hint of parallax to the lens shift for depth
    shiftX += this.smoothPX * 0.008 * parScale;

    const fov = clamp(pose.fov + this.fovKick, 18, 75);

    const cam = this.camera;
    cam.position.copy(pose.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(pose.look);
    cam.fov = fov;
    cam.near = 0.08;
    cam.far = 70;
    if (this.viewDirty || Math.abs(shiftX - this.lastShiftX) > 1e-4 || Math.abs(shiftY - this.lastShiftY) > 1e-4 || Math.abs(fov - this.lastFov) > 1e-4) {
      cam.setViewOffset(this.width, this.height, shiftX * this.width, shiftY * this.height, this.width, this.height);
      this.lastShiftX = shiftX;
      this.lastShiftY = shiftY;
      this.lastFov = fov;
      this.viewDirty = false;
    }
    cam.updateMatrixWorld();
  }

  /** Immediate jump used for the very first frame / fallback. */
  snapTo(shot: ShotName): void {
    this.currentShot = shot;
    this.zone = shotZone(shot);
    this.ts = 0;
    this.transition = null;
    this.fade.alpha = 0;
    this.fade.dir = 0;
    this.fade.pending = null;
    this.onZoneSwitch?.(this.zone);
  }

  dispose(): void {
    this.onZoneSwitch = null;
    this.onShotCommit = null;
    this.transition = null;
  }
}

export { SHOT_ORDER };
