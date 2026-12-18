import { create } from 'zustand';
import type {
  AudioSettings,
  BladeResult,
  CareerRecord,
  CareerSave,
  Difficulty,
  EdgeAngle,
  EpisodeState,
  FeedItem,
  FinalResult,
  FinaleOutcome,
  FinalStep,
  ForgeStep,
  HandleResult,
  JudgingEvaluation,
  ModalKind,
  QuenchMediumId,
  RoundDraft,
  RoundId,
  Screen,
  ShotName,
  SmithState,
  TestId,
  TestScore,
  TimingGrade,
  WeaponDef,
} from './types';
import { getTheme } from './data/themes';
import { getWeapon } from './data/weapons';
import { STEEL_MAP, QUENCH_MAP } from './data/steels';
import { REFINE_MAP, TECH_MAP } from './data/techniques';
import { FINISH_MAP, GUARD_MAP, HANDLE_MAP } from './data/materials';
import { HOST } from './data/opponents';
import { AI_TASKS } from './ai';
import { COSTS, SHOT_FOR_TEST, TEST_ORDER } from './constants';
import { buildFinalCraft, buildRound1Outcome, buildRound2Outcome, buildRound3Outcome } from './evaluation';
import { computeTestScore, TIMING_SCORE } from './scoring';
import {
  DEFAULT_PLAYER_NAME,
  createEpisode,
  defaultCareer,
  loadCareerSave,
  nextEpisodeNumber,
  persistCareerSave,
  taskInfoFor,
} from './episode';
import { clamp, hashSeed, mulberry32, roundTo } from './rng';

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------
let feedCounter = 0;

function emptyDraft(): RoundDraft {
  return { forgeTechIds: [], heatTechIds: [], grindTechIds: [] };
}

function charge(ms: number, costSec: number): number {
  return Math.max(0, ms - Math.round(costSec * 1000));
}

function techCostOf(id: string | undefined): number {
  return (id && TECH_MAP[id]?.timeCost) || 0;
}

