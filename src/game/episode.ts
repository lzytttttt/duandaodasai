import type {
  AiPlan,
  CareerRecord,
  CareerSave,
  Difficulty,
  EpisodeState,
  OpponentDef,
  RoundId,
  SmithState,
  ThemeDef,
  WeaponDef,
  WeaponKind,
} from './types';
import { OPPONENTS } from './data/opponents';
import { THEMES, getTheme, DIFFICULTY_MAP } from './data/themes';
import { WEAPONS, getWeapon } from './data/weapons';
import { buildAiPlan, AI_TASKS } from './ai';
import { clamp, hashSeed, mulberry32, randRange, shuffle } from './rng';

export const SAVE_KEY = 'forge-legend-save-v1';
export const DEFAULT_PLAYER_NAME = '陈烬';
export const PLAYER_COLOR = '#f08a3c';

export function weaponForEpisode(episodeNumber: number): WeaponDef {
  const index = ((Math.max(1, episodeNumber) - 1) % WEAPONS.length + WEAPONS.length) % WEAPONS.length;
  return WEAPONS[index];
}

export function themeForEpisode(episodeNumber: number): ThemeDef {
  const index = ((Math.max(1, episodeNumber) - 1) % THEMES.length + THEMES.length) % THEMES.length;
  return THEMES[index];
}

export function defaultCareer(): CareerRecord {
  return {
    episodesPlayed: 0,
    championships: 0,
    runnerUps: 0,
    earnings: 0,
    history: [],
  };
}

export function defaultCareerSave(name = DEFAULT_PLAYER_NAME): CareerSave {
  return {
    version: 1,
    name: name || DEFAULT_PLAYER_NAME,
    difficulty: 'journeyman',
    career: defaultCareer(),
    audio: { music: 0.55, sfx: 0.8, muted: false },
    seedBase: Math.floor(Math.random() * 1_000_000_000),
  };
}

export function normalizeCareerSave(raw: unknown): CareerSave {
  const base = defaultCareerSave();
  if (!raw || typeof raw !== 'object') return base;
  const data = raw as Partial<CareerSave>;
  const career = data.career && typeof data.career === 'object' ? data.career : base.career;
  return {
    version: 1,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.slice(0, 12) : base.name,
    difficulty: data.difficulty === 'novice' || data.difficulty === 'master' || data.difficulty === 'journeyman' ? data.difficulty : 'journeyman',
    career: {
      episodesPlayed: Number(career.episodesPlayed) || 0,
      championships: Number(career.championships) || 0,
      runnerUps: Number(career.runnerUps) || 0,
      earnings: Number(career.earnings) || 0,
      history: Array.isArray(career.history) ? career.history.slice(-40) : [],
      bestFinalScore: typeof career.bestFinalScore === 'number' ? career.bestFinalScore : undefined,
    },
    audio: {
      music: typeof data.audio?.music === 'number' ? clamp(data.audio.music, 0, 1) : base.audio.music,
      sfx: typeof data.audio?.sfx === 'number' ? clamp(data.audio.sfx, 0, 1) : base.audio.sfx,
      muted: Boolean(data.audio?.muted),
    },
    seedBase: Number.isFinite(data.seedBase) ? Number(data.seedBase) : base.seedBase,
  };
}

export function loadCareerSave(): CareerSave {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaultCareerSave();
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultCareerSave();
    return normalizeCareerSave(JSON.parse(raw));
  } catch {
    return defaultCareerSave();
  }
}

export function persistCareerSave(save: CareerSave): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // 忽略隐私模式或存储受限导致的异常
  }
}

export function nextEpisodeNumber(career: CareerRecord): number {
  return Math.max(1, career.episodesPlayed + 1);
}

export interface CreateEpisodeParams {
  number: number;
  difficulty: Difficulty;
  playerName: string;
  seedBase: number;
  themeId?: string;
  weaponId?: WeaponKind;
}

