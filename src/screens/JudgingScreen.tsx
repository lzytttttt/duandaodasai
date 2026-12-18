import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import {
  ArrowRight,
  Award,
  Check,
  ChevronRight,
  Crown,
  Flame,
  Scale,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import type { JudgeScore, JudgingEvaluation, RoundId, SmithState, TestId } from '../game/types';
import { getTheme } from '../game/data/themes';
import { getWeapon } from '../game/data/weapons';
import { JUDGES, JUDGE_MAP } from '../game/data/judges';
import { HOST } from '../game/data/opponents';
import { METRIC_LABELS, ROUND_METRIC_KEYS } from '../game/commentary';
import { PRIZES, TEST_ORDER, ROUND_META } from '../game/constants';
import { roundLabel } from '../game/evaluation';
import { formatMoney, formatScore } from '../game/format';
import { sfx } from '../game/sfx';
import { worldTrigger } from '../game/worldBridge';
import { GlyphAvatar, Meter, Pill } from '../components/ui';

type Stage = 'intro' | 'scores' | 'craft' | 'tests' | 'verdict';
type AnyStage = Stage;

const TEST_LABEL: Record<TestId, string> = { kill: '斩杀测试', strength: '强度测试', sharpness: '锋利测试' };
const TEST_SHORT: Record<TestId, string> = { kill: '斩杀', strength: '强度', sharpness: '锋利' };

function initialsOf(name: string): string {
  return name.trim().charAt(0) || '刀';
}

function judgeColor(judgeId: string | undefined): string {
  return (judgeId && JUDGE_MAP[judgeId]?.color) || '#e0813f';
}

function judgeGlyph(judgeId: string | undefined): string {
  return (judgeId && JUDGE_MAP[judgeId]?.glyph) || '评';
}

function judgeName(judgeId: string | undefined): string {
  return (judgeId && JUDGE_MAP[judgeId]?.name) || '评委';
}

export function JudgingScreen() {
  const episode = useGameStore((s) => s.episode);
  const evaluation = useGameStore((s) => s.evaluation);
  const judgingRound = useGameStore((s) => s.judgingRound);
  const continueAfterJudging = useGameStore((s) => s.continueAfterJudging);

  const [stage, setStage] = useState<AnyStage>('intro');
  const [selectedId, setSelectedId] = useState('player');
  const [revealScores, setRevealScores] = useState(false);
  const [revealTests, setRevealTests] = useState(false);
  const [pending, setPending] = useState(false);
  const timersRef = useRef<number[]>([]);

  const round = (judgingRound ?? 1) as RoundId;
  const theme = episode ? getTheme(episode.themeId) : null;
  const weapon = episode ? getWeapon(episode.weaponId) : null;

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };
  const after = (ms: number, fn: () => void) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  };

  useEffect(
    () => () => {
      for (const id of timersRef.current) window.clearTimeout(id);
      timersRef.current = [];
    },
    [],
  );

  useEffect(() => {
    if (!episode || !evaluation) return;
    const hasPlayer = evaluation.ranking.includes('player');
    if (hasPlayer) setSelectedId('player');
    else setSelectedId(evaluation.ranking[0] || '');
  }, [episode, evaluation]);

  if (!episode || !evaluation || !theme || !weapon) return null;

  const participants = evaluation.ranking
    .map((id) => episode.smiths.find((s) => s.id === id))
    .filter((s): s is SmithState => Boolean(s));
  const player = episode.smiths.find((s) => s.isPlayer);
  const playerSurvived = Boolean(player?.alive);
  const selected = episode.smiths.find((s) => s.id === selectedId) || participants[0];
  const meta = ROUND_META[round];
  const isFinal = round === 3;
  const selectedScores: JudgeScore[] = evaluation.judgeScores[selected?.id || ''] || [];
  const selectedMetrics = evaluation.metrics[selected?.id || ''] || {};
  const selectedFlaws = evaluation.flaws[selected?.id || ''] || [];
  const selectedNotes = evaluation.notes?.[selected?.id || ''] || [];
  const metricKeys = ROUND_METRIC_KEYS[round];

  const detailReady = isFinal
    ? stage === 'craft'
      ? revealScores
      : stage === 'tests'
        ? revealTests
        : stage === 'verdict'
    : stage === 'scores'
      ? revealScores
      : stage === 'verdict';

  // ------------------------------------------------------------------ 亮分流程
  const scheduleScoreSounds = (rowCount: number, judgeCount: number) => {
    const stepMs = 130;
    let tick = 0;
    for (let r = 0; r < rowCount; r++) {
      for (let j = 0; j < judgeCount; j++) {
        after(tick * stepMs, () => sfx('scoreTick', { volume: 0.52 }));
        tick++;
      }
    }
    after(tick * stepMs + 120, () => sfx('scoreReveal', { volume: 0.7 }));
  };

  const startScoring = () => {
    clearTimers();
    setPending(false);
    const nextStage: Stage = isFinal ? 'craft' : 'scores';
    setStage(nextStage);
    setRevealScores(false);
    sfx('judgeEnter');
    after(360, () => {
      setRevealScores(true);
      scheduleScoreSounds(participants.length, 3);
    });
  };

  const startTests = () => {
    clearTimers();
    setStage('tests');
    setRevealTests(false);
    sfx('whoosh', { volume: 0.5 });
    after(360, () => {
      setRevealTests(true);
      TEST_ORDER.forEach((_, i) => {
        after(i * 360, () => sfx(i === TEST_ORDER.length - 1 ? 'scoreReveal' : 'scoreTick', { volume: 0.6 }));
      });
    });
  };

  const goVerdictRound12 = () => {
    if (pending) return;
    clearTimers();
    setPending(true);
    sfx('drumroll');
    after(950, () => {
      setStage('verdict');
      setPending(false);
      sfx(playerSurvived ? 'advance' : 'elimination');
      after(220, () => sfx(playerSurvived ? 'crowdCheer' : 'crowdCheer', { volume: playerSurvived ? 0.6 : 0.35 }));
    });
  };

  const goVerdictFinal = () => {
    if (pending) return;
    clearTimers();
    setPending(true);
    sfx('drumroll');
    after(1100, () => {
      setStage('verdict');
      setPending(false);
      const playerWon = evaluation.winnerId === 'player';
      worldTrigger({ type: 'celebrate', outcome: playerWon ? 'champion' : 'runnerUp' });
      sfx(playerWon ? 'fanfare' : 'defeatSting');
      after(playerWon ? 350 : 120, () => sfx('crowdCheer', { volume: playerWon ? 0.85 : 0.55 }));
    });
  };

  const handleContinue = () => {
    sfx('confirm');
    continueAfterJudging();
  };

  const showDetailPanel = stage === 'scores' || stage === 'craft' || stage === 'tests';
  const selectedTotal = evaluation.finalTotals[selected?.id || ''] ?? 0;
  const carry = evaluation.carryRatio ?? theme.r2CarryRatio;

  return (
    <div className={clsx('judgingScreen', showDetailPanel && 'has-detail')}>
      <div className="judgingScreen__scrim" aria-hidden="true" />

      <div className="judgingHead">
        <div className="eyebrow">
          JUDGING · {roundLabel(round)} · {meta.kicker}
        </div>
        <h1>
          评审时间<span>.</span>
        </h1>
        <p>
          {isFinal
            ? '工艺评审 40% + 实战测试 60%，冠军即将诞生。'
            : round === 1
              ? '三位评委将逐项检查刀身。本轮淘汰一人。'
              : `刀柄评审占 ${Math.round((1 - carry) * 100)}%，第一回合刀身分延续 ${Math.round(carry * 100)}%。本轮再淘汰一人。`}
        </p>
      </div>

      <div className={clsx('judgingMain', !showDetailPanel && 'judgingMain--wide')}>
        <AnimatePresence mode="wait" initial={false}>
          {/* ============================================================ 入场 */}
          {stage === 'intro' && (
            <motion.div
              key="intro"
              className="judgeIntro panel"
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.38, ease: 'easeOut' }}
            >
              <div className="judgeIntro__host">
                <span className="hostBadge">程</span>
                <p>
                  {isFinal
                    ? `${HOST.name}：两位刀匠的作品已经摆上评审桌。工艺评审占 40%，三项实战测试占 60%——冠军，就在眼前！`
                    : round === 1
                      ? `${HOST.name}：四把刀身，只有三把能继续走下去。三位评委，请给出你们的选择！`
                      : `${HOST.name}：刀柄是刀的衣装，也是它的灵魂。三位评委，请检视！`}
                </p>
              </div>

              <div className="judgeIntro__judges">
                {JUDGES.map((j, i) => (
                  <motion.div
                    key={j.id}
                    className="judgeCard"
                    style={{ ['--judge-color' as string]: j.color }}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.12 + i * 0.1, duration: 0.4 }}
                  >
                    <span className="judgeCard__glyph">{j.glyph}</span>
                    <div className="judgeCard__body">
                      <b>{j.name}</b>
                      <em>{j.title}</em>
                      <p>“{j.tagline}”</p>
                    </div>
                    <span className="judgeCard__weight">
                      <Scale size={12} /> 评审权重不同
                    </span>
                  </motion.div>
                ))}
              </div>

              <div className="judgeIntro__grid">
                {participants.map((sm) => (
                  <div key={sm.id} className={clsx('judgeIntro__contestant', sm.isPlayer && 'is-player')}>
                    <GlyphAvatar glyph={sm.glyph} color={sm.color} size="sm" you={sm.isPlayer} />
                    <div>
                      <b>{sm.name}</b>
                      <em>{sm.isPlayer ? '你的作品' : sm.nickname}</em>
                    </div>
                    <Pill tone={sm.isPlayer ? 'ember' : 'default'}>{sm.isPlayer ? '你' : '对手'}</Pill>
                  </div>
                ))}
              </div>

              <div className="judgeIntro__foot">
                <div className="judgeIntro__rules">
                  {isFinal ? (
                    <>
                      <span>工艺评审 40%</span>
                      <span>实战测试 60%</span>
                      <span>合计最高者夺冠</span>
                    </>
                  ) : (
                    <>
                      <span>三位评委亮分</span>
                      <span>去掉个人偏好？不，权重各不相同</span>
                      <span>总分最低者淘汰</span>
                    </>
                  )}
                </div>
                <button type="button" className="btn btn--ember btn--xl" onClick={startScoring}>
                  <Sparkles size={19} />
                  <span>{isFinal ? '亮出工艺评审分' : '请评委亮分'}</span>
                  <ChevronRight size={18} />
                </button>
              </div>
            </motion.div>
          )}

          {/* ============================================================ 亮分（R1 / R2 / 决赛工艺） */}
          {(stage === 'scores' || stage === 'craft') && (
            <motion.div
              key="scores"
              className="scoreBoard"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.32, ease: 'easeOut' }}
            >
              <div className="scoreBoard__head">
                <div>
                  <span className="eyebrow">
                    {isFinal ? 'CRAFT JUDGING · 工艺评审' : 'JUDGES SCORES · 评委亮分'}
                  </span>
                  <h2>
                    {isFinal ? `${weapon.name} · 工艺评审` : round === 1 ? '刀身评审亮分' : '刀柄评审亮分'}
                  </h2>
                </div>
                <Pill tone="gold">
                  <Flame size={12} /> {round === 3 ? '占总分 40%' : `第一回合 · ${theme.name}`}
                </Pill>
              </div>

              <div className="scoreRows">
                {participants.map((sm, rowIdx) => {
                  const scores = evaluation.judgeScores[sm.id] || [];
                  const total = evaluation.judgeAvg[sm.id] ?? 0;
                  const isSel = sm.id === selected?.id;
                  return (
                    <button
                      key={sm.id}
                      type="button"
                      className={clsx('scoreRow', isSel && 'is-selected', sm.isPlayer && 'is-player')}
                      onClick={() => {
                        sfx('click', { volume: 0.5 });
                        setSelectedId(sm.id);
                      }}
                    >
                      <span className="scoreRow__rank">{String(rowIdx + 1).padStart(2, '0')}</span>
                      <GlyphAvatar glyph={sm.glyph} color={sm.color} size="md" you={sm.isPlayer} />
                      <span className="scoreRow__who">
                        <b>{sm.name}</b>
                        <em>{sm.isPlayer ? '你的作品' : `${sm.nickname} · ${sm.style}`}</em>
                      </span>
                      <span className="scoreRow__judges">
                        {scores.map((sc, jIdx) => (
                          <span
                            key={sc.judgeId}
                            className={clsx('judgeScore', revealScores && 'is-revealed')}
                            style={{
                              ['--judge-color' as string]: judgeColor(sc.judgeId),
                              animationDelay: revealScores ? `${(rowIdx * 3 + jIdx) * 130}ms` : undefined,
                            }}
                          >
                            <i>{judgeGlyph(sc.judgeId)}</i>
                            <b>{revealScores ? sc.score.toFixed(1) : '·'}</b>
                            <em>{judgeName(sc.judgeId)}</em>
                          </span>
                        ))}
                      </span>
                      <span className="scoreRow__total">
                        <em>评审均分</em>
                        <b className={clsx(revealScores && 'is-revealed')}>
                          {revealScores ? total.toFixed(2) : '—'}
                        </b>
                      </span>
                    </button>
                  );
                })}
              </div>

              {round === 2 && (
                <p className="scoreBoard__note">
                  <Scale size={13} />
                  第二回合总分 = 刀柄评审分 × {Math.round((1 - carry) * 100)}% + 第一回合刀身评审分 ×{' '}
                  {Math.round(carry * 100)}%。
                </p>
              )}
              {isFinal && (
                <p className="scoreBoard__note">
                  <Scale size={13} />
                  两位决赛选手的实战测试仍在封存中。接下来，亮出三项测试成绩。
                </p>
              )}

              <div className="scoreBoard__foot">
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    sfx('click');
                    setStage('intro');
                  }}
                >
                  返回评审席
                </button>
                {!revealScores ? (
                  <span className="scoreBoard__waiting">
                    <span className="typingDots" /> 评委正在写下分数…
                  </span>
                ) : isFinal ? (
                  <button type="button" className="btn btn--ember btn--lg" onClick={startTests}>
                    <span>亮出实战测试成绩</span>
                    <ArrowRight size={17} />
                  </button>
                ) : (
                  <button type="button" className="btn btn--ember btn--lg" onClick={goVerdictRound12} disabled={pending}>
                    <span>{pending ? '结果即将宣布…' : '宣布淘汰结果'}</span>
                    <ArrowRight size={17} />
                  </button>
                )}
              </div>
            </motion.div>
          )}

          {/* ============================================================ 决赛：三项测试亮分 */}
          {stage === 'tests' && (
            <motion.div
              key="tests"
              className="finalTestsBoard"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.32, ease: 'easeOut' }}
            >
              <div className="scoreBoard__head">
                <div>
                  <span className="eyebrow">FINAL TESTS · 实战测试</span>
                  <h2>三项测试 · 冠军的最后拼图</h2>
                </div>
                <Pill tone="ember">
                  <Flame size={12} /> 占总分 60%
                </Pill>
              </div>

              <div className="ftBoard">
                <div className="ftBoard__row ftBoard__row--head">
                  <span className="ftBoard__test">测试项目</span>
                  {participants.map((sm) => (
                    <span key={sm.id} className={clsx('ftBoard__who', sm.isPlayer && 'is-player')}>
                      <GlyphAvatar glyph={sm.glyph} color={sm.color} size="sm" you={sm.isPlayer} />
                      <b>{sm.name}</b>
                    </span>
                  ))}
                </div>

                {TEST_ORDER.map((testId, i) => (
                  <div
                    key={testId}
                    className={clsx('ftBoard__row', 'ftBoard__testRow', revealTests && 'is-revealed')}
                    style={{ animationDelay: revealTests ? `${i * 340}ms` : undefined }}
                  >
                    <span className="ftBoard__test">
                      <b>{TEST_LABEL[testId]}</b>
                      <em>权重 {Math.round(weapon.testWeights[testId] * 100)}%</em>
                    </span>
                    {participants.map((sm) => {
                      const ts = evaluation.testScores?.[sm.id]?.find((t) => t.testId === testId);
                      return (
                        <span key={sm.id} className="ftBoard__score">
                          <b>{revealTests && ts ? ts.score.toFixed(1) : '—'}</b>
                          <em>{revealTests && ts ? ts.resultLabel : '待揭晓'}</em>
                        </span>
                      );
                    })}
                  </div>
                ))}

                <div className="ftBoard__row ftBoard__testRow ftBoard__sumRow">
                  <span className="ftBoard__test">
                    <b>测试均分</b>
                    <em>三项加权</em>
                  </span>
                  {participants.map((sm) => (
                    <span key={sm.id} className="ftBoard__score">
                      <b>{revealTests ? ((evaluation.testsAvg?.[sm.id] ?? 0).toFixed(2)) : '—'}</b>
                      <em>× 60%</em>
                    </span>
                  ))}
                </div>
                <div className="ftBoard__row ftBoard__testRow ftBoard__sumRow ftBoard__sumRow--craft">
                  <span className="ftBoard__test">
                    <b>工艺评审分</b>
                    <em>× 40%</em>
                  </span>
                  {participants.map((sm) => (
                    <span key={sm.id} className="ftBoard__score">
                      <b>{formatScore(evaluation.judgeAvg[sm.id])}</b>
                      <em>评委均分</em>
                    </span>
                  ))}
                </div>
              </div>

              <div className="ftBoard__mystery">
                <Sparkles size={15} />
                <span>最终总分已封存 · 工艺 40% + 测试 60%</span>
                <b>?</b>
              </div>

              <div className="scoreBoard__foot">
                <button type="button" className="btn btn--ghost btn--sm" onClick={startTests}>
                  重新亮测试分
                </button>
                {!revealTests ? (
                  <span className="scoreBoard__waiting">
                    <span className="typingDots" /> 正在读取测试成绩…
                  </span>
                ) : (
                  <button type="button" className="btn btn--ember btn--lg" onClick={goVerdictFinal} disabled={pending}>
                    <Crown size={18} />
                    <span>{pending ? '冠军即将揭晓…' : '揭晓最终冠军'}</span>
                    <ArrowRight size={17} />
                  </button>
                )}
              </div>
            </motion.div>
          )}

          {/* ============================================================ 淘汰 / 冠军揭晓 */}
          {stage === 'verdict' && (
            <motion.div
              key="verdict"
              className="verdict"
              initial={{ opacity: 0, scale: 0.97, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              {!isFinal ? (
                <RoundVerdict
                  round={round}
                  evaluation={evaluation}
                  participants={participants}
                  playerSurvived={playerSurvived}
                  onContinue={handleContinue}
                />
              ) : (
                <FinalVerdict
                  evaluation={evaluation}
                  participants={participants}
                  weaponName={weapon.name}
                  onContinue={handleContinue}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ============================================================ 右侧：选手点评 */}
      {showDetailPanel && selected && (
        <motion.aside
          className="judgeDetail panel"
          initial={{ opacity: 0, x: 22 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 22 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          aria-label="评委托点评"
        >
          <header className="judgeDetail__head">
            <GlyphAvatar glyph={selected.glyph} color={selected.color} size="lg" you={selected.isPlayer} />
            <div>
              <span className="eyebrow">JUDGES' VERDICT</span>
              <h2>{selected.name}</h2>
              <p>{selected.isPlayer ? '你的作品' : selected.nickname}</p>
            </div>
            <div className="judgeDetail__total">
              <span>当前总分</span>
              <b>{detailReady ? formatScore(selectedTotal) : '—'}</b>
            </div>
          </header>

          {!detailReady ? (
            <div className="judgeDetail__waiting">
              <span className="typingDots" />
              评委正在打分，亮分后即可查看完整点评。
            </div>
          ) : (
            <div className="judgeDetail__scroll">
              <section className="judgeDetail__section">
                <span className="eyebrow">评委点评</span>
                <div className="judgeComments">
                  {selectedScores.map((sc) => {
                    const judge = JUDGE_MAP[sc.judgeId];
                    return (
                      <div
                        key={sc.judgeId}
                        className="judgeComment"
                        style={{ ['--judge-color' as string]: judge?.color || '#e0813f' }}
                      >
                        <span className="judgeComment__glyph">{judge?.glyph || '评'}</span>
                        <div className="judgeComment__body">
                          <div className="judgeComment__top">
                            <b>{judge?.name || sc.judgeId}</b>
                            <em>{judge?.title}</em>
                            <strong>{sc.score.toFixed(1)}</strong>
                          </div>
                          <p>“{sc.comment}”</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="judgeDetail__section">
                <span className="eyebrow">指标拆解</span>
                <div className="judgeDetail__metrics">
                  {metricKeys.map((key) => (
                    <Meter
                      key={key}
                      label={METRIC_LABELS[key] || key}
                      value={selectedMetrics[key as keyof typeof selectedMetrics] ?? 0}
                      compact
                    />
                  ))}
                </div>
              </section>

              {selectedFlaws.length > 0 && (
                <section className="judgeDetail__section">
                  <span className="eyebrow">瑕疵记录</span>
                  <div className="judgeDetail__flaws">
                    {selectedFlaws.map((f) => (
                      <div key={f.id} className={clsx('flawLine', `flawLine--s${f.severity}`)}>
                        <X size={13} />
                        <div>
                          <b>{f.label}</b>
                          <p>{f.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {selectedNotes.length > 0 && (
                <section className="judgeDetail__section">
                  <span className="eyebrow">对手工艺档案</span>
                  <ul className="judgeDetail__notes">
                    {selectedNotes.map((n) => (
                      <li key={n}>
                        <Check size={12} /> {n}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {selected.isPlayer && round === 2 && (
                <p className="judgeDetail__carry">
                  第二回合总分 = 刀柄评审 {formatScore(evaluation.judgeAvg['player'])} ×{' '}
                  {Math.round((1 - carry) * 100)}% + 刀身延续{' '}
                  {formatScore(carry > 0 ? selectedTotal - (1 - carry) * evaluation.judgeAvg['player'] : 0)} ×{' '}
                  {Math.round(carry * 100)}%
                </p>
              )}
            </div>
          )}
        </motion.aside>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 第一/二回合淘汰揭晓
// ---------------------------------------------------------------------------
function RoundVerdict({
  round,
  evaluation,
  participants,
  playerSurvived,
  onContinue,
}: {
  round: RoundId;
  evaluation: JudgingEvaluation;
  participants: SmithState[];
  playerSurvived: boolean;
  onContinue: () => void;
}) {
  const eliminatedId = evaluation.eliminatedId;
  const survivors = participants.filter((sm) => sm.id !== eliminatedId);
  const eliminated = participants.find((sm) => sm.id === eliminatedId);

  return (
    <div className="roundVerdict">
      <div className="verdict__top">
        <span className="eyebrow">THE VERDICT · 评审结果</span>
        <h2>
          {round === 1 ? '第一回合 · 谁能继续走下去？' : '第二回合 · 决赛名单揭晓'}
        </h2>
      </div>

      <div className="qualifierGrid">
        {survivors.map((sm, i) => (
          <motion.div
            key={sm.id}
            className={clsx('qualifierCard panel', sm.isPlayer && 'is-player')}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 + i * 0.12, duration: 0.42 }}
          >
            <span className="stamp stamp--pass">
              <Check size={13} /> 晋级
            </span>
            <GlyphAvatar glyph={sm.glyph} color={sm.color} size="lg" you={sm.isPlayer} />
            <div className="qualifierCard__name">
              <b>{sm.name}</b>
              <em>{sm.isPlayer ? '你的作品' : sm.nickname}</em>
            </div>
            <div className="qualifierCard__score">
              <span>总分</span>
              <b>{formatScore(evaluation.finalTotals[sm.id])}</b>
            </div>
          </motion.div>
        ))}
      </div>

      {eliminated && (
        <motion.div
          className={clsx('eliminatedCard panel', eliminated.isPlayer && 'is-player')}
          initial={{ opacity: 0, y: 22, filter: 'grayscale(0.2)' }}
          animate={{ opacity: 1, y: 0, filter: 'grayscale(0.35)' }}
          transition={{ delay: 0.55, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="stamp stamp--out">淘汰</span>
          <GlyphAvatar glyph={eliminated.glyph} color={eliminated.color} size="lg" dead={!eliminated.isPlayer} you={eliminated.isPlayer} />
          <div className="eliminatedCard__who">
            <span className="eyebrow">本回合止步</span>
            <b>{eliminated.name}</b>
            <p>
              {eliminated.isPlayer
                ? '很遗憾，你的锻刀之旅在这里停下了。但每一道锤痕，都会留在下一把刀上。'
                : `${eliminated.catchphrase}——但今晚，属于${eliminated.name}的舞台到此为止。`}
            </p>
          </div>
          <div className="eliminatedCard__score">
            <span>总分</span>
            <b>{formatScore(evaluation.finalTotals[eliminated.id])}</b>
          </div>
        </motion.div>
      )}

      <div className="verdict__foot">
        <div className="verdict__msg">
          {playerSurvived ? (
            <>
              <Flame size={16} /> 你成功晋级！
              {round === 1 ? ' 下一回合：刀柄定乾坤，别让刀身等太久。' : ' 决赛在即，终极武器正在等待它的主人。'}
            </>
          ) : (
            <>
              <Flame size={16} /> 止步不是终点。调整策略，再来一集。
            </>
          )}
        </div>
        <button type="button" className="btn btn--ember btn--xl" onClick={onContinue}>
          <span>{playerSurvived ? (round === 1 ? '晋级第二回合：刀柄定乾坤' : '迎接决赛题目') : '接受结果，离开赛场'}</span>
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 决赛冠军揭晓
// ---------------------------------------------------------------------------
function FinalVerdict({
  evaluation,
  participants,
  weaponName,
  onContinue,
}: {
  evaluation: JudgingEvaluation;
  participants: SmithState[];
  weaponName: string;
  onContinue: () => void;
}) {
  const winnerId = evaluation.winnerId || evaluation.ranking[0];
  const winner = participants.find((sm) => sm.id === winnerId) || participants[0];
  const loser = participants.find((sm) => sm.id !== winnerId);
  const playerWon = winnerId === 'player';

  return (
    <div className="finalVerdict">
      <motion.div
        className={clsx('championBanner', playerWon ? 'is-player' : 'is-rival')}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.1, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="championBanner__rays" aria-hidden="true" />
        <motion.span
          className="championBanner__crown"
          initial={{ y: -26, opacity: 0, rotate: -10 }}
          animate={{ y: 0, opacity: 1, rotate: 0 }}
          transition={{ delay: 0.35, type: 'spring', stiffness: 180, damping: 14 }}
        >
          <Crown size={38} fill="currentColor" />
        </motion.span>
        <span className="eyebrow">CHAMPION · 本集冠军</span>
        <h2>{winner?.name}</h2>
        <p className="championBanner__sub">
          {playerWon
            ? `你打造的「${weaponName}」征服了三位评委与测试场！`
            : `${winner?.name} 凭借「${weaponName}」夺得了本集冠军。`}
        </p>
        <div className="championBanner__total">
          <span>决赛总分</span>
          <b>{formatScore(evaluation.finalTotals[winnerId])}</b>
        </div>
        <div className="championBanner__prize">
          <Trophy size={16} /> {formatMoney(PRIZES.champion)} 奖金 · 冠军腰带
        </div>
      </motion.div>

      <div className="finalCompare panel">
        <div className="finalCompare__head">
          <span className="eyebrow">FINAL SCOREBOARD · 决赛总分</span>
          <span>工艺评审 40% + 实战测试 60%</span>
        </div>
        {evaluation.ranking.map((id, idx) => {
          const sm = participants.find((s) => s.id === id);
          if (!sm) return null;
          const craft = evaluation.judgeAvg[id] ?? 0;
          const tests = evaluation.testsAvg?.[id] ?? 0;
          const total = evaluation.finalTotals[id] ?? 0;
          const isWinner = id === winnerId;
          return (
            <div key={id} className={clsx('finalCompare__row', isWinner && 'is-winner', sm.isPlayer && 'is-player')}>
              <span className="finalCompare__place">{idx === 0 ? '冠军' : '亚军'}</span>
              <GlyphAvatar glyph={sm.glyph} color={sm.color} size="md" you={sm.isPlayer} />
              <div className="finalCompare__who">
                <b>{sm.name}</b>
                <em>{sm.isPlayer ? '你的作品' : sm.nickname}</em>
              </div>
              <div className="finalCompare__part">
                <span>工艺</span>
                <b>{craft.toFixed(2)}</b>
              </div>
              <div className="finalCompare__part">
                <span>测试</span>
                <b>{tests.toFixed(2)}</b>
              </div>
              <div className="finalCompare__total">
                <span>总分</span>
                <b>{total.toFixed(2)}</b>
              </div>
            </div>
          );
        })}
      </div>

      {loser && (
        <p className="finalVerdict__runner">
          <Award size={14} />
          {loser.isPlayer
            ? `你获得本集亚军。${playerWon ? '' : '只差一步，下一次把腰带带回家。'}`
            : `${loser.name} 获得本集亚军。`}
        </p>
      )}

      <div className="verdict__foot">
        <div className="verdict__msg">
          {playerWon ? (
            <>
              <Sparkles size={16} /> 冠军！一万美元、冠军腰带，还有属于你的传奇。
            </>
          ) : (
            <>
              <Flame size={16} /> 亚军同样值得掌声。记住这一刻，下一集再来。
            </>
          )}
        </div>
        <button type="button" className="btn btn--ember btn--xl" onClick={onContinue}>
          <Trophy size={19} />
          <span>{playerWon ? '登上冠军领奖台' : '走上领奖台'}</span>
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}
