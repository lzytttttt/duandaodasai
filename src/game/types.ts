// ============================================================================
//  锻刀大赛 · 炽刃 — 全局共享类型
//  UI / 3D 世界 / 音频 / 赛制逻辑 都以此文件为契约。
// ============================================================================

export type Difficulty = 'novice' | 'journeyman' | 'master';
export type RoundId = 1 | 2 | 3;
export type ForgeRound = 1 | 2;
export type Screen =
  | 'title'
  | 'cast'
  | 'forge'
  | 'weaponReveal'
  | 'finalForge'
  | 'finalTests'
  | 'judging'
  | 'finale';
export type ModalKind = 'codex' | 'help' | 'settings' | 'pause' | null;
export type FinaleOutcome = 'champion' | 'runnerUp' | 'eliminated';

export type TimingGrade = 'perfect' | 'good' | 'miss';
export type TestGrade = 'perfect' | 'good' | 'ok' | 'fail';
export type TestId = 'kill' | 'strength' | 'sharpness';
export type StrikeZone = 'tip' | 'edge' | 'spine';
export type QuenchMediumId = 'oil' | 'water' | 'brine' | 'polymer';
export type EdgeAngle = 17 | 20 | 25;
export type PatternTexture = 'plain' | 'fold' | 'twist' | 'canister' | 'damascus' | 'hamon';
export type GlowLevel = 'cold' | 'warm' | 'hot' | 'critical';
export type FinishStyle = 'none' | 'polish' | 'wax' | 'leather' | 'cord' | 'char' | 'inlay';
export type WeaponKind =
  | 'bowie'
  | 'katana'
  | 'vikingAxe'
  | 'gladius'
  | 'kukri'
  | 'claymore'
  | 'scimitar'
  | 'zweihander';

export type KillTarget = 'bamboo' | 'tatami' | 'rope';
export type StrengthTarget = 'steelBar' | 'hardwood' | 'ironPipe';
export type SharpnessTarget = 'sandbag' | 'leather' | 'ropeCoil';

// ---------------------------------------------------------------------------
// 镜头
// ---------------------------------------------------------------------------
export type ShotName =
  | 'title'
  | 'cast'
  | 'forge'
  | 'forgeStrike'
  | 'heat'
  | 'quench'
  | 'grind'
  | 'bench'
  | 'assembly'
  | 'weaponReveal'
  | 'finalForge'
  | 'finalStrike'
  | 'finalHeat'
  | 'finalGrind'
  | 'finalHandle'
  | 'finalPolish'
  | 'testStage'
  | 'testKill'
  | 'testStrength'
  | 'testSharpness'
  | 'judging'
  | 'victory'
  | 'defeat';

// ---------------------------------------------------------------------------
// 数据定义
// ---------------------------------------------------------------------------
export interface SteelDef {
  id: string;
  name: string;
  code: string;
  category: string;
  origin: string;
  desc: string;
  lore: string;
  /** 0-100 */
  stats: {
    hardness: number;
    toughness: number;
    edge: number;
    forge: number;
    pattern: number;
  };
  /** 0-3，越高越容易在激进淬火时开裂 */
  quenchRisk: number;
  swatch: string;
  tags: string[];
}

export interface QuenchMediumDef {
  id: QuenchMediumId;
  name: string;
  code: string;
  desc: string;
  speed: 'slow' | 'medium' | 'fast' | 'extreme';
  /** 0-3 开裂风险 */
  risk: number;
  /** 额外工时（秒） */
  timeCost: number;
  /** 对刀身属性的加成 */
  hardness: number;
  toughness: number;
  edge: number;
  swatch: string;
  tags: string[];
}

export interface GuardDef {
  id: string;
  name: string;
  subtitle: string;
  desc: string;
  swatch: string;
  stats: {
    fit: number;
    strength: number;
    beauty: number;
  };
  tags: string[];
}

