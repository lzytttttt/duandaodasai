import type {
  BladeResult,
  EpisodeState,
  FinalResult,
  Flaw,
  HandleResult,
  JudgeScore,
  JudgingEvaluation,
  JudgeDef,
  MetricsMap,
  RoundDraft,
  RoundId,
  SmithState,
  TestId,
  TestScore,
} from './types';
import { getTheme } from './data/themes';
import { getWeapon } from './data/weapons';
import { JUDGES } from './data/judges';
import {
  buildBladeResult,
  buildFinalResult,
  buildHandleResult,
  computeTestsAvg,
  round2Total,
  round3Total,
  scoreWithJudges,
} from './scoring';
import { hashSeed, mulberry32, roundTo } from './rng';

function minJudgeScore(scores: JudgeScore[] | undefined): number {
  if (!scores || scores.length === 0) return 0;
  return Math.min(...scores.map((s) => s.score));
}

function playerLabel(score: number): string {
  return score.toFixed(1);
}

function compareCompetitors(
  a: string,
  b: string,
  totals: Record<string, number>,
  judgeScores: Record<string, JudgeScore[]>,
  testAvgs: Record<string, number> | undefined,
  playerId: string,
): number {
  // 返回负数表示 a 排在 b 前面
  const diff = (totals[b] ?? 0) - (totals[a] ?? 0);
  if (Math.abs(diff) > 1e-6) return diff;
  if (testAvgs) {
    const testDiff = (testAvgs[b] ?? 0) - (testAvgs[a] ?? 0);
    if (Math.abs(testDiff) > 1e-6) return testDiff;
  }
  const minA = minJudgeScore(judgeScores[a]);
  const minB = minJudgeScore(judgeScores[b]);
  if (minB !== minA) return minB - minA;
  // 完全同分时，玩家优先晋级（对玩家更友好，也避免“同分淘汰”的挫败感）
  if (a === playerId && b !== playerId) return -1;
  if (b === playerId && a !== playerId) return 1;
  return a.localeCompare(b);
}

function rankIds(
  ids: string[],
  totals: Record<string, number>,
  judgeScores: Record<string, JudgeScore[]>,
  playerId: string,
  testAvgs?: Record<string, number>,
): string[] {
  return [...ids].sort((a, b) => compareCompetitors(a, b, totals, judgeScores, testAvgs, playerId));
}

export function playerBladeSummary(blade: BladeResult): string[] {
  return [
    `钢材：${blade.steelId}`,
    `工艺：${blade.forgeTechIds.length + blade.heatTechIds.length + blade.grindTechIds.length} 项`,
  ];
}

// ---------------------------------------------------------------------------
// 第一回合
// ---------------------------------------------------------------------------
export function buildRound1Outcome(
  episode: EpisodeState,
  draft: RoundDraft,
  themeId: string,
): { blade: BladeResult; evaluation: JudgingEvaluation } {
  const theme = getTheme(themeId);
  const blade = buildBladeResult(draft, theme.id);
  const rng = mulberry32(hashSeed(episode.seed, 'player', 'judge', 1));
  const { scores, avg } = scoreWithJudges(1, blade.metrics, blade.flaws, rng);

  const participants = episode.smiths.filter((s) => s.alive);
  const judgeScores: Record<string, JudgeScore[]> = {};
  const judgeAvg: Record<string, number> = {};
  const metrics: Record<string, MetricsMap> = {};
  const flaws: Record<string, Flaw[]> = {};
  const notes: Record<string, string[]> = {};

  for (const s of participants) {
    if (s.isPlayer) {
      judgeScores[s.id] = scores;
      judgeAvg[s.id] = avg;
      metrics[s.id] = blade.metrics;
      flaws[s.id] = blade.flaws;
      notes[s.id] = [];
    } else if (s.aiPlan) {
      judgeScores[s.id] = s.aiPlan.r1.judgeScores;
      judgeAvg[s.id] = s.aiPlan.r1.judgeAvg;
      metrics[s.id] = s.aiPlan.r1.metrics;
      flaws[s.id] = s.aiPlan.r1.flaws;
      notes[s.id] = s.aiPlan.r1.summary;
    }
  }

  const ids = participants.map((s) => s.id).filter((id) => judgeScores[id]);
  const finalTotals: Record<string, number> = {};
  for (const id of ids) finalTotals[id] = judgeAvg[id];
  const ranking = rankIds(ids, finalTotals, judgeScores, 'player');
  const eliminatedId = ranking[ranking.length - 1];

  const evaluation: JudgingEvaluation = {
    round: 1,
    judgeScores,
    judgeAvg,
    metrics,
    flaws,
    finalTotals,
    ranking,
    eliminatedId,
    notes,
  };
  return { blade, evaluation };
}

