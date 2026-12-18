import type {
  BladeResult,
  EdgeAngle,
  FinalMetric,
  FinalResult,
  Flaw,
  HandleLook,
  HandleResult,
  JudgeScore,
  MetricsMap,
  QuenchMediumId,
  Round1Metric,
  Round2Metric,
  RoundDraft,
  RoundId,
  SteelDef,
  TechniqueCategory,
  TestGrade,
  TestId,
  TestScore,
  ThemeDef,
  TimingGrade,
  WeaponDef,
} from './types';
import { getSteel, getQuench, QUENCH_MAP, STEEL_MAP } from './data/steels';
import { getFinish, getGuard, getHandle } from './data/materials';
import { REFINE_MAP, TECH_MAP } from './data/techniques';
import { getWeapon, WEAPON_MAP, findHandlePackage } from './data/weapons';
import { JUDGES } from './data/judges';
import { getTheme } from './data/themes';
import {
  METRIC_LABELS,
  TEST_LABELS,
  generateJudgeComment,
  gradeFromScore,
  pickTestComment,
} from './commentary';
import type { Rng } from './rng';
import { clamp, roundTo, mulberry32, hashSeed } from './rng';

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------
export const TIMING_SCORE: Record<TimingGrade, number> = { perfect: 100, good: 84, miss: 50 };

export const TIMING_TEST_BONUS: Record<TestId, Record<TimingGrade, number>> = {
  kill: { perfect: 0.95, good: 0.35, miss: -1.3 },
  strength: { perfect: 0.95, good: 0.3, miss: -1.35 },
  sharpness: { perfect: 0.95, good: 0.3, miss: -1.25 },
};

export interface AggregatedBonuses {
  form: number;
  heat: number;
  edge: number;
  pattern: number;
  finish: number;
  fit: number;
  comfort: number;
  strength: number;
  beauty: number;
  style: number;
  craft: number;
  edgeCraft: number;
  handle: number;
  hardness: number;
  toughness: number;
  sharpness: number;
  durability: number;
  balance: number;
  quenchRisk: number;
  negatesWarp: boolean;
  hamon: boolean;
  patternTexture?: BladeResult['patternTexture'];
  lowForgeFlaws: { threshold: number; flaw: 'delam' | 'warp' | 'coldShut' }[];
}

const EMPTY_BONUSES: AggregatedBonuses = {
  form: 0,
  heat: 0,
  edge: 0,
  pattern: 0,
  finish: 0,
  fit: 0,
  comfort: 0,
  strength: 0,
  beauty: 0,
  style: 0,
  craft: 0,
  edgeCraft: 0,
  handle: 0,
  hardness: 0,
  toughness: 0,
  sharpness: 0,
  durability: 0,
  balance: 0,
  quenchRisk: 0,
  negatesWarp: false,
  hamon: false,
  lowForgeFlaws: [],
};

const TEXTURE_PRIORITY: Record<string, number> = {
  hamon: 5,
  twist: 4,
  canister: 3,
  fold: 2,
  damascus: 1,
  plain: 0,
};

export function aggregateBonuses(
  techIds: (string | undefined)[],
  refinementId: string | undefined,
  favoredIds: string[] = [],
): AggregatedBonuses {
  const agg: AggregatedBonuses = {
    ...EMPTY_BONUSES,
    lowForgeFlaws: [],
  };
  const numericKeys = [
    'form',
    'heat',
    'edge',
    'pattern',
    'finish',
    'fit',
    'comfort',
    'strength',
    'beauty',
    'style',
    'craft',
    'edgeCraft',
    'handle',
    'hardness',
    'toughness',
    'sharpness',
    'durability',
    'balance',
    'quenchRisk',
  ] as const;

  let texture: BladeResult['patternTexture'] | undefined;
  const considerTexture = (t: BladeResult['patternTexture'] | undefined) => {
    if (!t) return;
    if (!texture || (TEXTURE_PRIORITY[t] ?? 0) > (TEXTURE_PRIORITY[texture] ?? 0)) texture = t;
  };

  const apply = (bonuses: NonNullable<(typeof TECH_MAP)[string]>['bonuses'], mult: number, isTech: boolean) => {
    for (const key of numericKeys) {
      const raw = bonuses[key];
      if (typeof raw !== 'number') continue;
      let value = raw;
      if (isTech && mult !== 1) {
        // 主题偏好只放大正向工艺收益，不放大风险
        if (key === 'quenchRisk') value = raw;
        else if (raw > 0) value = raw * mult;
      }
      agg[key] += value;
    }
    if (bonuses.negatesWarp) agg.negatesWarp = true;
    if (bonuses.hamon) agg.hamon = true;
    if (bonuses.patternTexture) {
      agg.patternTexture = bonuses.patternTexture;
      considerTexture(bonuses.patternTexture);
    }
    if (bonuses.flawBelowForge) agg.lowForgeFlaws.push(bonuses.flawBelowForge);
  };

  for (const id of techIds) {
    if (!id) continue;
    const tech = TECH_MAP[id];
    if (!tech) continue;
    const favored = favoredIds.includes(id);
    apply(tech.bonuses, favored ? 1.35 : 1, true);
  }

  if (refinementId) {
    const refine = REFINE_MAP[refinementId];
    if (refine) apply(refine.bonuses, 1, false);
  }

  agg.patternTexture = texture;
  return agg;
}

