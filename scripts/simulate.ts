/**
 * 平衡性模拟：用与游戏中完全相同的公式，让不同水平的“玩家模板”与 AI 对战。
 * 运行：npx tsx scripts/simulate.ts
 */
import { createEpisode } from '../src/game/episode';
import { buildBladeResult, buildFinalResult, buildHandleResult, computeTestsAvg, computeTestScore, round2Total, round3Total, scoreWithJudges } from '../src/game/scoring';
import { getTheme } from '../src/game/data/themes';
import { getWeapon } from '../src/game/data/weapons';
import { mulberry32, hashSeed } from '../src/game/rng';
import type { Difficulty, EdgeAngle, RoundDraft, TestId, TimingGrade } from '../src/game/types';

interface Profile {
  name: string;
  r1: (weaponId: string, themeId: string) => RoundDraft;
  r2: () => RoundDraft;
  r3: (weaponId: string) => RoundDraft;
  r1Game: { forge: number; grind: number; timing: TimingGrade };
  r2Game: { assembly: number; contour: number };
  r3Game: { forge: number; grind: number; timing: TimingGrade };
  testTiming: TimingGrade;
}

const empty = { forgeTechIds: [] as string[], heatTechIds: [] as string[], grindTechIds: [] as string[] };

function idealTechs(weaponId: string) {
  const weapon = getWeapon(weaponId);
  const all = ['folding', 'sanmai', 'canister', 'twist', 'coldforge', 'clayhamon', 'differential', 'cryo', 'doubletemper', 'convex', 'mirror', 'filework'];
  const ideal = weapon.idealTechIds.filter((id) => all.includes(id));
  return ideal;
}

const profiles: Profile[] = [
  {
    name: '咸鱼（乱玩）',
    r1: () => ({ ...empty, steelId: '1080', quenchMedium: 'oil', edgeAngle: 20 }),
    r2: () => ({ ...empty, guardId: 'brass_guard', handleId: 'walnut', finishId: 'wax', assemblyTechId: 'pinned' }),
    r3: (w) => ({ ...empty, steelId: '1080', quenchMedium: 'oil', edgeAngle: 20, handlePackageId: getWeapon(w).handlePackages[1].id }),
    r1Game: { forge: 52, grind: 52, timing: 'good' },
    r2Game: { assembly: 54, contour: 52 },
    r3Game: { forge: 52, grind: 52, timing: 'good' },
    testTiming: 'good',
  },
  {
    name: '普通（中等操作）',
    r1: () => ({ steelId: '1080', forgeTechIds: ['folding'], heatTechIds: ['clayhamon'], grindTechIds: ['convex'], quenchMedium: 'oil', edgeAngle: 20 }),
    r2: () => ({ ...empty, guardId: 'brass_guard', handleId: 'walnut', finishId: 'wax', assemblyTechId: 'pinned', refinementId: 'grip_test' }),
    r3: (w) => ({
      ...empty,
      steelId: getWeapon(w).idealSteelIds[0],
      forgeTechIds: [idealTechs(w).find((id) => ['folding', 'sanmai', 'canister', 'twist', 'coldforge'].includes(id)) || 'folding'],
      heatTechIds: [idealTechs(w).find((id) => ['clayhamon', 'differential', 'cryo', 'doubletemper'].includes(id)) || 'clayhamon'],
      grindTechIds: ['convex'],
      quenchMedium: 'polymer',
      edgeAngle: getWeapon(w).idealEdgeAngle,
      handlePackageId: getWeapon(w).handlePackages[0].id,
      refinementId: 'final_hone',
    }),
    r1Game: { forge: 68, grind: 68, timing: 'good' },
    r2Game: { assembly: 68, contour: 68 },
    r3Game: { forge: 68, grind: 68, timing: 'good' },
    testTiming: 'good',
  },
  {
    name: '熟练（稳扎稳打）',
    r1: () => ({ steelId: '1080', forgeTechIds: ['folding', 'coldforge'], heatTechIds: ['clayhamon'], grindTechIds: ['convex'], quenchMedium: 'polymer', edgeAngle: 20, refinementId: 'hone' }),
    r2: () => ({ ...empty, guardId: 'brass_guard', handleId: 'antler', finishId: 'inlay', assemblyTechId: 'pinned', refinementId: 'hand_polish' }),
    r3: (w) => ({
      ...empty,
      steelId: getWeapon(w).idealSteelIds[0],
      forgeTechIds: ['coldforge', 'sanmai'],
      heatTechIds: ['clayhamon'],
      grindTechIds: [idealTechs(w).find((id) => ['convex', 'mirror', 'filework'].includes(id)) || 'convex'],
      quenchMedium: 'polymer',
      edgeAngle: getWeapon(w).idealEdgeAngle,
      handlePackageId: getWeapon(w).handlePackages[0].id,
      refinementId: 'final_hone',
    }),
    r1Game: { forge: 83, grind: 83, timing: 'good' },
    r2Game: { assembly: 82, contour: 82 },
    r3Game: { forge: 83, grind: 83, timing: 'good' },
    testTiming: 'good',
  },
  {
    name: '高手（完美节奏）',
    r1: () => ({ steelId: '5160', forgeTechIds: ['coldforge', 'sanmai'], heatTechIds: ['clayhamon', 'doubletemper'], grindTechIds: ['convex', 'convex'], quenchMedium: 'oil', edgeAngle: 20, refinementId: 'hone' }),
    r2: () => ({ ...empty, guardId: 'brass_guard', handleId: 'antler', finishId: 'inlay', assemblyTechId: 'pinned', refinementId: 'hand_polish' }),
    r3: (w) => ({
      ...empty,
      steelId: getWeapon(w).idealSteelIds[0],
      forgeTechIds: ['folding', 'coldforge'],
      heatTechIds: ['clayhamon', 'doubletemper'],
      grindTechIds: ['convex', 'mirror'],
      quenchMedium: 'polymer',
      edgeAngle: getWeapon(w).idealEdgeAngle,
      handlePackageId: getWeapon(w).handlePackages[0].id,
      refinementId: 'final_hone',
    }),
    r1Game: { forge: 94, grind: 94, timing: 'perfect' },
    r2Game: { assembly: 93, contour: 93 },
    r3Game: { forge: 94, grind: 94, timing: 'perfect' },
    testTiming: 'perfect',
  },
];

