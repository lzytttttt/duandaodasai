import type { JudgeDef } from '../types';

export const JUDGES: JudgeDef[] = [
  {
    id: 'zhou',
    name: '周铁山',
    nickname: '铁砧上的哲学家',
    title: '锻造宗师 · 首席评委',
    tagline: '钢不会说谎。',
    bio: '打了一辈子铁的老匠人，能从一声锤响里听出钢的脾气。他对热处理与结构有着近乎苛刻的坚持，最讨厌华而不实的把戏。',
    color: '#e0813f',
    glyph: '周',
    weights: {
      1: { form: 0.15, heat: 0.42, edge: 0.2, pattern: 0.08, finish: 0.15 },
      2: { fit: 0.25, comfort: 0.15, strength: 0.45, beauty: 0.15 },
      3: { style: 0.15, craft: 0.1, heat: 0.4, edgeCraft: 0.15, handle: 0.2 },
    },
  },
  {
    id: 'su',
    name: '苏婉',
    nickname: '纹钢诗人',
    title: '武器工艺史学者',
    tagline: '细节，是匠人留下的签名。',
    bio: '走遍世界博物馆的武器研究者，对器形、纹饰与工艺传统如数家珍。她打分会为一道漂亮的刃纹心动，也会为歪掉的护手毫不留情地扣分。',
    color: '#d9b06a',
    glyph: '苏',
    weights: {
      1: { form: 0.25, heat: 0.15, edge: 0.1, pattern: 0.25, finish: 0.25 },
      2: { fit: 0.2, comfort: 0.2, strength: 0.1, beauty: 0.5 },
      3: { style: 0.35, craft: 0.35, heat: 0.1, edgeCraft: 0.05, handle: 0.15 },
    },
  },
  {
    id: 'qin',
    name: '秦刃',
    nickname: '冷兵器实战教官',
    title: '前特种部队冷兵器教官',
    tagline: '上了战场，它得靠得住。',
    bio: '从实战中走出来的硬汉，只关心刀在手里能不能用、好不好用、经不经得起折腾。花哨的工艺在他这里只能换来一句“还行”。',
    color: '#7fa6b8',
    glyph: '秦',
    weights: {
      1: { form: 0.15, heat: 0.25, edge: 0.4, pattern: 0.05, finish: 0.15 },
      2: { fit: 0.2, comfort: 0.45, strength: 0.3, beauty: 0.05 },
      3: { style: 0.2, craft: 0.1, heat: 0.15, edgeCraft: 0.3, handle: 0.25 },
    },
  },
];

export const JUDGE_MAP: Record<string, JudgeDef> = Object.fromEntries(JUDGES.map((j) => [j.id, j]));