// ---------------------------------------------------------------------------
// 第二回合
// ---------------------------------------------------------------------------
export function buildRound2Outcome(
  episode: EpisodeState,
  draft: RoundDraft,
  themeId: string,
  r1Evaluation: JudgingEvaluation | undefined,
): { handle: HandleResult; evaluation: JudgingEvaluation } {
  const theme = getTheme(themeId);
  const handle = buildHandleResult(draft, theme.id);
  const rng = mulberry32(hashSeed(episode.seed, 'player', 'judge', 2));
  const { scores, avg } = scoreWithJudges(2, handle.metrics, handle.flaws, rng);
  const carryRatio = theme.r2CarryRatio;

  const participants = episode.smiths.filter((s) => s.alive);
  const judgeScores: Record<string, JudgeScore[]> = {};
  const judgeAvg: Record<string, number> = {};
  const metrics: Record<string, MetricsMap> = {};
  const flaws: Record<string, Flaw[]> = {};
  const notes: Record<string, string[]> = {};
  const finalTotals: Record<string, number> = {};

  for (const s of participants) {
    if (s.isPlayer) {
      judgeScores[s.id] = scores;
      judgeAvg[s.id] = avg;
      metrics[s.id] = handle.metrics;
      flaws[s.id] = handle.flaws;
      notes[s.id] = [];
      const r1Avg = r1Evaluation?.judgeAvg['player'] ?? avg;
      finalTotals[s.id] = round2Total(avg, r1Avg, carryRatio);
    } else if (s.aiPlan) {
      judgeScores[s.id] = s.aiPlan.r2.judgeScores;
      judgeAvg[s.id] = s.aiPlan.r2.judgeAvg;
      metrics[s.id] = s.aiPlan.r2.metrics;
      flaws[s.id] = s.aiPlan.r2.flaws;
      notes[s.id] = s.aiPlan.r2.summary;
      const r1Avg = r1Evaluation?.judgeAvg[s.id] ?? s.aiPlan.r1.judgeAvg;
      finalTotals[s.id] = round2Total(s.aiPlan.r2.judgeAvg, r1Avg, carryRatio);
    }
  }

  const ids = participants.map((s) => s.id).filter((id) => judgeScores[id]);
  const ranking = rankIds(ids, finalTotals, judgeScores, 'player');
  const eliminatedId = ranking[ranking.length - 1];

  const evaluation: JudgingEvaluation = {
    round: 2,
    judgeScores,
    judgeAvg,
    metrics,
    flaws,
    finalTotals,
    carryRatio,
    ranking,
    eliminatedId,
    notes,
  };
  return { handle, evaluation };
}

// ---------------------------------------------------------------------------
// 决赛：工艺评分 + 三项测试
// ---------------------------------------------------------------------------
export function buildFinalCraft(episode: EpisodeState, draft: RoundDraft, themeId: string): FinalResult {
  return buildFinalResult(draft, episode.weaponId, themeId);
}

export function buildRound3Outcome(
  episode: EpisodeState,
  themeId: string,
  final: FinalResult,
  playerTests: TestScore[],
): JudgingEvaluation {
  void themeId;
  const weapon = getWeapon(episode.weaponId);
  const participants = episode.smiths.filter((s) => s.alive);
  const judgeScores: Record<string, JudgeScore[]> = {};
  const judgeAvg: Record<string, number> = {};
  const metrics: Record<string, MetricsMap> = {};
  const flaws: Record<string, Flaw[]> = {};
  const notes: Record<string, string[]> = {};
  const testScores: Record<string, TestScore[]> = {};
  const testsAvg: Record<string, number> = {};
  const finalTotals: Record<string, number> = {};

  for (const s of participants) {
    if (s.isPlayer) {
      judgeScores[s.id] = final.judgeScores;
      judgeAvg[s.id] = final.judgeAvg;
      metrics[s.id] = final.metrics;
      flaws[s.id] = final.flaws;
      testsAvg[s.id] = computeTestsAvg(playerTests, weapon);
      testScores[s.id] = playerTests;
      notes[s.id] = [];
      finalTotals[s.id] = round3Total(final.judgeAvg, testsAvg[s.id]);
    } else if (s.aiPlan) {
      const p = s.aiPlan.r3;
      judgeScores[s.id] = p.judgeScores;
      judgeAvg[s.id] = p.judgeAvg;
      metrics[s.id] = p.metrics;
      flaws[s.id] = p.flaws;
      testScores[s.id] = p.testScores;
      testsAvg[s.id] = p.testsAvg;
      notes[s.id] = p.summary;
      finalTotals[s.id] = round3Total(p.judgeAvg, p.testsAvg);
    }
  }

  const ids = participants.map((s) => s.id).filter((id) => judgeScores[id]);
  const ranking = rankIds(ids, finalTotals, judgeScores, 'player', testsAvg);
  const winnerId = ranking[0];
  const eliminatedId = ranking[ranking.length - 1];

  return {
    round: 3,
    judgeScores,
    judgeAvg,
    metrics,
    flaws,
    testScores,
    testsAvg,
    testWeights: weapon.testWeights,
    finalTotals,
    ranking,
    winnerId,
    eliminatedId,
    notes,
  };
}

/** 某位选手在评委亮分中的加权构成，用于评审界面展示 */
export function judgeWeightedBreakdown(smithId: string, evaluation: JudgingEvaluation): { judge: JudgeDef; score: number }[] {
  const scores = evaluation.judgeScores[smithId] || [];
  return scores.map((s) => ({
    judge: JUDGES.find((j) => j.id === s.judgeId) || JUDGES[0],
    score: s.score,
  }));
}

export const PRIZE_MONEY = { champion: 10000, runnerUp: 1500, eliminated: 500 } as const;

export function roundLabel(round: RoundId): string {
  return round === 1 ? '第一回合 · 刀身锻造' : round === 2 ? '第二回合 · 刀柄定乾坤' : '决赛 · 终极武器';
}

export function formatScore(n: number | undefined): string {
  return typeof n === 'number' ? n.toFixed(2) : '—';
}

export { playerLabel, roundTo };
