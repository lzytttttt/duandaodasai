import type {
  FinishDef,
  HandleDef,
  QuenchMediumDef,
  TechniqueDef,
  TechBonuses,
  ThemeDef,
  TimingGrade,
} from './types';

export const BONUS_LABELS: Record<string, string> = {
  form: '轮廓',
  heat: '热处理',
  edge: '刃口',
  pattern: '花纹',
  finish: '完成度',
  fit: '贴合',
  comfort: '舒适',
  strength: '强度',
  beauty: '美感',
  style: '形制',
  craft: '工艺',
  edgeCraft: '刃口工艺',
  handle: '握柄',
  hardness: '硬度',
  toughness: '韧性',
  sharpness: '锋利',
  durability: '耐久',
  balance: '平衡',
  quenchRisk: '风险',
};

const BONUS_ORDER = [
  'pattern',
  'edge',
  'heat',
  'form',
  'finish',
  'comfort',
  'strength',
  'beauty',
  'fit',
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
];

export interface BonusTag {
  label: string;
  value: number;
  tone: 'good' | 'bad' | 'neutral';
}

/** 将工艺/精修的加成转为可读的标签 */
export function bonusTags(bonuses: TechBonuses, max = 5): BonusTag[] {
  const tags: BonusTag[] = [];
  for (const key of BONUS_ORDER) {
    const raw = (bonuses as Record<string, number | undefined>)[key];
    if (typeof raw !== 'number' || raw === 0) continue;
    const label = BONUS_LABELS[key] || key;
    const bad = key === 'quenchRisk' ? raw > 0 : raw < 0;
    tags.push({
      label,
      value: raw,
      tone: raw < 0 ? (key === 'quenchRisk' ? 'good' : 'bad') : raw > 0 && key === 'quenchRisk' ? 'bad' : 'good',
    });
  }
  if (bonuses.negatesWarp) tags.push({ label: '消除弯曲', value: 0, tone: 'good' });
  if (bonuses.hamon) tags.push({ label: '刃纹', value: 0, tone: 'good' });
  if (bonuses.flawBelowForge) {
    tags.push({ label: `锻打<${bonuses.flawBelowForge.threshold}有隐患`, value: 0, tone: 'bad' });
  }
  return tags.slice(0, max);
}

export function formatBonusValue(tag: BonusTag): string {
  if (tag.value === 0) return tag.label;
  const sign = tag.value > 0 ? '+' : '';
  if (tag.label === '风险') {
    // 风险的正负含义相反：-1 是好事
    return `${tag.label} ${tag.value > 0 ? '+' : ''}${tag.value}`;
  }
  return `${tag.label} ${sign}${Number.isInteger(tag.value) ? tag.value : tag.value.toFixed(1)}`;
}

export function mediumTags(medium: QuenchMediumDef): BonusTag[] {
  const tags: BonusTag[] = [];
  const push = (label: string, value: number) => {
    if (value !== 0) tags.push({ label, value, tone: value > 0 ? 'good' : 'bad' });
  };
  push('硬度', medium.hardness);
  push('韧性', medium.toughness);
  push('刃口', medium.edge);
  if (medium.timeCost > 0) tags.push({ label: `工时 +${medium.timeCost}s`, value: 0, tone: 'bad' });
  return tags;
}

export function finishTags(finish: FinishDef): BonusTag[] {
  const entries: [string, number][] = [
    ['舒适', finish.stats.comfort],
    ['防滑', finish.stats.grip],
    ['美感', finish.stats.beauty],
    ['耐久', finish.stats.durability],
  ];
  const tags: BonusTag[] = [];
  for (const [label, value] of entries) {
    if (value === 0) continue;
    tags.push({ label, value, tone: value > 0 ? 'good' : 'bad' });
  }
  return tags;
}

export function handleSummaryTags(handle: HandleDef): BonusTag[] {
  return [
    { label: '防滑', value: handle.stats.grip, tone: 'neutral' },
    { label: '耐用', value: handle.stats.durability, tone: 'neutral' },
    { label: '舒适', value: handle.stats.comfort, tone: 'neutral' },
    { label: '美感', value: handle.stats.beauty, tone: 'neutral' },
  ];
}

export function formatTimeMs(ms: number, showTenths = false): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  if (showTenths) {
    const tenths = Math.floor((safe % 1000) / 100);
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${tenths}`;
  }
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function formatSeconds(sec: number): string {
  return `${sec}s`;
}

export function formatMoney(amount: number): string {
  return `$${amount.toLocaleString('en-US')}`;
}

export function formatScore(n: number | undefined): string {
  return typeof n === 'number' ? n.toFixed(2) : '—';
}

export function formatEta(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m} 分 ${s} 秒` : `${m} 分钟`;
}

export function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${Number.isInteger(value) ? value : value.toFixed(1)}`;
}

export const GRADE_WORD: Record<TimingGrade, string> = {
  perfect: '完美',
  good: '不错',
  miss: '失准',
};

export function scoreGrade(score: number): { letter: string; label: string; tone: 'great' | 'good' | 'bad' } {
  if (score >= 88) return { letter: 'S', label: '神来之手', tone: 'great' };
  if (score >= 76) return { letter: 'A', label: '干净利落', tone: 'great' };
  if (score >= 60) return { letter: 'B', label: '中规中矩', tone: 'good' };
  if (score >= 42) return { letter: 'C', label: '略显仓促', tone: 'bad' };
  return { letter: 'D', label: '手忙脚乱', tone: 'bad' };
}

export function techniqueSummary(tech: TechniqueDef): string {
  return bonusTags(tech.bonuses, 4)
    .map((t) => formatBonusValue(t))
    .join(' · ');
}

export function themeShortRule(theme: ThemeDef): string {
  return theme.ruleText;
}

export function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
