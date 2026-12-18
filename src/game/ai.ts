import type {
  AiFinalPlan,
  AiPlan,
  AiRoundPlan,
  DifficultyDef,
  EdgeAngle,
  OpponentDef,
  QuenchMediumId,
  RoundDraft,
  RoundId,
  SmithSkill,
  TechniqueCategory,
  ThemeDef,
  TimingGrade,
  WeaponDef,
} from './types';
import { STEELS } from './data/steels';
import { FINISHES, GUARDS, HANDLES } from './data/materials';
import {
  ASSEMBLY_TECHS,
  FORGE_TECHS,
  GRIND_TECHS,
  HEAT_TECHS,
  REFINE_MAP,
} from './data/techniques';
import { computeTestsAvg, computeTestScore, scoreWithJudges, buildBladeResult, buildHandleResult, buildFinalResult } from './scoring';
import type { Rng } from './rng';
import { clamp, pickOne, randInt, randRange, weightedPick } from './rng';

export const AI_TASKS: Record<RoundId, { thresholds: number[]; labels: string[] }> = {
  1: {
    thresholds: [0, 0.14, 0.48, 0.76, 0.92, 1],
    labels: ['研究钢材', '锻打刀身', '热处理', '研磨开刃', '最终检查', '已提交'],
  },
  2: {
    thresholds: [0, 0.16, 0.48, 0.76, 0.92, 1],
    labels: ['挑选护手与柄材', '装配对位', '握柄塑形', '表面处理', '最终检查', '已提交'],
  },
  3: {
    thresholds: [0, 0.14, 0.44, 0.68, 0.85, 1],
    labels: ['审图定策', '锻造成型', '热处理', '刃口精研', '握柄终饰', '已提交'],
  },
};

export interface AiPlanContext {
  def: OpponentDef;
  skills: SmithSkill;
  difficulty: DifficultyDef;
  theme: ThemeDef;
  weapon: WeaponDef;
  rng: Rng;
  timers: { r1: number; r2: number; r3: number };
}

interface WeightedId {
  item: string;
  weight: number;
}

function noise(rng: Rng, jitter: number): number {
  return (rng() + rng() - 1) * jitter;
}

function perfForge(rng: Rng, skills: SmithSkill, jitter: number): number {
  return clamp(28 + 0.68 * skills.forge + noise(rng, jitter), 15, 97);
}

function perfGrind(rng: Rng, skills: SmithSkill, jitter: number): number {
  return clamp(26 + 0.66 * skills.edge + 0.08 * (skills.finish - 50) + noise(rng, jitter), 15, 97);
}

function perfAssembly(rng: Rng, skills: SmithSkill, jitter: number): number {
  return clamp(25 + 0.68 * skills.handle + 0.08 * (skills.finish - 50) + noise(rng, jitter), 15, 97);
}

function perfContour(rng: Rng, skills: SmithSkill, jitter: number): number {
  return clamp(26 + 0.62 * skills.handle + 0.1 * skills.finish + noise(rng, jitter), 15, 97);
}

function aiHeatTiming(rng: Rng, skills: SmithSkill): TimingGrade {
  const roll = skills.heat + (rng() - 0.5) * 36;
  if (roll >= 76) return 'perfect';
  if (roll >= 44) return 'good';
  return 'miss';
}

function desiredCount(rng: Rng, skill: number, base2: number): number {
  const p2 = clamp(base2 + (skill - 45) * 0.006, 0.15, 0.85);
  if (rng() < p2) return 2;
  if (rng() < 0.82) return 1;
  return 0;
}

function pickTechIds(rng: Rng, weights: WeightedId[], count: number): string[] {
  const pool = weights.map((w) => ({ ...w, weight: Math.max(0.02, w.weight) }));
  const picked: string[] = [];
  while (picked.length < count && pool.length > 0) {
    const id = weightedPick(rng, pool);
    picked.push(id);
    const index = pool.findIndex((p) => p.item === id);
    if (index >= 0) pool.splice(index, 1);
  }
  return picked;
}

function pickTiming(rng: Rng, skills: SmithSkill, testId: 'kill' | 'strength' | 'sharpness'): TimingGrade {
  const base =
    testId === 'kill'
      ? skills.edge * 0.55 + skills.handle * 0.45
      : testId === 'strength'
        ? skills.heat * 0.55 + skills.forge * 0.45
        : skills.edge * 0.65 + skills.finish * 0.35;
  const roll = base + (rng() - 0.5) * 42;
  if (roll >= 73) return 'perfect';
  if (roll >= 42) return 'good';
  return 'miss';
}

