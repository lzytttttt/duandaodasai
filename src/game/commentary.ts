import type { Flaw, JudgeScore, MetricsMap, RoundId, TestGrade, TestId, WeaponDef } from './types';
import { JUDGES } from './data/judges';
import type { Rng } from './rng';
import { pickOne } from './rng';

export const ROUND_METRIC_KEYS: Record<RoundId, string[]> = {
  1: ['form', 'heat', 'edge', 'pattern', 'finish'],
  2: ['fit', 'comfort', 'strength', 'beauty'],
  3: ['style', 'craft', 'heat', 'edgeCraft', 'handle'],
};

export const METRIC_LABELS: Record<string, string> = {
  form: '轮廓造型',
  heat: '热处理',
  edge: '刃口',
  pattern: '花纹工艺',
  finish: '完成度',
  fit: '装配贴合',
  comfort: '握持舒适',
  strength: '结构强度',
  beauty: '工艺美感',
  style: '形制还原',
  craft: '工艺细节',
  edgeCraft: '刃口工艺',
  handle: '握柄与平衡',
};

export const METRIC_HINTS: Record<string, string> = {
  form: '刀身轮廓、线条与整体比例',
  heat: '淬火时机、回火与内应力控制',
  edge: '研磨精度、刃口几何与锋利度',
  pattern: '花纹、刃纹与表面层次',
  finish: '打磨、细节与完成度',
  fit: '护手、刀身与握柄的装配精度',
  comfort: '握持手感与人体工学',
  strength: '结构稳固程度与抗冲击能力',
  beauty: '握柄、护手与表面处理的视觉表现',
  style: '与历史形制、武器要求的契合程度',
  craft: '花纹、表面处理与整体工艺细节',
  edgeCraft: '刃口研磨、角度与热处理配合',
  handle: '握柄舒适、强度、美观与配重的综合表现',
};

export const FLAW_LABELS: Record<string, string> = {
  crack: '淬火裂纹',
  warp: '刀身弯曲',
  delam: '夹层夹渣',
  overheat: '晶粒粗大',
  coldShut: '锻合不良',
  grindFlaw: '刃线不匀',
  loose_guard: '护手松动',
  rough_grip: '握柄毛糙',
};

type Tone = 'high' | 'good' | 'low';

