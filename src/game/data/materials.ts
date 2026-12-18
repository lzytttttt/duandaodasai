import type { FinishDef, GuardDef, HandleDef } from '../types';

export const GUARDS: GuardDef[] = [
  {
    id: 'brass_guard',
    name: '黄铜护手',
    subtitle: '经典 · 温润',
    desc: '手工锉修的黄铜护手，色泽温暖、易于贴合，是传统刀具最经典的表情。',
    swatch: '#c79a4a',
    stats: { fit: 82, strength: 74, beauty: 82 },
    tags: ['经典', '易加工', '温润'],
  },
  {
    id: 'forged_guard',
    name: '锻造钢护手',
    subtitle: '硬朗 · 强悍',
    desc: '与刀身同源锻打，经得起重击与撬动。外观粗犷，却最能给人安全感。',
    swatch: '#6e747b',
    stats: { fit: 78, strength: 92, beauty: 70 },
    tags: ['高强度', '粗犷', '一体感'],
  },
  {
    id: 'bronze_guard',
    name: '古青铜护手',
    subtitle: '古韵 · 厚重',
    desc: '带着岁月包浆的青铜合金，适合历史形制武器。略重，但气场十足。',
    swatch: '#9b6b3f',
    stats: { fit: 74, strength: 78, beauty: 88 },
    tags: ['历史感', '华丽', '略重'],
  },
  {
    id: 'nickel_guard',
    name: '镍银护手',
    subtitle: '精致 · 明亮',
    desc: '银白色的镍银合金，易于抛成镜面。对装配精度要求较高，却最显精致。',
    swatch: '#cfd3d6',
    stats: { fit: 86, strength: 72, beauty: 90 },
    tags: ['精致', '高颜值', '需精修'],
  },
  {
    id: 'iron_guard',
    name: '熟铁护手',
    subtitle: '质朴 · 扎实',
    desc: '低温锻打的老熟铁，带着锤痕与氧化皮。朴实无华，却与手工刀身格外相称。',
    swatch: '#4f5459',
    stats: { fit: 72, strength: 84, beauty: 72 },
    tags: ['质朴', '锻痕', '扎实'],
  },
];

export const HANDLES: HandleDef[] = [
  {
    id: 'walnut',
    name: '胡桃木',
    subtitle: '木纹 · 温润贴手',
    desc: '致密而温润的硬木，打磨后呈现流动的深色木纹。握持舒适，是永不过时的选择。',
    swatch: '#6b4630',
    material: 'wood',
    stats: { grip: 68, durability: 72, comfort: 86, beauty: 82 },
    tags: ['经典', '舒适', '易加工'],
  },
  {
    id: 'micarta',
    name: '米卡塔',
    subtitle: '帆布层压 · 坚韧防滑',
    desc: '帆布与树脂层层热压而成，防滑、耐水、抗冲击。现代战术刀柄的标杆材料。',
    swatch: '#3f5040',
    material: 'micarta',
    stats: { grip: 90, durability: 92, comfort: 78, beauty: 64 },
    tags: ['防滑', '耐水', '现代'],
  },
  {
    id: 'antler',
    name: '鹿角',
    subtitle: '天然纹理 · 独一无二',
    desc: '每一根鹿角都有独特的骨纹与弧度。打磨得当，握感温润如玉，颜值极高。',
    swatch: '#b9a27e',
    material: 'antler',
    stats: { grip: 80, durability: 76, comfort: 84, beauty: 90 },
    tags: ['天然', '高颜值', '独特'],
  },
  {
    id: 'bone',
    name: '牛骨',
    subtitle: '骨白 · 古典华贵',
    desc: '细腻的骨白适合古典弯刀与礼仪佩刀。虽不如金属坚韧，却自带贵族气息。',
    swatch: '#ddd2ba',
    material: 'bone',
    stats: { grip: 62, durability: 64, comfort: 76, beauty: 86 },
    tags: ['古典', '华丽', '略脆'],
  },
  {
    id: 'leather_stack',
    name: '皮革叠片',
    subtitle: '手工叠压 · 吸汗防滑',
    desc: '多层植鞣皮革压合打磨，贴合掌心的每一道纹路。握持舒适，越用越有味道。',
    swatch: '#7a4a2e',
    material: 'leather',
    stats: { grip: 86, durability: 78, comfort: 88, beauty: 78 },
    tags: ['吸汗', '舒适', '复古'],
  },
  {
    id: 'paracord',
    name: '伞绳缠柄',
    subtitle: '轻便 · 极致防滑',
    desc: '高强度伞绳一圈圈缠绕在刀茎上，吸震、防滑、易更换。实用至上，外观见仁见智。',
    swatch: '#2f3a3f',
    material: 'cord',
    stats: { grip: 94, durability: 84, comfort: 82, beauty: 52 },
    tags: ['极防滑', '轻便', '战术'],
  },
];

