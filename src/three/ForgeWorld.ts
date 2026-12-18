import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type {
  FinaleOutcome, ForgeWorldApi, GlowLevel, QuenchMediumId, ShotName, StrikeZone, TestGrade, TestId,
  TestTargets as TestTargetSelection, TimingGrade, WeaponKind, WorldState, WorldTrigger,
} from '../game/types';
import { CameraDirector, shotZone, type CameraCtx } from './camera';
import { COLORS, FxSystem } from './effects';
import { ForgeEnvironment, type EnvMood } from './environment';
import {
  ANVIL, BENCH, FORGE, GRINDER, PEDESTAL, QUENCH, TEST_Z, TEST_STATIONS, framingScale,
} from './layout';
import { TestTargets } from './targets';
import { TextureLibrary } from './textures';
import { WeaponRig } from './weapons';
import {
  clamp, clamp01, easeInOutCubic, easeInCubic, easeInQuad, easeOutCubic, easeOutQuad, lerp,
} from './util';

export interface ForgeWorldOptions {
  container: HTMLElement;
  onReady?: () => void;
}

// ---------------------------------------------------------------------------
//  Defaults & normalisation
// ---------------------------------------------------------------------------
function defaultState(): WorldState {
  return {
    shot: 'title',
    weaponKind: 'bowie',
    glow: 'cold',
    bladeLook: { patternTexture: 'plain', hasHamon: false, steelTint: '#c2cad2' },
    handle: {
      visible: false,
      look: {
        guardId: 'guard-brass', handleId: 'handle-oak', guardColor: '#b08d57', handleColor: '#6b4a2e', finishStyle: 'none',
      },
    },
    testTargets: { kill: 'bamboo', strength: 'steelBar', sharpness: 'sandbag' },
    reduceMotion: false,
  };
}

const GLOWS: GlowLevel[] = ['cold', 'warm', 'hot', 'critical'];

function normalizeState(next: WorldState, prev: WorldState): WorldState {
  const n = next as Partial<WorldState> | null | undefined;
  if (!n) return prev;
  const look = { ...prev.handle.look, ...(n.handle?.look ?? {}) };
  return {
    shot: (n.shot ?? prev.shot) as ShotName,
    weaponKind: (n.weaponKind ?? prev.weaponKind) as WeaponKind,
    glow: GLOWS.includes(n.glow as GlowLevel) ? (n.glow as GlowLevel) : prev.glow,
    bladeLook: {
      patternTexture: n.bladeLook?.patternTexture ?? prev.bladeLook.patternTexture,
      hasHamon: n.bladeLook?.hasHamon ?? prev.bladeLook.hasHamon,
      steelTint: n.bladeLook?.steelTint ?? prev.bladeLook.steelTint,
    },
    handle: {
      visible: n.handle?.visible ?? prev.handle.visible,
      look: {
        guardId: look.guardId ?? '',
        handleId: look.handleId ?? '',
        guardColor: look.guardColor ?? '#b08d57',
        handleColor: look.handleColor ?? '#6b4a2e',
        finishStyle: look.finishStyle ?? 'none',
      },
    },
    testTargets: {
      kill: n.testTargets?.kill ?? prev.testTargets.kill,
      strength: n.testTargets?.strength ?? prev.testTargets.strength,
      sharpness: n.testTargets?.sharpness ?? prev.testTargets.sharpness,
    },
    reduceMotion: n.reduceMotion ?? prev.reduceMotion,
  };
}

// ---------------------------------------------------------------------------
//  Small helpers
// ---------------------------------------------------------------------------
interface SwingTool {
  group: THREE.Group;
  reach: number;
}

const _tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpQ = new THREE.Quaternion();
const _tmpV = new THREE.Vector3();
const _ua = new THREE.Vector3();
const _ub = new THREE.Vector3();
const _uc = new THREE.Vector3();
const _ud = new THREE.Vector3();
const _um = new THREE.Matrix4();
const _axX = new THREE.Vector3();
const _axZ = new THREE.Vector3();
const _axDir = new THREE.Vector3();
const WORLD_Z = new THREE.Vector3(0, 0, 1);
const WORLD_UP = new THREE.Vector3(0, 1, 0);

const TEST_IMPACT_T = 0.34;
const TEST_END_T = 1.48;
const HAMMER_HIT_T = 0.34;
const HAMMER_END_T = 1.02;
const MALLET_HITS = [0.26, 0.5] as const;
const MALLET_END_T = 0.95;
const QUENCH_ENTER_T = 0.3;

const KILL_VALUES = ['bamboo', 'tatami', 'rope'];
const STRENGTH_VALUES = ['steelBar', 'hardwood', 'ironPipe'];
const SHARPNESS_VALUES = ['sandbag', 'leather', 'ropeCoil'];

interface PoseBlend {
  fromPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  t: number;
  dur: number;
}

interface TestSwing {
  t: number;
  testId: TestId;
  grade: TestGrade;
  score: number;
  timing: TimingGrade;
  hit: boolean;
}

// ---------------------------------------------------------------------------
//  ForgeWorld
// ---------------------------------------------------------------------------
export class ForgeWorld implements ForgeWorldApi {
  private readonly container: HTMLElement;
  private readonly onReady: (() => void) | undefined;
  private readonly canvas: HTMLCanvasElement | null = null;

  // GL resources (null after dispose or when degraded)
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private textures: TextureLibrary | null = null;
  private env: ForgeEnvironment | null = null;
  private rig: WeaponRig | null = null;
  private fx: FxSystem | null = null;
  private targets: TestTargets | null = null;
  private director: CameraDirector | null = null;
  private overlay: HTMLDivElement | null = null;
  private fallbackEl: HTMLDivElement | null = null;
  private hammerTool: SwingTool | null = null;
  private malletTool: SwingTool | null = null;
  private readonly extraMats: THREE.Material[] = [];

  // frame state
  private state: WorldState = defaultState();
  private reduceMotion = false;
  private disposed = false;
  private degraded = false;
  private running = false;
  private hidden = false;
  private contextLost = false;
  private raf = 0;
  private lastNow = 0;
  private time = 0;
  private readyCalled = false;
  private booted = false;
  private lastZone = 'room';
  private snapWeapon = true;
  private poseBlend: PoseBlend | null = null;

  // viewport
  private vw = 1;
  private vh = 1;
  private vdpr = 1;
  private resizeObserver: ResizeObserver | null = null;
  private lastFade = -1;