const COMMENTS: Record<string, Record<RoundId, Record<Tone, string[]>>> = {
  zhou: {
    1: {
      high: [
        '火候拿捏得准，{top}挑不出毛病，{low}也过得去。',
        '热处理干净利落，刀身该硬的地方硬、该韧的地方韧。{top}，漂亮。',
        '这是内行的手艺，{top}扎实，整体结构我放心。',
      ],
      good: [
        '{top}做得不错，但{low}还差点火候，回去再练。',
        '基本功在，热处理也算稳当，只是{low}拖了后腿。',
        '能用，但离精品还差一口气。把{low}补上，分数自然上来。',
      ],
      low: [
        '{low}的问题太明显，{top}救不回来。',
        '火候没控住，钢自己先泄了气——回去重新认识你的炉子。',
        '这个状态拿在手里，我不敢用力。{low}必须返工。',
      ],
    },
    2: {
      high: [
        '装配严丝合缝，{top}很扎实，握在手里就有信心。',
        '结构做得漂亮，{low}也没掉链子，是一把能上战场的刀。',
        '握柄与刀身的结合很稳，{top}和强度都到位了。',
      ],
      good: [
        '整体结构还算牢靠，{top}不错，但{low}仍需打磨。',
        '能用，也敢用，不过{low}还没到让我眼前一亮的地步。',
        '装配没出大错，{low}是接下来要补的功课。',
      ],
      low: [
        '{low}不过关，握在手里都让人提心吊胆。',
        '结构是刀柄的命。{top}再好看，{low}不行就是不行。',
        '这样的装配我不敢拿去劈砍，{low}必须重做。',
      ],
    },
    3: {
      high: [
        '热处理和结构都撑住了，{top}配得上这把{weapon}。',
        '从锻造到装配都透着一个稳字，{low}也处理得干净。',
        '这才是冠军级的手艺，{top}扎实得让人无话可说。',
      ],
      good: [
        '{top}做得不错，但{low}还不足以让它成为一把传奇。',
        '能打，能用，不过{low}让它离完美还差一步。',
        '整体有模有样，{low}仍需要再下功夫。',
      ],
      low: [
        '{low}是硬伤，这样的{weapon}我不放心交到战士手里。',
        '{top}也许还能看，但{low}不过关，一切都白搭。',
        '火候与结构都没稳住，这不是冠军该有的水准。',
      ],
    },
  },
  su: {
    1: {
      high: [
        '{top}令人过目难忘，细节里藏着真正的匠心。',
        '刀身线条流畅，{top}尤其动人，连{low}也照顾得妥帖。',
        '这是会让我在博物馆里驻足的作品。{top}，无可挑剔。',
      ],
      good: [
        '{top}有想法，但{low}还透着几分仓促。',
        '整体气质不错，若{low}再讲究些，会动人得多。',
        '看得出用心，只是{low}没跟上{top}的脚步。',
      ],
      low: [
        '{low}让整把刀显得粗糙，{top}也难掩遗憾。',
        '工艺是匠人的签名，而这一份签名，{low}写得太潦草了。',
        '它现在只是一块钢。{low}不解决，就还称不上作品。',
      ],
    },
    2: {
      high: [
        '{top}处理得细腻而克制，握柄的每一道弧线都恰到好处。',
        '护手、握柄与表面处理彼此呼应，{low}也毫不敷衍。',
        '我会愿意把它摆在灯光下欣赏。{top}，非常迷人。',
      ],
      good: [
        '{top}赏心悦目，可惜{low}泄了几分气韵。',
        '设计方向是对的，但{low}让整体精致度打了折扣。',
        '有工艺的影子，只是{low}还没磨到该有的模样。',
      ],
      low: [
        '{low}太过粗糙，几乎毁掉了材料本身的质感。',
        '握柄是刀的衣装，{low}让它看起来像没来得及打扮就上了台。',
        '{top}或许尚有亮点，但{low}实在让人难以忽略。',
      ],
    },
    3: {
      high: [
        '{top}与{weapon}的形制相得益彰，是一把有灵魂的武器。',
        '每一处收尾都经得起近看，{top}和{low}都透着修养。',
        '它让我想起博物馆里那些被灯光追逐的杰作。',
      ],
      good: [
        '{top}颇具神采，不过{low}与这件{weapon}的气场还不太合。',
        '看得出对形制的理解，只是{low}仍显得差强人意。',
        '它有成为杰作的骨架，但{low}还没有填上血肉。',
      ],
      low: [
        '{low}让它失去了{weapon}应有的神韵。',
        '形制不是照猫画虎。{low}不过关，就只是形似。',
        '离“作品”二字，它还有很长的路要走。',
      ],
    },
  },
  qin: {
    1: {
      high: [
        '上手就舒服，{top}经得起折腾，{low}也不含糊。',
        '刃口有劲儿，重心也稳。{top}到位了，我敢拿它上战场。',
        '没有花架子，{top}和热处理都是实打实的硬功夫。',
      ],
      good: [
        '能用，但{low}还欠些火候，关键时刻可能掉链子。',
        '{top}还行，真要拿命去拼，{low}让我有点犹豫。',
        '有实战的样子了，只是{low}还得再练。',
      ],
      low: [
        '{low}这种东西上了战场会要命的，{top}救不了它。',
        '拿在手里就没底。先把{low}解决，再谈别的。',
        '别跟我讲花活，{low}不过关，就是不合格。',
      ],
    },
    2: {
      high: [
        '握得稳、控得住。{top}不是摆设，实战里能省不少力气。',
        '结构经得起我用力掰，{low}也不含糊，这才是干活的刀。',
        '手感很实在，{top}和装配都让人放心。',
      ],
      good: [
        '握持感还行，但{low}在剧烈挥砍时可能会出问题。',
        '能握，能挥，不过{low}还不到我能完全信任的程度。',
        '{top}过关，{low}还得再改。',
      ],
      low: [
        '{low}？我用力挥两下它就敢松给我看。',
        '一支刀柄首先得握得住。{top}再好，{low}不行就是零。',
        '别拿这种{low}的作品上测试场，会出洋相的。',
      ],
    },
    3: {
      high: [
        '能斩、能扛、能切，{top}配得上实战。{weapon}，好刀。',
        '测试场见真章。它的表现证明{top}不是靠嘴说出来的。',
        '重心趁手、刃口可靠，{low}也没成为短板。我喜欢。',
      ],
      good: [
        '实战表现还行，但{low}在真正的硬碰硬里会吃亏。',
        '能用，但离“可靠”还差一点，{low}是个隐患。',
        '{top}还可以，{low}必须再练。',
      ],
      low: [
        '{low}在测试里已经暴露无遗，这样的{weapon}我不收。',
        '实战不会给你第二次机会。{low}，就是它出局的原因。',
        '嘴上说得再好听，{low}一碰就露馅。',
      ],
    },
  },
};

