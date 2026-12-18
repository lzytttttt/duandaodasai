import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import {
  Activity,
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Crosshair,
  Scissors,
  Sparkles,
  Sword,
  Users,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import type { TestId, TestScore, TimingGrade } from '../game/types';
import { getWeapon } from '../game/data/weapons';
import { SHOT_FOR_TEST, TEST_ORDER } from '../game/constants';
import { computeTestsAvg, round3Total } from '../game/scoring';
import { sfx, testCue, testGradeCue } from '../game/sfx';
import { worldTrigger } from '../game/worldBridge';
import { TestTimingGame } from '../minigames/TestTimingGame';
import { GlyphAvatar, LiveDot, Pill } from '../components/ui';

const TEST_ICON: Record<TestId, typeof Sword> = {
  kill: Sword,
  strength: Activity,
  sharpness: Scissors,
};

const TEST_INDEX_LABEL: Record<TestId, string> = {
  kill: '斩杀',
  strength: '强度',
  sharpness: '锋利',
};

const TEST_WEIGHT_HINT: Record<TestId, string> = {
  kill: '更看重刃口锋利度与重心平衡。',
  strength: '更看重刀身韧性与结构强度。',
  sharpness: '更看重刃口保持性与研磨工艺。',
};

const TEST_TIMING_CONFIG: Record<TestId, { cycleMs: number; sweetHalf: number; goodHalf: number }> = {
  kill: { cycleMs: 1900, sweetHalf: 4.6, goodHalf: 11 },
  strength: { cycleMs: 2250, sweetHalf: 5.8, goodHalf: 13 },
  sharpness: { cycleMs: 1720, sweetHalf: 4.1, goodHalf: 10 },
};

function AnimatedScore({ value }: { value: number }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const duration = 950;
    const loop = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(value * eased);
      if (p < 1) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span>{display.toFixed(1)}</span>;
}

type Stage = 'brief' | 'swing' | 'result';

export function FinalTestsScreen() {
  const episode = useGameStore((s) => s.episode);
  const final = useGameStore((s) => s.final);
  const testIndex = useGameStore((s) => s.testIndex);
  const testScores = useGameStore((s) => s.testScores);
  const submitTestResult = useGameStore((s) => s.submitTestResult);
  const advanceTest = useGameStore((s) => s.advanceTest);
  const finishFinalTests = useGameStore((s) => s.finishFinalTests);
  const setShot = useGameStore((s) => s.setShot);

  const [stage, setStage] = useState<Stage>(() => {
    const first = TEST_ORDER[testIndex];
    return first && testScores[first] ? 'result' : 'brief';
  });
  const [revealed, setRevealed] = useState(() => Boolean(testScores[TEST_ORDER[testIndex]]));
  const revealTimer = useRef<number | null>(null);

  const testId = TEST_ORDER[Math.min(testIndex, TEST_ORDER.length - 1)];

  // 切换测试时重置本地阶段
  useEffect(() => {
    if (revealTimer.current !== null) {
      window.clearTimeout(revealTimer.current);
      revealTimer.current = null;
    }
    const existing = useGameStore.getState().testScores[TEST_ORDER[testIndex]];
    setStage(existing ? 'result' : 'brief');
    setRevealed(Boolean(existing));
    setShot('testStage');
    return () => {
      if (revealTimer.current !== null) {
        window.clearTimeout(revealTimer.current);
        revealTimer.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testIndex]);

  const rival = useMemo(
    () => episode?.smiths.find((s) => !s.isPlayer && s.alive) ?? episode?.smiths.find((s) => !s.isPlayer) ?? null,
    [episode],
  );

  if (!episode || !final) return null;

  const weapon = getWeapon(episode.weaponId);
  const rivalTests: TestScore[] = rival?.aiPlan?.r3?.testScores || [];
  const rivalTest = (id: TestId) => rivalTests.find((t) => t.testId === id);
  const playerScore = testScores[testId];
  const currentTest = weapon.tests[testId];
  const weightPct = Math.round(weapon.testWeights[testId] * 100);
  const Icon = TEST_ICON[testId];

  const allTests = TEST_ORDER.map((id) => testScores[id]).filter((t): t is TestScore => Boolean(t));
  const playerTestsAvg = allTests.length === 3 ? computeTestsAvg(allTests, weapon) : null;
  const rivalAllRevealed = revealed
    ? rivalTests.length === 3
    : rivalTests.filter((t) => TEST_ORDER.indexOf(t.testId) < testIndex).length === testIndex && rivalTests.length === 3;

  const handleCommit = (timing: TimingGrade) => {
    const score = submitTestResult(timing);
    if (!score) return;
    setStage('result');
    setRevealed(false);
    sfx('whoosh', { volume: 0.45 });
    worldTrigger({
      type: 'test',
      testId,
      grade: score.grade,
      score: score.score,
      timing,
    });
    sfx(testCue(testId), { testId, grade: score.grade, quality: timing });
    revealTimer.current = window.setTimeout(() => {
      revealTimer.current = null;
      setRevealed(true);
      sfx(testGradeCue(score.grade), { testId, grade: score.grade });
      if (score.grade === 'perfect') sfx('crowdCheer', { volume: 0.8 });
      else if (score.grade === 'good') sfx('crowdCheer', { volume: 0.5 });
    }, 1750);
  };

  const beginTest = () => {
    sfx('confirm');
    setShot(SHOT_FOR_TEST[testId]);
    setStage('swing');
  };

  const nextTest = () => {
    sfx('click');
    advanceTest();
  };

  const viewResult = () => {
    sfx('confirm');
    finishFinalTests();
  };

  const isLastTest = testIndex >= TEST_ORDER.length - 1;

  return (
    <div className="testsScreen">
      {/* 左侧：实时记分牌 */}
      <motion.aside
        className="testsBoard panel"
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.45 }}
        aria-label="实战测试记分牌"
      >
        <header className="testsBoard__head">
          <div>
            <span className="eyebrow">FINAL TESTS · 实战测试</span>
            <h2>记分牌</h2>
          </div>
          <LiveDot label="LIVE" />
        </header>

        <div className="testsBoard__contestants">
          <div className="testsBoard__who is-player">
            <GlyphAvatar
              glyph={episode.smiths.find((s) => s.isPlayer)?.glyph || '你'}
              color="#f08a3c"
              size="sm"
              you
            />
            <div>
              <b>{episode.smiths.find((s) => s.isPlayer)?.name || '你'}</b>
              <em>工艺评审 {final.judgeAvg.toFixed(2)}</em>
            </div>
          </div>
          {rival && (
            <div className="testsBoard__who">
              <GlyphAvatar glyph={rival.glyph} color={rival.color} size="sm" />
              <div>
                <b>{rival.name}</b>
                <em>工艺评审 {rival.aiPlan?.r3?.judgeAvg.toFixed(2) ?? '—'}</em>
              </div>
            </div>
          )}
        </div>

        <div className="testsBoard__rows">
          {TEST_ORDER.map((id, idx) => {
            const TIcon = TEST_ICON[id];
            const pScore = testScores[id];
            const rScore = rivalTest(id);
            const showP = Boolean(pScore) && (idx < testIndex || (idx === testIndex && revealed));
            const showR = idx < testIndex || (idx === testIndex && revealed);
            const active = idx === testIndex;
            return (
              <div key={id} className={clsx('testsBoard__row', active && 'is-active', idx < testIndex && 'is-done')}>
                <span className="testsBoard__icon">
                  <TIcon size={15} />
                </span>
                <div className="testsBoard__test">
                  <b>{weapon.tests[id].name}</b>
                  <em>
                    {TEST_INDEX_LABEL[id]} · 权重 {Math.round(weapon.testWeights[id] * 100)}%
                  </em>
                </div>
                <div className={clsx('testsBoard__score', showP ? 'is-shown' : 'is-hidden')}>
                  {showP && pScore ? pScore.score.toFixed(1) : '—'}
                </div>
                <div className={clsx('testsBoard__score', 'testsBoard__score--rival', showR && rScore ? 'is-shown' : 'is-hidden')}>
                  {showR && rScore ? rScore.score.toFixed(1) : '—'}
                </div>
              </div>
            );
          })}
        </div>

        <div className="testsBoard__totals">
          <div>
            <span>你的测试均分</span>
            <b>{playerTestsAvg !== null ? playerTestsAvg.toFixed(2) : '待揭晓'}</b>
          </div>
          <div>
            <span>{rival ? rival.name : '对手'}测试均分</span>
            <b>{rivalAllRevealed && rival?.aiPlan?.r3 ? rival.aiPlan.r3.testsAvg.toFixed(2) : '待揭晓'}</b>
          </div>
        </div>
        <div className="testsBoard__legend">
          <span>先亮你的分，再亮对手的分</span>
          <span className="dotSep">·</span>
          <span>三项测试占总分 60%</span>
        </div>
      </motion.aside>

      {/* 右侧：当前测试的简报 / 操作 / 结果 */}
      <section className={clsx('testsPanel panel', stage === 'brief' ? 'testsPanel--brief' : 'testsPanel--play')}>
        <div className="testsPanel__inner">
          <AnimatePresence mode="wait" initial={false}>
            {stage === 'brief' && (
              <motion.div
                key={`brief-${testId}`}
                className="testBrief"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3 }}
              >
                <div className="testBrief__top">
                  <span className="eyebrow">
                    <Icon size={13} /> FINAL TEST {String(testIndex + 1).padStart(2, '0')} / 03
                  </span>
                  <Pill tone="gold">占总分 {weightPct}%</Pill>
                </div>
                <h2 className="testBrief__title">{currentTest.name}</h2>
                <div className="testBrief__target">
                  <span className="testBrief__targetIcon">
                    <Crosshair size={18} />
                  </span>
                  <div>
                    <strong>{currentTest.targetLabel}</strong>
                    <p>{currentTest.targetDesc}</p>
                  </div>
                </div>
                <p className="testBrief__challenge">“{currentTest.challenge}”</p>

                <div className="testBrief__grid">
                  <div className="testBrief__cell">
                    <span className="eyebrow">测试依据</span>
                    <p>{TEST_WEIGHT_HINT[testId]}</p>
                  </div>
                  <div className="testBrief__cell">
                    <span className="eyebrow">临场发挥</span>
                    <p>指针进入金色区域时出手即为“完美”，额外提升测试得分。</p>
                  </div>
                  <div className="testBrief__cell">
                    <span className="eyebrow">你的武器</span>
                    <p>
                      锋利度 {Math.round(final.attrs.sharpness)} · 耐久 {Math.round(final.attrs.durability)} · 平衡{' '}
                      {Math.round(final.attrs.balance)}
                    </p>
                  </div>
                  <div className="testBrief__cell">
                    <span className="eyebrow">对手动态</span>
                    <p>{rival ? `${rival.name} 也将接受这项测试，成绩会在你出手后揭晓。` : '独立完成测试。'}</p>
                  </div>
                </div>

                <div className="testBrief__host">
                  <span className="hostBadge">程</span>
                  <p>
                    {testIndex === 0
                      ? '第一项测试，斩杀！让我们看看你的刀，能不能干净利落地把目标一分为二！'
                      : testIndex === 1
                        ? '第二项，强度！花架子到此为止，真刀真枪地硬碰硬吧！'
                        : '最后一项，锋利！冠军与亚军之间，也许就差这一刀！'}
                  </p>
                </div>

                <div className="ctaBar">
                  <div className="ctaBar__meta">
                    <span className="ctaBar__cost">
                      <Clock size={13} /> 三项测试不限工时 · 但机会只有一次
                    </span>
                  </div>
                  <button type="button" className="btn btn--ember btn--xl ctaBar__btn" onClick={beginTest}>
                    <Icon size={19} />
                    <span>凝神，开始测试</span>
                    <ChevronRight size={18} />
                  </button>
                </div>
              </motion.div>
            )}

            {stage === 'swing' && (
              <motion.div
                key={`swing-${testId}`}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3 }}
              >
                <TestTimingGame
                  testId={testId}
                  title={currentTest.name}
                  targetLabel={currentTest.targetLabel}
                  challenge={currentTest.challenge}
                  cycleMs={TEST_TIMING_CONFIG[testId].cycleMs}
                  sweetHalf={TEST_TIMING_CONFIG[testId].sweetHalf}
                  goodHalf={TEST_TIMING_CONFIG[testId].goodHalf}
                  onCommit={handleCommit}
                />
              </motion.div>
            )}

            {stage === 'result' && (
              <motion.div
                key={`result-${testId}-${revealed ? 'shown' : 'pending'}`}
                className="testResult"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3 }}
              >
                {!revealed || !playerScore ? (
                  <div className="testResult__pending">
                    <span className="testResult__pendingIcon">
                      <Sparkles size={22} />
                    </span>
                    <span className="eyebrow">
                      <Sparkles size={13} /> FINAL TEST {String(testIndex + 1).padStart(2, '0')} · {currentTest.name}
                    </span>
                    <h2>评委正在检查……</h2>
                    <p>
                      全场屏息。{currentTest.targetLabel}的结果、刃口的状况、以及三位评委的表情，都将决定这一项的分数。
                    </p>
                    <div className="testResult__pendingBar">
                      <span />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="testResult__top">
                      <span className="eyebrow">
                        <Icon size={13} /> {currentTest.name} · 结果揭晓
                      </span>
                      <Pill tone={playerScore.grade === 'perfect' ? 'gold' : playerScore.grade === 'fail' ? 'danger' : 'ember'}>
                        {playerScore.resultLabel}
                      </Pill>
                    </div>

                    <div className={clsx('testResult__hero', `testResult__hero--${playerScore.grade}`)}>
                      <div className="testResult__scoreWrap">
                        <span className="testResult__scoreLabel">得分</span>
                        <div className="testResult__score">
                          <AnimatedScore value={playerScore.score} />
                          <i>/ 10</i>
                        </div>
                        <div className="testResult__grade">
                          {playerScore.grade === 'perfect'
                            ? '完美表现'
                            : playerScore.grade === 'good'
                              ? '表现优秀'
                              : playerScore.grade === 'ok'
                                ? '勉强过关'
                                : '测试失利'}
                          <span className="dotSep">·</span>
                          出手时机：{timingWord(playerScore.timing)}
                        </div>
                      </div>
                      <p className="testResult__comment">“{playerScore.comment}”</p>
                    </div>

                    {rival && rivalTest(testId) && (
                      <div className="testResult__rival">
                        <GlyphAvatar glyph={rival.glyph} color={rival.color} size="sm" />
                        <div className="testResult__rivalMain">
                          <span>
                            {rival.name} · {weapon.tests[testId].name}
                          </span>
                          <p>{rivalTest(testId)?.comment}</p>
                        </div>
                        <div className="testResult__rivalScore">
                          <b>{rivalTest(testId)?.score.toFixed(1)}</b>
                          <em>{rivalTest(testId)?.resultLabel}</em>
                        </div>
                      </div>
                    )}

                    <div className="testResult__compare">
                      <div>
                        <span>你的{splitTestLabel(testId)}</span>
                        <b>{playerScore.score.toFixed(1)}</b>
                      </div>
                      <span className="testResult__vs">VS</span>
                      <div>
                        <span>{rival ? rival.name : '对手'}的{splitTestLabel(testId)}</span>
                        <b>{rivalTest(testId)?.score.toFixed(1) ?? '—'}</b>
                      </div>
                    </div>

                    {isLastTest && playerTestsAvg !== null && rivalTestsAvgValue(rival) !== null && (
                      <div className="testResult__projection">
                        <span>三项测试均分</span>
                        <b>
                          {playerTestsAvg.toFixed(2)} <i>vs</i> {rivalTestsAvgValue(rival)?.toFixed(2)}
                        </b>
                        <em>
                          决赛总分（含工艺评审）将在评审席正式揭晓：{round3Total(final.judgeAvg, playerTestsAvg).toFixed(2)}
                          <span className="dotSep">vs</span>
                          {round3Total(rival?.aiPlan?.r3?.judgeAvg ?? 0, rivalTestsAvgValue(rival) ?? 0).toFixed(2)}
                        </em>
                      </div>
                    )}

                    <div className="ctaBar">
                      <div className="ctaBar__meta">
                        <span className="ctaBar__cost">
                          <Check size={13} /> 第 {testIndex + 1} / 3 项测试已亮分
                        </span>
                      </div>
                      {isLastTest ? (
                        <button type="button" className="btn btn--ember btn--xl ctaBar__btn" onClick={viewResult}>
                          <Users size={19} />
                          <span>三项测试完成 · 进入最终评审</span>
                          <ArrowRight size={18} />
                        </button>
                      ) : (
                        <button type="button" className="btn btn--ember btn--xl ctaBar__btn" onClick={nextTest}>
                          <span>下一项：{weapon.tests[TEST_ORDER[testIndex + 1]].name}</span>
                          <ArrowRight size={18} />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>
    </div>
  );
}

function splitTestLabel(testId: TestId): string {
  return testId === 'kill' ? '斩杀' : testId === 'strength' ? '强度' : '锋利';
}

function rivalTestsAvgValue(rival: { aiPlan?: { r3?: { testsAvg?: number } } } | null): number | null {
  const v = rival?.aiPlan?.r3?.testsAvg;
  return typeof v === 'number' ? v : null;
}

function timingWord(timing: TimingGrade): string {
  return timing === 'perfect' ? '完美' : timing === 'good' ? '不错' : '失准';
}