export interface HandleDef {
  id: string;
  name: string;
  subtitle: string;
  desc: string;
  swatch: string;
  /** 3D 材质大类 */
  material: 'wood' | 'micarta' | 'antler' | 'bone' | 'leather' | 'cord';
  stats: {
    grip: number;
    durability: number;
    comfort: number;
    beauty: number;
  };
  tags: string[];
}

export interface FinishDef {
  id: string;
  name: string;
  subtitle: string;
  desc: string;
  swatch: string;
  style: FinishStyle;
  /** 额外工时（秒） */
  timeCost: number;
  stats: {
    comfort: number;
    grip: number;
    beauty: number;
    durability: number;
  };
  tags: string[];
}

export interface HandlePackageDef {
  id: string;
  name: string;
  subtitle: string;
  desc: string;
  guardName: string;
  materialName: string;
  guardColor: string;
  handleColor: string;
  finishStyle: FinishStyle;
  /** 0-100 */
  stats: {
    comfort: number;
    strength: number;
    beauty: number;
    balance: number;
  };
  /** 0-1，与武器的形制契合度 */
  styleFit: number;
  timeCost: number;
  tags: string[];
}

export interface TechBonuses {
  // 第一回合指标
  form?: number;
  heat?: number;
  edge?: number;
  pattern?: number;
  finish?: number;
  // 第二回合指标
  fit?: number;
  comfort?: number;
  strength?: number;
  beauty?: number;
  // 决赛指标
  style?: number;
  craft?: number;
  edgeCraft?: number;
  handle?: number;
  // 刀身属性
  hardness?: number;
  toughness?: number;
  sharpness?: number;
  durability?: number;
  balance?: number;
  /** 对淬火风险的影响（负数为更安全） */
  quenchRisk?: number;
  /** 若所选罐焖/花纹工艺在锻打低分时触发的瑕疵 */
  flawBelowForge?: { threshold: number; flaw: 'delam' | 'warp' | 'coldShut' };
  /** 可将淬火风险造成的「弯曲」瑕疵消除 */
  negatesWarp?: boolean;
  /** 覆盖花纹贴图 */
  patternTexture?: PatternTexture;
  hamon?: boolean;
}

export type TechniqueCategory = 'forge' | 'heat' | 'grind' | 'assembly';

export interface TechniqueDef {
  id: string;
  name: string;
  subtitle: string;
  category: TechniqueCategory;
  desc: string;
  lore: string;
  timeCost: number;
  bonuses: TechBonuses;
  tags: string[];
}

export interface RefinementDef {
  id: string;
  name: string;
  subtitle: string;
  desc: string;
  rounds: RoundId[];
  timeCost: number;
  bonuses: TechBonuses;
  icon: 'flame' | 'hammer' | 'edge' | 'grip' | 'polish' | 'scale';
}

export type TestTargets = {
  kill: KillTarget;
  strength: StrengthTarget;
  sharpness: SharpnessTarget;
};

export interface WeaponTestInfo {
  name: string;
  targetLabel: string;
  targetDesc: string;
  targetKind: KillTarget | StrengthTarget | SharpnessTarget;
  challenge: string;
}

export interface WeaponDef {
  id: WeaponKind;
  name: string;
  english: string;
  era: string;
  origin: string;
  story: string;
  brief: string;
  specs: { label: string; value: string }[];
  requirements: string[];
  /** 风格契合的钢材/技巧/刃角/握柄方案 */
  idealSteelIds: string[];
  idealTechIds: string[];
  idealEdgeAngle: EdgeAngle;
  handlePackages: HandlePackageDef[];
  tests: {
    kill: WeaponTestInfo;
    strength: WeaponTestInfo;
    sharpness: WeaponTestInfo;
  };
  testWeights: Record<TestId, number>;
  passive: string;
  difficulty: 1 | 2 | 3;
  accent: string;
}

