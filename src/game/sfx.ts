import { audio } from '../audio';
import type { AudioCue, PlayOptions } from '../audio';
import type { QuenchMediumId, TestGrade, TimingGrade } from './types';

/** 安全地触发一次性音效（音频尚未解锁时引擎会自行缓存/忽略）。 */
export function sfx(cue: AudioCue, options?: PlayOptions): void {
  try {
    audio.play(cue, options);
  } catch (err) {
    console.warn('[sfx] play failed', cue, err);
  }
}

export const QUENCH_CUE: Record<QuenchMediumId, AudioCue> = {
  oil: 'quenchOil',
  water: 'quenchWater',
  brine: 'quenchBrine',
  polymer: 'quenchPolymer',
};

export const HAMMER_CUE: Record<TimingGrade, AudioCue> = {
  perfect: 'hammerPerfect',
  good: 'hammerGood',
  miss: 'hammerMiss',
};

export function testCue(testId: 'kill' | 'strength' | 'sharpness'): AudioCue {
  return testId === 'kill' ? 'testKill' : testId === 'strength' ? 'testStrength' : 'testSharpness';
}

export function testGradeCue(grade: TestGrade): AudioCue {
  return grade === 'fail' || grade === 'ok' ? 'testFail' : 'testSuccess';
}