function cleanTechIds(
  ids: string[] | undefined,
  category: 'forge' | 'heat' | 'grind' | 'assembly',
  max: number,
): string[] {
  const out: string[] = [];
  for (const id of ids || []) {
    const t = TECH_MAP[id];
    if (t && t.category === category && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

function cleanRefinement(id: string | undefined, round: RoundId): string | undefined {
  if (!id) return undefined;
  const r = REFINE_MAP[id];
  return r && r.rounds.includes(round) ? id : undefined;
}

function makeFeedItem(kind: FeedItem['kind'], text: string, round: RoundId): FeedItem {
  feedCounter += 1;
  return { id: `feed-${Date.now()}-${feedCounter}`, kind, text, round, stamp: Date.now() };
}

function pushFeedItem(list: FeedItem[], kind: FeedItem['kind'], text: string, round: RoundId, max = 40): FeedItem[] {
  list.push(makeFeedItem(kind, text, round));
  if (list.length > max) list.splice(0, list.length - max);
  return list;
}

function prepareLiveSmiths(smiths: SmithState[], round: RoundId): SmithState[] {
  const firstLabel = AI_TASKS[round].labels[0];
  return smiths.map((s) => {
    if (s.isPlayer) return { ...s, progress: 0, currentTask: '', taskIndex: 0, finished: false };
    if (!s.alive) return { ...s, progress: 0, currentTask: '已淘汰', finished: false };
    return { ...s, progress: 0, currentTask: firstLabel, taskIndex: 0, finished: false };
  });
}

function smithByline(episode: EpisodeState, id: string): string {
  return episode.smiths.find((s) => s.id === id)?.name || '神秘刀匠';
}

function buildFeedFrom(lines: { kind: FeedItem['kind']; text: string }[], round: RoundId): FeedItem[] {
  const list: FeedItem[] = [];
  for (const line of lines) pushFeedItem(list, line.kind, line.text, round);
  return list;
}

function castFeed(episode: EpisodeState, themeName: string): FeedItem[] {
  return buildFeedFrom(
    [
      { kind: 'host', text: `${HOST.name}：欢迎来到锻刀大赛！四位刀匠，三轮对决，只有一人能带走一万美元和冠军腰带！` },
      { kind: 'host', text: `本集主题——「${themeName}」` },
      { kind: 'system', text: '赛制：第一回合锻造刀身 → 淘汰一人；第二回合制作刀柄 → 再淘汰一人；决赛打造传奇武器并接受三项实战测试。' },
    ],
    1,
  );
}

function r1Feed(episode: EpisodeState): FeedItem[] {
  const theme = getTheme(episode.themeId);
  return buildFeedFrom(
    [
      { kind: 'host', text: `${HOST.name}：${theme.hostLine}` },
      { kind: 'system', text: `第一回合「刀身锻造」——${theme.ruleText}` },
      { kind: 'judge', text: '三位评委已就位：周铁山、苏婉、秦刃。记住，时间也是材料的一部分。' },
    ],
    1,
  );
}

function r2Feed(episode: EpisodeState): FeedItem[] {
  const theme = getTheme(episode.themeId);
  return buildFeedFrom(
    [
      { kind: 'host', text: `${HOST.name}：刀身只是开始，刀柄才决定它是否真正属于你！` },
      { kind: 'system', text: `第二回合「刀柄定乾坤」——${theme.id === 'handle' ? '巧手之夜特别评审规则生效' : '刀柄评分占 75%，第一回合评审分延续 25%'}` },
    ],
    2,
  );
}

function finalFeed(episode: EpisodeState): FeedItem[] {
  const weapon = getWeapon(episode.weaponId);
  return buildFeedFrom(
    [
      { kind: 'host', text: `${HOST.name}：欢迎来到决赛！两位刀匠将打造——${weapon.name}！` },
      { kind: 'system', text: '决赛评分：专业评审占 40%，三项实战测试占 60%。工时为 7 分钟，请合理分配。' },
      { kind: 'judge', text: '秦刃：别管好不好看，先让它能斩、能扛、能切。' },
    ],
    3,
  );
}

function testsFeed(): FeedItem[] {
  return buildFeedFrom(
    [
      { kind: 'host', text: `${HOST.name}：终极武器已经完成！接下来是——斩杀、强度、锋利三项实战测试！` },
      { kind: 'judge', text: '秦刃：刀是拿来用的。让我们看看它真正的本事。' },
    ],
    3,
  );
}

function getSmithsAfterElimination(smiths: SmithState[], eliminatedId: string, round: RoundId): SmithState[] {
  return smiths.map((s) =>
    s.id === eliminatedId ? { ...s, alive: false, eliminatedRound: round, finished: true } : s,
  );
}

function buildSaveFromState(state: Pick<GameStore, 'playerName' | 'difficulty' | 'career' | 'audioSettings' | 'seedBase'>): CareerSave {
  return {
    version: 1,
    name: state.playerName,
    difficulty: state.difficulty,
    career: state.career,
    audio: state.audioSettings,
    seedBase: state.seedBase,
  };
}

function fallbackCareer(): CareerRecord {
  return defaultCareer();
}

// ---------------------------------------------------------------------------
// Store 类型
// ---------------------------------------------------------------------------
export interface GameStore {
  // 生涯与设置（持久化）
  playerName: string;
  difficulty: Difficulty;
  audioSettings: AudioSettings;
  career: CareerRecord;
  seedBase: number;

  // 界面与导航
  screen: Screen;
  modal: ModalKind;
  shot: ShotName;
  feed: FeedItem[];

  // 当前剧集
  episode: EpisodeState | null;
  round: RoundId;
  judgingRound: RoundId | null;
  step: ForgeStep | FinalStep;
  timeLimitMs: number;
  timeLeftMs: number;
  draft: RoundDraft;
  blade: BladeResult | null;
  handle: HandleResult | null;
  final: FinalResult | null;
  history: Partial<Record<RoundId, JudgingEvaluation>>;
  evaluation: JudgingEvaluation | null;
  testIndex: number;
  testScores: Partial<Record<TestId, TestScore>>;
  finaleOutcome: FinaleOutcome | null;
  eliminatedRound: RoundId | null;
  episodeFinalized: boolean;
  aiEventCursor: Record<string, number>;

  // 生涯与设置 actions
  setPlayerName(name: string): void;
  setDifficulty(difficulty: Difficulty): void;
  setAudioSettings(patch: Partial<AudioSettings>): void;
  resetCareer(): void;
  startEpisode(episodeNumber?: number): void;
  retryEpisode(): void;
  nextEpisode(): void;
  returnToTitle(): void;
  openModal(modal: ModalKind): void;
  closeModal(): void;
  setShot(shot: ShotName): void;
  pushFeed(kind: FeedItem['kind'], text: string): void;

  // 计时与直播
  tick(dtMs: number): void;
  handleTimeout(): void;

  // 第一回合
  beginRound1(): void;
  commitSteel(steelId: string): void;
  startForge(techIds: string[]): void;
  finishForge(score: number): void;
  startHeat(mediumId: QuenchMediumId, techIds: string[]): void;
  finishHeat(timing: TimingGrade): void;
  startGrind(edgeAngle: EdgeAngle, techIds: string[]): void;
  finishGrind(score: number): void;
  submitRound1(refinementId?: string, fromTimeout?: boolean): void;

  // 第二回合
  beginRound2(): void;
  commitHandle(guardId: string, handleId: string): void;
  startAssembly(techId: string | undefined): void;
  finishAssembly(score: number): void;
  startContour(finishId: string): void;
  finishContour(score: number): void;
  submitRound2(refinementId?: string, fromTimeout?: boolean): void;

  // 评审后
  continueAfterJudging(): void;
  finalizeEpisode(outcome: FinaleOutcome, round: RoundId): void;

  // 决赛
  enterFinalForge(): void;
  commitFinalSteel(steelId: string): void;
  startFinalForge(techIds: string[]): void;
  finishFinalForge(score: number): void;
  startFinalHeat(mediumId: QuenchMediumId, techIds: string[]): void;
  finishFinalHeat(timing: TimingGrade): void;
  startFinalGrind(edgeAngle: EdgeAngle, techIds: string[]): void;
  finishFinalGrind(score: number): void;
  commitFinalHandle(packageId: string): void;
  submitFinal(refinementId?: string, fromTimeout?: boolean): void;

  // 实战测试
  submitTestResult(timing: TimingGrade): TestScore | null;
  advanceTest(): void;
  finishFinalTests(): void;
}

const boot = loadCareerSave();

export const useGameStore = create<GameStore>()((set, get) => ({
  playerName: boot.name,
  difficulty: boot.difficulty,
  audioSettings: boot.audio,
  career: boot.career,
  seedBase: boot.seedBase,

  screen: 'title',
  modal: null,
  shot: 'title',
  feed: [],

  episode: null,
  round: 1,
  judgingRound: null,
  step: 'steel',
  timeLimitMs: 0,
  timeLeftMs: 0,
  draft: emptyDraft(),
  blade: null,
  handle: null,
  final: null,
  history: {},
  evaluation: null,
  testIndex: 0,
  testScores: {},
  finaleOutcome: null,
  eliminatedRound: null,
  episodeFinalized: false,
  aiEventCursor: {},

  // ------------------------------------------------------------------ 生涯
  setPlayerName: (name) => {
    const next = (name || '').trim().slice(0, 12) || DEFAULT_PLAYER_NAME;
    const s = get();
    const episode = s.episode
      ? {
          ...s.episode,
          smiths: s.episode.smiths.map((sm) =>
            sm.isPlayer ? { ...sm, name: next, glyph: next.charAt(0) || '你' } : sm,
          ),
        }
      : s.episode;
    const nextState = { ...s, playerName: next };
    set({ playerName: next, episode });
    persistCareerSave(buildSaveFromState(nextState));
  },

  setDifficulty: (difficulty) => {
    const s = get();
    if (s.difficulty === difficulty) return;
    set({ difficulty });
    persistCareerSave(buildSaveFromState({ ...s, difficulty }));
  },

  setAudioSettings: (patch) => {
    const s = get();
    const audioSettings = { ...s.audioSettings, ...patch };
    set({ audioSettings });
    persistCareerSave(buildSaveFromState({ ...s, audioSettings }));
  },

  resetCareer: () => {
    const s = get();
    const career = fallbackCareer();
    set({
      career,
      screen: 'title',
      shot: 'title',
      modal: null,
      episode: null,
      evaluation: null,
      history: {},
      feed: [],
      finaleOutcome: null,
      eliminatedRound: null,
      episodeFinalized: false,
      round: 1,
      judgingRound: null,
      draft: emptyDraft(),
      blade: null,
      handle: null,
      final: null,
      testScores: {},
      testIndex: 0,
      timeLeftMs: 0,
      timeLimitMs: 0,
    });
    persistCareerSave(buildSaveFromState({ ...s, career }));
  },

  startEpisode: (episodeNumber) => {
    const s = get();
    const number = Math.max(1, Math.floor(episodeNumber ?? nextEpisodeNumber(s.career)));
    const episode = createEpisode({
      number,
      difficulty: s.difficulty,
      playerName: s.playerName || DEFAULT_PLAYER_NAME,
      seedBase: s.seedBase,
    });
    const theme = getTheme(episode.themeId);
    set({
      episode,
      screen: 'cast',
      modal: null,
      shot: 'cast',
      round: 1,
      judgingRound: null,
      step: 'steel',
      draft: emptyDraft(),
      blade: null,
      handle: null,
      final: null,
      history: {},
      evaluation: null,
      testIndex: 0,
      testScores: {},
      finaleOutcome: null,
      eliminatedRound: null,
      episodeFinalized: false,
      timeLimitMs: 0,
      timeLeftMs: 0,
      aiEventCursor: {},
      feed: castFeed(episode, theme.name),
    });
  },

  retryEpisode: () => {
    const s = get();
    if (!s.episode) {
      get().startEpisode(nextEpisodeNumber(s.career));
      return;
    }
    get().startEpisode(s.episode.number);
  },

  nextEpisode: () => {
    const s = get();
    get().startEpisode(nextEpisodeNumber(s.career));
  },

  returnToTitle: () => {
    const s = get();
    set({
      screen: 'title',
      modal: null,
      shot: 'title',
      episode: null,
      round: 1,
      judgingRound: null,
      step: 'steel',
      draft: emptyDraft(),
      blade: null,
      handle: null,
      final: null,
      history: {},
      evaluation: null,
      testIndex: 0,
      testScores: {},
      finaleOutcome: null,
      eliminatedRound: null,
      episodeFinalized: false,
      timeLimitMs: 0,
      timeLeftMs: 0,
      aiEventCursor: {},
      feed: [],
    });
    persistCareerSave(buildSaveFromState(s));
  },

  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),
  setShot: (shot) => set({ shot }),

  pushFeed: (kind, text) => {
    const s = get();
    const feed = pushFeedItem([...s.feed], kind, text, s.round);
    set({ feed });
  },

  // ------------------------------------------------------------------ 计时与实时 AI
  tick: (dtMs) => {
    const s = get();
    if (!s.episode) return;
    if (s.screen !== 'forge' && s.screen !== 'finalForge') return;
    if (s.modal !== null) return;
    const dt = Math.min(Math.max(dtMs, 0), 250);
    if (dt <= 0) return;
    const round = s.round;
    const remaining = Math.max(0, s.timeLeftMs - dt);
    const tasks = AI_TASKS[round];
    let feedAdded = false;
    let smithsChanged = false;
    const feed = [...s.feed];
    const cursors = { ...s.aiEventCursor };
    const addFeed = (kind: FeedItem['kind'], text: string) => {
      pushFeedItem(feed, kind, text, round);
      feedAdded = true;
    };
    const smiths = s.episode.smiths.map((sm) => {
      if (sm.isPlayer || !sm.alive || sm.finished) return sm;
      const plan = round === 1 ? sm.aiPlan?.r1 : round === 2 ? sm.aiPlan?.r2 : sm.aiPlan?.r3;
      if (!plan) return sm;
      const prev = sm.progress;
      const next = Math.min(1, prev + dt / 1000 / Math.max(15, plan.durationSec));
      if (next <= prev) return sm;
      smithsChanged = true;
      const info = taskInfoFor(round, next);
      if (info.index > sm.taskIndex) {
        for (let i = sm.taskIndex + 1; i <= info.index; i++) {
          const lastIndex = tasks.labels.length - 1;
          if (i >= lastIndex) addFeed('rival', `【${sm.name}】完成了作品，正在等待评审。`);
          else addFeed('rival', `【${sm.name}】${tasks.labels[i]}中…`);
        }
      }
      let cursor = cursors[sm.id] ?? 0;
      const events = plan.events || [];
      while (cursor < events.length && next >= events[cursor].at) {
        addFeed('rival', events[cursor].text);
        cursor++;
      }
      cursors[sm.id] = cursor;
      return {
        ...sm,
        progress: next,
        taskIndex: info.index,
        currentTask: tasks.labels[Math.min(info.index, tasks.labels.length - 1)],
        finished: next >= 1,
      };
    });

    set({
      timeLeftMs: remaining,
      episode: smithsChanged ? { ...s.episode, smiths } : s.episode,
      feed: feedAdded ? feed : s.feed,
      aiEventCursor: cursors,
    });

    if (remaining <= 0) get().handleTimeout();
  },

  handleTimeout: () => {
    const s = get();
    if (!s.episode) return;
    if (s.screen !== 'forge' && s.screen !== 'finalForge') return;
    if (s.timeLeftMs > 0) return;
    const player = s.episode.smiths.find((sm) => sm.isPlayer);
    const feed = [...s.feed];
    pushFeedItem(
      feed,
      'system',
      `⏰ 时间到！${player?.name || '你'}没能在限定工时内完成全部工序，只能带着仓促的收尾进入评审。`,
      s.round,
    );
    set({ feed, modal: null });

    if (s.screen === 'forge' && s.round === 1) {
      const fallback: RoundDraft = {
        ...s.draft,
        steelId: s.draft.steelId ?? '1080',
        forgeGame: s.draft.forgeGame ?? 45,
        heatTiming: s.draft.heatTiming ?? 'miss',
        quenchMedium: s.draft.quenchMedium ?? 'oil',
        edgeAngle: s.draft.edgeAngle ?? 20,
        grindGame: s.draft.grindGame ?? 45,
        refinementId: undefined,
      };
      set({ draft: fallback });
      get().submitRound1(undefined, true);
      return;
    }

    if (s.screen === 'forge' && s.round === 2) {
      const fallback: RoundDraft = {
        ...s.draft,
        guardId: s.draft.guardId ?? 'brass_guard',
        handleId: s.draft.handleId ?? 'walnut',
        assemblyTechId: s.draft.assemblyTechId ?? 'pinned',
        assemblyGame: s.draft.assemblyGame ?? 45,
        finishId: s.draft.finishId ?? 'wax',
        contourGame: s.draft.contourGame ?? 45,
        refinementId: undefined,
      };
      set({ draft: fallback });
      get().submitRound2(undefined, true);
      return;
    }

    if (s.screen === 'finalForge') {
      const weapon = getWeapon(s.episode.weaponId);
      const fallback: RoundDraft = {
        ...s.draft,
        steelId: s.draft.steelId ?? weapon.idealSteelIds[0] ?? '1080',
        forgeGame: s.draft.forgeGame ?? 45,
        heatTiming: s.draft.heatTiming ?? 'miss',
        quenchMedium: s.draft.quenchMedium ?? 'oil',
        edgeAngle: s.draft.edgeAngle ?? 20,
        grindGame: s.draft.grindGame ?? 45,
        handlePackageId: s.draft.handlePackageId ?? weapon.handlePackages[0]?.id,
        refinementId: undefined,
      };
      set({ draft: fallback });
      get().submitFinal(undefined, true);
    }
  },

  // ------------------------------------------------------------------ 第一回合
  beginRound1: () => {
    const s = get();
    if (!s.episode) return;
    const theme = getTheme(s.episode.themeId);
    const smiths = prepareLiveSmiths(s.episode.smiths, 1);
    set({
      episode: { ...s.episode, smiths },
      screen: 'forge',
      modal: null,
      round: 1,
      judgingRound: null,
      step: 'steel',
      shot: 'forge',
      draft: emptyDraft(),
      blade: null,
      handle: null,
      final: null,
      history: {},
      evaluation: null,
      testIndex: 0,
      testScores: {},
      finaleOutcome: null,
      eliminatedRound: null,
      episodeFinalized: false,
      aiEventCursor: {},
      timeLimitMs: theme.timers.r1 * 1000,
      timeLeftMs: theme.timers.r1 * 1000,
      feed: r1Feed(s.episode),
    });
  },

  commitSteel: (steelId) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 1 || s.step !== 'steel') return;
    if (!STEEL_MAP[steelId]) return;
    set({
      draft: { ...s.draft, steelId },
      timeLeftMs: charge(s.timeLeftMs, COSTS.steel),
      step: 'forge',
      shot: 'forge',
    });
  },

  startForge: (techIds) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 1 || s.step !== 'forge') return;
    const techs = cleanTechIds(techIds, 'forge', 2);
    const cost = COSTS.forgeBase + techs.reduce((sum, id) => sum + techCostOf(id), 0);
    set({
      draft: { ...s.draft, forgeTechIds: techs, forgeGame: undefined },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'forgeGame',
      shot: 'forgeStrike',
    });
  },

  finishForge: (score) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 1 || s.step !== 'forgeGame') return;
    set({
      draft: { ...s.draft, forgeGame: roundTo(clamp(score, 0, 100), 1) },
      step: 'heat',
      shot: 'heat',
    });
  },

  startHeat: (mediumId, techIds) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 1 || s.step !== 'heat') return;
    const medium = QUENCH_MAP[mediumId] ? mediumId : 'oil';
    const techs = cleanTechIds(techIds, 'heat', 2);
    const cost =
      COSTS.heatBase + (QUENCH_MAP[medium]?.timeCost || 0) + techs.reduce((sum, id) => sum + techCostOf(id), 0);
    set({
      draft: {
        ...s.draft,
        heatTechIds: techs,
        quenchMedium: medium,
        heatTiming: undefined,
        heatGame: undefined,
      },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'heatGame',
      shot: 'quench',
    });
  },

  finishHeat: (timing) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 1 || s.step !== 'heatGame') return;
    const grade: TimingGrade = timing === 'perfect' || timing === 'good' || timing === 'miss' ? timing : 'good';
    set({
      draft: { ...s.draft, heatTiming: grade, heatGame: TIMING_SCORE[grade] },
      step: 'grind',
      shot: 'grind',
    });
  },

  startGrind: (edgeAngle, techIds) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 1 || s.step !== 'grind') return;
    const angle: EdgeAngle = edgeAngle === 17 || edgeAngle === 20 || edgeAngle === 25 ? edgeAngle : 20;
    const techs = cleanTechIds(techIds, 'grind', 2);
    const cost = COSTS.grindBase + techs.reduce((sum, id) => sum + techCostOf(id), 0);
    set({
      draft: { ...s.draft, edgeAngle: angle, grindTechIds: techs, grindGame: undefined },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'grindGame',
      shot: 'grind',
    });
  },

  finishGrind: (score) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 1 || s.step !== 'grindGame') return;
    set({
      draft: { ...s.draft, grindGame: roundTo(clamp(score, 0, 100), 1) },
      step: 'refine',
      shot: 'forge',
    });
  },

  submitRound1: (refinementId, fromTimeout = false) => {
    const s = get();
    if (!s.episode) return;
    if (s.screen !== 'forge' || s.round !== 1) return;
    if (!fromTimeout && s.step !== 'refine') return;
    if (s.evaluation) return;
    const refine = cleanRefinement(refinementId, 1);
    const cost = (refine ? REFINE_MAP[refine].timeCost : 0) + COSTS.submit;
    const timeLeftMs = fromTimeout ? s.timeLeftMs : charge(s.timeLeftMs, cost);
    const draft: RoundDraft = { ...s.draft, refinementId: refine };
    const { blade, evaluation } = buildRound1Outcome(s.episode, draft, s.episode.themeId);
    const eliminatedId = evaluation.eliminatedId;
    const smiths = eliminatedId
      ? getSmithsAfterElimination(s.episode.smiths, eliminatedId, 1)
      : s.episode.smiths;
    const episode = { ...s.episode, smiths };
    const feed = pushFeedItem(
      [...s.feed],
      'host',
      `${HOST.name}：第一回合结束！请三位评委检查刀身，并给出你们的选择。`,
      1,
    );
    set({
      draft,
      timeLeftMs,
      blade,
      episode,
      evaluation,
      history: { ...s.history, 1: evaluation },
      judgingRound: 1,
      screen: 'judging',
      shot: 'judging',
      modal: null,
      feed,
    });
  },

  // ------------------------------------------------------------------ 第二回合
  beginRound2: () => {
    const s = get();
    if (!s.episode) return;
    const theme = getTheme(s.episode.themeId);
    const smiths = prepareLiveSmiths(s.episode.smiths, 2);
    set({
      episode: { ...s.episode, smiths },
      screen: 'forge',
      modal: null,
      round: 2,
      judgingRound: null,
      step: 'handleSelect',
      shot: 'bench',
      draft: emptyDraft(),
      handle: null,
      final: null,
      evaluation: null,
      timeLimitMs: theme.timers.r2 * 1000,
      timeLeftMs: theme.timers.r2 * 1000,
      aiEventCursor: {},
      feed: r2Feed(s.episode),
    });
  },

  commitHandle: (guardId, handleId) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 2 || s.step !== 'handleSelect') return;
    if (!GUARD_MAP[guardId] || !HANDLE_MAP[handleId]) return;
    set({
      draft: { ...s.draft, guardId, handleId },
      timeLeftMs: charge(s.timeLeftMs, COSTS.handleSelect),
      step: 'assembly',
      shot: 'assembly',
    });
  },

  startAssembly: (techId) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 2 || s.step !== 'assembly') return;
    const techs = cleanTechIds(techId ? [techId] : [], 'assembly', 1);
    const tech = techs[0];
    const cost = COSTS.assemblyBase + techCostOf(tech);
    set({
      draft: { ...s.draft, assemblyTechId: tech, assemblyGame: undefined },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'assemblyGame',
      shot: 'assembly',
    });
  },

  finishAssembly: (score) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 2 || s.step !== 'assemblyGame') return;
    set({
      draft: { ...s.draft, assemblyGame: roundTo(clamp(score, 0, 100), 1) },
      step: 'contour',
      shot: 'bench',
    });
  },

  startContour: (finishId) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 2 || s.step !== 'contour') return;
    const finish = FINISH_MAP[finishId];
    if (!finish) return;
    set({
      draft: { ...s.draft, finishId, contourGame: undefined },
      timeLeftMs: charge(s.timeLeftMs, COSTS.contourBase + finish.timeCost),
      step: 'contourGame',
      shot: 'assembly',
    });
  },

  finishContour: (score) => {
    const s = get();
    if (!s.episode || s.screen !== 'forge' || s.round !== 2 || s.step !== 'contourGame') return;
    set({
      draft: { ...s.draft, contourGame: roundTo(clamp(score, 0, 100), 1) },
      step: 'refine',
      shot: 'bench',
    });
  },

  submitRound2: (refinementId, fromTimeout = false) => {
    const s = get();
    if (!s.episode) return;
    if (s.screen !== 'forge' || s.round !== 2) return;
    if (!fromTimeout && s.step !== 'refine') return;
    if (s.evaluation) return;
    const refine = cleanRefinement(refinementId, 2);
    const cost = (refine ? REFINE_MAP[refine].timeCost : 0) + COSTS.submit;
    const timeLeftMs = fromTimeout ? s.timeLeftMs : charge(s.timeLeftMs, cost);
    const draft: RoundDraft = { ...s.draft, refinementId: refine };
    const { handle, evaluation } = buildRound2Outcome(s.episode, draft, s.episode.themeId, s.history[1]);
    const eliminatedId = evaluation.eliminatedId;
    const smiths = eliminatedId
      ? getSmithsAfterElimination(s.episode.smiths, eliminatedId, 2)
      : s.episode.smiths;
    const episode = { ...s.episode, smiths };
    const feed = pushFeedItem(
      [...s.feed],
      'host',
      `${HOST.name}：第二回合结束！刀柄是刀的衣装，也是它的灵魂——评委们，请检视！`,
      2,
    );
    set({
      draft,
      timeLeftMs,
      handle,
      episode,
      evaluation,
      history: { ...s.history, 2: evaluation },
      judgingRound: 2,
      screen: 'judging',
      shot: 'judging',
      modal: null,
      feed,
    });
  },

  // ------------------------------------------------------------------ 评审与转场
  continueAfterJudging: () => {
    const s = get();
    if (!s.episode || s.screen !== 'judging' || !s.evaluation) return;
    const round = s.judgingRound ?? s.round;
    const player = s.episode.smiths.find((sm) => sm.isPlayer);
    const survived = Boolean(player?.alive);

    if (round === 1) {
      if (!survived) {
        get().finalizeEpisode('eliminated', 1);
        return;
      }
      get().beginRound2();
      return;
    }

    if (round === 2) {
      if (!survived) {
        get().finalizeEpisode('eliminated', 2);
        return;
      }
      const weapon = getWeapon(s.episode.weaponId);
      set({
        screen: 'weaponReveal',
        shot: 'weaponReveal',
        round: 3,
        judgingRound: null,
        evaluation: null,
        modal: null,
        feed: buildFeedFrom(
          [
            { kind: 'host', text: `${HOST.name}：两位决赛选手诞生！而你们即将打造的终极武器是——${weapon.name}！` },
            { kind: 'system', text: '五位数的奖金、冠军腰带，还有一生的荣耀，就看最后这一战。' },
          ],
          3,
        ),
      });
      return;
    }

    const outcome: FinaleOutcome = s.evaluation.winnerId === 'player' ? 'champion' : 'runnerUp';
    get().finalizeEpisode(outcome, 3);
  },

  finalizeEpisode: (outcome, round) => {
    const s = get();
    if (!s.episode || s.episodeFinalized) return;
    const score = s.evaluation?.finalTotals['player'] ?? 0;
    const prize = outcome === 'champion' ? 10000 : outcome === 'runnerUp' ? 1500 : 500;
    const record = {
      episode: s.episode.number,
      weaponId: s.episode.weaponId,
      themeId: s.episode.themeId,
      outcome,
      round,
      score,
    };
    const career: CareerRecord = {
      ...s.career,
      episodesPlayed: s.career.episodesPlayed + 1,
      championships: s.career.championships + (outcome === 'champion' ? 1 : 0),
      runnerUps: s.career.runnerUps + (outcome === 'runnerUp' ? 1 : 0),
      earnings: s.career.earnings + prize,
      history: [...s.career.history, record].slice(-40),
      bestFinalScore:
        round === 3 ? Math.max(s.career.bestFinalScore ?? 0, score) : s.career.bestFinalScore,
    };
    const save = buildSaveFromState({ ...s, career });
    persistCareerSave(save);
    const feed = buildFeedFrom(
      outcome === 'champion'
        ? [
            { kind: 'host', text: `${HOST.name}：冠军诞生！${s.playerName}，你是本集锻刀大赛的冠军！` },
            { kind: 'system', text: '一万美元奖金与冠军腰带，实至名归！' },
          ]
        : outcome === 'runnerUp'
          ? [
              { kind: 'host', text: `${HOST.name}：亚军同样值得掌声。${s.playerName}，你离冠军只差一步！` },
              { kind: 'system', text: '调整心态，下一集再把腰带带回家。' },
            ]
          : [
              { kind: 'host', text: `${HOST.name}：很遗憾，${s.playerName}止步于第${round === 1 ? '一' : '二'}回合。` },
              { kind: 'system', text: '锻造没有白流的汗。下一次，你会更强。' },
            ],
      3,
    );
    set({
      career,
      finaleOutcome: outcome,
      eliminatedRound: outcome === 'champion' ? null : round,
      episodeFinalized: true,
      screen: 'finale',
      shot: outcome === 'champion' ? 'victory' : 'defeat',
      judgingRound: null,
      modal: null,
      feed,
    });
  },

  // ------------------------------------------------------------------ 决赛
  enterFinalForge: () => {
    const s = get();
    if (!s.episode) return;
    const theme = getTheme(s.episode.themeId);
    const smiths = prepareLiveSmiths(s.episode.smiths, 3);
    set({
      episode: { ...s.episode, smiths },
      screen: 'finalForge',
      shot: 'finalForge',
      round: 3,
      step: 'steel',
      modal: null,
      judgingRound: null,
      draft: emptyDraft(),
      final: null,
      evaluation: null,
      testIndex: 0,
      testScores: {},
      timeLimitMs: theme.timers.r3 * 1000,
      timeLeftMs: theme.timers.r3 * 1000,
      aiEventCursor: {},
      feed: finalFeed(s.episode),
    });
  },

  commitFinalSteel: (steelId) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'steel') return;
    if (!STEEL_MAP[steelId]) return;
    set({
      draft: { ...s.draft, steelId },
      timeLeftMs: charge(s.timeLeftMs, COSTS.finalSteel),
      step: 'forge',
      shot: 'finalForge',
    });
  },

  startFinalForge: (techIds) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'forge') return;
    const techs = cleanTechIds(techIds, 'forge', 2);
    const cost = COSTS.finalForgeBase + techs.reduce((sum, id) => sum + techCostOf(id), 0);
    set({
      draft: { ...s.draft, forgeTechIds: techs, forgeGame: undefined },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'forgeGame',
      shot: 'finalStrike',
    });
  },

  finishFinalForge: (score) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'forgeGame') return;
    set({
      draft: { ...s.draft, forgeGame: roundTo(clamp(score, 0, 100), 1) },
      step: 'heat',
      shot: 'finalHeat',
    });
  },

  startFinalHeat: (mediumId, techIds) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'heat') return;
    const medium = QUENCH_MAP[mediumId] ? mediumId : 'oil';
    const techs = cleanTechIds(techIds, 'heat', 2);
    const cost =
      COSTS.finalHeatBase + (QUENCH_MAP[medium]?.timeCost || 0) + techs.reduce((sum, id) => sum + techCostOf(id), 0);
    set({
      draft: {
        ...s.draft,
        heatTechIds: techs,
        quenchMedium: medium,
        heatTiming: undefined,
        heatGame: undefined,
      },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'heatGame',
      shot: 'quench',
    });
  },

  finishFinalHeat: (timing) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'heatGame') return;
    const grade: TimingGrade = timing === 'perfect' || timing === 'good' || timing === 'miss' ? timing : 'good';
    set({
      draft: { ...s.draft, heatTiming: grade, heatGame: TIMING_SCORE[grade] },
      step: 'grind',
      shot: 'finalGrind',
    });
  },

  startFinalGrind: (edgeAngle, techIds) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'grind') return;
    const angle: EdgeAngle = edgeAngle === 17 || edgeAngle === 20 || edgeAngle === 25 ? edgeAngle : 20;
    const techs = cleanTechIds(techIds, 'grind', 2);
    const cost = COSTS.finalGrindBase + techs.reduce((sum, id) => sum + techCostOf(id), 0);
    set({
      draft: { ...s.draft, edgeAngle: angle, grindTechIds: techs, grindGame: undefined },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'grindGame',
      shot: 'finalGrind',
    });
  },

  finishFinalGrind: (score) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'grindGame') return;
    set({
      draft: { ...s.draft, grindGame: roundTo(clamp(score, 0, 100), 1) },
      step: 'handle',
      shot: 'finalHandle',
    });
  },

  commitFinalHandle: (packageId) => {
    const s = get();
    if (!s.episode || s.screen !== 'finalForge' || s.round !== 3 || s.step !== 'handle') return;
    const weapon = getWeapon(s.episode.weaponId);
    const pkg = weapon.handlePackages.find((p) => p.id === packageId);
    if (!pkg) return;
    const cost = COSTS.finalHandleBase + pkg.timeCost;
    set({
      draft: { ...s.draft, handlePackageId: pkg.id },
      timeLeftMs: charge(s.timeLeftMs, cost),
      step: 'refine',
      shot: 'finalPolish',
    });
  },

  submitFinal: (refinementId, fromTimeout = false) => {
    const s = get();
    if (!s.episode) return;
    if (s.screen !== 'finalForge' || s.round !== 3) return;
    if (!fromTimeout && s.step !== 'refine') return;
    if (s.final) return;
    const refine = cleanRefinement(refinementId, 3);
    const cost = (refine ? REFINE_MAP[refine].timeCost : 0) + COSTS.submit;
    const timeLeftMs = fromTimeout ? s.timeLeftMs : charge(s.timeLeftMs, cost);
    const draft: RoundDraft = { ...s.draft, refinementId: refine };
    const final = buildFinalCraft(s.episode, draft, s.episode.themeId);
    set({
      draft,
      timeLeftMs,
      final,
      screen: 'finalTests',
      shot: 'testStage',
      step: 'refine',
      testIndex: 0,
      testScores: {},
      evaluation: null,
      judgingRound: null,
      modal: null,
      feed: testsFeed(),
    });
  },

  // ------------------------------------------------------------------ 实战测试
  submitTestResult: (timing) => {
    const s = get();
    if (!s.episode || !s.final || s.screen !== 'finalTests') return null;
    const testId = TEST_ORDER[s.testIndex];
    if (!testId) return null;
    if (s.testScores[testId]) return s.testScores[testId]!;
    const weapon = getWeapon(s.episode.weaponId);
    const grade: TimingGrade = timing === 'perfect' || timing === 'good' || timing === 'miss' ? timing : 'good';
    const rng = mulberry32(hashSeed(s.episode.seed, 'player-test', testId, s.testIndex, grade));
    const score = computeTestScore(testId, s.final, weapon, grade, rng);
    set({ testScores: { ...s.testScores, [testId]: score } });
    return score;
  },

  advanceTest: () => {
    const s = get();
    if (s.screen !== 'finalTests') return;
    if (s.testIndex >= TEST_ORDER.length - 1) return;
    set({ testIndex: s.testIndex + 1, shot: 'testStage' });
  },

  finishFinalTests: () => {
    const s = get();
    if (!s.episode || !s.final || s.screen !== 'finalTests') return;
    const allTests = TEST_ORDER.map((id) => s.testScores[id]).filter((t): t is TestScore => Boolean(t));
    if (allTests.length < TEST_ORDER.length) return;
    const evaluation = buildRound3Outcome(s.episode, s.episode.themeId, s.final, allTests);
    const loserId = evaluation.eliminatedId;
    const smiths = loserId ? getSmithsAfterElimination(s.episode.smiths, loserId, 3) : s.episode.smiths;
    const episode = { ...s.episode, smiths };
    const feed = pushFeedItem(
      [...s.feed],
      'host',
      `${HOST.name}：三项测试全部结束！评分已经封存——现在，把两位刀匠请到评审席前！`,
      3,
    );
    set({
      episode,
      evaluation,
      history: { ...s.history, 3: evaluation },
      judgingRound: 3,
      screen: 'judging',
      shot: 'judging',
      modal: null,
      feed,
    });
  },
}));