export type MetricsMap = Partial<
  Record<
    | 'form'
    | 'heat'
    | 'edge'
    | 'pattern'
    | 'finish'
    | 'fit'
    | 'comfort'
    | 'strength'
    | 'beauty'
    | 'style'
    | 'craft'
    | 'edgeCraft'
    | 'handle',
    number
  >
>;
export type Round1Metric = 'form' | 'heat' | 'edge' | 'pattern' | 'finish';
export type Round2Metric = 'fit' | 'comfort' | 'strength' | 'beauty';
export type FinalMetric = 'style' | 'craft' | 'heat' | 'edgeCraft' | 'handle';
export type AnyMetric = Round1Metric | Round2Metric | FinalMetric;

export interface JudgeDef {
  id: string;
  name: string;
  nickname: string;
  title: string;
  tagline: string;
  bio: string;
  color: string;
  glyph: string;
  /** 三个回合的指标权重，各回合分别求和为 1 */
  weights: {
    1: Record<Round1Metric, number>;
    2: Record<Round2Metric, number>;
    3: Record<FinalMetric, number>;
  };
}

export interface OpponentDef {
  id: string;
  name: string;
  nickname: string;
  region: string;
  style: string;
  temperament: string;
  bio: string;
  color: string;
  glyph: string;
  /** 相对难度基准的加减值 */
  skillOffsets: Partial<SmithSkill>;
  /** 对手偏好的钢材与握柄 */
  preferredSteelIds: string[];
  preferredHandleIds: string[];
  /** 对手在决赛中的发挥偏向 */
  finalBias: 'heat' | 'edge' | 'handle' | 'style' | 'balanced';
  catchphrase: string;
}

export interface ThemeDef {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  accent: string;
  hostLine: string;
  briefing: string;
  ruleText: string;
  tips: string[];
  /** 本轮更受评审青睐的工艺（第一回合工艺加成 ×1.35） */
  favoredTechIds: string[];
  /** 第一回合指标加成 */
  metricBonus: Partial<Record<AnyMetric, number>>;
  /** 第二回合指标加成 */
  r2MetricBonus: Partial<Record<Round2Metric, number>>;
  /** 第一回合热处理瑕疵惩罚倍率（默认 1） */
  heatFlawScale: number;
  /** 第二回合中第一回合分数的占比（默认 0.25） */
  r2CarryRatio: number;
  /** 第一/二/三回合的 AI 技能修正 */
  aiSkillMod: Partial<SmithSkill>;
  /** 各回合计时（秒） */
  timers: { r1: number; r2: number; r3: number };
}

export interface DifficultyDef {
  id: Difficulty;
  label: string;
  tagline: string;
  desc: string;
  /** AI 技能基准 */
  baseSkill: number;
  /** 技能随机浮动 */
  spread: number;
  /** AI 发挥波动 */
  performanceJitter: number;
  /** 每集 AI 成长 */
  growthPerEpisode: number;
  bonusLabel: string;
}

// ---------------------------------------------------------------------------
// 比赛状态
// ---------------------------------------------------------------------------
export interface SmithSkill {
  forge: number;
  heat: number;
  edge: number;
  handle: number;
  finish: number;
}

export interface Flaw {
  id: string;
  label: string;
  desc: string;
  severity: 1 | 2 | 3;
}

export interface JudgeScore {
  judgeId: string;
  score: number;
  comment: string;
}

export interface TestScore {
  testId: TestId;
  score: number;
  grade: TestGrade;
  timing: TimingGrade;
  title: string;
  comment: string;
  resultLabel: string;
}

export interface BladeResult {
  steelId: string;
  forgeTechIds: string[];
  heatTechIds: string[];
  grindTechIds: string[];
  quenchMedium: QuenchMediumId;
  edgeAngle: EdgeAngle;
  heatTiming: TimingGrade;
  forgeGame: number;
  heatGame: number;
  grindGame: number;
  refinementId?: string;
  metrics: Record<Round1Metric, number>;
  flaws: Flaw[];
  attrs: {
    hardness: number;
    toughness: number;
    sharpness: number;
    pattern: number;
    finish: number;
  };
  patternTexture: PatternTexture;
  hasHamon: boolean;
  steelTint: string;
}