function techTime(id: string): number {
  return (
    [...FORGE_TECHS, ...HEAT_TECHS, ...GRIND_TECHS, ...ASSEMBLY_TECHS].find((t) => t.id === id)?.timeCost || 0
  );
}

function refineTime(id: string | undefined): number {
  return id ? REFINE_MAP[id]?.timeCost || 0 : 0;
}

// ---------------------------------------------------------------------------
// 选材与工艺偏好
// ---------------------------------------------------------------------------
function weighSteelR1(ctx: AiPlanContext): string {
  const { def, skills, theme, rng } = ctx;
  const lowHeat = clamp((58 - skills.heat) / 10, 0, 2.5);
  return weightedPick(
    rng,
    STEELS.map((steel) => {
      let w = 0.8;
      if (def.preferredSteelIds.includes(steel.id)) w += 2.2;
      if (theme.id === 'pattern') w += Math.max(0, steel.stats.pattern - 55) * 0.045;
      if (theme.id === 'heat' && ['w2', 'o1', '1095'].includes(steel.id)) w += 0.8;
      w += (steel.stats.hardness - 70) * 0.012 * clamp((skills.heat - 50) / 10, -2, 2);
      w -= steel.quenchRisk * lowHeat * 0.35;
      return { item: steel.id, weight: Math.max(0.25, w) };
    }),
  );
}

function weighSteelR3(ctx: AiPlanContext): string {
  const { def, skills, theme, weapon, rng } = ctx;
  const lowHeat = clamp((56 - skills.heat) / 10, 0, 2);
  return weightedPick(
    rng,
    STEELS.map((steel) => {
      let w = 0.7;
      if (weapon.idealSteelIds.includes(steel.id)) w += 5.5;
      if (def.preferredSteelIds.includes(steel.id)) w += 0.9;
      if (theme.id === 'pattern' && steel.stats.pattern >= 80) w += 0.8;
      if (theme.id === 'heat' && ['w2', 'o1', '1095'].includes(steel.id)) w += 0.5;
      w -= steel.quenchRisk * lowHeat * 0.3;
      return { item: steel.id, weight: Math.max(0.25, w) };
    }),
  );
}

function chooseMedium(ctx: AiPlanContext, steelRisk: number): QuenchMediumId {
  const { skills, theme, rng } = ctx;
  const lowHeat = clamp((58 - skills.heat) / 10, 0, 2.5);
  const riskySteel = Math.max(0, steelRisk - 1);
  return weightedPick<QuenchMediumId>(rng, [
    { item: 'oil', weight: 2.3 + lowHeat * 0.45 },
    {
      item: 'polymer',
      weight:
        0.75 +
        Math.max(0, skills.heat - 50) * 0.045 +
        riskySteel * 0.55 +
        (theme.id === 'heat' ? 0.4 : 0),
    },
    {
      item: 'water',
      weight: Math.max(
        0.06,
        0.45 +
          Math.max(0, skills.edge - 58) * 0.028 +
          (theme.id === 'heat' ? 0.15 : 0) -
          riskySteel * 0.7 -
          Math.max(0, 52 - skills.heat) * 0.02,
      ),
    },
    {
      item: 'brine',
      weight:
        0.03 +
        Math.max(0, (skills.edge + skills.forge) / 2 - 68) *
          0.02 *
          (skills.heat >= 62 ? 1 : 0.2) *
          (steelRisk >= 2 ? 0.2 : steelRisk === 1 ? 0.6 : 1),
    },
  ]);
}

function weighForgeTechs(ctx: AiPlanContext, count: number, r3: boolean): string[] {
  const { def, skills, theme, weapon, rng } = ctx;
  const weights: WeightedId[] = FORGE_TECHS.map((tech) => {
    let w = 0.7;
    switch (tech.id) {
      case 'folding':
        w += skills.finish * 0.008 + (theme.id === 'pattern' ? 0.9 : 0);
        break;
      case 'sanmai':
        w += skills.forge * 0.009 + (skills.heat >= 55 ? 0.2 : 0);
        break;
      case 'canister':
        w += skills.forge * 0.006 + (theme.id === 'pattern' ? 1.1 : 0) + (skills.heat >= 60 ? 0.2 : 0);
        if (skills.forge < 46) w -= 0.35;
        break;
      case 'twist':
        w += skills.finish * 0.008 + (theme.id === 'pattern' ? 1.0 : 0);
        break;
      case 'coldforge':
        w += 0.25 + (skills.forge >= 55 ? 0.3 : 0);
        break;
    }
    if (r3 && weapon.idealTechIds.includes(tech.id)) w += 1.9;
    if (def.finalBias === 'style' && ['folding', 'twist', 'canister'].includes(tech.id)) w += 0.3;
    if (def.finalBias === 'edge' && tech.id === 'coldforge') w += 0.3;
    return { item: tech.id, weight: w };
  });
  return pickTechIds(rng, weights, count);
}