  // animation state
  private hammerTime = -1;
  private hammerQuality: TimingGrade = 'good';
  private hammerFrac = 0.52;
  private hammerStrong = false;
  private hammerDir = new THREE.Vector3(0.25, 0.65, 0.72);
  private malletTime = -1;
  private malletQuality: TimingGrade = 'good';
  private malletHits = 0;
  private quenchTime = -1;
  private quenchQuality: TimingGrade = 'good';
  private quenchHit = false;
  private grindShot = false;
  private grindKick = 0;
  private polishShot = false;
  private testSwing: TestSwing | null = null;
  private celebrateUntil = -1;
  private celebrateGold = 0;
  private celebrateOutcome: FinaleOutcome | null = null;

  // accumulators
  private emberAcc = 0;
  private smokeAcc = 0;
  private dustAcc = 0;
  private steamAcc = 0;
  private grindAcc = 0;
  private polishAcc = 0;
  private sandAcc = 0;

  constructor(options: ForgeWorldOptions) {
    this.container = options.container;
    this.onReady = options.onReady;
    try {
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;background:#050403;';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.setAttribute('data-forge-canvas', 'true');
      this.container.appendChild(canvas);
      this.canvas = canvas;
    } catch {
      this.canvas = null;
    }
    if (this.canvas) {
      try {
        this.init();
      } catch (err) {
        console.warn('[ForgeWorld] WebGL 世界初始化失败，已切换到降级显示。', err);
        this.degrade();
      }
    } else {
      this.degrade();
    }
  }

