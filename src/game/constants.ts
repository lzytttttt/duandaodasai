import type { RoundId, ShotName, TestId } from './types';

export const TEST_ORDER: TestId[] = ['kill', 'strength', 'sharpness'];

export const SHOT_FOR_TEST: Record<TestId, ShotName> = {
  kill: 'testKill',
  strength: 'testStrength',
  sharpness: 'testSharpness',
};

/** 各步骤基础工时（秒），与 AI 预算模型保持一致 */
export const COSTS = {
  steel: 10,
  forgeBase: 40,
  heatBase: 35,
  grindBase: 30,
  submit: 5,
  handleSelect: 10,
  assemblyBase: 30,
  contourBase: 30,
  finalSteel: 10,
  finalForgeBase: 40,
  finalHeatBase: 35,
  finalGrindBase: 30,
  finalHandleBase: 25,
} as const;

export const ROUND_META: Record<
  RoundId,
  { kicker: string; title: string; subtitle: string; short: string; accent: string }
> = {
  1: {
    kicker: '第一回合',
    title: '刀身锻造',
    subtitle: '选材 · 锻打 · 热处理 · 研磨',
    short: '刀身',
    accent: '#ff8b3d',
  },
  2: {
    kicker: '第二回合',
    title: '刀柄定乾坤',
    subtitle: '护手 · 握柄 · 装配 · 表面处理',
    short: '刀柄',
    accent: '#e8b269',
  },
  3: {
    kicker: '决赛',
    title: '终极武器',
    subtitle: '打造传奇兵器 · 三项实战测试',
    short: '决赛',
    accent: '#ffd27a',
  },
};

export const PRIZES = {
  champion: 10000,
  runnerUp: 1500,
  eliminated: 500,
} as const;

export const STEP_ORDER_R1 = ['steel', 'forge', 'heat', 'grind', 'refine'] as const;
export const STEP_ORDER_R2 = ['handleSelect', 'assembly', 'contour', 'refine'] as const;
export const STEP_ORDER_R3 = ['steel', 'forge', 'heat', 'grind', 'handle', 'refine'] as const;

export const STEP_LABELS: Record<string, string> = {
  steel: '选材',
  forge: '锻打',
  forgeGame: '锻打',
  heat: '热处理',
  heatGame: '热处理',
  grind: '研磨',
  grindGame: '研磨',
  refine: '精修送检',
  handleSelect: '选柄',
  assembly: '装配',
  assemblyGame: '装配',
  contour: '塑形',
  contourGame: '塑形',
  handle: '握柄终饰',
};

export type StepKey = keyof typeof STEP_LABELS;

export function stepIndexFor(round: RoundId, step: string): { index: number; total: number; label: string } {
  let order: readonly string[];
  if (round === 1) order = STEP_ORDER_R1;
  else if (round === 2) order = STEP_ORDER_R2;
  else order = STEP_ORDER_R3;
  const base = step.replace(/Game$/, '');
  let idx = order.indexOf(base);
  if (idx < 0) idx = order.indexOf(step);
  if (idx < 0) idx = 0;
  return { index: idx, total: order.length, label: STEP_LABELS[step] || STEP_LABELS[order[idx]] || '' };
}

export const TIMING_GRADE_LABEL = {
  perfect: '完美',
  good: '不错',
  miss: '失准',
} as const;

export function timingGradeForScore(score: number, thresholds: 'rhythm' | 'precision' | 'rough' = 'rhythm') {
  if (thresholds === 'precision') {
    return score >= 88 ? 'perfect' : score >= 68 ? 'good' : 'miss';
  }
  if (thresholds === 'rough') {
    return score >= 78 ? 'perfect' : score >= 55 ? 'good' : 'miss';
  }
  return score >= 82 ? 'perfect' : score >= 58 ? 'good' : 'miss';
}
