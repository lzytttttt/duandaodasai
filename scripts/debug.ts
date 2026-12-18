import { createEpisode } from '../src/game/episode';
import { buildBladeResult, buildFinalResult, buildHandleResult, computeTestsAvg, computeTestScore, round2Total, round3Total, scoreWithJudges } from '../src/game/scoring';
import { getTheme } from '../src/game/data/themes';
import { getWeapon } from '../src/game/data/weapons';
import { mulberry32, hashSeed } from '../src/game/rng';
import type { Difficulty, RoundDraft, TestId } from '../src/game/types';

for (const difficulty of ['novice', 'journeyman', 'master'] as Difficulty[]) {
  console.log(`\n========== ${difficulty} ==========`);
  let skillSum = 0;
  for (let i = 0; i < 20; i++) {
    const ep = createEpisode({ number: 1, difficulty, playerName: 'P', seedBase: 500 + i * 13 });
    for (const a of ep.smiths.filter((s) => !s.isPlayer)) {
      skillSum += (a.skills.forge + a.skills.heat + a.skills.edge + a.skills.handle + a.skills.finish) / 5;
    }
  }
  console.log('avg AI skill', (skillSum / 60).toFixed(1));
  const ep = createEpisode({ number: 1, difficulty, playerName: 'P', seedBase: 503 });
  const theme = getTheme(ep.themeId);
  const weapon = getWeapon(ep.weaponId);
  console.log('theme', theme.name, 'weapon', weapon.name, weapon.id);
  for (const a of ep.smiths) {
    if (a.isPlayer || !a.aiPlan) continue;
    const p = a.aiPlan;
    console.log(`\n${a.name} skills`, a.skills, 'avg', ((a.skills.forge + a.skills.heat + a.skills.edge + a.skills.handle + a.skills.finish) / 5).toFixed(1));
    console.log(' R1', p.r1.judgeAvg, 'judges', p.r1.judgeScores.map((j) => j.score).join('/'), 'metrics', p.r1.metrics, 'flaws', p.r1.flaws.map((f) => f.label).join(','));
    console.log(' R2 raw', p.r2.judgeAvg, 'carry total', round2Total(p.r2.judgeAvg, p.r1.judgeAvg, theme.r2CarryRatio), 'metrics', p.r2.metrics, 'flaws', p.r2.flaws.map((f) => f.label).join(','));
    console.log(' R3 judges', p.r3.judgeAvg, p.r3.judgeScores.map((j) => j.score).join('/'), 'tests', p.r3.testScores.map((t) => `${t.testId}:${t.score}(${t.timing})`).join(' '), 'testsAvg', p.r3.testsAvg, 'total', round3Total(p.r3.judgeAvg, p.r3.testsAvg));
    console.log(' R3 metrics', p.r3.final.metrics, 'attrs', p.r3.final.attrs, 'flaws', p.r3.flaws.map((f) => f.label).join(','));
    console.log(' R3 picks', p.r3.summary, 'styleFit', p.r3.final.styleFit, 'steel', p.r3.final.steelId, 'pkg', p.r3.final.handlePackageId, 'angle', p.r3.final.edgeAngle, 'edge', weapon.idealEdgeAngle, 'timing', p.r3.final.heatTiming);
  }
  // 普通玩家
  const d1: RoundDraft = { steelId: '1080', forgeTechIds: ['folding'], heatTechIds: ['clayhamon'], grindTechIds: ['convex'], quenchMedium: 'oil', edgeAngle: 20, forgeGame: 68, grindGame: 68, heatTiming: 'good' };
  const blade = buildBladeResult(d1, theme.id);
  const p1 = scoreWithJudges(1, blade.metrics, blade.flaws, mulberry32(1));
  const d2: RoundDraft = { forgeTechIds: [], heatTechIds: [], grindTechIds: [], guardId: 'brass_guard', handleId: 'walnut', finishId: 'wax', assemblyTechId: 'pinned', refinementId: 'grip_test', assemblyGame: 68, contourGame: 68 };
  const handle = buildHandleResult(d2, theme.id);
  const p2 = scoreWithJudges(2, handle.metrics, handle.flaws, mulberry32(2));
  const d3: RoundDraft = { steelId: weapon.idealSteelIds[0], forgeTechIds: ['folding'], heatTechIds: ['clayhamon'], grindTechIds: ['convex'], quenchMedium: 'polymer', edgeAngle: weapon.idealEdgeAngle, handlePackageId: weapon.handlePackages[0].id, refinementId: 'final_hone', forgeGame: 68, grindGame: 68, heatTiming: 'good' };
  const final = buildFinalResult(d3, weapon.id, theme.id);
  const tests = (['kill', 'strength', 'sharpness'] as TestId[]).map((t) => computeTestScore(t, final, weapon, 'good', mulberry32(3)));
  const testsAvg = computeTestsAvg(tests, weapon);
  console.log('\n普通玩家', 'R1', p1.avg, blade.metrics, p1.scores.map((s) => s.score).join('/'));
  console.log(' R2', p2.avg, 'carry total', round2Total(p2.avg, p1.avg, theme.r2CarryRatio), handle.metrics, p2.scores.map((s) => s.score).join('/'));
  console.log(' R3 judges', final.judgeAvg, final.judgeScores.map((s) => s.score).join('/'), 'tests', tests.map((t) => `${t.testId}:${t.score}`).join(' '), 'testsAvg', testsAvg, 'total', round3Total(final.judgeAvg, testsAvg));
  console.log(' R3 metrics', final.metrics, 'attrs', final.attrs);
}
