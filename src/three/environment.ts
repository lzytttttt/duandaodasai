import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { QuenchMediumId } from '../game/types';
import type { TextureLibrary } from './textures';
import {
  ANVIL, BENCH, FORGE, GRINDER, PEDESTAL, QUENCH, ROOM, TEST_BAY, TEST_PLATFORM_TOP, TEST_STATIONS, TEST_Z, WINDOW,
} from './layout';
import { clamp, clamp01, damp, lerp, mulberry32, smoothstep, TAU } from './util';

export type Zone = 'room' | 'test';

export interface EnvMood {
  /** forge fire intensity */
  warm: number;
  /** moonlight / cool fill */
  cool: number;
  /** pedestal reveal lighting 0..1 */
  reveal: number;
  /** test bay boost 0..1 */
  test: number;
  /** celebration gold pulse 0..1 */
  gold: number;
  /** defeat dimming 0..1 */
  defeat: number;
}

export const DEFAULT_MOOD: EnvMood = { warm: 1, cool: 1, reveal: 0.2, test: 0.2, gold: 0, defeat: 0 };

type StdParams = THREE.MeshStandardMaterialParameters;

function std(o: StdParams): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial(o);
}

function basic(o: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial(o);
}

function addMesh(
  parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[],
  x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true, receive = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}

function rbox(w: number, h: number, d: number, radius = 0.02, segments = 2): RoundedBoxGeometry {
  return new RoundedBoxGeometry(w, h, d, segments, radius);
}

/** Plane with world-scaled UVs (so shared tiling textures stay consistent across walls). */
function wallPlane(w: number, h: number, tileU: number, tileV: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tileU, uv.getY(i) * tileV);
  return g;
}

