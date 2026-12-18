import type { ForgeWorldApi, WorldTrigger } from './types';

let current: ForgeWorldApi | null = null;

export function registerWorld(api: ForgeWorldApi | null) {
  current = api;
}

export function isWorldReady() {
  return current !== null;
}

/** 从界面任何位置向 3D 世界发送瞬时演出指令（锤击、淬火、测试等）。 */
export function worldTrigger(event: WorldTrigger) {
  try {
    current?.trigger(event);
  } catch (err) {
    console.warn('[world] trigger failed', err);
  }
}