export interface HandleLook {
  guardId: string;
  handleId: string;
  guardColor: string;
  handleColor: string;
  finishStyle: FinishStyle;
}

export interface HandleResult {
  guardId: string;
  handleId: string;
  finishId: string;
  assemblyTechId?: string;
  refinementId?: string;
  assemblyGame: number;
  contourGame: number;
  metrics: Record<Round2Metric, number>;
  flaws: Flaw[];
  attrs: {
    comfort: number;
    strength: number;
    beauty: number;
    balance: number;
  };
  look: HandleLook;
}

export interface FinalResult {
  weaponId: WeaponKind;
  steelId: string;
  forgeTechIds: string[];
  heatTechIds: string[];
  grindTechIds: string[];
  handlePackageId: string;
  refinementId?: string;
  quenchMedium: QuenchMediumId;
  edgeAngle: EdgeAngle;
  heatTiming: TimingGrade;
  forgeGame: number;
  heatGame: number;
  grindGame: number;
  metrics: Record<FinalMetric, number>;
  styleFit: number;
  flaws: Flaw[];
  attrs: {
    hardness: number;
    toughness: number;
    sharpness: number;
    durability: number;
    balance: number;
    beauty: number;
    style: number;
  };
  look: {
    patternTexture: PatternTexture;
    hasHamon: boolean;
    steelTint: string;
    handle: HandleLook;
  };
  judgeScores: JudgeScore[];
  judgeAvg: number;
}

/** 首回合/次回合的评分结果 */
export interface AiRoundPlan {
  durationSec: number;
  metrics: MetricsMap;
  flaws: Flaw[];
  judgeScores: JudgeScore[];
  judgeAvg: number;
  events: { at: number; text: string }[];
  /** 供 UI 展示的简述（选材、工艺等） */
  summary: string[];
  /** 供 UI 展示的部件与工艺标签 */
  picks: string[];
  /** 内部：AI 的刀身/刀柄结果，用于后续回合的形制与显示 */
  blade?: BladeResult;
  handle?: HandleResult;
}

export interface AiFinalPlan {
  durationSec: number;
  final: FinalResult;
  metrics: MetricsMap;
  flaws: Flaw[];
  judgeScores: JudgeScore[];
  judgeAvg: number;
  testScores: TestScore[];
  testsAvg: number;
  events: { at: number; text: string }[];
  summary: string[];
}

export interface AiPlan {
  r1: AiRoundPlan;
  r2: AiRoundPlan;
  r3: AiFinalPlan;
}

export interface SmithState {
  id: string;
  name: string;
  nickname: string;
  region: string;
  style: string;
  temperament: string;
  bio: string;
  catchphrase: string;
  isPlayer: boolean;
  color: string;
  glyph: string;
  skills: SmithSkill;
  alive: boolean;
  eliminatedRound?: RoundId;
  /** 实时进度 0-1 */
  progress: number;
  currentTask: string;
  taskIndex: number;
  finished: boolean;
  /** AI 的隐藏计划（玩家没有） */
  aiPlan?: AiPlan;
  /** AI 在决赛中的测试结果（用于逐步揭晓） */
  finalist?: boolean;
}

export interface RoundDraft {
  // 第一回合 / 决赛
  steelId?: string;
  forgeTechIds: string[];
  heatTechIds: string[];
  grindTechIds: string[];
  quenchMedium?: QuenchMediumId;
  edgeAngle?: EdgeAngle;
  forgeGame?: number;
  heatTiming?: TimingGrade;
  heatGame?: number;
  grindGame?: number;
  refinementId?: string;
  // 第二回合
  guardId?: string;
  handleId?: string;
  finishId?: string;
  assemblyTechId?: string;
  assemblyGame?: number;
  contourGame?: number;
  // 决赛握柄
  handlePackageId?: string;
}