function weighHeatTechs(
  ctx: AiPlanContext,
  count: number,
  r3: boolean,
  chosenMedium: QuenchMediumId,
): string[] {
  const { def, skills, theme, weapon, rng } = ctx;
  const mediumRisk = chosenMedium === 'brine' ? 3 : chosenMedium === 'water' ? 2 : 1;
  const weights: WeightedId[] = HEAT_TECHS.map((tech) => {
    let w = 0.65;
    switch (tech.id) {
      case 'clayhamon':
        w += skills.heat * 0.012 + (theme.id === 'pattern' || theme.id === 'heat' ? 0.7 : 0);
        if (def.id === 'rin') w += 0.8;
        break;
      case 'differential':
        w += skills.edge * 0.008 + (theme.id === 'heat' ? 0.6 : 0);
        if (skills.heat < 50) w -= 0.3;
        break;
      case 'cryo':
        w += skills.edge * 0.01 + (def.finalBias === 'edge' ? 0.2 : 0);
        if (skills.heat < 45) w -= 0.2;
        break;
      case 'doubletemper':
        w += skills.heat * 0.008 + (mediumRisk >= 2 ? 0.8 : 0.15) + (theme.id === 'heat' ? 0.4 : 0);
        break;
    }
    if (r3 && weapon.idealTechIds.includes(tech.id)) w += 1.9;
    return { item: tech.id, weight: w };
  });
  return pickTechIds(rng, weights, count);
}

function weighGrindTechs(ctx: AiPlanContext, count: number, r3: boolean): string[] {
  const { def, skills, theme, weapon, rng } = ctx;
  const weights: WeightedId[] = GRIND_TECHS.map((tech) => {
    let w = 0.7;
    switch (tech.id) {
      case 'convex':
        w += skills.edge * 0.008 + (def.finalBias === 'edge' ? 0.3 : 0);
        break;
      case 'mirror':
        w += skills.finish * 0.012 + (theme.id === 'pattern' ? 0.5 : 0);
        break;
      case 'filework':
        w += skills.finish * 0.01 + (def.finalBias === 'style' ? 0.3 : 0);
        break;
    }
    if (r3 && weapon.idealTechIds.includes(tech.id)) w += 1.8;
    return { item: tech.id, weight: w };
  });
  return pickTechIds(rng, weights, count);
}

function chooseEdgeAngle(ctx: AiPlanContext, r3: boolean): EdgeAngle {
  const { skills, weapon, rng } = ctx;
  const weights: { item: EdgeAngle; weight: number }[] = [
    { item: 17, weight: 0.5 + Math.max(0, skills.edge - 55) * 0.025 },
    { item: 20, weight: 1.6 },
    { item: 25, weight: 0.5 + Math.max(0, skills.heat - 55) * 0.015 + Math.max(0, skills.forge - 55) * 0.01 },
  ];
  if (r3) {
    for (const w of weights) if (w.item === weapon.idealEdgeAngle) w.weight += 1.2;
  }
  return weightedPick<EdgeAngle>(rng, weights);
}

function chooseRefinementR1(ctx: AiPlanContext, approxWarpRisk: boolean): string | undefined {
  const { skills, theme, rng } = ctx;
  if (rng() < 0.24) return undefined;
  return weightedPick(rng, [
    { item: 'straighten', weight: 0.5 + (approxWarpRisk ? 1.6 : 0) + (theme.id === 'heat' ? 0.3 : 0) },
    { item: 'temper_again', weight: 0.8 + skills.heat * 0.008 + (theme.id === 'heat' ? 0.7 : 0) },
    { item: 'hone', weight: 0.8 + skills.edge * 0.008 + (ctx.def.finalBias === 'edge' ? 0.2 : 0) },
  ]);
}

function chooseRefinementR3(ctx: AiPlanContext): string | undefined {
  const { def, skills, rng } = ctx;
  if (rng() < 0.12) return undefined;
  return weightedPick(rng, [
    { item: 'final_hone', weight: 0.8 + skills.edge * 0.009 + (def.finalBias === 'edge' ? 0.4 : 0) },
    { item: 'final_polish', weight: 0.7 + skills.finish * 0.01 + (def.finalBias === 'style' ? 0.4 : 0) },
    { item: 'final_balance', weight: 0.5 + skills.handle * 0.006 + (def.finalBias === 'handle' ? 0.4 : 0) },
    { item: 'trim_weight', weight: 0.35 + skills.handle * 0.005 },
  ]);
}