function validTechIds(ids: string[] | undefined, category: TechniqueCategory, max: number): string[] {
  const out: string[] = [];
  for (const id of ids || []) {
    const t = TECH_MAP[id];
    if (t && t.category === category && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

function validRefinement(id: string | undefined, round: RoundId): string | undefined {
  if (!id) return undefined;
  const r = REFINE_MAP[id];
  return r && r.rounds.includes(round) ? id : undefined;
}

function finalizeMetrics<T extends Record<string, number>>(obj: T): T {
  const out: Record<string, number> = {};
  for (const key of Object.keys(obj)) out[key] = roundTo(clamp(obj[key], 0, 100), 1);
  return out as T;
}

// ---------------------------------------------------------------------------
// 瑕疵
// ---------------------------------------------------------------------------
export const FLAW_DEFS: Record<string, Flaw> = {
  crack: {
    id: 'crack',
    label: '淬火裂纹',
    desc: '钢在淬火时承受不住热应力，刀身出现了肉眼可见的裂纹。',
    severity: 3,
  },
  warp: {
    id: 'warp',
    label: '刀身弯曲',
    desc: '淬火后刀身出现了明显弯曲，轮廓与热处理评分受损。',
    severity: 2,
  },
  delam: {
    id: 'delam',
    label: '夹层夹渣',
    desc: '锻合不充分，刀身内部残留夹层，花纹断续并影响结构。',
    severity: 2,
  },
  overheat: {
    id: 'overheat',
    label: '晶粒粗大',
    desc: '入淬温度失控，晶粒粗化，刃口与韧性都打了折扣。',
    severity: 1,
  },
  coldShut: {
    id: 'coldShut',
    label: '锻合不良',
    desc: '锤击不足，刀身局部未能完全锻合，轮廓不够饱满。',
    severity: 1,
  },
  grindFlaw: {
    id: 'grindFlaw',
    label: '刃线不匀',
    desc: '研磨时手不稳，刃线出现波浪，刃口与完成度受损。',
    severity: 1,
  },
  loose_guard: {
    id: 'loose_guard',
    label: '护手松动',
    desc: '装配对位偏差过大，护手与刀身之间存在明显缝隙。',
    severity: 2,
  },
  rough_grip: {
    id: 'rough_grip',
    label: '握柄毛糙',
    desc: '塑形打磨不到位，握柄轮廓不对称、手感粗糙。',
    severity: 1,
  },
};

export function flawOf(id: string): Flaw {
  return FLAW_DEFS[id] || { id, label: id, desc: '', severity: 1 };
}

interface BladeFlags {
  crack: boolean;
  warp: boolean;
  delam: boolean;
  overheat: boolean;
  coldShut: boolean;
  grindFlaw: boolean;
}

interface FlagInput {
  steel: SteelDef;
  mediumRisk: number;
  timing: TimingGrade;
  forgeGame: number;
  grindGame: number;
  bonuses: AggregatedBonuses;
}

function deriveBladeFlags(input: FlagInput): BladeFlags {
  const { steel, mediumRisk, timing, forgeGame, grindGame, bonuses } = input;
  const risk = steel.quenchRisk + mediumRisk + bonuses.quenchRisk + (timing === 'miss' ? 2 : 0);
  const crack = risk >= 5;
  let warp = !crack && risk >= 4;
  let delam = false;
  let extraColdShut = false;
  for (const low of bonuses.lowForgeFlaws) {
    if (forgeGame < low.threshold) {
      if (low.flaw === 'delam') delam = true;
      else if (low.flaw === 'warp') {
        if (!crack) warp = true;
      } else if (low.flaw === 'coldShut') extraColdShut = true;
    }
  }
  if (warp && bonuses.negatesWarp) warp = false;
  const overheat = timing === 'miss' && !crack;
  const coldShut = extraColdShut || forgeGame < 42;
  const grindFlaw = grindGame < 38;
  return { crack, warp, delam, overheat, coldShut, grindFlaw };
}

function flagsToFlaws(f: BladeFlags): Flaw[] {
  const list: Flaw[] = [];
  if (f.crack) list.push(flawOf('crack'));
  if (f.warp) list.push(flawOf('warp'));
  if (f.delam) list.push(flawOf('delam'));
  if (f.overheat) list.push(flawOf('overheat'));
  if (f.coldShut) list.push(flawOf('coldShut'));
  if (f.grindFlaw) list.push(flawOf('grindFlaw'));
  return list;
}

// ---------------------------------------------------------------------------
// 刀身指标（第一回合与决赛共用）
// ---------------------------------------------------------------------------
function rawFormMetric(
  steel: SteelDef,
  forgeGame: number,
  bonuses: AggregatedBonuses,
  flags: BladeFlags,
): number {
  let v = 20 + 0.62 * forgeGame + 0.12 * steel.stats.forge + 0.05 * steel.stats.toughness + bonuses.form;
  if (flags.crack) v -= 12;
  if (flags.warp) v -= 12;
  if (flags.delam) v -= 8;
  if (flags.coldShut) v -= 8;
  return v;
}

function rawHeatMetric(
  steel: SteelDef,
  mediumHardness: number,
  mediumToughness: number,
  timing: TimingGrade,
  bonuses: AggregatedBonuses,
  flags: BladeFlags,
  flawScale: number,
): number {
  let v =
    15 +
    0.58 * TIMING_SCORE[timing] +
    0.1 * steel.stats.hardness +
    bonuses.heat +
    (mediumHardness + mediumToughness) * 0.3;
  v -= flawScale * (flags.crack ? 30 : 0);
  v -= flawScale * (flags.warp ? 8 : 0);
  v -= flawScale * (flags.delam ? 10 : 0);
  v -= flawScale * (flags.overheat ? 8 : 0);
  if (flags.coldShut) v -= 3;
  if (flags.grindFlaw) v -= 1;
  return v;
}

function angleEdgeAdjust(angle: EdgeAngle): number {
  return angle === 17 ? 3 : angle === 25 ? -2 : 0;
}

function rawEdgeMetric(
  steel: SteelDef,
  mediumEdge: number,
  timing: TimingGrade,
  grindGame: number,
  edgeAngle: EdgeAngle,
  bonuses: AggregatedBonuses,
  flags: BladeFlags,
): number {
  let v =
    12 +
    0.56 * grindGame +
    0.1 * steel.stats.edge +
    0.06 * TIMING_SCORE[timing] +
    0.05 * (steel.stats.hardness + bonuses.hardness) +
    angleEdgeAdjust(edgeAngle) +
    mediumEdge * 0.6 +
    bonuses.edge * 0.55 +
    bonuses.edgeCraft * 0.5;
  if (flags.crack) v -= 22;
  if (flags.warp) v -= 2;
  if (flags.delam) v -= 8;
  if (flags.overheat) v -= 4;
  if (flags.grindFlaw) v -= 10;
  if (flags.coldShut) v -= 2;
  return v;
}

function rawPatternMetric(
  steel: SteelDef,
  forgeGame: number,
  grindGame: number,
  bonuses: AggregatedBonuses,
  flags: BladeFlags,
): number {
  let v = 15 + 0.32 * steel.stats.pattern + bonuses.pattern + 0.1 * forgeGame + 0.05 * grindGame;
  if (flags.crack) v -= 12;
  if (flags.warp) v -= 3;
  if (flags.delam) v -= 12;
  if (flags.overheat) v -= 3;
  if (flags.coldShut) v -= 2;
  if (flags.grindFlaw) v -= 2;
  return v;
}

function rawFinishMetric(
  steel: SteelDef,
  grindGame: number,
  patternWithTheme: number,
  bonuses: AggregatedBonuses,
  flags: BladeFlags,
): number {
  void steel;
  let v = 18 + 0.52 * grindGame + 0.18 * patternWithTheme + bonuses.finish;
  if (flags.crack) v -= 20;
  if (flags.warp) v -= 6;
  if (flags.delam) v -= 8;
  if (flags.overheat) v -= 2;
  if (flags.coldShut) v -= 4;
  if (flags.grindFlaw) v -= 10;
  return v;
}

function rawHardness(
  steel: SteelDef,
  mediumHardness: number,
  timing: TimingGrade,
  bonuses: AggregatedBonuses,
  flags: BladeFlags,
): number {
  let v =
    steel.stats.hardness * 0.55 + 20 + 0.12 * TIMING_SCORE[timing] + mediumHardness + bonuses.hardness;
  if (flags.crack) v -= 10;
  if (flags.overheat) v -= 4;
  return clamp(v, 0, 100);
}

function rawToughness(
  steel: SteelDef,
  mediumToughness: number,
  timing: TimingGrade,
  bonuses: AggregatedBonuses,
  flags: BladeFlags,
): number {
  let v =
    steel.stats.toughness * 0.55 + 18 + 0.12 * TIMING_SCORE[timing] + mediumToughness + bonuses.toughness;
  if (flags.crack) v -= 38;
  if (flags.warp) v -= 6;
  if (flags.delam) v -= 16;
  if (flags.overheat) v -= 12;
  if (flags.coldShut) v -= 14;
  return clamp(v, 0, 100);
}

function resolvePatternTexture(steel: SteelDef, bonuses: AggregatedBonuses): BladeResult['patternTexture'] {
  if (bonuses.hamon) return 'hamon';
  if (bonuses.patternTexture) return bonuses.patternTexture;
  if (steel.id === 'damascus_billet') return 'damascus';
  if (steel.id === 'mystery_canister') return 'canister';
  return 'plain';
}

// ---------------------------------------------------------------------------
// 第一回合：刀身
// ---------------------------------------------------------------------------
export function buildBladeResult(draft: RoundDraft, themeId: string): BladeResult {
  const theme = getTheme(themeId);
  const steel = getSteel(draft.steelId || '1080');
  const medium = getQuench(draft.quenchMedium || 'oil');
  const forgeTechIds = validTechIds(draft.forgeTechIds, 'forge', 2);
  const heatTechIds = validTechIds(draft.heatTechIds, 'heat', 2);
  const grindTechIds = validTechIds(draft.grindTechIds, 'grind', 2);
  const refinementId = validRefinement(draft.refinementId, 1);
  const bonuses = aggregateBonuses(
    [...forgeTechIds, ...heatTechIds, ...grindTechIds],
    refinementId,
    theme.favoredTechIds,
  );
  const forgeGame = clamp(draft.forgeGame ?? 52, 0, 100);
  const grindGame = clamp(draft.grindGame ?? 52, 0, 100);
  const timing: TimingGrade = draft.heatTiming || 'good';
  const edgeAngle: EdgeAngle = draft.edgeAngle || 20;
  const flags = deriveBladeFlags({
    steel,
    mediumRisk: medium.risk,
    timing,
    forgeGame,
    grindGame,
    bonuses,
  });
  const flaws = flagsToFlaws(flags);
  const mb = theme.metricBonus;
  const rawPattern = rawPatternMetric(steel, forgeGame, grindGame, bonuses, flags);
  const pattern = clamp(rawPattern + 0.6 * bonuses.craft + (mb.pattern ?? 0), 0, 100);
  const finish = clamp(
    rawFinishMetric(steel, grindGame, pattern, bonuses, flags) + 0.35 * bonuses.craft + (mb.finish ?? 0),
    0,
    100,
  );
  const form = clamp(rawFormMetric(steel, forgeGame, bonuses, flags) + (mb.form ?? 0), 0, 100);
  const heat = clamp(
    rawHeatMetric(
      steel,
      medium.hardness,
      medium.toughness,
      timing,
      bonuses,
      flags,
      theme.heatFlawScale,
    ) + (mb.heat ?? 0),
    0,
    100,
  );
  const edge = clamp(rawEdgeMetric(steel, medium.edge, timing, grindGame, edgeAngle, bonuses, flags) + (mb.edge ?? 0), 0, 100);

  const metrics = finalizeMetrics<Record<Round1Metric, number>>({ form, heat, edge, pattern, finish });
  const hardness = roundTo(rawHardness(steel, medium.hardness, timing, bonuses, flags), 1);
  const toughness = roundTo(rawToughness(steel, medium.toughness, timing, bonuses, flags), 1);
  const sharpness = roundTo(
    clamp(edge + bonuses.sharpness - (flags.crack ? 15 : 0) - (flags.grindFlaw ? 5 : 0) - (flags.warp ? 3 : 0), 0, 100),
    1,
  );
  const patternTexture = resolvePatternTexture(steel, bonuses);

  return {
    steelId: steel.id,
    forgeTechIds,
    heatTechIds,
    grindTechIds,
    quenchMedium: (draft.quenchMedium && QUENCH_MAP[draft.quenchMedium] ? draft.quenchMedium : 'oil') as QuenchMediumId,
    edgeAngle,
    heatTiming: timing,
    forgeGame: roundTo(forgeGame, 1),
    heatGame: TIMING_SCORE[timing],
    grindGame: roundTo(grindGame, 1),
    refinementId,
    metrics,
    flaws,
    attrs: {
      hardness,
      toughness,
      sharpness,
      pattern: metrics.pattern,
      finish: metrics.finish,
    },
    patternTexture,
    hasHamon: bonuses.hamon,
    steelTint: steel.swatch,
  };
}

// ---------------------------------------------------------------------------
// 第二回合：刀柄
// ---------------------------------------------------------------------------
export function buildHandleResult(draft: RoundDraft, themeId: string): HandleResult {
  const theme = getTheme(themeId);
  const guard = getGuard(draft.guardId || 'brass_guard');
  const handle = getHandle(draft.handleId || 'walnut');
  const finish = getFinish(draft.finishId || 'wax');
  const assemblyTechId = validTechIds([draft.assemblyTechId || ''], 'assembly', 1)[0];
  const refinementId = validRefinement(draft.refinementId, 2);
  const bonuses = aggregateBonuses(assemblyTechId ? [assemblyTechId] : [], refinementId, []);
  const assemblyGame = clamp(draft.assemblyGame ?? 52, 0, 100);
  const contourGame = clamp(draft.contourGame ?? 52, 0, 100);
  const g = guard.stats;
  const h = handle.stats;
  const f = finish.stats;

  const looseGuard = assemblyGame < 52 || (assemblyTechId === 'hidden_tang' && assemblyGame < 66);
  const roughGrip = contourGame < 45;
  const flaws: Flaw[] = [];
  if (looseGuard) flaws.push(flawOf('loose_guard'));
  if (roughGrip) flaws.push(flawOf('rough_grip'));

  const b = theme.r2MetricBonus;
  const fit = clamp(
    14 +
      0.5 * assemblyGame +
      0.18 * g.fit +
      0.12 * h.durability +
      0.25 * f.durability +
      bonuses.fit -
      (looseGuard ? 18 : 0) -
      (roughGrip ? 4 : 0) +
      (b.fit ?? 0),
    0,
    100,
  );
  const comfort = clamp(
    12 +
      0.46 * contourGame +
      0.22 * h.comfort +
      0.14 * h.grip +
      0.08 * g.fit +
      0.45 * f.comfort +
      bonuses.comfort -
      (roughGrip ? 10 : 0) -
      (looseGuard ? 4 : 0) +
      (b.comfort ?? 0),
    0,
    100,
  );
  const strength = clamp(
    8 +
      0.46 * assemblyGame +
      0.24 * g.strength +
      0.2 * h.durability +
      0.35 * f.durability +
      bonuses.strength -
      (looseGuard ? 20 : 0) +
      (b.strength ?? 0),
    0,
    100,
  );
  const beauty = clamp(
    12 +
      0.4 * contourGame +
      0.25 * h.beauty +
      0.14 * g.beauty +
      0.55 * f.beauty +
      bonuses.beauty -
      (roughGrip ? 8 : 0) -
      (looseGuard ? 6 : 0) +
      (b.beauty ?? 0),
    0,
    100,
  );
  const metrics = finalizeMetrics<Record<Round2Metric, number>>({ fit, comfort, strength, beauty });

  const balance = roundTo(
    clamp(
      20 +
        0.32 * contourGame +
        0.18 * h.grip +
        0.15 * g.fit +
        0.12 * h.durability +
        bonuses.balance +
        0.2 * f.comfort +
        0.18 * f.grip -
        (roughGrip ? 6 : 0) -
        (looseGuard ? 8 : 0),
      0,
      100,
    ),
    1,
  );

  const look: HandleLook = {
    guardId: guard.id,
    handleId: handle.id,
    guardColor: guard.swatch,
    handleColor: handle.swatch,
    finishStyle: finish.style,
  };

  return {
    guardId: guard.id,
    handleId: handle.id,
    finishId: finish.id,
    assemblyTechId,
    refinementId,
    assemblyGame: roundTo(assemblyGame, 1),
    contourGame: roundTo(contourGame, 1),
    metrics,
    flaws,
    attrs: {
      comfort: roundTo(comfort, 1),
      strength: roundTo(strength, 1),
      beauty: roundTo(beauty, 1),
      balance,
    },
    look,
  };
}

// ---------------------------------------------------------------------------
// 评委亮分
// ---------------------------------------------------------------------------
export interface ScoreOptions {
  jitter?: number;
  weaponName?: string;
}

export function scoreWithJudges(
  round: RoundId,
  metrics: MetricsMap,
  flaws: Flaw[],
  rng: Rng,
  options: ScoreOptions = {},
): { scores: JudgeScore[]; avg: number } {
  const scores: JudgeScore[] = JUDGES.map((judge) => {
    const weights = judge.weights[round] as Record<string, number>;
    let weighted = 0;
    let weightSum = 0;
    for (const key of Object.keys(weights)) {
      weighted += (metrics[key as keyof MetricsMap] ?? 55) * weights[key];
      weightSum += weights[key];
    }
    const normalized = weightSum > 0 ? weighted / weightSum : 60;
    const jitter = options.jitter ? (rng() - 0.5) * 2 * options.jitter : 0;
    const score = roundTo(clamp(normalized / 10 + jitter, 1, 10), 1);
    const comment = generateJudgeComment(judge.id, round, metrics, score, rng, {
      flaws,
      weaponName: options.weaponName,
    });
    return { judgeId: judge.id, score, comment };
  });
  const avg = roundTo(scores.reduce((sum, s) => sum + s.score, 0) / scores.length, 2);
  return { scores, avg };
}

export function round2Total(judgeAvgR2: number, judgeAvgR1: number, carryRatio: number): number {
  return roundTo((1 - carryRatio) * judgeAvgR2 + carryRatio * judgeAvgR1, 2);
}

export function round3Total(judgeAvg: number, testsAvg: number): number {
  return roundTo(0.4 * judgeAvg + 0.6 * testsAvg, 2);
}

// ---------------------------------------------------------------------------
// 决赛：终极武器
// ---------------------------------------------------------------------------
export function buildFinalResult(draft: RoundDraft, weaponId: string, themeId: string): FinalResult {
  const weaponDef = getWeapon(weaponId);
  const theme = getTheme(themeId);
  const fallbackSteel = weaponDef.idealSteelIds[0] || '1080';
  const chosenSteel = draft.steelId && STEEL_MAP[draft.steelId] ? draft.steelId : fallbackSteel;
  const steel = getSteel(chosenSteel);
  const medium = getQuench(draft.quenchMedium || 'oil');
  const forgeTechIds = validTechIds(draft.forgeTechIds, 'forge', 2);
  const heatTechIds = validTechIds(draft.heatTechIds, 'heat', 2);
  const grindTechIds = validTechIds(draft.grindTechIds, 'grind', 2);
  const refinementId = validRefinement(draft.refinementId, 3);
  const handlePackage = findHandlePackage(weaponDef.id, draft.handlePackageId);
  const edgeAngle: EdgeAngle = draft.edgeAngle || 20;
  const bonuses = aggregateBonuses(
    [...forgeTechIds, ...heatTechIds, ...grindTechIds],
    refinementId,
    theme.favoredTechIds,
  );
  const forgeGame = clamp(draft.forgeGame ?? 52, 0, 100);
  const grindGame = clamp(draft.grindGame ?? 52, 0, 100);
  const timing: TimingGrade = draft.heatTiming || 'good';

  const flags = deriveBladeFlags({
    steel,
    mediumRisk: medium.risk,
    timing,
    forgeGame,
    grindGame,
    bonuses,
  });
  const flaws = flagsToFlaws(flags);

  // 形制契合度
  let fit = 0;
  if (weaponDef.idealSteelIds.includes(steel.id)) fit += 0.25;
  const selectedTechs = [...new Set([...forgeTechIds, ...heatTechIds, ...grindTechIds])];
  const idealHits = selectedTechs.filter((id) => weaponDef.idealTechIds.includes(id)).slice(0, 2).length;
  fit += idealHits * 0.15;
  fit += handlePackage.styleFit * 0.3;
  if (edgeAngle === weaponDef.idealEdgeAngle) fit += 0.15;
  const styleFit = clamp(fit, 0, 1);

  const mb = theme.metricBonus;
  const rawPattern = rawPatternMetric(steel, forgeGame, grindGame, bonuses, flags);
  const pattern = clamp(rawPattern + 0.5 * (mb.pattern ?? 0), 0, 100);
  const finish = clamp(
    rawFinishMetric(steel, grindGame, pattern, bonuses, flags) + (mb.finish ?? 0),
    0,
    100,
  );
  const craft = clamp(0.55 * pattern + 0.45 * finish + 0.8 * bonuses.craft, 0, 100);
  const heat = clamp(
    rawHeatMetric(
      steel,
      medium.hardness,
      medium.toughness,
      timing,
      bonuses,
      flags,
      theme.heatFlawScale,
    ) + (mb.heat ?? 0),
    0,
    100,
  );
  const edgeCraft = clamp(
    rawEdgeMetric(steel, medium.edge, timing, grindGame, edgeAngle, bonuses, flags) + 0.5 * (mb.edge ?? 0),
    0,
    100,
  );

  let styleValue =
    18 +
    0.34 * forgeGame +
    0.12 * steel.stats.forge +
    34 * styleFit +
    bonuses.style +
    0.4 * bonuses.form;
  if (flags.crack) styleValue -= 28;
  if (flags.warp) styleValue -= 12;
  if (flags.delam) styleValue -= 10;
  if (flags.coldShut) styleValue -= 6;
  const style = clamp(styleValue, 0, 100);

  const hp = handlePackage.stats;
  const handleValue = clamp(
    0.34 * hp.comfort +
      0.3 * hp.strength +
      0.22 * hp.beauty +
      0.14 * hp.balance +
      bonuses.handle +
      0.25 * bonuses.comfort +
      0.15 * bonuses.beauty +
      0.2 * bonuses.balance -
      (flags.crack ? 4 : 0),
    0,
    100,
  );

  const metrics = finalizeMetrics<Record<FinalMetric, number>>({
    style,
    craft,
    heat,
    edgeCraft,
    handle: handleValue,
  });

  const hardness = roundTo(rawHardness(steel, medium.hardness, timing, bonuses, flags), 1);
  const baseToughness = rawToughness(steel, medium.toughness, timing, bonuses, flags);
  const angleToughAdj = edgeAngle === 17 ? -5 : edgeAngle === 25 ? 6 : 0;
  let durabilityRaw =
    steel.stats.toughness * 0.42 +
    22 +
    0.2 * heat +
    0.15 * hp.strength +
    0.4 * bonuses.toughness +
    bonuses.durability +
    0.15 * bonuses.strength +
    angleToughAdj;
  if (flags.crack) durabilityRaw -= 34;
  if (flags.warp) durabilityRaw -= 8;
  if (flags.delam) durabilityRaw -= 12;
  if (flags.coldShut) durabilityRaw -= 10;
  if (flags.overheat) durabilityRaw -= 6;
  // 基础韧性较低的钢材（如 1095）在强度测试中也会吃亏
  const durability = roundTo(clamp(durabilityRaw + (baseToughness - 68) * 0.18, 0, 100), 1);
  const sharpness = roundTo(
    clamp(
      edgeCraft +
        bonuses.sharpness -
        (flags.crack ? 18 : 0) -
        (flags.warp ? 3 : 0) -
        (flags.grindFlaw ? 6 : 0),
      0,
      100,
    ),
    1,
  );
  const balance = roundTo(
    clamp(
      hp.balance * 0.9 +
        6 +
        bonuses.balance +
        0.15 * bonuses.comfort -
        (flags.warp ? 10 : 0) -
        (flags.crack ? 12 : 0),
      0,
      100,
    ),
    1,
  );

  const patternTexture = resolvePatternTexture(steel, bonuses);
  const look = {
    patternTexture,
    hasHamon: bonuses.hamon,
    steelTint: steel.swatch,
    handle: {
      guardId: handlePackage.id,
      handleId: handlePackage.id,
      guardColor: handlePackage.guardColor,
      handleColor: handlePackage.handleColor,
      finishStyle: handlePackage.finishStyle,
    } satisfies HandleLook,
  };

  const rng = mulberry32(hashSeed('final-judges', weaponDef.id, steel.id, handlePackage.id, metrics.craft));
  const { scores, avg } = scoreWithJudges(3, metrics, flaws, rng, { weaponName: weaponDef.name });

  return {
    weaponId: weaponDef.id,
    steelId: steel.id,
    forgeTechIds,
    heatTechIds,
    grindTechIds,
    handlePackageId: handlePackage.id,
    refinementId,
    quenchMedium: (draft.quenchMedium && QUENCH_MAP[draft.quenchMedium] ? draft.quenchMedium : 'oil') as QuenchMediumId,
    edgeAngle,
    heatTiming: timing,
    forgeGame: roundTo(forgeGame, 1),
    heatGame: TIMING_SCORE[timing],
    grindGame: roundTo(grindGame, 1),
    metrics,
    styleFit: roundTo(styleFit, 2),
    flaws,
    attrs: {
      hardness,
      toughness: roundTo(baseToughness, 1),
      sharpness,
      durability,
      balance,
      beauty: metrics.craft,
      style: metrics.style,
    },
    look,
    judgeScores: scores,
    judgeAvg: avg,
  };
}

// ---------------------------------------------------------------------------
// 决赛：三项实战测试
// ---------------------------------------------------------------------------
export function computeTestScore(
  testId: TestId,
  final: FinalResult,
  weapon: WeaponDef,
  timing: TimingGrade,
  rng: Rng,
): TestScore {
  const a = final.attrs;
  let base: number;
  if (testId === 'kill') {
    base = 1.0 + 0.045 * a.sharpness + 0.018 * a.balance + 0.012 * a.style;
  } else if (testId === 'strength') {
    base = 0.8 + 0.055 * a.durability + 0.018 * a.balance + 0.01 * a.style;
  } else {
    base = 1.0 + 0.048 * a.sharpness + 0.018 * a.balance + 0.012 * final.metrics.craft;
  }
  const score = roundTo(clamp(base + TIMING_TEST_BONUS[testId][timing], 0, 10), 1);
  const grade: TestGrade = gradeFromScore(score);
  return {
    testId,
    score,
    grade,
    timing,
    title: weapon.tests[testId].name,
    comment: pickTestComment(testId, grade, rng),
    resultLabel: TEST_LABELS[testId][grade],
  };
}

export function computeTestsAvg(testScores: TestScore[], weapon: WeaponDef): number {
  const byId = new Map(testScores.map((t) => [t.testId, t]));
  let sum = 0;
  let weight = 0;
  for (const id of ['kill', 'strength', 'sharpness'] as TestId[]) {
    const t = byId.get(id);
    if (!t) continue;
    const w = weapon.testWeights[id];
    sum += t.score * w;
    weight += w;
  }
  return roundTo(weight > 0 ? sum / weight : 0, 2);
}

// ---------------------------------------------------------------------------
// 展示辅助
// ---------------------------------------------------------------------------
export const ROUND_METRIC_LABEL_KEYS: Record<RoundId, string[]> = {
  1: ['form', 'heat', 'edge', 'pattern', 'finish'],
  2: ['fit', 'comfort', 'strength', 'beauty'],
  3: ['style', 'craft', 'heat', 'edgeCraft', 'handle'],
};

export function metricLabel(key: string): string {
  return METRIC_LABELS[key] || key;
}

/** 为 AI 构造一份合理的“刀身结果”，以便统一走评分公式 */
export interface AiBladeDraftInput {
  steelId: string;
  forgeTechIds: string[];
  heatTechIds: string[];
  grindTechIds: string[];
  quenchMedium: QuenchMediumId;
  edgeAngle: EdgeAngle;
  heatTiming: TimingGrade;
  forgeGame: number;
  grindGame: number;
  refinementId?: string;
}

export function bladeResultFromDraft(input: AiBladeDraftInput, theme: ThemeDef): BladeResult {
  const draft: RoundDraft = {
    steelId: input.steelId,
    forgeTechIds: input.forgeTechIds,
    heatTechIds: input.heatTechIds,
    grindTechIds: input.grindTechIds,
    quenchMedium: input.quenchMedium,
    edgeAngle: input.edgeAngle,
    heatTiming: input.heatTiming,
    forgeGame: input.forgeGame,
    grindGame: input.grindGame,
    refinementId: input.refinementId,
  };
  return buildBladeResult(draft, theme.id);
}

/** 判断某位选手是否在给定轮次中胜出/淘汰时使用的确定性排序 */
export function compareScores(a: number, b: number): number {
  return b - a;
}

export function getWeaponDef(id: string | undefined): WeaponDef {
  return (id && WEAPON_MAP[id]) || getWeapon('bowie');
}

/** 生成给 AI 使用的随机数（独立流） */
export function aiRng(seedParts: (string | number)[]): Rng {
  return mulberry32(hashSeed(...seedParts));
}