export const FINISHES: FinishDef[] = [
  {
    id: 'polish',
    name: '镜面抛光',
    subtitle: '光华内敛',
    desc: '逐级砂纸打磨至镜面，让护手与刀柄的线条在灯光下流转。耗时不多，效果立竿见影。',
    swatch: '#e8e2d6',
    style: 'polish',
    timeCost: 10,
    stats: { comfort: 2, grip: 0, beauty: 10, durability: 2 },
    tags: ['精致', '高颜值'],
  },
  {
    id: 'wax',
    name: '蜂蜡油润',
    subtitle: '温润护木',
    desc: '天然蜂蜡与亚麻油反复渗入木质纤维，防水防潮，同时保留材料本真的手感。',
    swatch: '#c99a58',
    style: 'wax',
    timeCost: 10,
    stats: { comfort: 6, grip: 5, beauty: 6, durability: 8 },
    tags: ['均衡', '养护', '自然'],
  },
  {
    id: 'leather_wrap',
    name: '皮革缠握',
    subtitle: '贴合掌心',
    desc: '浸湿的皮革条紧密缠绕，干燥后收紧成型，带来极佳的吸汗与缓冲手感。',
    swatch: '#7a4a2e',
    style: 'leather',
    timeCost: 15,
    stats: { comfort: 8, grip: 8, beauty: 5, durability: 4 },
    tags: ['舒适', '防滑', '传统'],
  },
  {
    id: 'cord_wrap',
    name: '伞绳缠握',
    subtitle: '战术防滑',
    desc: '高强度伞绳紧密缠绕，提供极致的防滑与吸震。牺牲一点优雅，换来可靠的握持。',
    swatch: '#2f3a3f',
    style: 'cord',
    timeCost: 15,
    stats: { comfort: 4, grip: 12, beauty: -2, durability: 8 },
    tags: ['极致防滑', '战术', '耐用'],
  },
  {
    id: 'char',
    name: '烧灼木纹',
    subtitle: '火与木的对话',
    desc: '喷灯轻燎木柄表面，再以钢丝刷除去浮炭，凸起的年轮呈现出粗犷的立体纹路。',
    swatch: '#3b2a1e',
    style: 'char',
    timeCost: 15,
    stats: { comfort: 5, grip: 8, beauty: 8, durability: 2 },
    tags: ['粗犷', '纹理', '手工感'],
  },
  {
    id: 'inlay',
    name: '金属丝镶嵌',
    subtitle: '匠心点睛',
    desc: '在握柄上开槽、锤入黄铜丝并打磨齐平。极为耗时，但成品会让评委忍不住多看两眼。',
    swatch: '#d8b46a',
    style: 'inlay',
    timeCost: 25,
    stats: { comfort: 2, grip: 2, beauty: 14, durability: 2 },
    tags: ['高颜值', '耗时', '炫技'],
  },
];

export const GUARD_MAP: Record<string, GuardDef> = Object.fromEntries(GUARDS.map((g) => [g.id, g]));
export const HANDLE_MAP: Record<string, HandleDef> = Object.fromEntries(HANDLES.map((h) => [h.id, h]));
export const FINISH_MAP: Record<string, FinishDef> = Object.fromEntries(FINISHES.map((f) => [f.id, f]));

export function getGuard(id: string | undefined): GuardDef {
  return (id && GUARD_MAP[id]) || GUARDS[0];
}
export function getHandle(id: string | undefined): HandleDef {
  return (id && HANDLE_MAP[id]) || HANDLES[0];
}
export function getFinish(id: string | undefined): FinishDef {
  return (id && FINISH_MAP[id]) || FINISHES[1];
}