const FLAW_LINES: Record<string, Record<string, string>> = {
  zhou: {
    crack: '而且刀身上那道裂纹，是热处理最忌讳的败笔。',
    warp: '刀身还带着弯曲，热处理分数先扣一半。',
    delam: '夹层没锻合，花纹再漂亮也是空架子。',
    overheat: '晶粒烧粗了，刃口和韧性都得打折。',
    coldShut: '锻合不透，刀身里还藏着没敲实的部分。',
    grindFlaw: '刃线走成那样，研磨的时候心思飘到哪去了？',
    loose_guard: '护手和刀身之间松得能塞进一张纸，这不行。',
    rough_grip: '握柄粗糙成这样，手感先输一半。',
  },
  su: {
    crack: '那道裂纹，像在一幅画上划了一刀，可惜。',
    warp: '弯曲破坏了刀身的线条，气质大打折扣。',
    delam: '花纹在夹层处断开了，像一首没写完的诗。',
    overheat: '火候过了，原本可以更细腻的纹理变得粗糙。',
    coldShut: '锤痕里藏着犹豫，刀身少了那份从容。',
    grindFlaw: '刃线起伏，看得出手在最后一刻没有稳住。',
    loose_guard: '护手处那道缝隙，让精致的努力功亏一篑。',
    rough_grip: '握柄的轮廓还不够自信，细节出卖了你。',
  },
  qin: {
    crack: '这道裂纹意味着它一上战场就可能断，没得商量。',
    warp: '刀弯了，劈砍轨迹就不受控，实战里很致命。',
    delam: '夹层就是隐患，真用力劈下去它可能分层。',
    overheat: '烧过头了，这种刃口砍两下就得卷。',
    coldShut: '没锻透的地方，就是最先出问题的地方。',
    grindFlaw: '刃线不匀，切割阻力会变大，还容易跑偏。',
    loose_guard: '护手松动，全力劈砍时最先出事的就是它。',
    rough_grip: '握柄打滑，再好的刃口也发挥不出来。',
  },
};

function toneFor(score: number): Tone {
  if (score >= 8.3) return 'high';
  if (score >= 6.8) return 'good';
  return 'low';
}

export function roundMetricExtremes(round: RoundId, metrics: MetricsMap): { topKey: string; lowKey: string; top: number; low: number } {
  const keys = ROUND_METRIC_KEYS[round];
  let topKey = keys[0];
  let lowKey = keys[0];
  for (const key of keys) {
    const value = metrics[key as keyof MetricsMap] ?? 0;
    if (value > (metrics[topKey as keyof MetricsMap] ?? 0)) topKey = key;
    if (value < (metrics[lowKey as keyof MetricsMap] ?? 0)) lowKey = key;
  }
  return {
    topKey,
    lowKey,
    top: metrics[topKey as keyof MetricsMap] ?? 0,
    low: metrics[lowKey as keyof MetricsMap] ?? 0,
  };
}

export interface CommentContext {
  weaponName?: string;
  flaws?: Flaw[];
}

/** 依据评委人设、回合、指标与瑕疵生成点评。 */
export function generateJudgeComment(
  judgeId: string,
  round: RoundId,
  metrics: MetricsMap,
  score: number,
  rng: Rng,
  ctx: CommentContext = {},
): string {
  const tone = toneFor(score);
  const pool = COMMENTS[judgeId]?.[round]?.[tone] || ['继续努力。'];
  const { topKey, lowKey } = roundMetricExtremes(round, metrics);
  const top = METRIC_LABELS[topKey] || topKey;
  const low = METRIC_LABELS[lowKey] || lowKey;
  const weapon = ctx.weaponName || '武器';
  let text = pickOne(rng, pool).replaceAll('{top}', top).replaceAll('{low}', low).replaceAll('{weapon}', weapon);
  const flaws = ctx.flaws || [];
  if (flaws.length > 0) {
    const severe = [...flaws].sort((a, b) => b.severity - a.severity)[0];
    const line = FLAW_LINES[judgeId]?.[severe.id];
    if (line && (tone !== 'high' || severe.severity >= 2 || rng() < 0.45)) {
      text += ' ' + line;
    }
  }
  return text;
}