function beamGeometry(length: number, wTop: number, wBottom: number): THREE.BufferGeometry {
  // local: top at y=0, beam extends to -Y; uv (0..1, 0 top -> 1 bottom)
  const g = new THREE.BufferGeometry();
  const hw = wTop / 2;
  const bw = wBottom / 2;
  const pos = new Float32Array([
    -hw, 0, 0, hw, 0, 0, bw, -length, 0,
    -hw, 0, 0, bw, -length, 0, -bw, -length, 0,
  ]);
  const uv = new Float32Array([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BEAM_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uSeed;
varying vec2 vUv;
void main() {
  float t = texture2D(uMap, vUv).a;
  float drift = 0.8 + 0.2 * sin(uTime * 0.55 + vUv.y * 11.0 + uSeed * 5.0);
  float fine = texture2D(uMap, vec2(clamp(vUv.x * 0.7 + 0.15, 0.0, 1.0), clamp(vUv.y * 1.5 - uTime * 0.018 + uSeed, 0.0, 1.0))).a;
  float a = t * uOpacity * drift * (0.7 + 0.55 * fine);
  gl_FragColor = vec4(uColor, clamp(a, 0.0, 1.0));
}
`;

const FLAME_VERT = /* glsl */ `
uniform float uTime;
uniform float uSeed;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  p.x += (sin(uTime * 3.1 + uSeed * 11.0 + p.y * 4.5) * 0.10 + sin(uTime * 5.3 + uSeed * 5.0 + p.y * 9.0) * 0.045) * (uv.y * 1.25);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FLAME_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uSeed;
uniform float uIntensity;
uniform float uCool;
varying vec2 vUv;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = vUv;
  float y = uv.y;
  float n = fbm(vec2(uv.x * 2.6 + uSeed * 13.0, y * 3.4 - uTime * 2.1 + uSeed * 7.0));
  float n2 = fbm(vec2(uv.x * 5.0 - uSeed * 3.0 + 11.0, y * 5.5 - uTime * 3.4));
  float width = mix(0.46, 0.012, pow(y, 0.72));
  float x = abs(uv.x - 0.5 + (n2 - 0.5) * 0.34 * y);
  float body = 1.0 - smoothstep(width * 0.25, width, x);
  float f = body * (0.42 + 0.9 * n) - y * 0.62;
  float a = smoothstep(0.02, 0.5, f) * (1.0 - smoothstep(0.82, 1.0, y)) * smoothstep(0.0, 0.05, y);
  vec3 col = mix(vec3(1.0, 0.20, 0.02), vec3(1.0, 0.55, 0.10), smoothstep(0.08, 0.5, f));
  col = mix(col, vec3(1.0, 0.90, 0.60), smoothstep(0.5, 0.92, f));
  col = mix(col, col * vec3(0.6, 0.7, 1.25), uCool * 0.5);
  gl_FragColor = vec4(col * uIntensity, a);
}
`;

// ---------------------------------------------------------------------------
//  Environment
// ---------------------------------------------------------------------------
export class ForgeEnvironment {
  readonly root = new THREE.Group();
  readonly fireLight: THREE.PointLight;
  readonly flames: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; seed: number; baseX: number; baseZ: number; h: number }> = [];
  readonly coalMat: THREE.MeshStandardMaterial;
  readonly liquidMat: THREE.MeshStandardMaterial;
  readonly liquidNormal: THREE.Texture;
  readonly beltMat: THREE.MeshStandardMaterial;
  readonly signMat: THREE.MeshBasicMaterial;
  readonly windowMat: THREE.MeshBasicMaterial;
  readonly pedestalRingMat: THREE.MeshBasicMaterial;
  readonly pedestalFloorRingMat: THREE.MeshBasicMaterial;
  readonly pedestalHaloMat: THREE.SpriteMaterial;
  readonly fireSpriteMat: THREE.SpriteMaterial;
  readonly fireSpriteMat2: THREE.SpriteMaterial;
  readonly testHaloMat: THREE.SpriteMaterial;
  readonly testSpot: THREE.SpotLight;

  private readonly roomLights: THREE.Light[] = [];
  private readonly testLights: THREE.Light[] = [];
  private readonly anvilKey: THREE.SpotLight;
  private readonly moonLight: THREE.SpotLight;
  private readonly warmFill: THREE.PointLight;
  private readonly coolFill: THREE.PointLight;
  private readonly benchSpot: THREE.SpotLight;
  private readonly revealSpot: THREE.SpotLight;
  private readonly rimCool: THREE.SpotLight;
  private readonly rimWarm: THREE.SpotLight;
  private readonly signLight: THREE.PointLight;
  private readonly accentKill: THREE.SpotLight;
  private readonly accentStrength: THREE.SpotLight;
  private readonly accentSharpness: THREE.SpotLight;
  private readonly testFill: THREE.PointLight;

  private readonly windowBeams: THREE.ShaderMaterial[] = [];
  private readonly pedBeams: THREE.ShaderMaterial[] = [];
  private readonly testBeams: THREE.ShaderMaterial[] = [];
  private readonly windowHaloMat: THREE.SpriteMaterial;
  private readonly grinderWheels: THREE.Object3D[] = [];
  private readonly grinderLampMat: THREE.MeshBasicMaterial;
  private readonly lampBulbMats: THREE.MeshBasicMaterial[] = [];
  private readonly ambientSprites: Array<{ mat: THREE.SpriteMaterial; base: number }> = [];
  private readonly testStrips: THREE.MeshBasicMaterial[] = [];
  private benchBulbMat: THREE.MeshBasicMaterial | null = null;

  private mood: EnvMood = { ...DEFAULT_MOOD };
  private zone: Zone = 'room';
  private quenchEnergy = 0;
  private quenchEnergyTarget = 0;
  private grindRun = false;
  private time = 0;
  private readonly fireBase = 58;
  private readonly tex: TextureLibrary;
  private readonly rng = mulberry32(555);

  constructor(scene: THREE.Scene, textures: TextureLibrary) {
    this.tex = textures;
    this.root.name = 'forgeEnvironment';
    scene.add(this.root);

    // shared materials -----------------------------------------------------
    const tex = textures;
    const iron = std({ color: 0x4a4f57, metalness: 0.9, roughness: 0.44, envMapIntensity: 1.1, bumpMap: tex.streak, bumpScale: 0.7 });
    const ironDark = std({ color: 0x191b1f, metalness: 0.82, roughness: 0.52, envMapIntensity: 0.9 });
    const steel = std({ color: 0x868d96, metalness: 1, roughness: 0.3, envMapIntensity: 1.3 });
    const brass = std({ color: 0x9c7a3e, metalness: 1, roughness: 0.34, envMapIntensity: 1.25 });
    const rust = std({ color: 0x4f3020, metalness: 0.45, roughness: 0.86, envMapIntensity: 0.6 });
    const beamMat = std({ color: 0xc9b198, map: tex.craftWood, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.5 });
    const benchMat = std({ color: 0xe2cdb2, map: tex.craftWood, roughness: 0.6, metalness: 0.02, bumpMap: tex.woodBump, bumpScale: 0.6, envMapIntensity: 0.6 });
    const toolWood = std({ color: 0x9c764d, map: tex.handleGrain, roughness: 0.62, metalness: 0.02 });
    const rubber = std({ color: 0x141313, metalness: 0.1, roughness: 0.86, envMapIntensity: 0.4 });
    const brickMat = std({ color: 0xeadfd4, map: tex.brickMap, bumpMap: tex.brickBump, bumpScale: 1.4, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.25 });
    const brickMatB = std({ color: 0xe0d3c6, map: tex.brickMap, bumpMap: tex.brickBump, bumpScale: 1.4, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.25 });
    const floorMat = std({ color: 0xcfcac3, map: tex.floorMap, bumpMap: tex.floorBump, bumpScale: 1.6, roughness: 0.7, metalness: 0.12, envMapIntensity: 0.75 });
    tex.floorMap.repeat.set(4.6, 3.7);
    tex.floorBump.repeat.set(4.6, 3.7);

    // =====================================================================
    //  ROOM SHELL
    // =====================================================================
    const room = new THREE.Group();
    room.name = 'room';
    this.root.add(room);

    // floor
    const floor = addMesh(room, new THREE.PlaneGeometry(ROOM.xMax - ROOM.xMin, ROOM.zMax - ROOM.zMin), floorMat,
      (ROOM.xMin + ROOM.xMax) / 2, 0, (ROOM.zMin + ROOM.zMax) / 2, -Math.PI / 2, 0, 0, false, true);
    floor.name = 'floor';

    // back wall with window opening
    const backZ = ROOM.zMin;
    const wallTile = 2.4;
    const addWall = (w: number, h: number, cx: number, cy: number, z: number, ry = 0, px = cx): void => {
      const g = wallPlane(w, h, w / wallTile, h / wallTile);
      addMesh(room, g, brickMat, px, cy, z, 0, ry, 0, false, true);
    };
    // back wall segments (facing +Z)
    addWall(WINDOW.x0 - ROOM.xMin, ROOM.height, (ROOM.xMin + WINDOW.x0) / 2, ROOM.height / 2, backZ);
    addWall(ROOM.xMax - WINDOW.x1, ROOM.height, (WINDOW.x1 + ROOM.xMax) / 2, ROOM.height / 2, backZ);
    addWall(WINDOW.x1 - WINDOW.x0, WINDOW.y0, (WINDOW.x0 + WINDOW.x1) / 2, WINDOW.y0 / 2, backZ);
    addWall(WINDOW.x1 - WINDOW.x0, ROOM.height - WINDOW.y1, (WINDOW.x0 + WINDOW.x1) / 2, (WINDOW.y1 + ROOM.height) / 2, backZ);
    // left wall (facing +X)
    addMesh(room, wallPlane(ROOM.zMax - ROOM.zMin, ROOM.height, (ROOM.zMax - ROOM.zMin) / wallTile, ROOM.height / wallTile), brickMat,
      ROOM.xMin, ROOM.height / 2, (ROOM.zMin + ROOM.zMax) / 2, 0, Math.PI / 2, 0, false, true);
    // right wall (facing -X) — timber clad to differentiate it
    const plankMat = std({ color: 0xd6c5b0, map: tex.woodMap, bumpMap: tex.woodBump, bumpScale: 1.2, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.35 });
    const rightWall = addMesh(room, wallPlane(ROOM.zMax - ROOM.zMin, ROOM.height, (ROOM.zMax - ROOM.zMin) / 2.4, ROOM.height / 2.4), plankMat,
      ROOM.xMax, ROOM.height / 2, (ROOM.zMin + ROOM.zMax) / 2, 0, -Math.PI / 2, 0, false, true);
    rightWall.name = 'rightWall';
    // front wall behind the camera (keeps reflections/perspective enclosed)
    addWall(ROOM.xMax - ROOM.xMin, ROOM.height, (ROOM.xMin + ROOM.xMax) / 2, ROOM.height / 2, ROOM.zMax, Math.PI);
    // ceiling
    const ceilMat = std({ color: 0x8f7f71, map: tex.woodMap, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.15 });
    tex.woodMap.repeat.set(1, 1);
    addMesh(room, wallPlane(ROOM.xMax - ROOM.xMin, ROOM.zMax - ROOM.zMin, 3.2, 2.6), ceilMat,
      (ROOM.xMin + ROOM.xMax) / 2, ROOM.height, (ROOM.zMin + ROOM.zMax) / 2, Math.PI / 2, 0, 0, false, false);

    // timber beams & posts
    const beamYs = 5.38;
    for (const z of [-6.3, -2.6, 1.1, 4.4]) {
      addMesh(room, rbox(ROOM.xMax - ROOM.xMin, 0.26, 0.2, 0.03), beamMat, (ROOM.xMin + ROOM.xMax) / 2, beamYs, z, 0, 0, 0, false, true);
    }
    for (const x of [-6.9, -3.2, 0.7, 4.6]) {
      addMesh(room, rbox(0.2, 0.24, ROOM.zMax - ROOM.zMin, 0.03), beamMat, x, beamYs - 0.22, (ROOM.zMin + ROOM.zMax) / 2, 0, 0, 0, false, true);
    }
    // diagonal braces in the roof
    for (const [x, z] of [[-5.2, -2.6], [2.6, -2.6], [-5.2, 1.1], [2.6, 1.1]] as Array<[number, number]>) {
      addMesh(room, rbox(2.2, 0.16, 0.16, 0.02), beamMat, x, 5.05, z, 0, 0, 0.42, false, false);
      addMesh(room, rbox(2.2, 0.16, 0.16, 0.02), beamMat, x, 5.05, z, 0, 0, -0.42, false, false);
    }
    // wall posts on the back wall
    for (const x of [-3.12, 2.78, 5.86]) {
      addMesh(room, rbox(0.18, 5.0, 0.14, 0.02), beamMat, x, 2.5, ROOM.zMin + 0.09, 0, 0, 0, false, true);
    }
    addMesh(room, rbox(ROOM.xMax - ROOM.xMin, 0.24, 0.16, 0.03), beamMat, (ROOM.xMin + ROOM.xMax) / 2, 5.05, ROOM.zMin + 0.1, 0, 0, 0, false, true);

    // pipe run along the back wall & up the left side
    addMesh(room, new THREE.CylinderGeometry(0.05, 0.05, 9.6, 10), iron, -1.9, 5.2, ROOM.zMin + 0.16, 0, 0, Math.PI / 2, false, false);
    addMesh(room, new THREE.CylinderGeometry(0.05, 0.05, 5.5, 10), iron, 2.86, 2.8, ROOM.zMin + 0.2, 0, 0, 0, false, false);
    addMesh(room, new THREE.CylinderGeometry(0.07, 0.07, 0.5, 10), iron, 2.86, 1.15, ROOM.zMin + 0.2, 0, 0, 0, false, false);
    addMesh(room, new THREE.CylinderGeometry(0.035, 0.035, 5.4, 8), rust, -3.0, 2.75, ROOM.zMin + 0.17, 0, 0, 0, false, false);

    // ---- window -----------------------------------------------------------
    this.windowMat = basic({ map: tex.windowMap, color: new THREE.Color(1.05, 1.18, 1.5) });
    const winW = WINDOW.x1 - WINDOW.x0;
    const winH = WINDOW.y1 - WINDOW.y0;
    addMesh(room, new THREE.PlaneGeometry(winW, winH), this.windowMat, WINDOW.centerX, WINDOW.centerY, ROOM.zMin + 0.02, 0, 0, 0, false, false);
    // frame & mullions
    const frameMat = std({ color: 0x1c1d20, metalness: 0.6, roughness: 0.55 });
    addMesh(room, rbox(winW + 0.2, 0.1, 0.14, 0.02), frameMat, WINDOW.centerX, WINDOW.y1 + 0.04, ROOM.zMin + 0.06, 0, 0, 0, false, true);
    addMesh(room, rbox(winW + 0.2, 0.1, 0.14, 0.02), frameMat, WINDOW.centerX, WINDOW.y0 - 0.04, ROOM.zMin + 0.06, 0, 0, 0, false, true);
    addMesh(room, rbox(0.1, winH + 0.2, 0.14, 0.02), frameMat, WINDOW.x0 - 0.04, WINDOW.centerY, ROOM.zMin + 0.06, 0, 0, 0, false, true);
    addMesh(room, rbox(0.1, winH + 0.2, 0.14, 0.02), frameMat, WINDOW.x1 + 0.04, WINDOW.centerY, ROOM.zMin + 0.06, 0, 0, 0, false, true);
    for (const fx of [WINDOW.x0 + winW / 3, WINDOW.x0 + (2 * winW) / 3]) {
      addMesh(room, rbox(0.055, winH, 0.1, 0.012), frameMat, fx, WINDOW.centerY, ROOM.zMin + 0.07, 0, 0, 0, false, false);
    }
    for (const fy of [WINDOW.y0 + winH / 3, WINDOW.y0 + (2 * winH) / 3]) {
      addMesh(room, rbox(winW, 0.05, 0.1, 0.012), frameMat, WINDOW.centerX, fy, ROOM.zMin + 0.07, 0, 0, 0, false, false);
    }
    addMesh(room, rbox(winW + 0.4, 0.09, 0.3, 0.02), beamMat, WINDOW.centerX, WINDOW.y0 - 0.13, ROOM.zMin + 0.13, 0, 0, 0, false, true);
    // window halo (additive sprite)
    this.windowHaloMat = new THREE.SpriteMaterial({
      map: tex.windowGlow, color: new THREE.Color(0.55, 0.75, 1.25), transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
    });
    const winHalo = new THREE.Sprite(this.windowHaloMat);
    winHalo.position.set(WINDOW.centerX, WINDOW.centerY, ROOM.zMin + 0.06);
    winHalo.scale.set(5.2, 4.0, 1);
    winHalo.renderOrder = 2;
    room.add(winHalo);

    // volumetric shafts from the window into the room
    const mkBeam = (from: THREE.Vector3, to: THREE.Vector3, wTop: number, wBottom: number, color: number, opacity: number, seed: number, orient = 0.0): { group: THREE.Group; mat: THREE.ShaderMaterial } => {
      const group = new THREE.Group();
      const dir = new THREE.Vector3().subVectors(to, from);
      const len = dir.length();
      const geo = beamGeometry(len, wTop, wBottom);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: tex.beam },
          uColor: { value: new THREE.Color(color) },
          uOpacity: { value: opacity },
          uTime: { value: 0 },
          uSeed: { value: seed },
        },
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.rotation.y = orient + i * (Math.PI / 2) * 0.8;
        m.renderOrder = 3;
        group.add(m);
      }
      group.position.copy(from);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
      room.add(group);
      return { group, mat };
    };
    // shafts slanting from window down toward the floor center-left
    const b1 = mkBeam(new THREE.Vector3(4.5, 4.45, WINDOW.y0 - 0.1), new THREE.Vector3(2.2, 0.05, -1.6), 0.5, 2.4, 0x7fa8ff, 0.34, 0.11, 0.2);
    const b2 = mkBeam(new THREE.Vector3(3.7, 4.2, WINDOW.y0 - 0.05), new THREE.Vector3(1.2, 0.05, -0.4), 0.4, 1.9, 0x6f98ff, 0.24, 0.27, -0.35);
    const b3 = mkBeam(new THREE.Vector3(5.1, 4.35, WINDOW.y0 - 0.05), new THREE.Vector3(3.3, 0.05, -1.2), 0.45, 2.1, 0x8ab4ff, 0.2, 0.43, 0.6);
    this.windowBeams.push(b1.mat, b2.mat, b3.mat);
    void beamMat;

    // loose wall items on the left wall — hanging chains & spare tongs
    for (let i = 0; i < 3; i++) {
      const z = -4.6 + i * 0.9;
      addMesh(room, new THREE.CylinderGeometry(0.012, 0.012, 1.1, 6), iron, ROOM.xMin + 0.12, 3.6 - i * 0.2, z, 0, 0, 0, false, false);
      addMesh(room, new THREE.BoxGeometry(0.02, 0.5, 0.05), iron, ROOM.xMin + 0.12, 2.85 - i * 0.2, z, 0, 0, 0.1, false, false);
    }

    // ---- main neon sign ---------------------------------------------------
    addMesh(room, rbox(3.66, 1.5, 0.09, 0.03), std({ color: 0x17181c, metalness: 0.75, roughness: 0.48, envMapIntensity: 0.8 }), -0.9, 4.34, ROOM.zMin + 0.1, 0, 0, 0, false, true);
    // rivets on the sign plate
    for (const [rx, ry] of [[-2.62, 4.97], [0.82, 4.97], [-2.62, 3.71], [0.82, 3.71]] as Array<[number, number]>) {
      addMesh(room, new THREE.SphereGeometry(0.028, 8, 6), steel, rx, ry, ROOM.zMin + 0.155, 0, 0, 0, false, false);
    }
    this.signMat = basic({
      map: tex.signMain, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      color: new THREE.Color(1.55, 1.35, 1.2), toneMapped: false,
    });
    const signMesh = addMesh(room, new THREE.PlaneGeometry(3.5, 1.31), this.signMat, -0.9, 4.34, ROOM.zMin + 0.16, 0, 0, 0, false, false);
    signMesh.renderOrder = 3;
    this.signLight = new THREE.PointLight(0xff7a36, 5, 5.5, 2);
    this.signLight.position.set(-0.9, 4.1, ROOM.zMin + 0.9);
    room.add(this.signLight);
    this.roomLights.push(this.signLight);

    // =====================================================================
    //  FORGE HEARTH (back-left)
    // =====================================================================
    const forgeG = new THREE.Group();
    forgeG.name = 'forge';
    room.add(forgeG);
    // brick-scaled variant
    const brickClone = tex.brickMap.clone();
    brickClone.repeat.set(1.5, 0.75);
    brickClone.needsUpdate = true;
    const brickBumpClone = tex.brickBump.clone();
    brickBumpClone.repeat.set(1.5, 0.75);
    brickBumpClone.needsUpdate = true;
    brickMatB.map = brickClone;
    brickMatB.bumpMap = brickBumpClone;

    addMesh(forgeG, rbox(3.0, 1.08, 1.7, 0.04), brickMatB, FORGE.x, 0.54, -5.95, 0, 0, 0, true, true);
    // stone cap lip around the fire bed
    addMesh(forgeG, rbox(3.1, 0.09, 1.8, 0.025), std({ color: 0x2b2a29, roughness: 0.8, metalness: 0.15, map: tex.floorMap }), FORGE.x, 1.085, -5.95, 0, 0, 0, false, true);
    // fire box back & cheeks
    addMesh(forgeG, rbox(3.0, 1.3, 0.22, 0.03), brickMatB, FORGE.x, 1.72, ROOM.zMin + 0.16, 0, 0, 0, false, true);
    addMesh(forgeG, rbox(0.24, 1.05, 1.36, 0.03), brickMatB, -6.32, 1.6, -6.05, 0, 0, 0, true, true);
    addMesh(forgeG, rbox(0.24, 1.05, 1.36, 0.03), brickMatB, -3.38, 1.6, -6.05, 0, 0, 0, true, true);
    // mantel shelf & steel front plate
    addMesh(forgeG, rbox(3.12, 0.1, 0.26, 0.025), beamMat, FORGE.x, 1.135, -5.02, 0, 0, 0, true, true);
    addMesh(forgeG, rbox(1.24, 0.34, 0.045, 0.015), iron, FORGE.x, 0.62, -5.085, 0, 0, 0, false, true);
    for (let i = 0; i < 6; i++) {
      addMesh(forgeG, new THREE.SphereGeometry(0.022, 8, 6), steel, -5.38 + i * 0.212, 0.62, -5.06, 0, 0, 0, false, false);
    }
    // hazard strips on the mantel front edge
    const hazardMat = std({ map: tex.hazard, roughness: 0.7, metalness: 0.1, color: 0xb9b0a2 });
    addMesh(forgeG, new THREE.BoxGeometry(1.1, 0.07, 0.012), hazardMat, FORGE.x, 1.085, -4.893, 0, 0, 0, false, false);

    // coal mound (displaced plane)
    const coalGeo = new THREE.PlaneGeometry(1.9, 1.15, 26, 16);
    {
      const pos = coalGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const nx = x / 0.95;
        const ny = y / 0.575;
        const edge = Math.max(0, 1 - nx * nx) * Math.max(0, 1 - ny * ny);
        const hump = 0.16 * Math.pow(Math.max(0, edge), 0.6) + 0.035 * Math.sin(x * 8.3) * Math.cos(y * 9.1) * edge + 0.02 * Math.sin(x * 17 + y * 13);
        pos.setZ(i, Math.max(-0.02, hump));
      }
      coalGeo.computeVertexNormals();
    }
    this.coalMat = std({
      color: 0x120d0a, roughness: 1, metalness: 0,
      emissive: new THREE.Color(0xffffff), emissiveMap: tex.coalMap, emissiveIntensity: 2.5,
      bumpMap: tex.coalBump, bumpScale: 2.5,
    });
    const coalMesh = addMesh(forgeG, coalGeo, this.coalMat, FORGE.x, 1.14, -5.8, -Math.PI / 2, 0, 0, false, false);
    coalMesh.name = 'coalBed';
    // coal lumps
    const lumpMat = std({ color: 0x0d0b0a, roughness: 0.95, metalness: 0.05, emissive: 0x3a1002, emissiveIntensity: 0.7 });
    const lumpGeo = new THREE.DodecahedronGeometry(0.1, 0);
    for (let i = 0; i < 16; i++) {
      const a = this.rng() * TAU;
      const r = Math.sqrt(this.rng()) * 0.62;
      const lx = Math.cos(a) * r * 0.95;
      const lz = Math.sin(a) * r * 0.5;
      const s = 0.55 + this.rng() * 0.9;
      const lump = addMesh(forgeG, lumpGeo, lumpMat, FORGE.x + lx, 1.18 + (1 - r) * 0.06 + this.rng() * 0.03, -5.8 + lz, this.rng() * 3, this.rng() * 3, this.rng() * 3, false, false);
      lump.scale.set(s, s * 0.75, s);
    }

    // hood & chimney
    const hoodGeo = new THREE.CylinderGeometry(1.05, 2.05, 0.92, 4, 1, true);
    hoodGeo.rotateY(Math.PI / 4);
    hoodGeo.scale(1, 1, 0.6);
    const hoodMat = std({ color: 0x23262b, metalness: 0.82, roughness: 0.5, envMapIntensity: 0.95, side: THREE.DoubleSide, bumpMap: tex.streak, bumpScale: 0.8 });
    addMesh(forgeG, hoodGeo, hoodMat, FORGE.x, 2.64, -6.0, 0, 0, 0, true, true);
    // hood band
    addMesh(forgeG, rbox(2.96, 0.1, 1.78, 0.02), ironDark, FORGE.x, 2.2, -6.0, 0, 0, 0, false, false);
    const chimney = rbox(1.5, 2.75, 1.0, 0.03);
    addMesh(forgeG, chimney, brickMatB, FORGE.x, 4.45, -6.25, 0, 0, 0, false, true);
    addMesh(forgeG, rbox(1.58, 0.11, 1.08, 0.02), iron, FORGE.x, 3.62, -6.25, 0, 0, 0, false, false);
    // hood rivets
    for (let i = 0; i < 5; i++) {
      addMesh(forgeG, new THREE.SphereGeometry(0.022, 8, 6), steel, -6.15 + i * 0.65, 2.2, -5.11, 0, 0, 0, false, false);
    }

    // flames (billboarded each frame in update)
    const flameGeo = new THREE.PlaneGeometry(1, 1, 4, 8);
    const flameSpots: Array<[number, number, number, number]> = [
      // dx, dz, width, height
      [-0.52, 0.1, 0.5, 0.72], [-0.28, -0.05, 0.62, 0.95], [0.0, 0.08, 0.74, 1.08], [0.26, -0.06, 0.6, 0.9],
      [0.5, 0.1, 0.46, 0.66], [-0.12, 0.24, 0.48, 0.68], [0.18, 0.26, 0.42, 0.6], [-0.38, -0.2, 0.44, 0.62], [0.36, -0.2, 0.4, 0.56],
    ];
    for (let i = 0; i < flameSpots.length; i++) {
      const [dx, dz, w, h] = flameSpots[i];
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uSeed: { value: 0.37 + i * 0.173 }, uIntensity: { value: 1.7 }, uCool: { value: 0 } },
        vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(flameGeo, mat);
      mesh.scale.set(w, h, 1);
      mesh.position.set(FORGE.x + dx, 1.2 + h / 2, -5.72 + dz);
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      forgeG.add(mesh);
      this.flames.push({ mesh, mat, seed: i * 0.173, baseX: FORGE.x + dx, baseZ: -5.72 + dz, h });
    }

    // forge fire light
    this.fireLight = new THREE.PointLight(0xff6a20, this.fireBase, 16, 2);
    this.fireLight.position.set(FORGE.lightX, FORGE.lightY, FORGE.lightZ);
    room.add(this.fireLight);
    this.roomLights.push(this.fireLight);

    // additive fire glow sprites
    this.fireSpriteMat = new THREE.SpriteMaterial({ map: tex.glow, color: 0xff5a14, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const fireSprite = new THREE.Sprite(this.fireSpriteMat);
    fireSprite.position.set(FORGE.x, 1.55, -5.55);
    fireSprite.scale.set(3.0, 2.3, 1);
    fireSprite.renderOrder = 4;
    forgeG.add(fireSprite);
    this.fireSpriteMat2 = new THREE.SpriteMaterial({ map: tex.glow, color: 0xffc070, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
    const fireSprite2 = new THREE.Sprite(this.fireSpriteMat2);
    fireSprite2.position.set(FORGE.x, 1.3, -5.62);
    fireSprite2.scale.set(1.5, 1.1, 1);
    fireSprite2.renderOrder = 4;
    forgeG.add(fireSprite2);

    // coal bucket & tools beside the forge
    const bucket = new THREE.Group();
    bucket.position.set(-6.62, 0, -4.62);
    addMesh(bucket, new THREE.CylinderGeometry(0.2, 0.16, 0.34, 16, 1, true), iron, 0, 0.17, 0, 0, 0, 0, true, true);
    addMesh(bucket, new THREE.CylinderGeometry(0.165, 0.165, 0.02, 16), ironDark, 0, 0.02, 0, 0, 0, 0, false, false);
    const bucketLump = new THREE.DodecahedronGeometry(0.075, 0);
    for (let i = 0; i < 7; i++) {
      const a = this.rng() * TAU;
      const rr = this.rng() * 0.11;
      const l = addMesh(bucket, bucketLump, lumpMat, Math.cos(a) * rr, 0.3 + this.rng() * 0.06, Math.sin(a) * rr, this.rng() * 3, this.rng() * 3, 0, false, false);
      l.scale.setScalar(0.7 + this.rng() * 0.5);
    }
    addMesh(bucket, new THREE.TorusGeometry(0.2, 0.012, 6, 18, Math.PI), iron, 0, 0.33, 0, 0, 0, 0, false, false);
    room.add(bucket);
    // poker leaning on the hearth
    addMesh(room, new THREE.CylinderGeometry(0.014, 0.014, 1.25, 8), iron, -3.05, 0.62, -5.0, 0.3, 0, 0.16, false, false);
    addMesh(room, new THREE.TorusGeometry(0.05, 0.014, 6, 10, Math.PI * 0.8), iron, -3.17, 1.24, -5.18, 0.3, 0, 2.2, false, false);
    // tongs on a hook near the hearth
    addMesh(room, new THREE.BoxGeometry(0.025, 0.62, 0.02), iron, -3.22, 1.55, -4.95, 0.12, 0.2, 0.1, false, false);
    addMesh(room, new THREE.BoxGeometry(0.025, 0.62, 0.02), iron, -3.28, 1.55, -4.95, 0.12, 0.2, -0.1, false, false);

    // =====================================================================
    //  ANVIL ON STUMP
    // =====================================================================
    const anvilG = new THREE.Group();
    anvilG.name = 'anvil';
    anvilG.position.set(ANVIL.x, 0, ANVIL.z);
    anvilG.rotation.y = -0.08;
    room.add(anvilG);
    // stump
    const barkClone = tex.bark.clone();
    barkClone.repeat.set(2, 1);
    barkClone.needsUpdate = true;
    const stumpMat = std({ color: 0xd9c9b4, map: barkClone, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.3 });
    const stumpTopMat = std({ color: 0xe6d0b4, map: tex.craftWood, roughness: 0.7, metalness: 0.02 });
    const stumpGeo = new THREE.CylinderGeometry(0.34, 0.39, 0.56, 26, 1, false);
    addMesh(anvilG, stumpGeo, [stumpMat, stumpTopMat, stumpTopMat], 0, 0.28, 0, 0, 0.4, 0, true, true);
    for (const y of [0.08, 0.48]) {
      addMesh(anvilG, new THREE.TorusGeometry(0.345, 0.018, 8, 28), iron, 0, y, 0, Math.PI / 2, 0, 0, false, true);
    }
    // anvil body profile (XY, extruded along Z)
    const profile = new THREE.Shape();
    const pts: Array<[number, number]> = [
      [-0.23, 0.0], [0.25, 0.0], [0.25, 0.055], [0.11, 0.075], [0.09, 0.2], [0.13, 0.255], [0.31, 0.295], [0.31, 0.36],
      [-0.17, 0.36], [-0.17, 0.3], [-0.1, 0.245], [-0.095, 0.075], [-0.21, 0.055],
    ];
    profile.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) profile.lineTo(pts[i][0], pts[i][1]);
    profile.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(profile, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, steps: 1 });
    bodyGeo.translate(0, 0, -0.1);
    addMesh(anvilG, bodyGeo, iron, 0, ANVIL.stumpH, 0, 0, 0, 0, true, true);
    // polished face plate
    addMesh(anvilG, rbox(0.52, 0.032, 0.235, 0.01), steel, 0.075, ANVIL.stumpH + 0.374, 0, 0, 0, 0, true, true);
    // horn (tapered, bent slightly upward)
    {
      const segs = 18;
      const radial = 14;
      const rows: number[][] = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const cx = -0.16 - t * 0.42;
        const cy = ANVIL.stumpH + 0.3 + 0.07 * Math.pow(t, 1.7);
        const r = 0.092 * Math.pow(1 - t, 0.72) + 0.007;
        const row: number[] = [];
        for (let k = 0; k <= radial; k++) {
          const a = (k / radial) * TAU;
          row.push(cx, cy + Math.cos(a) * r, Math.sin(a) * r * 0.9);
        }
        rows.push(row);
      }
      const verts: number[] = [];
      for (let i = 0; i < segs; i++) {
        for (let k = 0; k < radial; k++) {
          const a0 = rows[i][k * 3]; const a1 = rows[i][k * 3 + 1]; const a2 = rows[i][k * 3 + 2];
          const b0 = rows[i][(k + 1) * 3]; const b1 = rows[i][(k + 1) * 3 + 1]; const b2 = rows[i][(k + 1) * 3 + 2];
          const c0 = rows[i + 1][k * 3]; const c1 = rows[i + 1][k * 3 + 1]; const c2 = rows[i + 1][k * 3 + 2];
          const d0 = rows[i + 1][(k + 1) * 3]; const d1 = rows[i + 1][(k + 1) * 3 + 1]; const d2 = rows[i + 1][(k + 1) * 3 + 2];
          verts.push(a0, a1, a2, c0, c1, c2, d0, d1, d2, a0, a1, a2, d0, d1, d2, b0, b1, b2);
        }
      }
      const hornGeo = new THREE.BufferGeometry();
      hornGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
      const uvs = new Float32Array((verts.length / 3) * 2);
      for (let i = 0; i < uvs.length; i += 2) {
        uvs[i] = (i / 2) % 7 / 7;
        uvs[i + 1] = ((i / 2) % 60) / 60;
      }
      hornGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      hornGeo.computeVertexNormals();
      addMesh(anvilG, hornGeo, iron, 0, 0, 0, 0, 0, 0, true, true);
    }
    // hardy & pritchel holes
    addMesh(anvilG, new THREE.BoxGeometry(0.04, 0.002, 0.04), basic({ color: 0x050505 }), 0.2, ANVIL.topY + 0.004, 0.06, 0, 0, 0, false, false);
    addMesh(anvilG, new THREE.CylinderGeometry(0.013, 0.013, 0.002, 12), basic({ color: 0x050505 }), 0.13, ANVIL.topY + 0.004, 0.06, 0, 0, 0, false, false);
    // stump-side tool: a hammer resting on the stump edge (kept small; the animated strike hammer is separate)
    // (the anvil heel is kept clear for the strike hammer)

    // =====================================================================
    //  QUENCH TANK
    // =====================================================================
    const quenchG = new THREE.Group();
    quenchG.name = 'quench';
    quenchG.position.set(QUENCH.x, 0, QUENCH.z);
    room.add(quenchG);
    // stand
    for (const sx of [-0.7, 0.7]) {
      for (const sz of [-0.24, 0.24]) {
        addMesh(quenchG, rbox(0.07, 0.46, 0.07, 0.015), ironDark, sx, 0.23, sz, 0, 0, 0, true, true);
      }
      addMesh(quenchG, rbox(0.07, 0.06, 0.56, 0.015), ironDark, sx, 0.12, 0, 0, 0, 0, true, false);
    }
    addMesh(quenchG, rbox(1.48, 0.05, 0.07, 0.015), ironDark, 0, 0.34, 0.24, 0, 0, 0, false, false);
    addMesh(quenchG, rbox(1.48, 0.05, 0.07, 0.015), ironDark, 0, 0.34, -0.24, 0, 0, 0, false, false);
    // trough walls
    addMesh(quenchG, rbox(1.64, 0.46, 0.04, 0.012), iron, 0, 0.68, 0.34, 0, 0, 0, true, true);
    addMesh(quenchG, rbox(1.64, 0.46, 0.04, 0.012), iron, 0, 0.68, -0.34, 0, 0, 0, true, true);
    addMesh(quenchG, rbox(0.04, 0.46, 0.72, 0.012), iron, 0.82, 0.68, 0, 0, 0, 0, true, true);
    addMesh(quenchG, rbox(0.04, 0.46, 0.72, 0.012), iron, -0.82, 0.68, 0, 0, 0, 0, true, true);
    addMesh(quenchG, rbox(1.68, 0.05, 0.76, 0.015), ironDark, 0, 0.47, 0, 0, 0, 0, false, false);
    // rim trim (worn brass / wood)
    addMesh(quenchG, rbox(1.74, 0.05, 0.07, 0.015), std({ color: 0x6e5330, metalness: 0.7, roughness: 0.45, envMapIntensity: 1.0 }), 0, QUENCH.rimY, 0.345, 0, 0, 0, false, true);
    addMesh(quenchG, rbox(1.74, 0.05, 0.07, 0.015), std({ color: 0x6e5330, metalness: 0.7, roughness: 0.45, envMapIntensity: 1.0 }), 0, QUENCH.rimY, -0.345, 0, 0, 0, false, true);
    // rivets along the front
    for (let i = 0; i < 8; i++) {
      addMesh(quenchG, new THREE.SphereGeometry(0.02, 8, 6), steel, -0.7 + i * 0.2, 0.84, 0.362, 0, 0, 0, false, false);
    }
    // liquid
    this.liquidNormal = tex.liquidNormal.clone();
    this.liquidNormal.repeat.set(3, 1.4);
    this.liquidNormal.needsUpdate = true;
    this.liquidMat = std({
      color: 0x2a1a0c, roughness: 0.1, metalness: 0.55, envMapIntensity: 1.5,
      normalMap: this.liquidNormal, normalScale: new THREE.Vector2(0.45, 0.45),
    });
    const liquid = addMesh(quenchG, new THREE.PlaneGeometry(1.58, 0.66), this.liquidMat, 0, QUENCH.liquidY, 0, -Math.PI / 2, 0, 0, false, false);
    liquid.name = 'quenchLiquid';
    // spigot
    addMesh(quenchG, new THREE.CylinderGeometry(0.035, 0.035, 0.14, 10), brass, 0.45, 0.52, 0.4, Math.PI / 2, 0, 0, false, false);
    addMesh(quenchG, new THREE.TorusGeometry(0.055, 0.012, 6, 14), brass, 0.45, 0.61, 0.47, 0, 0, 0, false, false);
    // towel draped over the rim
    addMesh(quenchG, new THREE.BoxGeometry(0.24, 0.3, 0.02), std({ color: 0x40342a, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide }), 0.52, 0.76, 0.365, 0.06, 0, 0.04, false, true);
    // bucket beside the tank
    addMesh(room, new THREE.CylinderGeometry(0.17, 0.14, 0.3, 16, 1, true), iron, 1.05, 0.15, -1.55, 0, 0, 0, true, true);
    addMesh(room, new THREE.CylinderGeometry(0.145, 0.145, 0.02, 16), std({ color: 0x16222e, roughness: 0.08, metalness: 0.5, envMapIntensity: 1.3 }), 1.05, 0.27, -1.55, 0, 0, 0, false, false);

    // =====================================================================
    //  BELT GRINDER
    // =====================================================================
    const grinderG = new THREE.Group();
    grinderG.name = 'grinder';
    grinderG.position.set(GRINDER.x, 0, GRINDER.z);
    room.add(grinderG);
    // pedestal & motor housing
    addMesh(grinderG, rbox(0.62, 0.12, 0.56, 0.03), ironDark, 0, 0.06, -0.06, 0, 0, 0, true, true);
    addMesh(grinderG, rbox(0.44, 0.82, 0.42, 0.04), std({ color: 0x24333a, metalness: 0.7, roughness: 0.5, envMapIntensity: 0.9 }), 0.02, 0.5, -0.12, 0, 0, 0, true, true);
    addMesh(grinderG, rbox(0.3, 0.42, 0.3, 0.04), std({ color: 0x2d3d45, metalness: 0.75, roughness: 0.46 }), 0.05, 1.06, -0.14, 0, 0, 0, true, true);
    // motor cooling fins
    for (let i = 0; i < 6; i++) {
      addMesh(grinderG, rbox(0.34, 0.018, 0.34, 0.006), ironDark, 0.05, 0.92 + i * 0.055, -0.14, 0, 0, 0, false, false);
    }
    // wheels
    const wheelGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.14, 20, 1, false);
    wheelGeo.rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.17, 12);
    hubGeo.rotateX(Math.PI / 2);
    for (const wy of [1.02, 1.64]) {
      const w = addMesh(grinderG, wheelGeo, rubber, 0, wy, 0.02, 0, 0, 0, true, true);
      this.grinderWheels.push(w);
      addMesh(grinderG, hubGeo, steel, 0, wy, 0.02, 0, 0, 0, false, false);
    }
    // belt front face (animated texture)
    const beltClone = tex.belt.clone();
    beltClone.wrapS = THREE.RepeatWrapping;
    beltClone.wrapT = THREE.RepeatWrapping;
    beltClone.repeat.set(1, 1.05);
    beltClone.needsUpdate = true;
    this.beltMat = std({ color: 0xb8aea6, map: beltClone, roughness: 0.82, metalness: 0.12, envMapIntensity: 0.5 });
    addMesh(grinderG, rbox(0.17, 0.66, 0.02, 0.008), this.beltMat, 0, 1.33, 0.082, 0, 0, 0, true, false);
    // side guards
    addMesh(grinderG, rbox(0.02, 0.7, 0.2, 0.008), ironDark, -0.115, 1.33, 0.0, 0, 0, 0, true, true);
    addMesh(grinderG, rbox(0.02, 0.7, 0.2, 0.008), ironDark, 0.115, 1.33, 0.0, 0, 0, 0, true, true);
    // work rest
    addMesh(grinderG, rbox(0.3, 0.025, 0.2, 0.008), steel, 0, 0.985, 0.16, 0.1, 0, 0, true, true);
    addMesh(grinderG, rbox(0.06, 0.2, 0.06, 0.012), ironDark, 0.2, 0.9, 0.1, 0, 0, 0, false, false);
    // gooseneck work lamp
    addMesh(grinderG, new THREE.CylinderGeometry(0.016, 0.016, 0.6, 8), ironDark, 0.3, 1.55, 0.02, 0, 0, -0.5, false, false);
    addMesh(grinderG, new THREE.CylinderGeometry(0.016, 0.016, 0.48, 8), ironDark, 0.26, 1.86, 0.12, 0.9, 0, 0.2, false, false);
    addMesh(grinderG, new THREE.ConeGeometry(0.1, 0.16, 16, 1, true), std({ color: 0x1e2b30, metalness: 0.7, roughness: 0.45, side: THREE.DoubleSide }), 0.24, 1.98, 0.32, 2.1, 0, 0.2, false, false);
    this.grinderLampMat = basic({ color: new THREE.Color(2.4, 2.6, 2.9) });
    addMesh(grinderG, new THREE.CircleGeometry(0.07, 16), this.grinderLampMat, 0.25, 1.925, 0.345, Math.PI / 2 + 0.35, 0, 0, false, false);
    // on/off box with indicator
    addMesh(grinderG, rbox(0.14, 0.2, 0.08, 0.015), ironDark, 0.32, 0.78, 0.1, 0, 0, 0, false, false);
    addMesh(grinderG, new THREE.SphereGeometry(0.022, 10, 8), basic({ color: new THREE.Color(0.4, 2.6, 0.7) }), 0.32, 0.84, 0.15, 0, 0, 0, false, false);
    addMesh(grinderG, new THREE.SphereGeometry(0.022, 10, 8), basic({ color: new THREE.Color(2.6, 0.35, 0.2) }), 0.32, 0.76, 0.15, 0, 0, 0, false, false);

    // =====================================================================
    //  WORKBENCH + TOOLS
    // =====================================================================
    const benchG = new THREE.Group();
    benchG.name = 'bench';
    benchG.position.set(BENCH.x, 0, BENCH.z);
    room.add(benchG);
    // table
    addMesh(benchG, rbox(3.2, 0.09, 0.98, 0.025), benchMat, 0, 0.905, 0, 0, 0, 0, true, true);
    for (const sx of [-1.46, 1.46]) {
      for (const sz of [-0.38, 0.38]) {
        addMesh(benchG, rbox(0.12, 0.86, 0.12, 0.02), beamMat, sx, 0.43, sz, 0, 0, 0, true, true);
      }
    }
    for (const sz of [-0.4, 0.4]) addMesh(benchG, rbox(2.9, 0.14, 0.06, 0.015), beamMat, 0, 0.8, sz, 0, 0, 0, true, false);
    addMesh(benchG, rbox(3.0, 0.045, 0.84, 0.015), beamMat, 0, 0.24, 0, 0, 0, 0, false, true);
    // shelves & under-bench storage
    addMesh(benchG, rbox(0.56, 0.34, 0.62, 0.025), toolWood, -0.95, 0.43, 0, 0, 0.06, 0, true, true);
    addMesh(benchG, rbox(0.5, 0.28, 0.56, 0.025), std({ color: 0x3f4a3c, metalness: 0.4, roughness: 0.6 }), 1.0, 0.4, 0.02, 0, -0.05, 0, true, true);
    addMesh(benchG, rbox(0.6, 0.1, 0.4, 0.02), toolWood, 0.2, 0.315, -0.1, 0, 0.2, 0, true, true);
    for (let i = 0; i < 3; i++) {
      const blank = addMesh(benchG, rbox(0.1, 0.035, 0.42, 0.015), toolWood, -0.1 + i * 0.13, 0.39, -0.1, 0, 0.2 + i * 0.12, 0, true, true);
      void blank;
    }
    // vise (left-front corner)
    const vise = new THREE.Group();
    vise.position.set(-1.22, 0.95, 0.18);
    benchG.add(vise);
    const visePaint = std({ color: 0x5a2219, metalness: 0.55, roughness: 0.52, envMapIntensity: 0.8 });
    addMesh(vise, rbox(0.2, 0.16, 0.18, 0.02), visePaint, 0, 0.08, 0, 0, 0, 0, true, true);
    addMesh(vise, rbox(0.07, 0.13, 0.24, 0.012), steel, -0.11, 0.11, 0, 0, 0, 0, true, true);
    addMesh(vise, rbox(0.07, 0.13, 0.24, 0.012), steel, 0.11, 0.11, 0, 0, 0, 0, true, true);
    addMesh(vise, new THREE.CylinderGeometry(0.02, 0.02, 0.34, 10), steel, 0.24, 0.08, 0.03, 0, 0, Math.PI / 2, false, false);
    addMesh(vise, new THREE.SphereGeometry(0.032, 10, 8), ironDark, 0.42, 0.08, 0.03, 0, 0, 0, false, false);
    addMesh(vise, new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), steel, 0.24, 0.08, 0.03, Math.PI / 2, 0, 0, false, false);

    // hammer props on the bench
    const makeHammer = (px: number, py: number, pz: number, ry: number, rz: number, rx = Math.PI / 2): void => {
      const h = new THREE.Group();
      h.position.set(px, py, pz);
      h.rotation.set(rx, ry, rz);
      addMesh(h, rbox(0.17, 0.06, 0.06, 0.014), iron, 0, 0, 0, 0, 0, 0, true, true);
      addMesh(h, new THREE.CylinderGeometry(0.016, 0.02, 0.38, 10), toolWood, 0, -0.21, 0, 0, 0, 0, true, true);
      benchG.add(h);
    };
    makeHammer(1.05, 0.965, -0.2, 0.5, 0, Math.PI / 2);
    makeHammer(0.86, 0.965, -0.3, -0.9, 0, Math.PI / 2);
    // tongs
    for (const s of [-1, 1]) {
      addMesh(benchG, new THREE.BoxGeometry(0.52, 0.022, 0.012), iron, 1.28, 0.968, 0.18 + s * 0.015, 0, 0.25, 0.05 * s, false, true);
    }
    // files
    for (let i = 0; i < 2; i++) {
      addMesh(benchG, rbox(0.4, 0.016, 0.04, 0.006), steel, 0.68 + i * 0.05, 0.962 + i * 0.02, 0.3 - i * 0.06, 0, 0.4 + i * 0.3, 0, false, true);
      addMesh(benchG, rbox(0.11, 0.028, 0.036, 0.01), toolWood, 0.87 + i * 0.05, 0.966 + i * 0.02, 0.36 - i * 0.09, 0, 0.4 + i * 0.3, 0, false, true);
    }
    // handle blanks & leather rolls
    for (let i = 0; i < 3; i++) {
      addMesh(benchG, rbox(0.36, 0.05, 0.07, 0.02), toolWood, 0.98, 0.98 + i * 0.045, -0.3 + i * 0.02, 0, 0.25 + i * 0.1, 0, true, true);
    }
    const leatherClone = tex.leather.clone();
    leatherClone.repeat.set(2, 1);
    leatherClone.needsUpdate = true;
    const leatherMat = std({ color: 0xb98a5c, map: leatherClone, roughness: 0.8, metalness: 0.02, side: THREE.DoubleSide });
    for (let i = 0; i < 2; i++) {
      const roll = addMesh(benchG, new THREE.CylinderGeometry(0.055, 0.055, 0.44, 16, 1, true), leatherMat, -0.6 - i * 0.13, 0.99, -0.3, 0, 0.2 - i * 0.3, Math.PI / 2, true, true);
      roll.material = leatherMat;
    }
    addMesh(benchG, new THREE.BoxGeometry(0.36, 0.012, 0.26), leatherMat, -0.82, 0.957, 0.05, 0, 0.3, 0, false, true);
    // brass pin box & oil bottle
    addMesh(benchG, rbox(0.12, 0.06, 0.09, 0.012), std({ color: 0x7a5c2e, metalness: 0.8, roughness: 0.35 }), -0.62, 0.98, 0.25, 0, 0.3, 0, true, true);
    addMesh(benchG, new THREE.CylinderGeometry(0.035, 0.045, 0.16, 12), std({ color: 0x1d2a22, metalness: 0.3, roughness: 0.3, envMapIntensity: 1.1 }), 0.25, 1.04, -0.35, 0, 0, 0, true, true);
    addMesh(benchG, new THREE.CylinderGeometry(0.018, 0.018, 0.07, 10), steel, 0.25, 1.15, -0.35, 0, 0, 0, false, true);
    // sheets of sandpaper
    addMesh(benchG, rbox(0.3, 0.008, 0.22, 0.004), std({ color: 0x7a5c3e, roughness: 0.95, metalness: 0.05 }), 0.42, 0.958, 0.28, 0, -0.25, 0, false, true);
    // desk lamp at the right end of the bench
    addMesh(benchG, new THREE.CylinderGeometry(0.11, 0.13, 0.03, 16), ironDark, 1.32, 0.965, -0.3, 0, 0, 0, true, true);
    addMesh(benchG, new THREE.CylinderGeometry(0.015, 0.015, 0.5, 8), ironDark, 1.32, 1.2, -0.3, 0, 0, 0, true, true);
    addMesh(benchG, new THREE.CylinderGeometry(0.015, 0.015, 0.42, 8), ironDark, 1.18, 1.44, -0.22, 0.5, 0, 0.9, false, false);
    addMesh(benchG, new THREE.ConeGeometry(0.11, 0.17, 16, 1, true), std({ color: 0x1f2a25, metalness: 0.7, roughness: 0.45, side: THREE.DoubleSide }), 1.03, 1.45, -0.16, 0.4, 0, -0.95, false, false);
    this.benchBulbMat = basic({ color: new THREE.Color(3.0, 2.1, 1.25) });
    this.lampBulbMats.push(this.benchBulbMat);
    addMesh(benchG, new THREE.SphereGeometry(0.05, 12, 10), this.benchBulbMat, 1.045, 1.42, -0.155, 0, 0, 0, false, false);

    // =====================================================================
    //  WALL TOOL BOARDS & STEEL STOCK
    // =====================================================================
    const rackG = new THREE.Group();
    rackG.name = 'wallRacks';
    room.add(rackG);
    // board behind the bench (below the window)
    addMesh(rackG, rbox(3.05, 1.52, 0.05, 0.015), std({ color: 0xcdb69c, map: tex.craftWood, roughness: 0.85, metalness: 0.02 }), 4.3, 2.06, ROOM.zMin + 0.075, 0, 0, 0, false, true);
    addMesh(rackG, rbox(3.1, 0.06, 0.08, 0.015), beamMat, 4.3, 2.84, ROOM.zMin + 0.09, 0, 0, 0, false, false);
    addMesh(rackG, rbox(3.1, 0.06, 0.08, 0.015), beamMat, 4.3, 1.28, ROOM.zMin + 0.09, 0, 0, 0, false, false);
    // hanging tools on the board
    const boardZ = ROOM.zMin + 0.13;
    // steel bars (vertical, varying length)
    for (let i = 0; i < 5; i++) {
      const bx = 2.95 + i * 0.14;
      const len = 0.62 + this.rng() * 0.22;
      addMesh(rackG, new THREE.CylinderGeometry(0.022 + (i % 2) * 0.006, 0.022 + (i % 2) * 0.006, len, 10), steel, bx, 2.6 - len / 2 + this.rng() * 0.06, boardZ, 0, 0, 0, true, true);
      addMesh(rackG, new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10), iron, bx, 2.62, boardZ - 0.03, Math.PI / 2, 0, 0, false, false);
    }
    // hanging hammers
    for (const [hx, hy, rz] of [[3.82, 2.32, 0.14], [4.12, 2.4, -0.08], [5.2, 2.3, 0.1]] as Array<[number, number, number]>) {
      const h = new THREE.Group();
      h.position.set(hx, hy, boardZ);
      h.rotation.set(0, 0, rz);
      addMesh(h, rbox(0.17, 0.06, 0.06, 0.014), iron, 0, 0, 0, 0, 0, 0, true, true);
      addMesh(h, new THREE.CylinderGeometry(0.016, 0.02, 0.4, 10), toolWood, 0, -0.22, 0, 0, 0, 0, true, true);
      rackG.add(h);
    }
    // tongs, saw & long tools
    for (const s of [-1, 1]) {
      addMesh(rackG, new THREE.BoxGeometry(0.022, 0.72, 0.014), iron, 4.5, 2.12, boardZ + s * 0.02, 0, 0, 0.07 * s, false, true);
    }
    addMesh(rackG, rbox(0.62, 0.2, 0.02, 0.008), steel, 5.02, 1.85, boardZ, 0, 0, 0.12, false, true);
    addMesh(rackG, rbox(0.16, 0.11, 0.035, 0.02), toolWood, 4.68, 1.91, boardZ, 0, 0, 0.12, false, true);
    // peg hooks
    for (let i = 0; i < 9; i++) {
      addMesh(rackG, new THREE.CylinderGeometry(0.014, 0.014, 0.08, 8), steel, 2.9 + this.rng() * 2.75, 1.42 + this.rng() * 1.3, ROOM.zMin + 0.14, Math.PI / 2, 0, 0, false, false);
    }

    // stock rack under the neon sign (bars, tongs, spare blades silhouette)
    const rack2 = new THREE.Group();
    rack2.position.set(0.2, 0, ROOM.zMin + 0.09);
    room.add(rack2);
    addMesh(rack2, rbox(2.5, 0.1, 0.12, 0.02), beamMat, 0, 3.24, 0.05, 0, 0, 0, false, true);
    addMesh(rack2, rbox(2.5, 0.1, 0.12, 0.02), beamMat, 0, 2.4, 0.05, 0, 0, 0, false, true);
    addMesh(rack2, rbox(0.12, 1.5, 0.1, 0.02), beamMat, -1.22, 2.82, 0.05, 0, 0, 0, false, true);
    addMesh(rack2, rbox(0.12, 1.5, 0.1, 0.02), beamMat, 1.22, 2.82, 0.05, 0, 0, 0, false, true);
    for (let i = 0; i < 7; i++) {
      const bx = -1.05 + i * 0.2;
      const len = 0.72 + this.rng() * 0.3;
      const barMat = i % 2 === 0 ? steel : iron;
      addMesh(rack2, new THREE.CylinderGeometry(0.026, 0.03, len, 10), barMat, bx, 2.86 - (len - 0.72) * 0.3, 0.16, 0, 0, 0, true, true);
      addMesh(rack2, new THREE.CylinderGeometry(0.038, 0.038, 0.035, 10), ironDark, bx, 2.95, 0.1, Math.PI / 2, 0, 0, false, false);
    }
    // decorative crossed hammers plaque
    for (const s of [-1, 1]) {
      const h = new THREE.Group();
      h.position.set(0.25, 1.72, ROOM.zMin + 0.14);
      h.rotation.set(0, 0, s * 0.72);
      addMesh(h, rbox(0.2, 0.07, 0.06, 0.015), iron, 0, 0.34, 0, 0, 0, 0, false, true);
      addMesh(h, new THREE.CylinderGeometry(0.018, 0.022, 0.62, 10), toolWood, 0, 0, 0, 0, 0, 0, false, true);
      room.add(h);
    }
    // shelves on the left wall with ingots / cans
    addMesh(room, rbox(0.28, 0.05, 1.7, 0.015), beamMat, ROOM.xMin + 0.16, 2.42, -2.9, 0, 0, 0, false, true);
    for (let i = 0; i < 4; i++) {
      addMesh(room, new THREE.BoxGeometry(0.14, 0.09, 0.34), std({ color: 0x3a3d42, metalness: 0.85, roughness: 0.5 }), ROOM.xMin + 0.17, 2.5, -3.5 + i * 0.38, 0, 0, 0.02, false, true);
    }
    addMesh(room, new THREE.CylinderGeometry(0.09, 0.09, 0.24, 14), std({ color: 0x3b4a52, metalness: 0.6, roughness: 0.5 }), ROOM.xMin + 0.17, 2.57, -2.3, 0, 0, 0, false, true);

    // =====================================================================
    //  PEDESTAL (reveal / judging / victory)
    // =====================================================================
    const pedG = new THREE.Group();
    pedG.name = 'pedestal';
    pedG.position.set(PEDESTAL.x, 0, PEDESTAL.z);
    room.add(pedG);
    const daisMat = std({ color: 0x1e2025, metalness: 0.82, roughness: 0.4, envMapIntensity: 1.0, bumpMap: tex.streak, bumpScale: 0.5 });
    addMesh(pedG, new THREE.CylinderGeometry(0.62, 0.68, 0.2, 40), daisMat, 0, 0.1, 0, 0, 0, 0, true, true);
    addMesh(pedG, new THREE.CylinderGeometry(0.6, 0.62, 0.05, 40), daisMat, 0, 0.225, 0, 0, 0, 0, true, true);
    addMesh(pedG, new THREE.CylinderGeometry(0.52, 0.52, 0.015, 40), std({ color: 0x3a0c10, roughness: 0.92, metalness: 0.05, envMapIntensity: 0.4 }), 0, 0.255, 0, 0, 0, 0, false, true);
    this.pedestalRingMat = basic({ color: new THREE.Color(2.2, 1.35, 0.5), toneMapped: false });
    const ring = addMesh(pedG, new THREE.TorusGeometry(0.47, 0.011, 8, 48), this.pedestalRingMat, 0, 0.268, 0, Math.PI / 2, 0, 0, false, false);
    ring.name = 'pedestalRing';
    addMesh(pedG, new THREE.TorusGeometry(0.6, 0.016, 8, 48), std({ color: 0x8a6a3c, metalness: 1, roughness: 0.3, envMapIntensity: 1.3 }), 0, 0.205, 0, Math.PI / 2, 0, 0, false, false);
    this.pedestalFloorRingMat = basic({ color: new THREE.Color(1.8, 1.1, 0.42), toneMapped: false });
    const fring = addMesh(pedG, new THREE.TorusGeometry(0.8, 0.012, 8, 56), this.pedestalFloorRingMat, 0, 0.012, 0, Math.PI / 2, 0, 0, false, false);
    fring.name = 'pedestalFloorRing';
    // three small uplight cans on the floor
    for (let i = 0; i < 3; i++) {
      const a = 0.6 + i * (TAU / 3);
      addMesh(pedG, new THREE.CylinderGeometry(0.07, 0.08, 0.12, 14), ironDark, Math.cos(a) * 0.95, 0.06, Math.sin(a) * 0.95, 0, 0, 0, false, true);
      addMesh(pedG, new THREE.CircleGeometry(0.055, 14), basic({ color: new THREE.Color(2.4, 1.6, 0.8), toneMapped: false }), Math.cos(a) * 0.95, 0.123, Math.sin(a) * 0.95, -Math.PI / 2, 0, 0, false, false);
    }
    // halo sprite over pedestal
    this.pedestalHaloMat = new THREE.SpriteMaterial({ map: tex.glow, color: 0xffc27a, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false });
    const pedHalo = new THREE.Sprite(this.pedestalHaloMat);
    pedHalo.position.set(PEDESTAL.x, 1.55, PEDESTAL.z - 0.5);
    pedHalo.scale.set(3.6, 3.0, 1);
    pedHalo.renderOrder = 2;
    room.add(pedHalo);

    // reveal spot beams (warm white cone from the lighting truss)
    const pedTop = new THREE.Vector3(PEDESTAL.x, 5.12, PEDESTAL.z + 0.6);
    const mkPedBeam = (from: THREE.Vector3, to: THREE.Vector3, wTop: number, wBot: number, color: number, opacity: number, seed: number): void => {
      const dir = new THREE.Vector3().subVectors(to, from);
      const len = dir.length();
      const geo = beamGeometry(len, wTop, wBot);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: tex.beam }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uTime: { value: 0 }, uSeed: { value: seed } },
        vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const group = new THREE.Group();
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.rotation.y = i * 0.9;
        m.renderOrder = 3;
        group.add(m);
      }
      group.position.copy(from);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
      room.add(group);
      this.pedBeams.push(mat);
    };
    mkPedBeam(pedTop, new THREE.Vector3(PEDESTAL.x, 0.95, PEDESTAL.z), 0.22, 1.7, 0xffe0b0, 0.42, 0.31);
    mkPedBeam(new THREE.Vector3(PEDESTAL.x - 1.5, 4.9, PEDESTAL.z + 1.1), new THREE.Vector3(PEDESTAL.x - 0.15, 1.15, PEDESTAL.z), 0.14, 1.15, 0x9fc4ff, 0.26, 0.53);
    mkPedBeam(new THREE.Vector3(PEDESTAL.x + 1.6, 4.9, PEDESTAL.z + 1.0), new THREE.Vector3(PEDESTAL.x + 0.15, 1.15, PEDESTAL.z), 0.14, 1.15, 0xffa25a, 0.24, 0.71);

    // lighting truss above pedestal with fixture cans
    addMesh(room, rbox(4.6, 0.08, 0.08, 0.02), ironDark, PEDESTAL.x, 5.2, PEDESTAL.z + 0.7, 0, 0, 0, false, false);
    addMesh(room, rbox(0.07, 0.63, 0.07, 0.02), ironDark, PEDESTAL.x - 1.85, 5.52, PEDESTAL.z + 0.7, 0, 0, 0, false, false);
    addMesh(room, rbox(0.07, 0.63, 0.07, 0.02), ironDark, PEDESTAL.x + 1.85, 5.52, PEDESTAL.z + 0.7, 0, 0, 0, false, false);
    for (const [fx, col] of [[PEDESTAL.x, 0xfff0d8], [PEDESTAL.x - 1.5, 0x9fc4ff], [PEDESTAL.x + 1.6, 0xffa25a]] as Array<[number, number]>) {
      addMesh(room, new THREE.CylinderGeometry(0.075, 0.095, 0.2, 14), ironDark, fx, 5.08, PEDESTAL.z + 0.7, 0.5, 0, 0, false, false);
      addMesh(room, new THREE.CircleGeometry(0.07, 14), basic({ color: new THREE.Color(col).multiplyScalar(2.6) }), fx, 5.0, PEDESTAL.z + 0.75, Math.PI / 2 + 0.5, 0, 0, false, false);
    }

    // =====================================================================
    //  HANGING INDUSTRIAL LAMPS
    // =====================================================================
    const makePendant = (px: number, py: number, pz: number, shadeR: number, glowColor: number, bulbColor: THREE.Color, cordTop = ROOM.height): void => {
      const g = new THREE.Group();
      g.position.set(px, py, pz);
      const cordLen = Math.max(0.2, cordTop - py - 0.3);
      addMesh(g, new THREE.CylinderGeometry(0.012, 0.012, cordLen, 6), ironDark, 0, 0.3 + cordLen / 2, 0, 0, 0, 0, false, false);
      const shadeGeo = new THREE.CylinderGeometry(0.06, shadeR, 0.3, 24, 1, true);
      addMesh(g, shadeGeo, std({ color: 0x262b30, metalness: 0.85, roughness: 0.42, side: THREE.DoubleSide, envMapIntensity: 1.1 }), 0, 0.12, 0, 0, 0, 0, false, false);
      addMesh(g, new THREE.TorusGeometry(shadeR, 0.014, 6, 28), steel, 0, -0.03, 0, Math.PI / 2, 0, 0, false, false);
      addMesh(g, new THREE.SphereGeometry(0.065, 14, 10), basic({ color: bulbColor, toneMapped: false }), 0, 0.03, 0, 0, 0, 0, false, false);
      addMesh(g, new THREE.CircleGeometry(shadeR * 0.82, 20), basic({ color: new THREE.Color(glowColor).multiplyScalar(1.6), side: THREE.DoubleSide, toneMapped: false }), 0, -0.02, 0, Math.PI / 2, 0, 0, false, false);
      this.lampBulbMats.push((g.children[g.children.length - 2] as THREE.Mesh).material as THREE.MeshBasicMaterial);
      room.add(g);
      // halo sprite
      const sm = new THREE.SpriteMaterial({ map: tex.glow, color: glowColor, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
      const sp = new THREE.Sprite(sm);
      sp.position.set(px, py - 0.05, pz);
      sp.scale.set(1.7, 1.7, 1);
      sp.renderOrder = 2;
      room.add(sp);
      this.ambientSprites.push({ mat: sm, base: 0.35 });
      void bulbColor;
    };
    makePendant(-0.7, 4.7, -1.85, 0.34, 0xffb36a, new THREE.Color(3.2, 2.1, 1.2), 5.9);
    makePendant(-3.1, 4.55, -3.6, 0.28, 0xffa25a, new THREE.Color(2.8, 1.8, 1.0), 5.9);
    makePendant(2.3, 4.5, -1.2, 0.26, 0xffb670, new THREE.Color(2.8, 1.9, 1.1), 5.9);
    makePendant(4.3, 3.55, -5.1, 0.24, 0xffc07a, new THREE.Color(2.8, 1.9, 1.2), 5.9);
    makePendant(2.4, 4.75, 2.5, 0.22, 0xff9d56, new THREE.Color(2.4, 1.5, 0.8), 5.9);
    makePendant(-5.2, 4.6, 2.2, 0.22, 0xff9d56, new THREE.Color(2.4, 1.5, 0.8), 5.9);

    // =====================================================================
    //  MAIN LIGHTING
    // =====================================================================
    const hemi = new THREE.HemisphereLight(0x2c3a55, 0x1b120d, 0.5);
    room.add(hemi);

    // moonlight through the window
    this.moonLight = new THREE.SpotLight(0x88aaff, 420, 28, 0.4, 0.55, 2);
    this.moonLight.position.set(5.6, 6.6, -10.4);
    this.moonLight.target.position.set(1.0, 0.1, -1.2);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(1024, 1024);
    this.moonLight.shadow.bias = -0.0006;
    this.moonLight.shadow.normalBias = 0.03;
    this.moonLight.shadow.camera.near = 1;
    this.moonLight.shadow.camera.far = 26;
    room.add(this.moonLight, this.moonLight.target);
    this.roomLights.push(this.moonLight);

    // cool fill from the window side
    this.coolFill = new THREE.PointLight(0x4a6cc0, 14, 13, 2);
    this.coolFill.position.set(4.2, 2.4, -0.9);
    room.add(this.coolFill);
    this.roomLights.push(this.coolFill);

    // key spot over the anvil (casts the hero shadow)
    this.anvilKey = new THREE.SpotLight(0xffc68c, 190, 15, 0.42, 0.6, 2);
    this.anvilKey.position.set(-0.45, 4.85, -0.35);
    this.anvilKey.target.position.set(ANVIL.x, 1.0, ANVIL.z);
    this.anvilKey.castShadow = true;
    this.anvilKey.shadow.mapSize.set(2048, 2048);
    this.anvilKey.shadow.bias = -0.0004;
    this.anvilKey.shadow.normalBias = 0.025;
    this.anvilKey.shadow.camera.near = 0.6;
    this.anvilKey.shadow.camera.far = 14;
    room.add(this.anvilKey, this.anvilKey.target);
    this.roomLights.push(this.anvilKey);

    // general warm fill around quench / bench / grinder
    this.warmFill = new THREE.PointLight(0xffb070, 24, 10, 2);
    this.warmFill.position.set(4.4, 2.9, -3.5);
    room.add(this.warmFill);
    this.roomLights.push(this.warmFill);

    // bench task light
    this.benchSpot = new THREE.SpotLight(0xffd2a2, 120, 9, 0.44, 0.7, 2);
    this.benchSpot.position.set(4.0, 3.75, -4.1);
    this.benchSpot.target.position.set(BENCH.x, 0.95, BENCH.z + 0.1);
    room.add(this.benchSpot, this.benchSpot.target);
    this.roomLights.push(this.benchSpot);

    // pedestal reveal key + coloured rims
    this.revealSpot = new THREE.SpotLight(0xfff0d8, 150, 12, 0.28, 0.55, 2);
    this.revealSpot.position.set(PEDESTAL.x, 5.15, PEDESTAL.z + 0.7);
    this.revealSpot.target.position.set(PEDESTAL.x, 1.35, PEDESTAL.z);
    room.add(this.revealSpot, this.revealSpot.target);
    this.roomLights.push(this.revealSpot);

    this.rimCool = new THREE.SpotLight(0x8fb6ff, 120, 11, 0.3, 0.7, 2);
    this.rimCool.position.set(PEDESTAL.x - 2.1, 4.7, PEDESTAL.z + 1.6);
    this.rimCool.target.position.set(PEDESTAL.x - 0.15, 1.4, PEDESTAL.z);
    room.add(this.rimCool, this.rimCool.target);
    this.roomLights.push(this.rimCool);

    this.rimWarm = new THREE.SpotLight(0xffa25a, 120, 11, 0.3, 0.7, 2);
    this.rimWarm.position.set(PEDESTAL.x + 2.2, 4.7, PEDESTAL.z + 1.4);
    this.rimWarm.target.position.set(PEDESTAL.x + 0.15, 1.4, PEDESTAL.z);
    room.add(this.rimWarm, this.rimWarm.target);
    this.roomLights.push(this.rimWarm);

    // =====================================================================
    //  TEST BAY (right deep annex)
    // =====================================================================
    const testG = new THREE.Group();
    testG.name = 'testBay';
    testG.position.set(0, 0, 0);
    this.root.add(testG);
    const bx0 = TEST_BAY.xMin;
    const bx1 = TEST_BAY.xMax;
    const bz0 = TEST_BAY.zMin;
    const bz1 = TEST_BAY.zMax;
    const bcx = (bx0 + bx1) / 2;
    const bcz = (bz0 + bz1) / 2;
    const bayW = bx1 - bx0;
    const bayD = bz1 - bz0;

    // bay floor
    const bayFloorMap = tex.floorMap.clone();
    bayFloorMap.repeat.set(3.2, 3.4);
    bayFloorMap.needsUpdate = true;
    const bayFloorBump = tex.floorBump.clone();
    bayFloorBump.repeat.set(3.2, 3.4);
    bayFloorBump.needsUpdate = true;
    const bayFloorMat = std({ color: 0xc9cdd5, map: bayFloorMap, bumpMap: bayFloorBump, bumpScale: 1.2, roughness: 0.36, metalness: 0.42, envMapIntensity: 1.0 });
    addMesh(testG, new THREE.PlaneGeometry(bayW, bayD), bayFloorMat, bcx, 0.001, bcz, -Math.PI / 2, 0, 0, false, true);

    // bay walls: dark ribbed metal
    const bayWallMat = std({ color: 0x1a1f27, metalness: 0.6, roughness: 0.55, envMapIntensity: 0.6, bumpMap: tex.streak, bumpScale: 0.7 });
    addMesh(testG, new THREE.PlaneGeometry(bayW, TEST_BAY.height), bayWallMat, bcx, TEST_BAY.height / 2, bz0, 0, 0, 0, false, true);
    addMesh(testG, new THREE.PlaneGeometry(bayD, TEST_BAY.height), bayWallMat, bx0, TEST_BAY.height / 2, bcz, 0, Math.PI / 2, 0, false, true);
    addMesh(testG, new THREE.PlaneGeometry(bayD, TEST_BAY.height), bayWallMat, bx1, TEST_BAY.height / 2, bcz, 0, -Math.PI / 2, 0, false, true);
    addMesh(testG, new THREE.PlaneGeometry(bayW, bayD), std({ color: 0x07080a, roughness: 0.95, metalness: 0.0 }), bcx, TEST_BAY.height, bcz, Math.PI / 2, 0, 0, false, false);
    addMesh(testG, new THREE.PlaneGeometry(bayW, TEST_BAY.height), bayWallMat, bcx, TEST_BAY.height / 2, bz1, Math.PI, 0, 0, false, true);

    // vertical ribs on the back wall + glowing light strips
    for (let i = 0; i < 17; i++) {
      const rx = bx0 + 0.35 + i * 0.56;
      addMesh(testG, rbox(0.1, TEST_BAY.height, 0.12, 0.02), std({ color: 0x0f1216, metalness: 0.7, roughness: 0.5 }), rx, TEST_BAY.height / 2, bz0 + 0.12, 0, 0, 0, false, false);
    }
    const stripMat = basic({ color: new THREE.Color(0.9, 1.9, 2.6), toneMapped: false });
    this.testStrips.push(stripMat);
    for (const sx of [bx0 + 0.85, bx1 - 0.85]) {
      addMesh(testG, new THREE.BoxGeometry(0.07, 4.6, 0.05), stripMat, sx, 2.4, bz0 + 0.24, 0, 0, 0, false, false);
    }
    for (const sx of [bx0 + 2.2, bx1 - 2.2]) {
      addMesh(testG, new THREE.BoxGeometry(0.045, 3.6, 0.035), stripMat, sx, 2.6, bz0 + 0.23, 0, 0, 0, false, false);
    }

    // backdrop halo
    this.testHaloMat = new THREE.SpriteMaterial({ map: tex.glow, color: 0x2b6fb8, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
    const tHalo = new THREE.Sprite(this.testHaloMat);
    tHalo.position.set(bcx, 3.1, bz0 + 0.35);
    tHalo.scale.set(8.5, 5.2, 1);
    tHalo.renderOrder = 1;
    testG.add(tHalo);

    // big test sign & backing
    addMesh(testG, rbox(5.5, 1.48, 0.08, 0.03), std({ color: 0x0d1015, metalness: 0.7, roughness: 0.45 }), bcx, 3.9, bz0 + 0.3, 0, 0, 0, false, true);
    const testSignMat = basic({ map: tex.signTest, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(1.35, 1.55, 1.8), toneMapped: false });
    const testSign = addMesh(testG, new THREE.PlaneGeometry(5.2, 1.3), testSignMat, bcx, 3.9, bz0 + 0.36, 0, 0, 0, false, false);
    testSign.renderOrder = 3;
    // station signs
    const stationSigns: Array<[string, TextureLike, number, string]> = [
      ['kill', tex.signKill, TEST_STATIONS.kill, 'rgba(255,150,80,0.9)'],
      ['strength', tex.signStrength, TEST_STATIONS.strength, 'rgba(255,100,80,0.9)'],
      ['sharpness', tex.signSharpness, TEST_STATIONS.sharpness, 'rgba(120,205,255,0.9)'],
    ];
    for (const [, map, sx] of stationSigns) {
      addMesh(testG, rbox(1.72, 0.48, 0.05, 0.02), std({ color: 0x0d1015, metalness: 0.7, roughness: 0.45 }), sx, 2.78, bz0 + 0.3, 0, 0, 0, false, false);
      const sm = basic({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(1.3, 1.25, 1.2), toneMapped: false });
      const s = addMesh(testG, new THREE.PlaneGeometry(1.6, 0.4), sm, sx, 2.78, bz0 + 0.34, 0, 0, 0, false, false);
      s.renderOrder = 3;
    }
    // hanging chains & cables from ceiling
    for (const cx2 of [bx0 + 1.6, bx1 - 1.4, bcx - 3.4, bcx + 3.2]) {
      addMesh(testG, new THREE.CylinderGeometry(0.018, 0.018, 2.0, 6), std({ color: 0x2a2d33, metalness: 0.8, roughness: 0.5 }), cx2, 4.6, bz0 + 1.2, 0, 0, 0.06, false, false);
    }

    // stage platform
    const platformMat = std({ color: 0x4b5460, metalness: 0.82, roughness: 0.35, envMapIntensity: 1.05, bumpMap: tex.streak, bumpScale: 0.4 });
    addMesh(testG, rbox(8.6, 0.16, 4.3, 0.04), platformMat, bcx, 0.08, -4.2, 0, 0, 0, false, true);
    addMesh(testG, new THREE.PlaneGeometry(8.6, 4.3), std({ color: 0x3d444f, metalness: 0.8, roughness: 0.3, envMapIntensity: 1.1, map: tex.streak }), bcx, TEST_PLATFORM_TOP + 0.001, -4.2, -Math.PI / 2, 0, 0, false, true);
    // hazard front edge
    addMesh(testG, new THREE.BoxGeometry(8.6, 0.12, 0.02), std({ map: tex.hazard, color: 0xd9cfc0, roughness: 0.65, metalness: 0.15 }), bcx, 0.085, -2.045, 0, 0, 0, false, false);
    // glowing front strip & under-glow
    const edgeGlow = basic({ color: new THREE.Color(0.7, 1.9, 2.7), toneMapped: false });
    addMesh(testG, new THREE.BoxGeometry(7.6, 0.022, 0.02), edgeGlow, bcx, TEST_PLATFORM_TOP + 0.012, -2.055, 0, 0, 0, false, false);
    addMesh(testG, new THREE.BoxGeometry(7.0, 0.03, 0.02), basic({ color: new THREE.Color(0.35, 0.75, 1.4), toneMapped: false }), bcx, 0.05, -2.01, 0, 0, 0, false, false);
    // station rings on the platform
    for (const sx of [TEST_STATIONS.kill, TEST_STATIONS.strength, TEST_STATIONS.sharpness]) {
      const ringMat = basic({ color: new THREE.Color(0.55, 1.25, 1.8), toneMapped: false });
      addMesh(testG, new THREE.TorusGeometry(0.78, 0.012, 6, 44), ringMat, sx, TEST_PLATFORM_TOP + 0.006, TEST_Z, Math.PI / 2, 0, 0, false, false);
      addMesh(testG, new THREE.TorusGeometry(0.9, 0.006, 6, 44), ringMat, sx, TEST_PLATFORM_TOP + 0.005, TEST_Z, Math.PI / 2, 0, 0, false, false);
    }
    // edge cases & cases at the sides
    addMesh(testG, rbox(0.8, 0.62, 0.5, 0.03), std({ color: 0x1c1f24, metalness: 0.4, roughness: 0.6 }), bx0 + 0.8, 0.31, 0.3, 0, 0.2, 0, false, true);
    addMesh(testG, rbox(0.7, 0.5, 0.46, 0.03), std({ color: 0x24282d, metalness: 0.4, roughness: 0.6 }), bx1 - 0.75, 0.25, 0.55, 0, -0.25, 0, false, true);
    addMesh(testG, new THREE.BoxGeometry(0.75, 0.02, 0.02), steel, bx0 + 0.8, 0.6, 0.56, 0, 0.2, 0, false, false);

    // overhead truss & light fixtures
    const trussZ = -3.05;
    const trussY = 4.88;
    addMesh(testG, rbox(8.5, 0.09, 0.09, 0.02), std({ color: 0x15181c, metalness: 0.8, roughness: 0.45 }), bcx, trussY, trussZ, 0, 0, 0, false, false);
    addMesh(testG, rbox(8.5, 0.09, 0.09, 0.02), std({ color: 0x15181c, metalness: 0.8, roughness: 0.45 }), bcx, trussY + 0.26, trussZ, 0, 0, 0, false, false);
    for (let i = 0; i < 11; i++) {
      const tx = bx0 + 1.1 + i * 0.74;
      addMesh(testG, rbox(0.035, 0.3, 0.035, 0.008), std({ color: 0x15181c, metalness: 0.8, roughness: 0.45 }), tx, trussY + 0.13, trussZ, 0, 0, i % 2 === 0 ? 0.36 : -0.36, false, false);
    }
    for (const px of [bx0 + 0.75, bx1 - 0.75]) {
      addMesh(testG, new THREE.CylinderGeometry(0.05, 0.05, 4.86, 10), std({ color: 0x15181c, metalness: 0.8, roughness: 0.45 }), px, 2.43, trussZ, 0, 0, 0, false, false);
    }
    const fixtureColors = [0xffc17a, 0xff7a5a, 0x8fd0ff];
    let fi = 0;
    for (const sx of [TEST_STATIONS.kill, TEST_STATIONS.strength, TEST_STATIONS.sharpness]) {
      addMesh(testG, new THREE.CylinderGeometry(0.09, 0.11, 0.24, 14), std({ color: 0x1b1f24, metalness: 0.8, roughness: 0.4 }), sx, 4.68, trussZ + 0.08, -0.7, 0, 0, false, false);
      addMesh(testG, new THREE.CircleGeometry(0.085, 14), basic({ color: new THREE.Color(fixtureColors[fi]).multiplyScalar(2.4), toneMapped: false }), sx, 4.585, trussZ + 0.17, Math.PI / 2 - 0.7, 0, 0, false, false);
      fi++;
    }
    // test station beams from fixtures to the targets
    for (let i = 0; i < 3; i++) {
      const sx = [TEST_STATIONS.kill, TEST_STATIONS.strength, TEST_STATIONS.sharpness][i];
      const col = fixtureColors[i];
      const from = new THREE.Vector3(sx, 4.58, trussZ + 0.18);
      const to = new THREE.Vector3(sx, 1.55, TEST_Z + 0.1);
      const dir = new THREE.Vector3().subVectors(to, from);
      const len = dir.length();
      const mat = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: tex.beam }, uColor: { value: new THREE.Color(col) }, uOpacity: { value: 0.3 }, uTime: { value: 0 }, uSeed: { value: 0.2 + i * 0.31 } },
        vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const geo = beamGeometry(len, 0.14, 1.45);
      const grp = new THREE.Group();
      for (let k = 0; k < 2; k++) {
        const m = new THREE.Mesh(geo, mat);
        m.rotation.y = k * 0.9;
        m.renderOrder = 3;
        grp.add(m);
      }
      grp.position.copy(from);
      grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
      testG.add(grp);
      this.testBeams.push(mat);
    }

    // test lighting (hidden while in the main room)
    this.testSpot = new THREE.SpotLight(0xdbe9ff, 760, 24, 0.62, 0.75, 2);
    this.testSpot.position.set(bcx, 5.55, -1.1);
    this.testSpot.target.position.set(bcx, 0.8, -4.4);
    this.testSpot.castShadow = true;
    this.testSpot.shadow.mapSize.set(1024, 1024);
    this.testSpot.shadow.bias = -0.0006;
    this.testSpot.shadow.normalBias = 0.03;
    this.testSpot.shadow.camera.near = 0.8;
    this.testSpot.shadow.camera.far = 22;
    testG.add(this.testSpot, this.testSpot.target);
    this.testLights.push(this.testSpot);

    this.accentKill = new THREE.SpotLight(0xffb070, 240, 16, 0.36, 0.8, 2);
    this.accentKill.position.set(10.4, 4.5, -1.6);
    this.accentKill.target.position.set(TEST_STATIONS.kill, 1.1, TEST_Z);
    testG.add(this.accentKill, this.accentKill.target);
    this.testLights.push(this.accentKill);

    this.accentStrength = new THREE.SpotLight(0xff6a4a, 200, 16, 0.36, 0.8, 2);
    this.accentStrength.position.set(12.8, 4.5, -1.6);
    this.accentStrength.target.position.set(TEST_STATIONS.strength, 1.1, TEST_Z);
    testG.add(this.accentStrength, this.accentStrength.target);
    this.testLights.push(this.accentStrength);

    this.accentSharpness = new THREE.SpotLight(0x7fc8ff, 230, 16, 0.36, 0.8, 2);
    this.accentSharpness.position.set(16.2, 4.5, -1.6);
    this.accentSharpness.target.position.set(TEST_STATIONS.sharpness, 1.1, TEST_Z);
    testG.add(this.accentSharpness, this.accentSharpness.target);
    this.testLights.push(this.accentSharpness);

    this.testFill = new THREE.PointLight(0x89a6d8, 16, 14, 2);
    this.testFill.position.set(bcx, 3.2, -1.6);
    testG.add(this.testFill);
    this.testLights.push(this.testFill);

    // initial zone state
    this.setZone('room');
    // apply initial mood so the very first frame is already balanced
    this.update(0.016, 0, new THREE.Vector3(0, 1.8, 3.8), { ...DEFAULT_MOOD });
  }

  // -------------------------------------------------------------------------
  setZone(zone: Zone): void {
    this.zone = zone;
    for (const l of this.roomLights) l.visible = zone === 'room';
    for (const l of this.testLights) l.visible = zone === 'test';
  }

  getZone(): Zone {
    return this.zone;
  }

  setQuenchMedium(medium: QuenchMediumId): void {
    const colors: Record<QuenchMediumId, [number, number]> = {
      oil: [0x2a1a0c, 0.1],
      water: [0x15212c, 0.06],
      brine: [0x1d2a26, 0.07],
      polymer: [0x35240f, 0.14],
    };
    const [hex, rough] = colors[medium] ?? colors.oil;
    this.liquidMat.color.setHex(hex);
    this.liquidMat.roughness = rough;
  }

  setGrinderRunning(on: boolean): void {
    this.grindRun = on;
  }

  kickQuench(energy: number): void {
    this.quenchEnergy = Math.max(this.quenchEnergy, clamp(energy, 0, 1.6));
    this.quenchEnergyTarget = this.quenchEnergy;
  }

  // -------------------------------------------------------------------------
  update(dt: number, time: number, cameraPos: THREE.Vector3, target: EnvMood): void {
    this.time = time;
    const k = 1 - Math.exp(-2.4 * Math.max(0.0001, dt));
    this.mood = {
      warm: lerp(this.mood.warm, target.warm, k),
      cool: lerp(this.mood.cool, target.cool, k),
      reveal: lerp(this.mood.reveal, target.reveal, k),
      test: lerp(this.mood.test, target.test, k),
      gold: lerp(this.mood.gold, target.gold, k),
      defeat: lerp(this.mood.defeat, target.defeat, k),
    };
    const m = this.mood;
    const t = time;

    // fire flicker
    const flick = 0.84 + 0.1 * Math.sin(t * 9.3) + 0.06 * Math.sin(t * 23.7 + 1.2) + 0.05 * Math.sin(t * 4.1 + 0.4) + 0.04 * Math.sin(t * 37.0 + 2.0);
    const goldPulse = m.gold * (0.55 + 0.45 * Math.sin(t * 5.2)) + m.gold * 0.25 * Math.sin(t * 11.0 + 0.7);
    const warmK = m.warm * (1 + 0.15 * goldPulse);
    const lampScale = (1 - 0.58 * m.defeat) * (1 + 0.22 * goldPulse);
    this.fireLight.intensity = this.fireBase * warmK * flick;
    this.fireLight.position.set(FORGE.lightX + Math.sin(t * 7.1) * 0.07, FORGE.lightY + Math.sin(t * 5.3) * 0.05, FORGE.lightZ + 0.12);
    this.coalMat.emissiveIntensity = (2.1 + 0.7 * flick) * (0.55 + 0.45 * m.warm);
    this.fireSpriteMat.opacity = clamp01((0.36 + 0.2 * flick) * m.warm + 0.08 * goldPulse);
    this.fireSpriteMat2.opacity = clamp01((0.3 + 0.14 * flick) * m.warm);
    for (const f of this.flames) {
      f.mat.uniforms.uTime.value = t;
      f.mat.uniforms.uIntensity.value = (1.25 + 0.35 * flick) * (0.45 + 0.55 * m.warm) * (1 + 0.35 * goldPulse);
      f.mat.uniforms.uCool.value = clamp01((1 - m.warm) * 0.9 + m.defeat * 0.3);
      // billboard toward the camera around Y, slightly leaning
      const yaw = Math.atan2(cameraPos.x - f.baseX, cameraPos.z - f.baseZ);
      f.mesh.rotation.y = yaw;
      f.mesh.position.x = f.baseX + Math.sin(t * 2.2 + f.seed * 21) * 0.025;
    }

    // moonlight / cool fill
    this.moonLight.intensity = 420 * m.cool * (1 - 0.35 * m.gold) * (1 + 0.22 * m.defeat);
    this.coolFill.intensity = 14 * m.cool * (1 + 0.35 * m.defeat) * (1 - 0.3 * m.gold);
    this.windowMat.color.setRGB(1.05 * Math.min(1.5, m.cool), 1.18 * Math.min(1.5, m.cool), 1.5 * Math.min(1.5, m.cool));
    this.windowHaloMat.opacity = clamp01(0.42 * m.cool + 0.06);

    // practical lamps
    this.anvilKey.intensity = 190 * lampScale * (0.3 + 0.7 * m.warm);
    this.benchSpot.intensity = 120 * lampScale;
    this.warmFill.intensity = 24 * (0.3 + 0.7 * lampScale);
    this.signLight.intensity = (5 + 3.5 * goldPulse) * (1 - 0.5 * m.defeat);
    this.signMat.color.setRGB(1.55 * (1 + 0.16 * goldPulse), 1.35 * (1 + 0.12 * goldPulse), 1.2 * (1 + 0.1 * goldPulse));

    // pedestal mood
    const reveal = clamp01(m.reveal);
    this.revealSpot.intensity = 150 * (0.2 + 0.8 * reveal) + 40 * goldPulse;
    this.rimCool.intensity = 120 * (0.1 + 0.9 * reveal);
    this.rimWarm.intensity = 120 * (0.1 + 0.9 * reveal);
    this.pedestalRingMat.color.setRGB(2.2 * (0.35 + 0.65 * reveal) + goldPulse * 1.4, 1.35 * (0.35 + 0.65 * reveal) + goldPulse * 1.0, 0.5 * (0.3 + 0.7 * reveal) + goldPulse * 0.3);
    this.pedestalFloorRingMat.color.setRGB(1.8 * (0.25 + 0.75 * reveal) + goldPulse * 1.2, 1.1 * (0.25 + 0.75 * reveal) + goldPulse * 0.8, 0.42 * (0.2 + 0.8 * reveal) + goldPulse * 0.2);
    this.pedestalHaloMat.opacity = clamp01(0.08 + 0.24 * reveal + 0.2 * goldPulse);
    for (const mat of this.pedBeams) mat.uniforms.uOpacity.value = 0.05 + 0.42 * reveal + 0.1 * goldPulse;
    for (const mat of this.pedBeams) mat.uniforms.uTime.value = t;

    // window shafts
    for (const mat of this.windowBeams) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uOpacity.value = (0.16 + 0.2 * Math.min(1.3, m.cool)) * (1 - 0.35 * m.defeat * 0.0);
    }
    // test bay mood
    const testK = 0.55 + 0.45 * m.test;
    this.testSpot.intensity = 760 * testK * (1 + 0.1 * goldPulse);
    this.accentKill.intensity = 240 * (0.55 + 0.45 * m.test);
    this.accentStrength.intensity = 200 * (0.55 + 0.45 * m.test);
    this.accentSharpness.intensity = 230 * (0.55 + 0.45 * m.test);
    this.testFill.intensity = 16 * (0.5 + 0.5 * m.test);
    for (const mat of this.testBeams) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uOpacity.value = 0.14 + 0.22 * m.test + 0.08 * m.gold;
    }
    this.testHaloMat.opacity = 0.3 + 0.15 * m.test;
    for (const mat of this.testStrips) mat.color.setRGB(0.9 * (0.7 + 0.3 * m.test), 1.9 * (0.7 + 0.3 * m.test), 2.6 * (0.7 + 0.3 * m.test));

    // quench liquid & grinder
    this.quenchEnergy = Math.max(0, this.quenchEnergy - dt * 0.55);
    const qe = clamp01(this.quenchEnergy);
    this.liquidNormal.offset.x = (Math.sin(t * 0.35) * 0.04 + t * 0.012) % 1;
    this.liquidNormal.offset.y = (t * (0.02 + 0.25 * qe)) % 1;
    (this.liquidMat.normalScale as THREE.Vector2).set(0.4 + qe * 2.4, 0.4 + qe * 2.4);
    this.beltMat.map!.offset.y = (this.beltMat.map!.offset.y + (this.grindRun ? dt * 1.35 : 0)) % 1;
    if (this.grindRun) {
      for (const w of this.grinderWheels) w.rotation.z += dt * 9.5;
    }
    (this.grinderLampMat.color as THREE.Color).setRGB(2.4, 2.6, 2.9);
    // lamp halos subtle shimmer
    for (let i = 0; i < this.ambientSprites.length; i++) {
      const s = this.ambientSprites[i];
      s.mat.opacity = clamp01(s.base * (0.88 + 0.12 * Math.sin(t * 6.0 + i * 1.7)) * lampScale + 0.05 * goldPulse);
    }
    if (this.benchBulbMat) {
      this.benchBulbMat.color.setRGB(3.0 * lampScale + 0.4 * goldPulse, 2.1 * lampScale + 0.3 * goldPulse, 1.25 * lampScale + 0.2 * goldPulse);
    }
    void smoothstep;
    void damp;
  }
}

// small local type alias so the tuple typing above stays readable
type TextureLike = THREE.Texture;