function trimToBudget<T extends { id: string; cost: number; priority?: number }>(items: T[], budget: number): T[] {
  const out = [...items];
  const prio = (it: T) => it.priority ?? (REFINE_MAP[it.id] ? 2 : 5);
  // 每次舍弃“优先级最低、且最贵”的选项；同等优先级下优先保留性价比高的核心工艺
  while (out.reduce((s, it) => s + it.cost, 0) > budget && out.length > 0) {
    let dropIndex = 0;
    for (let i = 1; i < out.length; i++) {
      const a = out[i];
      const b = out[dropIndex];
      const pa = prio(a);
      const pb = prio(b);
      if (pa < pb || (pa === pb && a.cost > b.cost)) dropIndex = i;
    }
    out.splice(dropIndex, 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 第一回合计划
// ---------------------------------------------------------------------------
function planR1(ctx: AiPlanContext): AiRoundPlan {
  const { def, skills, theme, difficulty, weapon, rng, timers } = ctx;
  const thinking = randRange(rng, 20, 35);
  const playTime = 50;
  const baseTime = 120;
  // 玩家计时更宽裕；AI 的工艺预算单独封顶，保证对手强度不随计时调整而膨胀
  const budget = Math.max(20, Math.min(110, timers.r1 - baseTime - playTime - thinking));

  const steelId = weighSteelR1(ctx);
  const steel = STEELS.find((s) => s.id === steelId)!;
  const medium = chooseMedium(ctx, steel.quenchRisk);
  const mediumDef = { oil: 0, polymer: 10, water: 0, brine: 0 }[medium];

  const desiredForge = weighForgeTechs(ctx, desiredCount(rng, skills.forge, 0.45), false);
  const desiredHeat = weighHeatTechs(ctx, desiredCount(rng, skills.heat, 0.34), false, medium);
  const desiredGrind = weighGrindTechs(ctx, rng() < clamp(0.5 + (skills.finish - 45) * 0.004, 0.25, 0.85) ? 1 : 0, false);

  // 选精修时预估风险，便于 AI 在可能弯曲时优先校正
  const approxRisk = steel.quenchRisk + (medium === 'brine' ? 3 : medium === 'water' ? 2 : 1);
  const desiredRefine = chooseRefinementR1(ctx, approxRisk >= 4);

  let items = [
    ...desiredForge.map((id) => ({ id, cost: techTime(id) })),
    ...desiredHeat.map((id) => ({ id, cost: techTime(id) })),
    ...desiredGrind.map((id) => ({ id, cost: techTime(id) })),
    ...(desiredRefine ? [{ id: desiredRefine, cost: refineTime(desiredRefine) }] : []),
  ];
  const remainingBudget = budget - mediumDef;
  items = trimToBudget(items, remainingBudget);
  // 如果预算仍然不够付聚合物，退回油淬
  let chosenMedium = medium;
  if (medium === 'polymer' && items.reduce((s, it) => s + it.cost, 0) + mediumDef > budget) {
    chosenMedium = 'oil';
  }

  const kept = (list: { id: string }[], candidates: { id: string }[]) =>
    candidates.filter((c) => list.some((i) => i.id === c.id)).map((c) => c.id);

  const forgeTechIds = kept(items, desiredForge.map((id) => ({ id })));
  const heatTechIds = kept(items, desiredHeat.map((id) => ({ id })));
  const grindTechIds = kept(items, desiredGrind.map((id) => ({ id })));
  const refinementId = desiredRefine && items.some((i) => i.id === desiredRefine) ? desiredRefine : undefined;
  const optionalCost = items.reduce((s, it) => s + it.cost, 0) + (chosenMedium === 'polymer' ? 10 : 0);
  const durationSec = clamp(baseTime + optionalCost + playTime + thinking, 100, timers.r1 - 2);

  const timing = aiHeatTiming(rng, skills);
  const edgeAngle = chooseEdgeAngle(ctx, false);
  const forgeGame = perfForge(rng, skills, difficulty.performanceJitter);
  const grindGame = perfGrind(rng, skills, difficulty.performanceJitter);

  const draft: RoundDraft = {
    steelId,
    forgeTechIds,
    heatTechIds,
    grindTechIds,
    quenchMedium: chosenMedium,
    edgeAngle,
    heatTiming: timing,
    forgeGame,
    grindGame,
    refinementId,
  };
  const blade = buildBladeResult(draft, theme.id);
  const judgeRng = ctx.rng;
  const { scores, avg } = scoreWithJudges(1, blade.metrics, blade.flaws, judgeRng, { jitter: 0.12 });

  const events: { at: number; text: string }[] = [];
  const addEvent = (at: number, text: string) => events.push({ at, text: `【${def.name}】${text}` });
  if (forgeTechIds.includes('canister')) addEvent(0.18, '把一罐废钢送进了炉膛，火光映得他眼睛发亮。');
  else if (forgeTechIds.includes('folding') || forgeTechIds.includes('twist')) addEvent(0.32, '钢坯在锤下渐渐显出层叠的花纹。');
  if (timing === 'perfect') addEvent(0.64, '入淬时机完美，淬火槽里传来一声清亮的龙吟。');
  else if (timing === 'miss') addEvent(0.64, '入淬的时机似乎有些偏差，槽口腾起一团白雾。');
  if (blade.flaws.some((f) => f.id === 'crack')) addEvent(0.7, '淬火槽里传来一声不祥的脆响……现场一片哗然。');
  else if (blade.flaws.some((f) => f.id === 'warp')) addEvent(0.7, '刀身从淬火槽取出时，看上去弯了一点。');
  else if (blade.flaws.some((f) => f.id === 'delam')) addEvent(0.8, '打磨时发现了夹层，脸色一下子沉了下来。');
  else if (forgeGame >= 82 && timing === 'perfect') addEvent(0.85, '刀身在灯光下泛着冷光，嘴角露出笑意。');
  const finalEvents = events.sort((a, b) => a.at - b.at).slice(0, 3);

  const techNames = [...new Set([...forgeTechIds, ...heatTechIds, ...grindTechIds])]
    .map((id) => [...FORGE_TECHS, ...HEAT_TECHS, ...GRIND_TECHS].find((t) => t.id === id)?.name || id);
  const timingText = timing === 'perfect' ? '完美入淬' : timing === 'good' ? '稳定入淬' : '入淬失准';
  const summary = [
    `钢材：${steel.name}`,
    `工艺：${techNames.join(' + ') || '素锻·无额外工艺'}`,
    `淬火：${{ oil: '油淬', water: '水淬', brine: '盐水淬', polymer: '聚合物淬' }[chosenMedium]} · ${timingText}`,
    `刃角：${edgeAngle}°${refinementId ? ` · 精修：${REFINE_MAP[refinementId].name}` : ''}`,
  ];
  const picks = [steel.name, ...techNames, { oil: '油淬', water: '水淬', brine: '盐水淬', polymer: '聚合物淬' }[chosenMedium]];

  void weapon;
  return {
    durationSec,
    metrics: blade.metrics,
    flaws: blade.flaws,
    judgeScores: scores,
    judgeAvg: avg,
    events: finalEvents,
    summary,
    picks,
    blade,
  };
}

// ---------------------------------------------------------------------------
// 第二回合计划
// ---------------------------------------------------------------------------
function planR2(ctx: AiPlanContext): AiRoundPlan {
  const { def, skills, theme, difficulty, rng, timers } = ctx;
  const thinking = randRange(rng, 20, 30);
  const playTime = 40;
  const baseTime = 75;
  const budget = Math.max(25, Math.min(105, timers.r2 - baseTime - playTime - thinking));

  const guard = weightedPick(rng, GUARDS.map((g) => {
    let w = 0.7;
    switch (g.id) {
      case 'brass_guard':
        w += 0.4 + (skills.finish >= 55 ? 0.2 : 0);
        break;
      case 'forged_guard':
        w += 0.3 + Math.max(0, skills.heat - 50) * 0.01 + (def.finalBias === 'edge' ? 0.35 : 0);
        break;
      case 'bronze_guard':
        w += skills.finish * 0.008 + (def.finalBias === 'style' ? 0.3 : 0);
        break;
      case 'nickel_guard':
        w += skills.finish * 0.011 + skills.handle * 0.004;
        break;
      case 'iron_guard':
        w += Math.max(0, skills.forge - 50) * 0.008 + 0.15;
        break;
    }
    return { item: g, weight: w };
  }));

  const handle = weightedPick(rng, HANDLES.map((h) => {
    let w = 0.8;
    if (def.preferredHandleIds.includes(h.id)) w += 2.2;
    w += skills.handle * 0.004 + h.stats.comfort * 0.004;
    if (def.finalBias === 'handle' && ['antler', 'leather_stack', 'walnut'].includes(h.id)) w += 0.4;
    return { item: h, weight: Math.max(0.25, w) };
  }));

  const finish = weightedPick(rng, FINISHES.map((f) => {
    let w = 0.6;
    switch (f.id) {
      case 'polish':
        w += skills.finish * 0.01;
        break;
      case 'wax':
        w += 0.35 + skills.heat * 0.003;
        break;
      case 'leather_wrap':
        w += 0.15 + skills.handle * 0.007 + (theme.id === 'handle' ? 0.4 : 0);
        break;
      case 'cord_wrap':
        w += 0.15 + Math.max(0, skills.forge - 50) * 0.006 + (def.finalBias === 'edge' ? 0.35 : 0);
        break;
      case 'char':
        w += 0.1 + skills.finish * 0.007 + (theme.id === 'handle' ? 0.3 : 0);
        break;
      case 'inlay':
        w = 0.2 + Math.max(0, skills.finish - 52) * 0.015 + (theme.id === 'handle' ? 0.4 : 0) + (def.finalBias === 'style' ? 0.3 : 0);
        break;
    }
    if (theme.id === 'pattern' && (f.id === 'polish' || f.id === 'inlay')) w += 0.3;
    return { item: f, weight: Math.max(0.1, w) };
  }));

  const assemblyTech = weightedPick(rng, ASSEMBLY_TECHS.map((t) => {
    let w = 0.8;
    switch (t.id) {
      case 'fulltang':
        w += 0.25 + skills.handle * 0.005 + (def.finalBias === 'handle' ? 0.35 : 0);
        break;
      case 'pinned':
        w += 0.4 + skills.finish * 0.007 + skills.handle * 0.003;
        break;
      case 'epoxy':
        w += 0.05 + skills.finish * 0.004;
        break;
      case 'hidden_tang':
        w = Math.max(0.1, w - 0.25 + skills.finish * 0.011 + (def.finalBias === 'style' ? 0.45 : 0) - (skills.handle < 55 ? 0.2 : 0));
        break;
    }
    return { item: t, weight: Math.max(0.15, w) };
  }));

  let refinementId: string | undefined;
  if (rng() < 0.8) {
    refinementId = weightedPick(rng, [
      { item: 'grip_test', weight: 0.7 + skills.handle * 0.006 + (theme.id === 'handle' ? 0.3 : 0) },
      { item: 'hand_polish', weight: 0.7 + skills.finish * 0.01 + (theme.id === 'handle' ? 0.4 : 0) },
      { item: 'trim_weight', weight: 0.6 + skills.handle * 0.006 + skills.finish * 0.003 },
    ]);
  }

  const optionalCosts = techTime(assemblyTech.id) + finish.timeCost + refineTime(refinementId);
  if (optionalCosts > budget) refinementId = undefined;
  const optionalCost = techTime(assemblyTech.id) + finish.timeCost + refineTime(refinementId);
  const durationSec = clamp(baseTime + optionalCost + playTime + thinking, 90, timers.r2 - 2);

  const assemblyGame = perfAssembly(rng, skills, difficulty.performanceJitter);
  const contourGame = perfContour(rng, skills, difficulty.performanceJitter);

  const draft: RoundDraft = {
    forgeTechIds: [],
    heatTechIds: [],
    grindTechIds: [],
    guardId: guard.id,
    handleId: handle.id,
    finishId: finish.id,
    assemblyTechId: assemblyTech.id,
    assemblyGame,
    contourGame,
    refinementId,
  };
  const result = buildHandleResult(draft, theme.id);
  const { scores, avg } = scoreWithJudges(2, result.metrics, result.flaws, rng, { jitter: 0.13 });

  const events: { at: number; text: string }[] = [];
  const addEvent = (at: number, text: string) => events.push({ at, text: `【${def.name}】${text}` });
  if (def.preferredHandleIds.includes(handle.id)) addEvent(0.18, `挑中了拿手的${handle.name}，手法显得很从容。`);
  if (assemblyTech.id === 'hidden_tang') addEvent(0.36, '选择了隐藏式刀茎，追求干净利落的线条。');
  if (result.flaws.some((f) => f.id === 'loose_guard')) addEvent(0.56, '护手怎么都装不紧，额头上沁出了汗。');
  if (finish.id === 'inlay') addEvent(0.72, '正往握柄里一根根锤入黄铜丝，现场响起低低的惊叹。');
  if (result.flaws.some((f) => f.id === 'rough_grip')) addEvent(0.8, '打磨握柄时手滑了一下，留下了一道不自然的棱角。');
  if (result.flaws.length === 0 && contourGame >= 82) addEvent(0.84, '握柄在手里转了个圈，光泽和弧度都恰到好处。');
  const finalEvents = events.sort((a, b) => a.at - b.at).slice(0, 3);

  const summary = [
    `护手：${guard.name}`,
    `柄材：${handle.name}`,
    `表面：${finish.name}`,
    `装配：${assemblyTech.name}${refinementId ? ` · 精修：${REFINE_MAP[refinementId].name}` : ''}`,
  ];
  const picks = [guard.name, handle.name, finish.name, assemblyTech.name];

  return {
    durationSec,
    metrics: result.metrics,
    flaws: result.flaws,
    judgeScores: scores,
    judgeAvg: avg,
    events: finalEvents,
    summary,
    picks,
    handle: result,
  };
}

// ---------------------------------------------------------------------------
// 决赛计划
// ---------------------------------------------------------------------------
function planR3(ctx: AiPlanContext): AiFinalPlan {
  const { def, skills, theme, difficulty, weapon, rng, timers } = ctx;
  const thinking = randRange(rng, 20, 35);
  const playTime = 50;
  const baseTime = 145;
  const budget = Math.max(60, Math.min(115, timers.r3 - baseTime - playTime - thinking));

  const steelId = weighSteelR3(ctx);
  const steel = STEELS.find((s) => s.id === steelId)!;
  let medium = chooseMedium(ctx, steel.quenchRisk);
  const packageDef = weightedPick(rng, weapon.handlePackages.map((p) => {
    let w = 0.2 + Math.pow(p.styleFit, 4) * 8;
    if (def.finalBias === 'handle') w += (p.stats.comfort + p.stats.strength + p.stats.beauty + p.stats.balance) * 0.002;
    if (def.finalBias === 'style') w += p.stats.beauty * 0.005;
    if (def.finalBias === 'edge') w += p.stats.strength * 0.003 + p.stats.balance * 0.002;
    if (def.finalBias === 'balanced') w += 0.35;
    if (def.finalBias === 'heat') w += 0.15;
    return { item: p.id, weight: Math.max(0.12, w) };
  }));
  const packageDefObj = weapon.handlePackages.find((p) => p.id === packageDef)!;

  const desiredForge = weighForgeTechs(ctx, desiredCount(rng, skills.forge, 0.55), true);
  const desiredHeat = weighHeatTechs(ctx, desiredCount(rng, skills.heat, 0.5), true, medium);
  const desiredGrind = weighGrindTechs(ctx, rng() < clamp(0.58 + (skills.finish - 45) * 0.004, 0.35, 0.92) ? 1 : 0, true);
  const desiredRefine = chooseRefinementR3(ctx);

  let items = [
    ...desiredForge.map((id) => ({
      id,
      cost: techTime(id),
      priority: weapon.idealTechIds.includes(id) ? 10 : 4,
    })),
    ...desiredHeat.map((id) => ({
      id,
      cost: techTime(id),
      priority: weapon.idealTechIds.includes(id) ? 10 : 4,
    })),
    ...desiredGrind.map((id) => ({
      id,
      cost: techTime(id),
      priority: weapon.idealTechIds.includes(id) ? 10 : 4,
    })),
    ...(desiredRefine ? [{ id: desiredRefine, cost: refineTime(desiredRefine), priority: 2 }] : []),
  ];
  const mediumCost = medium === 'polymer' ? 10 : 0;
  items = trimToBudget(items, Math.max(10, budget - packageDefObj.timeCost - mediumCost));
  if (medium === 'polymer' && items.reduce((s, i) => s + i.cost, 0) + packageDefObj.timeCost + 10 > budget) {
    medium = 'oil';
  }
  const kept = (candidates: string[]) => candidates.filter((id) => items.some((i) => i.id === id));
  const forgeTechIds = kept(desiredForge);
  const heatTechIds = kept(desiredHeat);
  const grindTechIds = kept(desiredGrind);
  const refinementId = desiredRefine && items.some((i) => i.id === desiredRefine) ? desiredRefine : undefined;
  const optionalCost =
    items.reduce((s, it) => s + it.cost, 0) + packageDefObj.timeCost + (medium === 'polymer' ? 10 : 0);
  const durationSec = clamp(baseTime + optionalCost + playTime + thinking, 180, timers.r3 - 2);

  // 决赛选手往往能逼出最好的状态：在最后回合获得小幅“巅峰加成”
  const peakSkills: SmithSkill = {
    forge: skills.forge + 3,
    heat: skills.heat + 3,
    edge: skills.edge + 3,
    handle: skills.handle + 2,
    finish: skills.finish + 2,
  };
  const timing = aiHeatTiming(rng, peakSkills);
  const edgeAngle = chooseEdgeAngle(ctx, true);
  const forgeGame = perfForge(rng, peakSkills, difficulty.performanceJitter);
  const grindGame = perfGrind(rng, peakSkills, difficulty.performanceJitter);

  const draft: RoundDraft = {
    steelId,
    forgeTechIds,
    heatTechIds,
    grindTechIds,
    quenchMedium: medium,
    edgeAngle,
    heatTiming: timing,
    forgeGame,
    grindGame,
    handlePackageId: packageDef,
    refinementId,
  };
  const final = buildFinalResult(draft, weapon.id, theme.id);

  // AI 的实战测试
  const testTimingRng = rng;
  const testScores = (['kill', 'strength', 'sharpness'] as const).map((testId) =>
    computeTestScore(testId, final, weapon, pickTiming(testTimingRng, peakSkills, testId), testTimingRng),
  );
  const testsAvg = computeTestsAvg(testScores, weapon);

  const events: { at: number; text: string }[] = [];
  const addEvent = (at: number, text: string) => events.push({ at, text: `【${def.name}】${text}` });
  if (weapon.idealSteelIds.includes(steelId)) addEvent(0.1, `为这把${weapon.name}选定了${steel.name}。`);
  else addEvent(0.1, `出人意料地选了${steel.name}，评委们交换了一个眼神。`);
  if (packageDefObj.styleFit >= 0.95) addEvent(0.3, `开始制作${packageDefObj.name}，一切按部就班。`);
  if (timing === 'perfect') addEvent(0.56, '热处理一气呵成，刃口传来清亮的余韵。');
  else if (timing === 'miss') addEvent(0.56, '淬火时似乎出了点岔子，他盯着油槽沉默了几秒。');
  if (final.flaws.some((f) => f.id === 'crack')) addEvent(0.6, '淬火槽里传来一声不祥的脆响，现场瞬间安静。');
  else if (final.flaws.some((f) => f.id === 'warp')) addEvent(0.6, '刀身从淬火槽取出时，肉眼可见地弯了。');
  else if (final.flaws.some((f) => f.id === 'delam')) addEvent(0.68, '打磨时发现了夹层，他低声骂了一句。');
  if (final.flaws.length === 0) addEvent(0.84, `${weapon.name}的轮廓已经完整呈现，全场响起掌声。`);
  const finalEvents = events.sort((a, b) => a.at - b.at).slice(0, 3);

  const techNames = [...new Set([...forgeTechIds, ...heatTechIds, ...grindTechIds])]
    .map((id) => [...FORGE_TECHS, ...HEAT_TECHS, ...GRIND_TECHS].find((t) => t.id === id)?.name || id);
  const summary = [
    `钢坯：${steel.name} · 刃角 ${edgeAngle}°`,
    `工艺：${techNames.join(' + ') || '素锻'}`,
    `握柄：${packageDefObj.name}`,
  ];
  const picks = [steel.name, ...techNames, packageDefObj.name];

  return {
    durationSec,
    final,
    metrics: final.metrics,
    flaws: final.flaws,
    judgeScores: final.judgeScores,
    judgeAvg: final.judgeAvg,
    testScores,
    testsAvg,
    events: finalEvents,
    summary,
  };
}

// ---------------------------------------------------------------------------
// 对外入口
// ---------------------------------------------------------------------------
export function buildAiPlan(ctx: AiPlanContext): AiPlan {
  const r1Plan = planR1(ctx);
  const r2Plan = planR2(ctx);
  const r3Plan = planR3(ctx);
  return { r1: r1Plan, r2: r2Plan, r3: r3Plan };
}

/** 供总结画面使用：生成 AI 回合简述 */
export function aiSummary(plan: AiRoundPlan | AiPlan['r3']): string[] {
  return plan.summary || [];
}

/** 让 AI 的计划也带上一句“口头禅式”的赛后点评 */
export function aiSignoff(def: OpponentDef, rng: Rng): string {
  const lines = [
    def.catchphrase,
    '今天的状态，我自己心里有数。',
    '下一次，我会把细节做得更好。',
    '这块钢，对得起这炉火。',
  ];
  return pickOne(rng, lines);
}

export function randomIntInclusive(rng: Rng, min: number, max: number): number {
  return randInt(rng, min, max);
}