export type ForgeStep =
  | 'steel'
  | 'forge'
  | 'forgeGame'
  | 'heat'
  | 'heatGame'
  | 'grind'
  | 'grindGame'
  | 'refine'
  | 'handleSelect'
  | 'assembly'
  | 'assemblyGame'
  | 'contour'
  | 'contourGame';

export type FinalStep =
  | 'steel'
  | 'forge'
  | 'forgeGame'
  | 'heat'
  | 'heatGame'
  | 'grind'
  | 'grindGame'
  | 'handle'
  | 'refine';

// ---------------------------------------------------------------------------
// 评定
// ---------------------------------------------------------------------------
export interface JudgingEvaluation {
  round: RoundId;
  /** 三位评委对每位选手的亮分与点评 */
  judgeScores: Record<string, JudgeScore[]>;
  judgeAvg: Record<string, number>;
  /** 各选手用于评分的指标 */
  metrics: Record<string, MetricsMap>;
  flaws: Record<string, Flaw[]>;
  /** 最终决赛：三位测试 */
  testScores?: Record<string, TestScore[]>;
  testsAvg?: Record<string, number>;
  testWeights?: Record<TestId, number>;
  /** 最终得分（第一回合=评审均分；第二回合=含刀身延续分；决赛=评审 40% + 测试 60%） */
  finalTotals: Record<string, number>;
  /** 第二回合沿用的第一回合评审分占比 */
  carryRatio?: number;
  ranking: string[];
  eliminatedId?: string;
  winnerId?: string;
  /** 用于显示每位选手的标签 */
  notes?: Record<string, string[]>;
}

export interface FeedItem {
  id: string;
  kind: 'host' | 'judge' | 'rival' | 'system' | 'player';
  text: string;
  round: RoundId;
  stamp: number;
}

export interface EpisodeState {
  number: number;
  seed: number;
  difficulty: Difficulty;
  themeId: string;
  weaponId: WeaponKind;
  smiths: SmithState[];
}

export interface CareerHistoryItem {
  episode: number;
  weaponId: WeaponKind;
  themeId: string;
  outcome: FinaleOutcome;
  round: RoundId;
  score: number;
}

export interface CareerRecord {
  episodesPlayed: number;
  championships: number;
  runnerUps: number;
  earnings: number;
  history: CareerHistoryItem[];
  bestFinalScore?: number;
}

export interface AudioSettings {
  music: number;
  sfx: number;
  muted: boolean;
}

export interface CareerSave {
  version: 1;
  name: string;
  difficulty: Difficulty;
  career: CareerRecord;
  audio: AudioSettings;
  seedBase: number;
}

// ---------------------------------------------------------------------------
// 3D 世界契约
// ---------------------------------------------------------------------------
export interface WorldState {
  shot: ShotName;
  weaponKind: WeaponKind;
  glow: GlowLevel;
  bladeLook: {
    patternTexture: PatternTexture;
    hasHamon: boolean;
    steelTint: string;
  };
  handle: {
    visible: boolean;
    look: HandleLook;
  };
  testTargets: TestTargets;
  reduceMotion: boolean;
}

export type WorldTrigger =
  | { type: 'strike'; quality: TimingGrade; zone: StrikeZone; progress: number }
  | { type: 'quench'; medium: QuenchMediumId; quality: TimingGrade }
  | { type: 'grindPass'; quality: TimingGrade }
  | { type: 'assemblyTap'; quality: TimingGrade }
  | { type: 'polish' }
  | { type: 'test'; testId: TestId; grade: TestGrade; score: number; timing: TimingGrade }
  | { type: 'celebrate'; outcome: FinaleOutcome }
  | { type: 'whoosh' };

export interface ForgeWorldApi {
  setState(state: WorldState): void;
  trigger(event: WorldTrigger): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// 音频辅助
// ---------------------------------------------------------------------------
export type TestSoundKind = TestId;