export function generateJudgeScores(
  round: RoundId,
  metrics: MetricsMap,
  scoreEach: (judgeId: string) => number,
  rng: Rng,
  ctx: CommentContext = {},
): JudgeScore[] {
  return JUDGES.map((judge) => {
    const score = scoreEach(judge.id);
    return {
      judgeId: judge.id,
      score,
      comment: generateJudgeComment(judge.id, round, metrics, score, rng, ctx),
    };
  });
}

// ---------------------------------------------------------------------------
// 测试文案
// ---------------------------------------------------------------------------
export const TEST_LABELS: Record<TestId, Record<TestGrade, string>> = {
  kill: { perfect: '一刀两断', good: '干脆斩断', ok: '勉强切开', fail: '未能斩断' },
  strength: { perfect: '毫发无伤', good: '稳稳扛住', ok: '刃口微卷', fail: '当场崩裂' },
  sharpness: { perfect: '吹毛断发', good: '顺滑切开', ok: '切口毛糙', fail: '刃口打滑' },
};

const TEST_COMMENTS: Record<TestId, Record<TestGrade, string[]>> = {
  kill: {
    perfect: [
      '刀光一闪，靶标已分为两截，切口平整得像用尺子量过。评委席传来压抑不住的惊叹。',
      '几乎没有多余的动作，刃口顺着预想的轨迹一掠而过，干净得让人屏住呼吸。',
    ],
    good: [
      '目标被利落地斩断，切口基本平整，刃口没有拖泥带水。现场响起一片掌声。',
      '一击命中，靶标应声而断。虽然收势略显保守，但这仍是一次漂亮的斩杀。',
    ],
    ok: [
      '目标被劈开了，但切口参差不齐，显然刃口或发力还有余地。评委们交换了一个眼神。',
      '刀身切入了目标，却没能干脆地一分为二。结果算过关，但谈不上赏心悦目。',
    ],
    fail: [
      '刀身卡在目标里，场面一度十分尴尬。工作人员花了些力气才把它拔出来。',
      '这一刀既没斩断目标，也没能全身而退，刃口的表现让人捏了把汗。',
    ],
  },
  strength: {
    perfect: [
      '“铛”的一声巨响，靶标被硬生生劈开，刀身却稳如磐石——刃口不崩、不卷、不弯。评委缓缓点头。',
      '硬碰硬的一击，冲击力顺着刀身传到握柄，却消失得无影无踪。这就是热处理与韧性的胜利。',
    ],
    good: [
      '刀身扛住了冲击，刃口只有极轻微的磨损，整体结构依然可靠。',
      '沉重的撞击声回荡在演播厅里，刀身晃了晃，但很快稳住了。它经受住了考验。',
    ],
    ok: [
      '刀身没有折断，但刃口明显卷了一块。实战中，这意味着需要立刻修整。',
      '冲击被硬扛了下来，代价是刃口出现了肉眼可见的损伤。评委的眉头皱了一下。',
    ],
    fail: [
      '一声让人心碎的脆响——刀身没能扛住这次冲击。评委席上有人轻轻叹了口气。',
      '这不是运气问题，是热处理与结构的问题。断裂的刀身被放到了评审桌上。',
    ],
  },
  sharpness: {
    perfect: [
      '刀刃划过，几乎没有遇到任何阻力。切口平滑如镜，连最挑剔的评委都挑不出毛病。',
      '如热刀切黄油一般顺滑。围观的人还没看清动作，测试已经结束了。',
    ],
    good: [
      '刃口顺畅地划开了目标，切口干净整齐，锋利度令人满意。',
      '几乎没有停顿，刀身轻巧地掠过。刃口保持性达到了优秀的水准。',
    ],
    ok: [
      '目标被切开了，但中途有轻微的卡顿，切口也略显毛糙。刃口还能更锋利。',
      '最终还是切开了，只是过程不够流畅。评委记下了这一点。',
    ],
    fail: [
      '刃口在目标表面打滑，没能顺利切入。再好的形制，也经不起这样的锋利度。',
      '这一刀更像是“压开”而不是“切开”。刃口功夫还需要回炉重练。',
    ],
  },
};

export function pickTestComment(testId: TestId, grade: TestGrade, rng: Rng): string {
  const pool = TEST_COMMENTS[testId][grade];
  return pickOne(rng, pool);
}

export function gradeFromScore(score: number): TestGrade {
  if (score >= 8.6) return 'perfect';
  if (score >= 7.2) return 'good';
  if (score >= 5.2) return 'ok';
  return 'fail';
}

export function testTitle(weapon: WeaponDef, testId: TestId): string {
  return weapon.tests[testId].name;
}