export function createEpisode(params: CreateEpisodeParams): EpisodeState {
  const number = Math.max(1, Math.floor(params.number));
  const difficultyDef = DIFFICULTY_MAP[params.difficulty];
  const theme = params.themeId ? getTheme(params.themeId) : themeForEpisode(number);
  const weapon = params.weaponId ? getWeapon(params.weaponId) : weaponForEpisode(number);
  const seed = hashSeed(params.seedBase, number, params.difficulty, 'episode-v1');
  const rng = mulberry32(seed);

  const growth = difficultyDef.growthPerEpisode * Math.min(5, number - 1);
  const pool = shuffle(rng, OPPONENTS).slice(0, 3);

  const player: SmithState = {
    id: 'player',
    name: (params.playerName || DEFAULT_PLAYER_NAME).slice(0, 12),
    nickname: '挑战者',
    region: '你的主场',
    style: '自由锻造',
    temperament: '冷静 · 志在冠军',
    bio: '从自己的小作坊一路打进演播厅。今晚，你要让所有人记住你的名字。',
    catchphrase: '炉火不熄，锤声不止。',
    isPlayer: true,
    color: PLAYER_COLOR,
    glyph: (params.playerName || DEFAULT_PLAYER_NAME).trim().charAt(0) || '你',
    skills: { forge: 60, heat: 60, edge: 60, handle: 60, finish: 60 },
    alive: true,
    progress: 0,
    currentTask: AI_TASKS[1].labels[0],
    taskIndex: 0,
    finished: false,
  };

  const aiSmiths: SmithState[] = pool.map((def: OpponentDef) => {
    const skills = {
      forge: clamp(difficultyDef.baseSkill + growth + (def.skillOffsets.forge || 0) + (theme.aiSkillMod.forge || 0) + randRange(rng, -difficultyDef.spread, difficultyDef.spread), 34, 94),
      heat: clamp(difficultyDef.baseSkill + growth + (def.skillOffsets.heat || 0) + (theme.aiSkillMod.heat || 0) + randRange(rng, -difficultyDef.spread, difficultyDef.spread), 34, 94),
      edge: clamp(difficultyDef.baseSkill + growth + (def.skillOffsets.edge || 0) + (theme.aiSkillMod.edge || 0) + randRange(rng, -difficultyDef.spread, difficultyDef.spread), 34, 94),
      handle: clamp(difficultyDef.baseSkill + growth + (def.skillOffsets.handle || 0) + (theme.aiSkillMod.handle || 0) + randRange(rng, -difficultyDef.spread, difficultyDef.spread), 34, 94),
      finish: clamp(difficultyDef.baseSkill + growth + (def.skillOffsets.finish || 0) + (theme.aiSkillMod.finish || 0) + randRange(rng, -difficultyDef.spread, difficultyDef.spread), 34, 94),
    };
    const planRng = mulberry32(hashSeed(seed, def.id, 'ai-plan'));
    let aiPlan: AiPlan | undefined;
    try {
      aiPlan = buildAiPlan({
        def,
        skills,
        difficulty: difficultyDef,
        theme,
        weapon,
        rng: planRng,
        timers: theme.timers,
      });
    } catch (err) {
      console.warn('[episode] 生成对手计划失败', def.id, err);
    }
    return {
      id: def.id,
      name: def.name,
      nickname: def.nickname,
      region: def.region,
      style: def.style,
      temperament: def.temperament,
      bio: def.bio,
      catchphrase: def.catchphrase,
      isPlayer: false,
      color: def.color,
      glyph: def.glyph,
      skills,
      alive: true,
      progress: 0,
      currentTask: AI_TASKS[1].labels[0],
      taskIndex: 0,
      finished: false,
      aiPlan,
    };
  });

  // 让实力最强的对手排在前面，便于 UI 做“头号劲敌”标记
  aiSmiths.sort((a, b) => avgSkill(b) - avgSkill(a));

  return {
    number,
    seed,
    difficulty: params.difficulty,
    themeId: theme.id,
    weaponId: weapon.id,
    smiths: [player, ...aiSmiths],
  };
}

export function avgSkill(smith: SmithState): number {
  const s = smith.skills;
  return (s.forge + s.heat + s.edge + s.handle + s.finish) / 5;
}

export interface EpisodeTaskInfo {
  index: number;
  label: string;
  finished: boolean;
}

export function taskInfoFor(round: RoundId, progress: number): EpisodeTaskInfo {
  const { thresholds, labels } = AI_TASKS[round];
  const p = clamp(progress, 0, 1);
  let index = 0;
  for (let i = 0; i < thresholds.length; i++) {
    if (p >= thresholds[i]) index = i;
  }
  return { index, label: labels[Math.min(index, labels.length - 1)], finished: p >= 1 };
}

export function nextTaskThreshold(round: RoundId, progress: number): number | null {
  const { thresholds } = AI_TASKS[round];
  for (const t of thresholds) {
    if (t > progress + 1e-6) return t;
  }
  return null;
}

