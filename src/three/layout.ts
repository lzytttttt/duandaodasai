// Shared world layout constants (metres). Used by environment, camera, targets, FX and the orchestrator.

export type Zone = 'room' | 'test';

export const ROOM = {
  xMin: -7.4,
  xMax: 7.0,
  zMin: -6.8,
  zMax: 4.8,
  height: 5.8,
};

export const TEST_BAY = {
  xMin: 8.7,
  xMax: 18.5,
  zMin: -8.2,
  zMax: 2.5,
  height: 5.8,
};

export const ANVIL = {
  x: -1.15,
  z: -1.95,
  stumpH: 0.56,
  topY: 0.95,
  faceX: -1.08,
};

export const FORGE = {
  x: -4.85,
  z: -5.45,
  fireX: -4.85,
  fireY: 1.12,
  fireZ: -5.72,
  /** where a blade hovers while being heated */
  hoverX: -4.72,
  hoverY: 1.34,
  hoverZ: -5.3,
  lightX: -4.6,
  lightY: 1.85,
  lightZ: -4.8,
};

export const QUENCH = {
  x: 1.55,
  z: -2.55,
  liquidY: 0.8,
  rimY: 0.9,
  halfX: 0.78,
  halfZ: 0.33,
};

export const GRINDER = {
  x: 6.15,
  z: -4.55,
  contactX: 6.15,
  contactY: 1.1,
  contactZ: -4.45,
  beltY: 1.3,
};

export const BENCH = {
  x: 4.3,
  topY: 0.95,
  z: -5.72,
  halfX: 1.6,
  halfZ: 0.48,
  restZ: -5.62,
};

export const PEDESTAL = {
  x: 1.25,
  z: 0.75,
  topY: 0.24,
  displayY: 1.46,
};

export const TEST_STAGE_X = 13.45;
export const TEST_Z = -4.3;
export const TEST_PLATFORM_TOP = 0.16;
export const TEST_STATIONS = {
  kill: 11.0,
  strength: 13.45,
  sharpness: 15.9,
} as const;

export const WINDOW = {
  x0: 2.95,
  x1: 5.65,
  y0: 3.05,
  y1: 4.72,
  centerX: 4.3,
  centerY: 3.885,
};

/** Camera framing helper: scale close-up distances with weapon size. */
export function framingScale(bladeLen: number): number {
  return Math.min(1.3, Math.max(0.62, Math.pow(Math.max(0.3, bladeLen) / 0.66, 0.55)));
}