function uniqueTechs(draft: RoundDraft): RoundDraft {
  return {
    ...draft,
    forgeTechIds: [...new Set(draft.forgeTechIds)],
    heatTechIds: [...new Set(draft.heatTechIds)],
    grindTechIds: [...new Set(draft.grindTechIds)],
  };
}

function simulate(profile: Profile, difficulty: Difficulty, episodes: number, episodeNumber = 1) {
  let r1Survive = 0, r2Survive = 0, champion = 0, runnerUp = 0;
  let aiR1Sum = 0, aiR1Count = 0, aiR3Sum = 0, aiR3Count = 0;
  let pR1Sum = 0, pR2Sum = 0, pR3Sum = 0, pR3Count = 0;
  const theme = getTheme(undefined);
  for (let i = 0; i < episodes; i++) {
    const ep = createEpisode({ number: episodeNumber, difficulty, playerName: '测试', seedBase: 1000 + i * 37 + (difficulty === 'novice' ? 0 : difficulty === 'journeyman' ? 100000 : 200000) });
    const themeDef = getTheme(ep.themeId);
    const weapon = getWeapon(ep.weaponId);
    const ai = ep.smiths.filter((s) => !s.isPlayer);
    const rng = mulberry32(hashSeed(ep.seed, 'player-sim'));

    // Round 1
    const d1: RoundDraft = {
      ...uniqueTechs(profile.r1(ep.weaponId, themeDef.id)),
      forgeGame: profile.r1Game.forge,
      grindGame: profile.r1Game.grind,
      heatTiming: profile.r1Game.timing,
    };
    const blade = buildBladeResult(d1, themeDef.id);
    const p1 = scoreWithJudges(1, blade.metrics, blade.flaws, rng);
    pR1Sum += p1.avg;
    const r1Scores: { id: string; score: number }[] = [{ id: 'player', score: p1.avg }];
    for (const a of ai) {
      if (!a.aiPlan) continue;
      r1Scores.push({ id: a.id, score: a.aiPlan.r1.judgeAvg });
      aiR1Sum += a.aiPlan.r1.judgeAvg;
      aiR1Count++;
    }
    r1Scores.sort((x, y) => y.score - x.score);
    const r1Eliminated = r1Scores[r1Scores.length - 1].id;
    if (r1Eliminated === 'player') continue;
    r1Survive++;
    const aliveAfterR1 = ai.filter((a) => a.id !== r1Eliminated);

    // Round 2
    const d2: RoundDraft = {
      ...uniqueTechs(profile.r2()),
      assemblyGame: profile.r2Game.assembly,
      contourGame: profile.r2Game.contour,
    };
    const handle = buildHandleResult(d2, themeDef.id);
    const p2 = scoreWithJudges(2, handle.metrics, handle.flaws, rng);
    const p2Total = round2Total(p2.avg, p1.avg, themeDef.r2CarryRatio);
    pR2Sum += p2Total;
    const r2Scores: { id: string; score: number }[] = [{ id: 'player', score: p2Total }];
    for (const a of aliveAfterR1) {
      if (!a.aiPlan) continue;
      r2Scores.push({
        id: a.id,
        score: round2Total(a.aiPlan.r2.judgeAvg, a.aiPlan.r1.judgeAvg, themeDef.r2CarryRatio),
      });
    }
    r2Scores.sort((x, y) => y.score - x.score);
    const r2Eliminated = r2Scores[r2Scores.length - 1].id;
    if (r2Eliminated === 'player') continue;
    r2Survive++;
    const finalistAi = aliveAfterR1.find((a) => a.id !== r2Eliminated);
    if (!finalistAi?.aiPlan) continue;

    // Round 3
    const d3: RoundDraft = {
      ...uniqueTechs(profile.r3(ep.weaponId)),
      forgeGame: profile.r3Game.forge,
      grindGame: profile.r3Game.grind,
      heatTiming: profile.r3Game.timing,
    };
    const final = buildFinalResult(d3, ep.weaponId, themeDef.id);
    const tests = (['kill', 'strength', 'sharpness'] as TestId[]).map((testId) => computeTestScore(testId, final, weapon, profile.testTiming, rng));
    const testsAvg = computeTestsAvg(tests, weapon);
    const p3Total = round3Total(final.judgeAvg, testsAvg);
    pR3Sum += p3Total;
    pR3Count++;
    const aiFinal = finalistAi.aiPlan.r3;
    const ai3Total = round3Total(aiFinal.judgeAvg, aiFinal.testsAvg);
    aiR3Sum += ai3Total;
    aiR3Count++;
    if (p3Total >= ai3Total) champion++;
    else runnerUp++;
  }
  void theme;
  return {
    r1Survive: (r1Survive / episodes) * 100,
    r2Survive: (r2Survive / episodes) * 100,
    champion: (champion / episodes) * 100,
    runnerUp: (runnerUp / episodes) * 100,
    pR1: pR1Sum / episodes,
    pR2: pR2Sum / Math.max(1, r1Survive),
    pR3: pR3Sum / Math.max(1, pR3Count),
    aiR1: aiR1Sum / Math.max(1, aiR1Count),
    aiR3: aiR3Sum / Math.max(1, aiR3Count),
  };
}

const N = 120;
for (const episodeNumber of [1, 4]) {
  console.log(`\n========== 第 ${episodeNumber} 集 ==========`);
  for (const difficulty of ['novice', 'journeyman', 'master'] as Difficulty[]) {
    console.log(`\n--- 难度：${difficulty} ---`);
    for (const profile of profiles) {
      const r = simulate(profile, difficulty, N, episodeNumber);
      console.log(
        `${profile.name.padEnd(10, '　')} | 过R1 ${r.r1Survive.toFixed(0).padStart(3)}% | 进决赛 ${r.r2Survive.toFixed(0).padStart(3)}% | 夺冠 ${r.champion.toFixed(0).padStart(3)}% | 玩家均分 R1 ${r.pR1.toFixed(2)} R2 ${r.pR2.toFixed(2)} R3 ${r.pR3.toFixed(2)} | AI R1 ${r.aiR1.toFixed(2)} R3 ${r.aiR3.toFixed(2)}`,
      );
    }
  }
}
