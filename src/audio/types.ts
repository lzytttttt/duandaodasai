// ============================================================================
//  锻刀大赛 · 炽刃 — 程序化音频模块公共类型
//  全部声音由 Web Audio API 实时合成，不依赖任何外部音频资源。
// ============================================================================

export type AudioScene =
  | 'silent'
  | 'title'
  | 'cast'
  | 'forge'
  | 'round2'
  | 'reveal'
  | 'finalForge'
  | 'tests'
  | 'judging'
  | 'finale'
  | 'champion'
  | 'defeat';

export type AudioCue =
  // UI
  | 'click'
  | 'hover'
  | 'confirm'
  | 'back'
  | 'select'
  | 'deny'
  | 'timerTick'
  | 'timerUrgent'
  | 'timeUp'
  // 锻造
  | 'hammerPerfect'
  | 'hammerGood'
  | 'hammerMiss'
  | 'quenchOil'
  | 'quenchWater'
  | 'quenchBrine'
  | 'quenchPolymer'
  | 'grindPass'
  | 'assemblyTap'
  | 'polish'
  | 'fireWhoosh'
  | 'steam'
  // 节目效果
  | 'whoosh'
  | 'judgeEnter'
  | 'scoreTick'
  | 'scoreReveal'
  | 'drumroll'
  | 'elimination'
  | 'advance'
  | 'gong'
  | 'suspenseHit'
  | 'revealHit'
  | 'crowdCheer'
  | 'confetti'
  // 测试
  | 'testKill'
  | 'testStrength'
  | 'testSharpness'
  | 'testSuccess'
  | 'testFail'
  // 终局
  | 'fanfare'
  | 'defeatSting';

export interface PlayOptions {
  /** 锤击 / 研磨命中的质量；未提供时由 cue 名决定（如 hammerPerfect → perfect） */
  quality?: 'perfect' | 'good' | 'miss';
  /** 淬火介质 */
  medium?: 'oil' | 'water' | 'brine' | 'polymer';
  /** 测试项目；对 testSuccess / testFail 会改变音色，对测试动作音只做轻微微调 */
  testId?: 'kill' | 'strength' | 'sharpness';
  /** 测试评分 */
  grade?: 'perfect' | 'good' | 'ok' | 'fail';
  /** 延迟（秒，相对调用时刻）；unlock 之前排队的请求按原调用时刻计时 */
  delay?: number;
  /** 相对音效音量 0..1 */
  volume?: number;
}

export interface AudioEngineState {
  unlocked: boolean;
  scene: AudioScene;
}

/** 单例 audio 的对外契约（便于上层做依赖注入与测试替身） */
export interface AudioEngineApi {
  unlock(): void;
  setScene(scene: AudioScene): void;
  play(cue: AudioCue, options?: PlayOptions): void;
  setTension(level: number): void;
  setMusicVolume(v: number): void;
  setSfxVolume(v: number): void;
  setMuted(muted: boolean): void;
  getState(): AudioEngineState;
  dispose(): void;
}

export const AUDIO_SCENES: readonly AudioScene[] = [
  'silent',
  'title',
  'cast',
  'forge',
  'round2',
  'reveal',
  'finalForge',
  'tests',
  'judging',
  'finale',
  'champion',
  'defeat',
];

export const AUDIO_CUES: readonly AudioCue[] = [
  'click',
  'hover',
  'confirm',
  'back',
  'select',
  'deny',
  'timerTick',
  'timerUrgent',
  'timeUp',
  'hammerPerfect',
  'hammerGood',
  'hammerMiss',
  'quenchOil',
  'quenchWater',
  'quenchBrine',
  'quenchPolymer',
  'grindPass',
  'assemblyTap',
  'polish',
  'fireWhoosh',
  'steam',
  'whoosh',
  'judgeEnter',
  'scoreTick',
  'scoreReveal',
  'drumroll',
  'elimination',
  'advance',
  'gong',
  'suspenseHit',
  'revealHit',
  'crowdCheer',
  'confetti',
  'testKill',
  'testStrength',
  'testSharpness',
  'testSuccess',
  'testFail',
  'fanfare',
  'defeatSting',
];