  // =========================================================================
  //  Init
  // =========================================================================
  private init(): void {
    const canvas = this.canvas;
    if (!canvas) throw new Error('no canvas');

    const renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, stencil: false, depth: true, powerPreference: 'high-performance',
    });
    this.renderer = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setClearColor(0x050406, 1);

    const sz = this.measure();
    this.vw = sz.w; this.vh = sz.h; this.vdpr = sz.dpr;
    renderer.setPixelRatio(sz.dpr);
    renderer.setSize(sz.w, sz.h, false);

    const scene = new THREE.Scene();
    this.scene = scene;
    scene.background = new THREE.Color(0x050406);
    scene.fog = new THREE.FogExp2(0x0b0807, 0.0125);

    // image based lighting for metals
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    this.envRT = envRT;
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.5;
    roomEnv.dispose();
    pmrem.dispose();

    const textures = new TextureLibrary(renderer.capabilities.getMaxAnisotropy());
    this.textures = textures;

    const env = new ForgeEnvironment(scene, textures);
    this.env = env;

    const targets = new TestTargets(textures);
    this.targets = targets;
    scene.add(targets.group);

    const rig = new WeaponRig(textures);
    this.rig = rig;
    scene.add(rig.group);

    const fx = new FxSystem(scene, textures);
    this.fx = fx;

    const camera = new THREE.PerspectiveCamera(45, sz.w / sz.h, 0.08, 70);
    this.camera = camera;
    const ctx: CameraCtx = {
      frameLen: rig.meta.frameLen, bladeLen: rig.meta.bladeLen, handleLen: rig.meta.handleLen, hasHandle: false,
    };
    const director = new CameraDirector(camera, ctx);
    this.director = director;
    director.setViewport(sz.w, sz.h);
    director.onZoneSwitch = (zone) => {
      this.env?.setZone(zone);
    };
    director.onShotCommit = (shot) => {
      this.handleShotCommit(shot);
    };

    // post-processing
    const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.round(sz.w * sz.dpr)), Math.max(1, Math.round(sz.h * sz.dpr)), {
      type: THREE.HalfFloatType, samples: 4, depthBuffer: true, stencilBuffer: false,
    });
    const composer = new EffectComposer(renderer, rt);
    this.composer = composer;
    composer.setPixelRatio(sz.dpr);
    composer.setSize(sz.w, sz.h);
    const renderPass = new RenderPass(scene, camera);
    this.renderPass = renderPass;
    const bloom = new UnrealBloomPass(new THREE.Vector2(sz.w, sz.h), 0.56, 0.62, 0.82);
    this.bloom = bloom;
    const outputPass = new OutputPass();
    this.outputPass = outputPass;
    composer.addPass(renderPass);
    composer.addPass(bloom);
    composer.addPass(outputPass);

    // swing props
    this.hammerTool = this.buildHammer();
    scene.add(this.hammerTool.group);
    this.hammerTool.group.visible = false;
    this.malletTool = this.buildMallet();
    scene.add(this.malletTool.group);
    this.malletTool.group.visible = false;

    // fade overlay
    const overlay = document.createElement('div');
    overlay.setAttribute('data-forge-fade', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;background:#040302;pointer-events:none;z-index:60;opacity:1;display:block;';
    try {
      document.body.appendChild(overlay);
    } catch {
      /* ignore */
    }
    this.overlay = overlay;

    // keyboard-free pointer parallax
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    window.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }

    // initial state
    this.applyAppearance();
    targets.setSelection(this.state.testTargets);
    this.director?.setShot(this.state.shot);
    this.booted = true;
    this.handleResize();

    this.running = true;
    this.lastNow = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private measure(): { w: number; h: number; dpr: number } {
    let w = 1;
    let h = 1;
    try {
      const rect = this.container.getBoundingClientRect();
      w = Math.round(rect.width);
      h = Math.round(rect.height);
    } catch {
      /* ignore */
    }
    if (!(w > 2) || !(h > 2)) {
      w = Math.max(1, window.innerWidth || 1280);
      h = Math.max(1, window.innerHeight || 720);
    }
    const capped = (w < 760 || w / h < 1.05) ? 1.25 : 1.75;
    const raw = window.devicePixelRatio || 1;
    const dpr = Math.max(0.75, Math.min(capped, raw));
    return { w, h, dpr };
  }

  private handleResize(): void {
    const R = this.renderer;
    if (!R || this.disposed) return;
    const sz = this.measure();
    if (sz.w === this.vw && sz.h === this.vh && sz.dpr === this.vdpr) return;
    this.vw = sz.w; this.vh = sz.h; this.vdpr = sz.dpr;
    R.setPixelRatio(sz.dpr);
    R.setSize(sz.w, sz.h, false);
    if (this.composer) {
      this.composer.setPixelRatio(sz.dpr);
      this.composer.setSize(sz.w, sz.h);
    }
    if (this.director) this.director.setViewport(sz.w, sz.h);
    if (this.camera) {
      this.camera.aspect = sz.w / sz.h;
      this.camera.updateProjectionMatrix();
    }
  }

  // =========================================================================
  //  Events
  // =========================================================================
  private onPointerMove = (e: PointerEvent): void => {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.director?.setPointer((e.clientX / w) * 2 - 1, -((e.clientY / h) * 2 - 1));
  };

  private onWindowBlur = (): void => {
    this.director?.setPointer(0, 0);
  };

  private onVisibility = (): void => {
    this.hidden = document.hidden;
    if (this.hidden) {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (!this.disposed && this.running && !this.raf) {
      this.lastNow = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.lastNow = performance.now();
  };

  private onResize = (): void => {
    this.handleResize();
  };

  // =========================================================================
  //  Public API
  // =========================================================================
  setState(state: WorldState): void {
    if (this.disposed) return;
    try {
      const prev = this.state;
      this.state = normalizeState(state, prev);
      if (!this.renderer) return;
      this.applyAppearance();
      this.targets?.setSelection(this.state.testTargets);
      if (this.reduceMotion !== this.state.reduceMotion) {
        this.reduceMotion = this.state.reduceMotion;
        if (this.fx) this.fx.density = this.reduceMotion ? 0.4 : 1;
        this.director?.setReduceMotion(this.reduceMotion);
      }
      if (this.state.shot !== prev.shot) {
        this.director?.setShot(this.state.shot);
      }
    } catch (err) {
      console.warn('[ForgeWorld] setState failed', err);
    }
  }

  trigger(event: WorldTrigger): void {
    if (this.disposed || !this.renderer) return;
    try {
      switch (event.type) {
        case 'strike': {
          this.hammerTime = 0;
          this.hammerQuality = event.quality;
          const zone = event.zone as StrikeZone;
          this.hammerFrac = zone === 'tip' ? 0.82 : zone === 'spine' ? 0.32 : 0.52;
          if (zone === 'tip') this.hammerDir.set(0.72, 0.45, 0.5);
          else if (zone === 'spine') this.hammerDir.set(-0.22, 0.85, 0.45);
          else this.hammerDir.set(0.2, 0.55, 0.82);
          this.hammerStrong = this.state.shot === 'finalStrike';
          break;
        }
        case 'quench': {
          this.quenchTime = 0;
          this.quenchQuality = event.quality;
          this.quenchHit = false;
          const medium = (event.medium ?? 'oil') as QuenchMediumId;
          this.env?.setQuenchMedium(medium);
          this.env?.kickQuench(1.1);
          break;
        }
        case 'grindPass': {
          const q = event.quality === 'perfect' ? 1 : event.quality === 'good' ? 0.62 : 0.24;
          this.grindKick = Math.max(this.grindKick, q);
          const fx = this.fx;
          if (fx) {
            const n = Math.max(1, Math.round(38 * q * fx.density));
            _tmpV.set(GRINDER.x - 0.02, 1.11, -4.46);
            fx.spawnGrinderSparks(_tmpV, n, 1.5);
          }
          this.director?.addShake(event.quality === 'miss' ? 0.006 : 0.012);
          break;
        }
        case 'assemblyTap': {
          this.malletTime = 0;
          this.malletQuality = event.quality;
          this.malletHits = 0;
          break;
        }
        case 'polish': {
          if (this.rig && this.fx) this.fx.polish(this.rig, 1.7);
          break;
        }
        case 'test': {
          const testId = event.testId as TestId;
          this.testSwing = {
            t: 0,
            testId,
            grade: event.grade,
            score: event.score,
            timing: event.timing,
            hit: false,
          };
          this.director?.kick(1.6);
          this.targets?.resetKind(testId);
          break;
        }
        case 'celebrate': {
          const outcome = event.outcome as FinaleOutcome;
          this.celebrateOutcome = outcome;
          if (outcome === 'eliminated') {
            this.celebrateUntil = -1;
            this.celebrateGold = 0;
            break;
          }
          const origin = this.director ? this.director.focusPoint : new THREE.Vector3(0, 1.5, 0);
          this.fx?.celebrate(origin, outcome);
          this.celebrateGold = outcome === 'champion' ? 1 : 0.45;
          this.celebrateUntil = this.time + 7.5;
          this.director?.kick(1.2);
          break;
        }
        case 'whoosh': {
          this.director?.kick(3.2);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      console.warn('[ForgeWorld] trigger failed', err);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    try {
      window.removeEventListener('pointermove', this.onPointerMove);
      window.removeEventListener('blur', this.onWindowBlur);
      document.removeEventListener('visibilitychange', this.onVisibility);
      window.removeEventListener('resize', this.onResize);
      this.canvas?.removeEventListener('webglcontextlost', this.onContextLost);
      this.canvas?.removeEventListener('webglcontextrestored', this.onContextRestored);
      this.resizeObserver?.disconnect();
    } catch {
      /* ignore */
    }
    this.resizeObserver = null;
    this.teardownGL();
    try {
      this.overlay?.parentNode?.removeChild(this.overlay);
    } catch {
      /* ignore */
    }
    this.overlay = null;
    try {
      this.fallbackEl?.parentNode?.removeChild(this.fallbackEl);
    } catch {
      /* ignore */
    }
    this.fallbackEl = null;
    try {
      this.canvas?.parentNode?.removeChild(this.canvas);
    } catch {
      /* ignore */
    }
    this.director?.dispose();
    this.director = null;
  }

  private teardownGL(): void {
    try {
      if (this.scene) {
        disposeObject(this.scene);
      }
    } catch {
      /* ignore */
    }
    try {
      this.textures?.dispose();
    } catch {
      /* ignore */
    }
    for (const m of this.extraMats) {
      try { m.dispose(); } catch { /* ignore */ }
    }
    this.extraMats.length = 0;
    try {
      this.fx?.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.targets?.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.rig?.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.composer?.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.renderPass?.dispose();
      this.bloom?.dispose();
      this.outputPass?.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.envRT?.dispose();
    } catch {
      /* ignore */
    }
    const R = this.renderer;
    this.renderer = null;
    if (R) {
      try {
        R.dispose();
        R.forceContextLoss();
      } catch {
        /* ignore */
      }
    }
    this.scene = null;
    this.camera = null;
    this.composer = null;
    this.renderPass = null;
    this.bloom = null;
    this.outputPass = null;
    this.envRT = null;
    this.textures = null;
    this.env = null;
    this.rig = null;
    this.fx = null;
    this.targets = null;
    this.hammerTool = null;
    this.malletTool = null;
  }

  private degrade(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    try {
      this.teardownGL();
    } catch {
      /* ignore */
    }
    try {
      this.overlay?.parentNode?.removeChild(this.overlay);
    } catch {
      /* ignore */
    }
    this.overlay = null;
    try {
      this.canvas?.parentNode?.removeChild(this.canvas);
    } catch {
      /* ignore */
    }
    this.degraded = true;
    const el = document.createElement('div');
    el.style.cssText = 'position:relative;width:100%;height:100%;min-height:220px;display:grid;place-items:center;box-sizing:border-box;padding:24px;text-align:center;color:#e6d4be;background:radial-gradient(circle at 50% 42%, #2a1409 0%, #0f0906 55%, #050403 100%);font-family:"Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;';
    el.innerHTML =
      '<div><div style="font-size:19px;letter-spacing:.22em;color:#ffb066;margin-bottom:10px;font-weight:700;">炽刃工坊 · 3D 现场暂时熄灭</div>' +
      '<div style="font-size:13px;line-height:1.9;opacity:.8;">当前浏览器未启用 WebGL2 / 硬件加速，炉火无法点燃。<br/>请更换浏览器或在设置中开启图形加速后重试；比赛流程仍可正常进行。</div></div>';
    try {
      this.container.appendChild(el);
      this.fallbackEl = el;
    } catch {
      /* ignore */
    }
    queueMicrotask(() => {
      if (!this.disposed) this.markReady();
    });
  }

  private markReady(): void {
    if (this.readyCalled || this.disposed) return;
    this.readyCalled = true;
    try {
      this.onReady?.();
    } catch (err) {
      console.warn('[ForgeWorld] onReady callback failed', err);
    }
  }

  // =========================================================================
  //  State application & shot commit
  // =========================================================================
  private applyAppearance(): void {
    const rig = this.rig;
    if (!rig) return;
    const st = this.state;
    rig.setAppearance({
      kind: st.weaponKind,
      pattern: st.bladeLook.patternTexture,
      hamon: st.bladeLook.hasHamon,
      steelTint: st.bladeLook.steelTint,
      glow: st.glow,
      handleVisible: st.handle.visible,
      look: st.handle.look,
    });
    const ctx: CameraCtx = {
      frameLen: rig.meta.frameLen,
      bladeLen: rig.meta.bladeLen,
      handleLen: rig.meta.handleLen,
      hasHandle: st.handle.visible,
    };
    this.director?.setContext(ctx);
  }

  private handleShotCommit(shot: ShotName): void {
    const zone = shotZone(shot);
    const zoneChanged = zone !== this.lastZone || !this.booted;
    this.lastZone = zone;
    const rig = this.rig;
    if (rig) {
      if (zoneChanged) {
        this.poseBlend = null;
        this.snapWeapon = true;
      } else if (this.booted) {
        this.poseBlend = {
          fromPos: rig.group.position.clone(),
          fromQuat: rig.group.quaternion.clone(),
          t: 0,
          dur: 1.15,
        };
      }
    }
    // cancel one-off animations
    this.hammerTime = -1;
    this.malletTime = -1;
    this.malletHits = 0;
    this.quenchTime = -1;
    this.quenchHit = false;
    this.grindKick = 0;
    const station = shot === 'testKill' ? 'kill' : shot === 'testStrength' ? 'strength' : shot === 'testSharpness' ? 'sharpness' : null;
    if (this.testSwing && station !== this.testSwing.testId) this.testSwing = null;
    // reset targets that come back on stage
    if (station === 'kill') this.targets?.resetKind('kill');
    else if (station === 'strength') this.targets?.resetKind('strength');
    else if (station === 'sharpness') this.targets?.resetKind('sharpness');
    else if (shot === 'testStage') this.targets?.resetAll();
    // continuous effects
    this.grindShot = shot === 'grind' || shot === 'finalGrind';
    this.env?.setGrinderRunning(this.grindShot);
    this.polishShot = shot === 'finalPolish';
    this.grindAcc = 0;
    this.steamAcc = 0;
    this.sandAcc = 0;
    if (this.hammerTool) this.hammerTool.group.visible = shot === 'forgeStrike' || shot === 'finalStrike';
    if (this.malletTool) this.malletTool.group.visible = shot === 'assembly' || shot === 'finalHandle';
  }

  // =========================================================================
  //  Main loop
  // =========================================================================
  private tick = (now: number): void => {
    if (this.disposed || !this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    if (this.hidden || this.contextLost) {
      this.lastNow = now;
      return;
    }
    const R = this.renderer, S = this.scene, cam = this.camera, comp = this.composer, dir = this.director;
    const env = this.env, rig = this.rig, fx = this.fx, targets = this.targets;
    if (!R || !S || !cam || !comp || !dir || !env || !rig || !fx || !targets) return;

    let dt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.05) dt = 0.05;
    this.time += dt;
    const time = this.time;

    dir.update(dt);
    this.updateWeaponPose(dt, time);
    rig.update(dt, time);
    rig.group.updateMatrixWorld(true);

    this.updateHammer(dt);
    this.updateMallet(dt);
    this.updateQuench(dt);
    this.updateTestSwing(dt);
    this.updateAmbientFx(dt, time, shotZone(this.state.shot));
    targets.update(dt);

    const hpx = R.domElement.height || Math.round(this.vh * this.vdpr);
    fx.update(dt, hpx * 0.5 * cam.projectionMatrix.elements[5]);

    // mood
    const sm = dir.mood;
    let gold = sm.gold;
    if (this.time < this.celebrateUntil) gold = Math.max(gold, this.celebrateGold);
    const em: EnvMood = { warm: sm.warm, cool: sm.cool, reveal: sm.reveal, test: sm.test, gold, defeat: sm.defeat };
    env.update(dt, time, cam.position, em);

    // fade overlay
    const fa = dir.fadeAlpha;
    if (this.overlay && (Math.abs(fa - this.lastFade) > 0.002 || (fa === 0 && this.lastFade !== 0))) {
      this.overlay.style.opacity = fa.toFixed(3);
      this.overlay.style.display = fa > 0.003 ? 'block' : 'none';
      this.lastFade = fa;
    }

    comp.render(dt);
    if (!this.readyCalled) this.markReady();
  };

  // =========================================================================
  //  Weapon staging
  // =========================================================================
  private updateWeaponPose(dt: number, time: number): void {
    const rig = this.rig;
    if (!rig) return;
    const shot = this.state.shot;
    this.computeTargetPose(shot, time, _ua, _tmpQ);
    if (this.snapWeapon) {
      this.snapWeapon = false;
      this.poseBlend = null;
      rig.group.position.copy(_ua);
      rig.group.quaternion.copy(_tmpQ);
      return;
    }
    const blend = this.poseBlend;
    if (blend) {
      blend.t += dt;
      const u = easeInOutCubic(clamp01(blend.t / blend.dur));
      rig.group.position.lerpVectors(blend.fromPos, _ua, u);
      rig.group.quaternion.slerpQuaternions(blend.fromQuat, _tmpQ, u);
      if (blend.t >= blend.dur) this.poseBlend = null;
    } else {
      rig.group.position.copy(_ua);
      rig.group.quaternion.copy(_tmpQ);
    }
  }

  private setEulerQ(q: THREE.Quaternion, rx: number, ry: number, rz: number): void {
    _tmpE.set(rx, ry, rz, 'YXZ');
    q.setFromEuler(_tmpE);
  }

  private computeTargetPose(shot: ShotName, time: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const rig = this.rig;
    if (!rig) return;
    const meta = rig.meta;
    const k = framingScale(meta.frameLen);
    const hasHandle = this.state.handle.visible;
    const setQ = (rx: number, ry: number, rz: number): void => this.setEulerQ(outQuat, rx, ry, rz);

    switch (shot) {
      case 'title':
      case 'weaponReveal':
      case 'judging':
      case 'victory': {
        const victory = shot === 'victory';
        const spd = victory ? 0.3 : shot === 'title' ? 0.14 : shot === 'judging' ? 0.18 : 0.28;
        const yaw = (victory ? 0.72 : 0.42) + time * spd;
        const bob = Math.sin(time * 0.9 + (victory ? 1.1 : 0)) * (victory ? 0.035 : 0.018);
        const xShift = hasHandle ? meta.handleLen * 0.42 : 0;
        outPos.set(
          PEDESTAL.x + xShift - (victory ? 0.06 : 0),
          1.5 + bob + (victory ? 0.1 + 0.035 * Math.sin(time * 1.7) : 0),
          PEDESTAL.z,
        );
        setQ(victory ? 0.05 : 0.02, yaw, victory ? -0.17 + Math.sin(time * 0.7) * 0.03 : -0.07);
        break;
      }
      case 'cast':
      case 'forge':
      case 'forgeStrike':
      case 'finalForge':
      case 'finalStrike':
      case 'defeat': {
        outPos.set(ANVIL.x + 0.08, ANVIL.topY + 0.012, ANVIL.z + 0.015);
        setQ(-Math.PI / 2, shot === 'defeat' ? -0.16 : -0.08, 0);
        break;
      }
      case 'heat':
      case 'finalHeat': {
        const bob = Math.sin(time * 1.25) * 0.018;
        const heatUp = shot === 'finalHeat' ? 0.03 : 0;
        outPos.set(FORGE.hoverX + Math.sin(time * 0.62) * 0.03, FORGE.hoverY + bob + heatUp, FORGE.hoverZ + Math.sin(time * 0.48) * 0.015);
        setQ(0.42 + Math.sin(time * 0.5) * 0.04, 2.52 + Math.sin(time * 0.37) * 0.05, -0.16 + Math.sin(time * 0.8) * 0.03);
        break;
      }
      case 'quench': {
        const dip = this.quenchDip();
        const bob = (1 - dip) * Math.sin(time * 1.4) * 0.012;
        outPos.set(QUENCH.x - 0.02 + Math.sin(time * 11.0) * 0.006 * dip, 0.95 - 0.2 * dip + bob, QUENCH.z + 0.02);
        setQ(0.1 + dip * 0.1, 0.1 + Math.sin(time * 0.5) * 0.02, 0.05 + Math.sin(time * 15.0) * 0.012 * dip);
        break;
      }
      case 'grind':
      case 'finalGrind': {
        const run = this.grindShot ? 1 : 0;
        const slide = Math.sin(time * 2.3) * 0.028 * run + this.grindKick * 0.02;
        const jitX = Math.sin(time * 31.0) * 0.006 * run;
        const jitY = Math.sin(time * 17.0 + 1.0) * 0.005 * run;
        const centerX = meta.isAxe ? GRINDER.x + 0.5 : GRINDER.x - 0.02 - meta.bladeLen / 2;
        outPos.set(centerX + slide + jitX, 1.17 + jitY, GRINDER.z + 0.115);
        setQ(0, Math.PI + 0.1, -0.05 + Math.sin(time * 2.3) * 0.02 * run);
        break;
      }
      case 'bench':
      case 'assembly':
      case 'finalHandle':
      case 'finalPolish': {
        outPos.set(BENCH.x, BENCH.topY + 0.012, BENCH.restZ);
        setQ(-Math.PI / 2, 0.02, 0);
        break;
      }
      case 'testStage':
      case 'testKill':
      case 'testStrength':
      case 'testSharpness': {
        const station = shot === 'testKill' ? 'kill' : shot === 'testStrength' ? 'strength' : shot === 'testSharpness' ? 'sharpness' : null;
        this.computeTestPose(station, time, k, outPos, outQuat);
        break;
      }
      default:
        outPos.set(PEDESTAL.x, 1.5, PEDESTAL.z);
        setQ(0, 0.42 + time * 0.2, -0.07);
        break;
    }
  }

  private computeTestPose(station: TestId | null, time: number, k: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const sw = this.testSwing;
    if (sw) {
      const sx = TEST_STATIONS[sw.testId];
      this.swingPose(sx, sw.t, k, outPos, outQuat);
      return;
    }
    const sx = station ? TEST_STATIONS[station] : 0;
    if (station) {
      outPos.set(sx - 0.74 * k, 1.58 + Math.sin(time * 1.2) * 0.02, TEST_Z + 0.52);
      this.setEulerQ(outQuat, 0.18, -0.32, 2.36 + Math.sin(time * 0.9) * 0.035);
      return;
    }
    // testStage tableau: the blade floats front-and-centre of the proving ground
    outPos.set(13.45 - 0.42, 1.62 + Math.sin(time * 1.05) * 0.03, -2.65);
    this.setEulerQ(outQuat, 0.16, -0.38, 1.08 + Math.sin(time * 0.65) * 0.05);
  }

  private swingPose(sx: number, t: number, k: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const z = TEST_Z;
    const posR = new THREE.Vector3(sx - 0.74 * k, 1.58, z + 0.52);
    const posW = new THREE.Vector3(sx - 0.88 * k, 1.68, z + 0.48);
    const posI = new THREE.Vector3(sx - 0.05 * k, 1.24, z + 0.14);
    const posF = new THREE.Vector3(sx - 0.3 * k, 1.04, z + 0.3);
    const eR = new THREE.Euler(0.18, -0.32, 2.36, 'YXZ');
    const eW = new THREE.Euler(0.16, -0.36, 2.54, 'YXZ');
    const eI = new THREE.Euler(0.2, -0.12, 0.28, 'YXZ');
    const eF = new THREE.Euler(0.26, -0.08, -0.92, 'YXZ');
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    const seg = (pa: THREE.Vector3, ea: THREE.Euler, pb: THREE.Vector3, eb: THREE.Euler, u: number): void => {
      outPos.lerpVectors(pa, pb, u);
      qa.setFromEuler(ea);
      qb.setFromEuler(eb);
      outQuat.slerpQuaternions(qa, qb, u);
    };
    if (t < 0.12) {
      seg(posR, eR, posW, eW, easeOutQuad(t / 0.12));
    } else if (t < TEST_IMPACT_T) {
      seg(posW, eW, posI, eI, easeInQuad((t - 0.12) / (TEST_IMPACT_T - 0.12)));
    } else if (t < 0.44) {
      seg(posI, eI, posF, eF, easeOutCubic((t - TEST_IMPACT_T) / 0.1));
    } else if (t < 0.62) {
      outPos.copy(posF);
      outQuat.setFromEuler(eF);
    } else if (t < TEST_END_T) {
      seg(posF, eF, posR, eR, easeInOutCubic((t - 0.62) / (TEST_END_T - 0.62)));
    } else {
      outPos.copy(posR);
      outQuat.setFromEuler(eR);
    }
  }

  // =========================================================================
  //  Hammer & mallet
  // =========================================================================
  private buildHammer(): SwingTool {
    const textures = this.textures!;
    const g = new THREE.Group();
    g.name = 'strikeHammer';
    const headMat = new THREE.MeshStandardMaterial({ color: 0x4e5258, metalness: 0.95, roughness: 0.32, envMapIntensity: 1.25, bumpMap: textures.streak, bumpScale: 0.6 });
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x7a5636, map: textures.handleGrain, roughness: 0.6, metalness: 0.02 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x2c2016, roughness: 0.9, metalness: 0.0 });
    this.extraMats.push(headMat, handleMat, gripMat);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    const reach = 0.36;
    add(new THREE.CylinderGeometry(0.014, 0.0185, reach, 10), handleMat, 0, reach / 2, 0);
    add(new RoundedBoxGeometry(0.17, 0.062, 0.064, 2, 0.014), headMat, 0, reach, 0);
    add(new RoundedBoxGeometry(0.07, 0.052, 0.052, 2, 0.01), headMat, -0.115, reach, 0, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.024, 0.024, 0.035, 10), headMat, 0, reach - 0.02, 0);
    for (let i = 0; i < 4; i++) {
      add(new THREE.CylinderGeometry(0.0195, 0.0195, 0.022, 10), gripMat, 0, 0.035 + i * 0.036, 0);
    }
    return { group: g, reach };
  }

  private buildMallet(): SwingTool {
    const g = new THREE.Group();
    g.name = 'assemblyMallet';
    const textures = this.textures!;
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a623c, map: textures.handleGrain, roughness: 0.6, metalness: 0.02 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xa07c44, metalness: 0.95, roughness: 0.32, envMapIntensity: 1.2 });
    this.extraMats.push(woodMat, bandMat);
    const reach = 0.29;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    add(new THREE.CylinderGeometry(0.011, 0.015, reach, 10), woodMat, 0, reach / 2, 0);
    add(new THREE.BoxGeometry(0.13, 0.068, 0.068), woodMat, 0, reach, 0);
    add(new THREE.CylinderGeometry(0.038, 0.038, 0.014, 12), bandMat, -0.062, reach, 0, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.038, 0.038, 0.014, 12), bandMat, 0.062, reach, 0, 0, 0, Math.PI / 2);
    return { group: g, reach };
  }

  /** Place a swing tool so that its local +Y points from grip to head. */
  private placeTool(tool: SwingTool, head: THREE.Vector3, grip: THREE.Vector3): void {
    const dir = _axDir.subVectors(head, grip);
    if (dir.lengthSq() < 1e-8) return;
    dir.normalize();
    const xAxis = _axX.crossVectors(WORLD_Z, dir);
    if (xAxis.lengthSq() < 1e-5) xAxis.set(1, 0, 0);
    xAxis.normalize();
    const zAxis = _axZ.crossVectors(xAxis, dir).normalize();
    _um.makeBasis(xAxis, dir, zAxis);
    tool.group.quaternion.setFromRotationMatrix(_um);
    tool.group.position.copy(grip);
  }

  private updateHammer(dt: number): void {
    const tool = this.hammerTool;
    const rig = this.rig;
    if (!tool || !rig) return;
    const strikeShot = this.state.shot === 'forgeStrike' || this.state.shot === 'finalStrike';
    tool.group.visible = strikeShot || this.hammerTime >= 0;
    if (!tool.group.visible) return;
    // ready pose: hovering by the anvil, as if held
    const readyH = new THREE.Vector3(ANVIL.x - 0.02, 1.44 + Math.sin(this.time * 1.3) * 0.012, ANVIL.z + 0.42);
    const readyG = new THREE.Vector3(ANVIL.x - 0.34, 1.34, ANVIL.z + 0.56);
    if (this.hammerTime < 0) {
      this.placeTool(tool, readyH, readyG);
      return;
    }
    const ip = rig.bladePointWorld(this.hammerFrac, false, new THREE.Vector3());
    const prev = this.hammerTime;
    const t = prev + dt;
    this.hammerTime = t;
    const upH = new THREE.Vector3(ip.x - 0.14, ip.y + 0.64, ip.z + 0.1);
    const upG = new THREE.Vector3(ip.x - 0.36, ip.y + 0.34, ip.z + 0.2);
    const hitH = new THREE.Vector3(ip.x + 0.015, ip.y + 0.045, ip.z + 0.015);
    const hitG = new THREE.Vector3(ip.x - 0.3, ip.y + 0.24, ip.z + 0.12);
    let head: THREE.Vector3;
    let grip: THREE.Vector3;
    if (t < 0.2) {
      const u = easeOutCubic(t / 0.2);
      head = readyH.clone().lerp(upH, u);
      grip = readyG.clone().lerp(upG, u);
    } else if (t < HAMMER_HIT_T) {
      const u = easeInCubic((t - 0.2) / (HAMMER_HIT_T - 0.2));
      head = upH.clone().lerp(hitH, u);
      grip = upG.clone().lerp(hitG, u);
    } else if (t < 0.44) {
      head = hitH.clone();
      head.y += Math.sin((t - HAMMER_HIT_T) * 40) * 0.006;
      grip = hitG.clone();
    } else if (t < HAMMER_END_T) {
      const u = easeInOutCubic((t - 0.44) / (HAMMER_END_T - 0.44));
      head = hitH.clone().lerp(readyH, u);
      grip = hitG.clone().lerp(readyG, u);
    } else {
      head = readyH.clone();
      grip = readyG.clone();
      this.hammerTime = -1;
    }
    this.placeTool(tool, head, grip);
    if (prev < HAMMER_HIT_T && t >= HAMMER_HIT_T) this.onHammerImpact();
  }

  private onHammerImpact(): void {
    const rig = this.rig;
    const fx = this.fx;
    if (!rig || !fx) return;
    const ip = rig.bladePointWorld(this.hammerFrac, false, new THREE.Vector3());
    const q = this.hammerQuality;
    fx.strike(ip, this.hammerDir, q, this.hammerStrong);
    if (q === 'miss') {
      this.director?.addShake(0.007);
    } else {
      const strong = this.hammerStrong;
      this.director?.addShake(q === 'perfect' ? (strong ? 0.058 : 0.046) : 0.03);
      rig.flashHeat(strong ? 1.1 : 0.85);
    }
  }

  private updateMallet(dt: number): void {
    const tool = this.malletTool;
    const rig = this.rig;
    if (!tool || !rig) return;
    const show = this.state.shot === 'assembly' || this.state.shot === 'finalHandle' || this.malletTime >= 0;
    tool.group.visible = show;
    if (!show) return;
    const guard = rig.guardPointWorld(new THREE.Vector3());
    const readyH = new THREE.Vector3(guard.x + 0.34, guard.y + 0.42, guard.z + 0.26);
    const readyG = new THREE.Vector3(readyH.x + 0.16, readyH.y - 0.14, readyH.z + 0.18);
    const upH = new THREE.Vector3(guard.x - 0.01, guard.y + 0.36, guard.z + 0.15);
    const upG = new THREE.Vector3(guard.x + 0.2, guard.y + 0.24, guard.z + 0.24);
    const hitH = new THREE.Vector3(guard.x, guard.y + 0.045, guard.z + 0.02);
    const hitG = new THREE.Vector3(guard.x + 0.2, guard.y + 0.16, guard.z + 0.14);
    if (this.malletTime < 0) {
      this.placeTool(tool, readyH, readyG);
      return;
    }
    const prev = this.malletTime;
    const t = prev + dt;
    this.malletTime = t;
    let head: THREE.Vector3;
    let grip: THREE.Vector3;
    if (t < 0.14) {
      const u = easeOutCubic(t / 0.14);
      head = readyH.clone().lerp(upH, u);
      grip = readyG.clone().lerp(upG, u);
    } else if (t < MALLET_HITS[0]) {
      const u = easeInCubic((t - 0.14) / (MALLET_HITS[0] - 0.14));
      head = upH.clone().lerp(hitH, u);
      grip = upG.clone().lerp(hitG, u);
    } else if (t < 0.34) {
      head = hitH.clone();
      grip = hitG.clone();
    } else if (t < 0.4) {
      const u = easeOutCubic((t - 0.34) / 0.06);
      head = hitH.clone().lerp(upH, u * 0.8);
      grip = hitG.clone().lerp(upG, u * 0.8);
    } else if (t < MALLET_HITS[1]) {
      const u = easeInCubic((t - 0.4) / (MALLET_HITS[1] - 0.4));
      const from = hitH.clone().lerp(upH, 0.8);
      head = from.lerp(hitH, u);
      grip = hitG.clone().lerp(upG, 0.8 * (1 - u));
    } else if (t < 0.6) {
      head = hitH.clone();
      grip = hitG.clone();
    } else if (t < MALLET_END_T) {
      const u = easeInOutCubic((t - 0.6) / (MALLET_END_T - 0.6));
      head = hitH.clone().lerp(readyH, u);
      grip = hitG.clone().lerp(readyG, u);
    } else {
      head = readyH.clone();
      grip = readyG.clone();
      this.malletTime = -1;
    }
    this.placeTool(tool, head, grip);
    for (let i = 0; i < MALLET_HITS.length; i++) {
      const hitAt = MALLET_HITS[i];
      if (prev < hitAt && t >= hitAt && this.malletHits <= i) {
        this.malletHits = i + 1;
        const gp = rig.guardPointWorld(new THREE.Vector3());
        this.fx?.assemblyTap(gp, this.malletQuality);
        this.director?.addShake(this.malletQuality === 'perfect' ? 0.009 : 0.005);
      }
    }
  }

  // =========================================================================
  //  Quench
  // =========================================================================
  private quenchDip(): number {
    const t = this.quenchTime;
    if (t < 0) return 0;
    if (t < QUENCH_ENTER_T) return easeInQuad(t / QUENCH_ENTER_T);
    if (t < 1.25) return 1;
    if (t < 1.85) return 1 - easeInOutCubic((t - 1.25) / 0.6);
    return 0;
  }

  private updateQuench(dt: number): void {
    const fx = this.fx;
    if (!fx) return;
    if (this.quenchTime >= 0) {
      const prev = this.quenchTime;
      const t = prev + dt;
      this.quenchTime = t;
      if (!this.quenchHit && prev < QUENCH_ENTER_T && t >= QUENCH_ENTER_T) {
        this.quenchHit = true;
        const q = this.quenchQuality;
        const Q = q === 'perfect' ? 1 : q === 'good' ? 0.68 : 0.28;
        _tmpV.set(QUENCH.x, QUENCH.liquidY + 0.015, QUENCH.z);
        fx.spawnSteam(_tmpV, Math.max(2, Math.round((28 * Q + 6) * fx.density)), 0.64, 0.25, q === 'miss' ? 0.75 : 1.12);
        fx.spawnWaterDrops(_tmpV, Math.max(1, Math.round(24 * Q * fx.density)), 0.56, 0.2);
        this.env?.kickQuench(q === 'miss' ? 0.5 : 1.25);
        this.director?.addShake(q === 'perfect' ? 0.018 : q === 'good' ? 0.011 : 0.004);
        if (q !== 'miss') this.rig?.flashHeat(0.35);
      }
      if (t >= 1.95) this.quenchTime = -1;
    }
    const inQuench = this.state.shot === 'quench' || this.quenchTime >= 0;
    if (!inQuench) return;
    const dip = this.quenchDip();
    const rate = (dip > 0.3 ? 30 : 6) * fx.density;
    this.steamAcc += dt * rate;
    const n = Math.floor(this.steamAcc);
    if (n > 0) {
      this.steamAcc -= n;
      _tmpV.set(QUENCH.x, QUENCH.liquidY + 0.02, QUENCH.z);
      fx.spawnSteam(_tmpV, n, 0.62, 0.24, 1.0);
    }
  }

  // =========================================================================
  //  Test swing
  // =========================================================================
  private updateTestSwing(dt: number): void {
    const s = this.testSwing;
    if (!s) return;
    s.t += dt;
    if (!s.hit && s.t >= TEST_IMPACT_T) {
      s.hit = true;
      this.onTestImpact(s);
    }
    if (s.t >= TEST_END_T + 0.05) this.testSwing = null;
  }

  private onTestImpact(s: TestSwing): void {
    const targets = this.targets;
    const fx = this.fx;
    if (!targets || !fx) return;
    const hit = targets.hitPoint(s.testId, new THREE.Vector3());
    targets.trigger(s.testId, s.grade, s.score);

    const dir = new THREE.Vector3(0.35, 0.42, 0.84);
    fx.testImpact(hit, s.grade, dir);
    const kind = this.state.testTargets[s.testId];
    const q = s.grade === 'perfect' ? 1 : s.grade === 'good' ? 0.7 : s.grade === 'ok' ? 0.42 : 0.2;
    if (s.grade === 'fail') {
      fx.spawnSmoke(hit, 2, 0.32, 0.1);
    } else {
      switch (kind) {
        case 'bamboo':
          fx.spawnDebris(hit, Math.max(2, Math.round(16 * q * fx.density)), [COLORS.bamboo, COLORS.sparkOrange, COLORS.wood], 2.4, -5.5, 0.032);
          fx.spawnSmoke(hit, 1, 0.3, 0.1);
          break;
        case 'tatami':
          fx.spawnDebris(hit, Math.max(2, Math.round(14 * q * fx.density)), [COLORS.bamboo, COLORS.sand, COLORS.wood], 2.0, -5.0, 0.04);
          fx.spawnSmoke(hit, 2, 0.4, 0.12);
          break;
        case 'rope':
        case 'ropeCoil':
          fx.spawnDebris(hit, Math.max(2, Math.round(12 * q * fx.density)), [COLORS.sand, COLORS.wood, COLORS.leather], 1.8, -5.0, 0.026);
          break;
        case 'hardwood':
          fx.spawnDebris(hit, Math.max(3, Math.round(18 * q * fx.density)), [COLORS.wood, COLORS.bamboo], 2.6, -6.0, 0.038);
          fx.spawnSmoke(hit, 1, 0.3, 0.1);
          break;
        case 'leather':
          fx.spawnDebris(hit, Math.max(2, Math.round(10 * q * fx.density)), [COLORS.leather, COLORS.wood], 1.7, -4.5, 0.03);
          break;
        case 'sandbag':
          fx.spawnSand(hit, Math.max(2, Math.round(20 * q * fx.density)), 0.2, 0.8);
          fx.spawnSmoke(hit, 2, 0.35, 0.12);
          break;
        default:
          break; // steelBar & ironPipe: sparks are the star
      }
    }
    this.director?.addShake(s.grade === 'perfect' ? 0.044 : s.grade === 'good' ? 0.032 : s.grade === 'ok' ? 0.02 : 0.011);
    this.director?.kick(s.grade === 'perfect' ? 2.2 : 1.4);
    if (s.grade === 'fail') this.rig?.addWobble(0.085);
    else if (s.grade === 'ok') this.rig?.addWobble(0.04);
    else if (s.timing === 'miss') this.rig?.addWobble(0.025);
  }

  // =========================================================================
  //  Ambient effects
  // =========================================================================
  private updateAmbientFx(dt: number, time: number, zone: 'room' | 'test'): void {
    const fx = this.fx;
    const targets = this.targets;
    const rig = this.rig;
    if (!fx || !targets) return;
    const density = this.reduceMotion ? 0.4 : 1;
    const shot = this.state.shot;

    // sand leaking from a sliced bag (test zone)
    if (targets.sandPoint(_tmpV)) {
      this.sandAcc += dt * 34 * density;
      const n = Math.floor(this.sandAcc);
      if (n > 0) {
        this.sandAcc -= n;
        fx.spawnSand(_tmpV, n, 0.18, 0.72);
      }
    }

    if (zone !== 'room') {
      return;
    }

    // embers rising from the forge
    const heatShot = shot === 'heat' || shot === 'finalHeat';
    const emberRate = (heatShot ? 34 : 19) * density;
    this.emberAcc += dt * emberRate;
    let n = Math.floor(this.emberAcc);
    if (n > 0) {
      this.emberAcc -= n;
      _tmpV.set(FORGE.fireX, 1.32, FORGE.fireZ);
      fx.spawnEmbers(_tmpV, Math.min(6, n), 0.58, 0.27);
    }
    // thin forge smoke drifting up into the hood
    this.smokeAcc += dt * 1.3 * density;
    n = Math.floor(this.smokeAcc);
    if (n > 0) {
      this.smokeAcc -= n;
      _tmpV.set(FORGE.x, 2.35, -5.95);
      fx.spawnSmoke(_tmpV, 1, 0.65, 0.22);
    }
    // dust motes floating in the moon shafts / around the fire
    this.dustAcc += dt * 9 * density;
    n = Math.floor(this.dustAcc);
    if (n > 0) {
      this.dustAcc -= n;
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.3) {
          fx.spawnMote({ x0: -6.2, x1: -3.5, y0: 1.4, y1: 3.6, z0: -6.2, z1: -4.4 }, true);
        } else {
          fx.spawnMote({ x0: 0.8, x1: 5.8, y0: 0.3, y1: 4.5, z0: -6.4, z1: -0.4 }, false);
        }
      }
    }

    // belt grinder spray
    if (this.grindShot) {
      this.grindAcc += dt * 56 * density * (1 + this.grindKick * 1.3);
      n = Math.floor(this.grindAcc);
      if (n > 0) {
        this.grindAcc -= n;
        _tmpV.set(GRINDER.x - 0.015, 1.1, -4.46);
        fx.spawnGrinderSparks(_tmpV, Math.min(5, n), 0.9 + this.grindKick);
      }
    }
    this.grindKick = Math.max(0, this.grindKick - dt * 2.6);

    // polishing sparkles
    if (this.polishShot && rig) {
      this.polishAcc += dt * 5 * density;
      n = Math.floor(this.polishAcc);
      if (n > 0) {
        this.polishAcc -= n;
        fx.polish(rig, 0.42);
      }
    }
    void time;
  }
}

// ---------------------------------------------------------------------------
//  Scene disposal helper (geometries, materials & their textures)
// ---------------------------------------------------------------------------
function disposeObject(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.LineSegments).isLineSegments || (o as THREE.Sprite).isSprite) {
      const geo = (mesh as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (geo && typeof geo.dispose === 'function') geo.dispose();
    }
    const rec = o as unknown as { material?: THREE.Material | THREE.Material[] };
    const mats = rec.material;
    const list = Array.isArray(mats) ? mats : mats ? [mats] : [];
    for (const mat of list) {
      const m = mat as unknown as Record<string, unknown>;
      for (const key of Object.keys(m)) {
        const val = m[key];
        if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
          textures.add(val as THREE.Texture);
        }
      }
      try { mat.dispose(); } catch { /* ignore */ }
    }
  });
  for (const t of textures) {
    try { t.dispose(); } catch { /* ignore */ }
  }
}

export default ForgeWorld;
