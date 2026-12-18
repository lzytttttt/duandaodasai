import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import * as Slider from '@radix-ui/react-slider';
import clsx from 'clsx';
import {
  Activity,
  BookOpen,
  Check,
  ChevronRight,
  CircleHelp,
  Clock,
  Droplets,
  Flame,
  Hammer,
  Home,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  Settings,
  Shield,
  Sparkles,
  Swords,
  Target,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import type { RoundId } from '../game/types';
import {
  DIFFICULTIES,
  DIFFICULTY_MAP,
  FINISHES,
  GUARDS,
  HANDLES,
  JUDGES,
  QUENCH_MEDIUMS,
  STEELS,
  STEEL_MAP,
  TECHNIQUES,
  THEMES,
  WEAPONS,
} from '../game/data';
import { FINISH_MAP, TECH_MAP } from '../game/data';
import { ROUND_META, COSTS } from '../game/constants';
import { METRIC_LABELS } from '../game/commentary';
import {
  bonusTags,
  finishTags,
  formatBonusValue,
  formatMoney,
  formatTimeMs,
  mediumTags,
  type BonusTag,
} from '../game/format';
import { sfx } from '../game/sfx';
import { BonusChips } from '../panels/ForgePanels';
import { GlyphAvatar, Meter, Pill } from './ui';

// ===========================================================================
// 根容器
// ===========================================================================
export function Modals() {
  const modal = useGameStore((s) => s.modal);
  const closeModal = useGameStore((s) => s.closeModal);

  return (
    <Dialog.Root open={modal !== null} onOpenChange={(open) => !open && closeModal()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modalOverlay" />
        {modal === 'codex' && <CodexContent />}
        {modal === 'help' && <HelpContent />}
        {modal === 'settings' && <SettingsContent />}
        {modal === 'pause' && <PauseContent />}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ModalFrame({
  kind,
  title,
  subtitle,
  icon,
  children,
  footer,
}: {
  kind: string;
  title: string;
  subtitle: string;
  icon: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Dialog.Content className={clsx('modalContent', `modalContent--${kind}`)}>
      <header className="modalContent__head">
        <span className="modalContent__icon">{icon}</span>
        <div className="modalContent__titles">
          <Dialog.Title className="modalContent__title">{title}</Dialog.Title>
          <Dialog.Description className="modalContent__subtitle">{subtitle}</Dialog.Description>
        </div>
        <Dialog.Close asChild>
          <button type="button" className="modalClose" aria-label="关闭">
            <X size={18} />
          </button>
        </Dialog.Close>
      </header>
      <div className="modalContent__body">{children}</div>
      {footer && <footer className="modalContent__foot">{footer}</footer>}
    </Dialog.Content>
  );
}

// ===========================================================================
// 图鉴
// ===========================================================================
type CodexTab = 'steel' | 'material' | 'tech' | 'weapon' | 'rules';

function CodexContent() {
  const [tab, setTab] = useState<CodexTab>('steel');
  return (
    <Dialog.Content className="modalContent modalContent--codex">
      <header className="modalContent__head">
        <span className="modalContent__icon">
          <BookOpen size={20} />
        </span>
        <div className="modalContent__titles">
          <Dialog.Title className="modalContent__title">锻造图鉴</Dialog.Title>
          <Dialog.Description className="modalContent__subtitle">
            钢材、材料、工艺、武器与赛制——所有能让铁匠在评审席上抬起头的知识。
          </Dialog.Description>
        </div>
        <Dialog.Close asChild>
          <button type="button" className="modalClose" aria-label="关闭图鉴">
            <X size={18} />
          </button>
        </Dialog.Close>
      </header>

      <Tabs.Root value={tab} onValueChange={(v) => setTab(v as CodexTab)} className="codexTabs">
        <Tabs.List className="codexTabs__list" aria-label="图鉴分类">
          {(
            [
              ['steel', '钢材', <Flame key="i" size={14} />],
              ['material', '材料', <Shield key="i" size={14} />],
              ['tech', '锻造技巧', <Hammer key="i" size={14} />],
              ['weapon', '终极武器', <Swords key="i" size={14} />],
              ['rules', '赛制与评委', <Trophy key="i" size={14} />],
            ] as [CodexTab, string, ReactNode][]
          ).map(([value, label, icon]) => (
            <Tabs.Trigger key={value} value={value} className="codexTabs__trigger">
              {icon}
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="steel" className="codexTabs__content">
          <div className="codexIntro">
            <p>
              共收录 <b>{STEELS.length}</b> 种钢材与 <b>{QUENCH_MEDIUMS.length}</b> 种淬火介质。硬度决定刃口，韧性决定它能不能活着从测试场走下来。
            </p>
          </div>
          <div className="codexSteelGrid">
            {STEELS.map((steel) => (
              <article key={steel.id} className="codexSteel panel">
                <div className="codexSteel__top">
                  <span className="codexSteel__swatch" style={{ background: steel.swatch }} />
                  <div>
                    <h3>{steel.name}</h3>
                    <span>
                      {steel.code} · {steel.category} · {steel.origin}
                    </span>
                  </div>
                  <Pill tone={steel.quenchRisk >= 2 ? 'danger' : steel.quenchRisk === 1 ? 'warn' : 'good'}>
                    淬火风险 {steel.quenchRisk}
                  </Pill>
                </div>
                <p className="codexSteel__desc">{steel.desc}</p>
                <div className="codexMeters">
                  <Meter label="硬度" value={steel.stats.hardness} compact />
                  <Meter label="韧性" value={steel.stats.toughness} compact />
                  <Meter label="刃口" value={steel.stats.edge} compact />
                  <Meter label="易锻" value={steel.stats.forge} compact />
                  <Meter label="花纹" value={steel.stats.pattern} compact />
                </div>
                <div className="codexTags">
                  {steel.tags.map((t) => (
                    <span key={t} className="tag">
                      {t}
                    </span>
                  ))}
                </div>
                <p className="codexLore">“{steel.lore}”</p>
              </article>
            ))}
          </div>

          <h3 className="codexSectionTitle">
            <Droplets size={16} /> 淬火介质
          </h3>
          <div className="codexMediumGrid">
            {QUENCH_MEDIUMS.map((m) => (
              <article key={m.id} className="codexMedium panel">
                <div className="codexMedium__top">
                  <span className="swatchDot" style={{ background: m.swatch }} />
                  <div>
                    <h4>{m.name}</h4>
                    <span>{m.code}</span>
                  </div>
                  <Pill tone={m.risk >= 3 ? 'danger' : m.risk === 2 ? 'warn' : 'good'}>
                    风险 +{m.risk}
                  </Pill>
                </div>
                <p>{m.desc}</p>
                <CodexTagList tags={mediumTags(m)} />
              </article>
            ))}
          </div>
        </Tabs.Content>

        <Tabs.Content value="material" className="codexTabs__content">
          <h3 className="codexSectionTitle">护手</h3>
          <div className="codexMatGrid">
            {GUARDS.map((g) => (
              <article key={g.id} className="codexMat panel">
                <div className="codexMat__top">
                  <span className="codexMat__swatch" style={{ background: g.swatch }} />
                  <div>
                    <h4>{g.name}</h4>
                    <span>{g.subtitle}</span>
                  </div>
                </div>
                <p>{g.desc}</p>
                <div className="codexMat__stats">
                  <span>贴合 <b>{g.stats.fit}</b></span>
                  <span>强度 <b>{g.stats.strength}</b></span>
                  <span>美感 <b>{g.stats.beauty}</b></span>
                </div>
                <div className="codexTags">
                  {g.tags.map((t) => (
                    <span key={t} className="tag">{t}</span>
                  ))}
                </div>
              </article>
            ))}
          </div>

          <h3 className="codexSectionTitle">柄材</h3>
          <div className="codexMatGrid">
            {HANDLES.map((h) => (
              <article key={h.id} className="codexMat panel">
                <div className="codexMat__top">
                  <span className="codexMat__swatch codexMat__swatch--round" style={{ background: h.swatch }} />
                  <div>
                    <h4>{h.name}</h4>
                    <span>{h.subtitle}</span>
                  </div>
                </div>
                <p>{h.desc}</p>
                <div className="codexMat__stats">
                  <span>防滑 <b>{h.stats.grip}</b></span>
                  <span>舒适 <b>{h.stats.comfort}</b></span>
                  <span>耐用 <b>{h.stats.durability}</b></span>
                  <span>美感 <b>{h.stats.beauty}</b></span>
                </div>
                <div className="codexTags">
                  {h.tags.map((t) => (
                    <span key={t} className="tag">{t}</span>
                  ))}
                </div>
              </article>
            ))}
          </div>

          <h3 className="codexSectionTitle">表面处理</h3>
          <div className="codexMatGrid">
            {FINISHES.map((f) => (
              <article key={f.id} className="codexMat panel">
                <div className="codexMat__top">
                  <span className="codexMat__swatch" style={{ background: f.swatch }} />
                  <div>
                    <h4>{f.name}</h4>
                    <span>{f.subtitle} · 耗时 {f.timeCost}s</span>
                  </div>
                </div>
                <p>{f.desc}</p>
                <CodexTagList tags={finishTags(f)} />
              </article>
            ))}
          </div>
        </Tabs.Content>

        <Tabs.Content value="tech" className="codexTabs__content">
          <div className="codexIntro">
            <p>
              锻造技巧分为<b>锻打</b>、<b>热处理</b>、<b>研磨</b>与<b>装配</b>四类。工艺会消耗额外工时，但能显著提高对应指标。每项工艺的具体加成写在卡片上。
            </p>
          </div>
          {(
            [
              ['forge', '锻打工艺', '每回合至多选择 2 项（装配类至多 1 项）', <Hammer key="i" size={16} />],
              ['heat', '热处理工艺', '风险值与瑕疵往往就在这里埋下', <Flame key="i" size={16} />],
              ['grind', '研磨工艺', '刃口与完成度的最后冲刺', <Scissors key="i" size={16} />],
              ['assembly', '装配工艺', '第二回合刀柄装配专用', <Shield key="i" size={16} />],
            ] as [string, string, string, ReactNode][]
          ).map(([cat, title, note, icon]) => (
            <section key={cat} className="codexTechSection">
              <h3 className="codexSectionTitle">
                {icon} {title} <em>{note}</em>
              </h3>
              <div className="codexTechGrid">
                {TECHNIQUES.filter((t) => t.category === cat).map((tech) => (
                  <article key={tech.id} className="codexTech panel">
                    <div className="codexTech__top">
                      <div>
                        <h4>{tech.name}</h4>
                        <span>{tech.subtitle}</span>
                      </div>
                      <Pill tone="default">
                        <Clock size={11} /> {tech.timeCost}s
                      </Pill>
                    </div>
                    <p>{tech.desc}</p>
                    <BonusChips bonuses={tech.bonuses} max={7} />
                    <p className="codexLore">“{tech.lore}”</p>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </Tabs.Content>

        <Tabs.Content value="weapon" className="codexTabs__content">
          <div className="codexIntro">
            <p>
              每集决赛会揭晓一件历史传奇武器。它们的形制要求、理想钢坯、刃角与握柄方案各不相同，三项测试的权重也各有侧重。
              <b>下方内容含决赛题目剧透</b>，想保留惊喜的刀匠请谨慎翻阅。
            </p>
          </div>
          <div className="codexWeaponList">
            {WEAPONS.map((weapon, i) => (
              <details key={weapon.id} className="codexWeapon panel" open={i === 0}>
                <summary>
                  <span className="codexWeapon__accent" style={{ background: weapon.accent }} />
                  <div className="codexWeapon__summary">
                    <h3>{weapon.name}</h3>
                    <span>
                      {weapon.english} · {weapon.era} · {weapon.origin}
                    </span>
                  </div>
                  <Pill tone="gold">难度 {['', '入门', '进阶', '大师'][weapon.difficulty]}</Pill>
                  <ChevronRight size={16} className="codexWeapon__chevron" />
                </summary>
                <div className="codexWeapon__body">
                  <p className="codexWeapon__story">{weapon.story}</p>
                  <div className="revealSpecs revealSpecs--compact">
                    {weapon.specs.map((s) => (
                      <div key={s.label} className="revealSpec">
                        <span>{s.label}</span>
                        <b>{s.value}</b>
                      </div>
                    ))}
                  </div>
                  <div className="codexWeapon__cols">
                    <div>
                      <span className="eyebrow">形制要求</span>
                      <ul>
                        {weapon.requirements.map((r) => (
                          <li key={r}><Check size={12} /> {r}</li>
                        ))}
                      </ul>
                      <span className="eyebrow">契合提示</span>
                      <p className="codexWeapon__fit">
                        钢坯：{weapon.idealSteelIds.map((id) => STEEL_MAP[id]?.name || id).join(' / ')} · 理想刃角 {weapon.idealEdgeAngle}°
                      </p>
                      <p className="codexWeapon__fit">
                        契合工艺：{weapon.idealTechIds.map((id) => TECH_MAP[id]?.name || id).join(' / ')}
                      </p>
                    </div>
                    <div>
                      <span className="eyebrow">测试权重</span>
                      <div className="codexWeapon__tests">
                        {(
                          [
                            ['kill', '斩杀测试', <Swords key="i" size={13} />],
                            ['strength', '强度测试', <Activity key="i" size={13} />],
                            ['sharpness', '锋利测试', <Scissors key="i" size={13} />],
                          ] as const
                        ).map(([id, name, icon]) => (
                          <div key={id} className="codexWeapon__test">
                            <span>{icon} {name}</span>
                            <em>{weapon.tests[id].targetLabel}</em>
                            <b>{Math.round(weapon.testWeights[id] * 100)}%</b>
                          </div>
                        ))}
                      </div>
                      <span className="eyebrow">握柄方案</span>
                      <ul>
                        {weapon.handlePackages.map((p) => (
                          <li key={p.id}>
                            <Check size={12} /> {p.name}（{p.guardName} · 契合 {Math.round(p.styleFit * 100)}%）
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </details>
            ))}
          </div>
        </Tabs.Content>

        <Tabs.Content value="rules" className="codexTabs__content">
          <div className="codexRulesGrid">
            <section className="codexRules panel">
              <h3 className="codexSectionTitle">
                <Trophy size={16} /> 完整赛制
              </h3>
              <ol className="codexFlow">
                <li>
                  <b>选手亮相</b>
                  <span>四位刀匠登场，公布本集主题与规则。</span>
                </li>
                <li>
                  <b>第一回合 · 刀身锻造（4 进 3）</b>
                  <span>
                    选材 → 锻打（8 锤）→ 热处理（控温入淬）→ 研磨（6 次推磨）→ 精修送检。工时 6:00。
                  </span>
                </li>
                <li>
                  <b>第二回合 · 刀柄定乾坤（3 进 2）</b>
                  <span>
                    选护手与柄材 → 装配对位（3 次敲击）→ 表面处理与塑形（4 次推刨）→ 精修送检。工时 4:30。
                  </span>
                </li>
                <li>
                  <b>决赛 · 终极武器（2 进 1）</b>
                  <span>
                    审图选材 → 九锤锻造成型 → 终极限定淬火 → 刃口精研 → 握柄终饰 → 终极抛光。工时 7:00。
                  </span>
                </li>
                <li>
                  <b>决赛 · 三项实战测试</b>
                  <span>斩杀测试 → 强度测试 → 锋利测试。每项测试有一次临场时机判定，随后与对手逐项亮分。</span>
                </li>
                <li>
                  <b>最终评审</b>
                  <span>工艺评审占 40%，三项测试均分占 60%，总分最高者夺冠。</span>
                </li>
              </ol>
            </section>

            <section className="codexRules panel">
              <h3 className="codexSectionTitle">
                <Target size={16} /> 评分公式
              </h3>
              <div className="codexFormula">
                <div>
                  <b>第一回合</b>
                  <p>三位评委按各自权重对 5 项指标加权 → 平均分最低者淘汰。完全同分时，玩家优先晋级。</p>
                </div>
                <div>
                  <b>第二回合</b>
                  <p>
                    第二回合总分 = 刀柄评审 × (1 − 刀身延续占比) + 第一回合评审分 × 刀身延续占比。默认 75% / 25%，“巧手之夜”为 85% / 15%。公式会在精修步骤实时预览。
                  </p>
                </div>
                <div>
                  <b>决赛</b>
                  <p>
                    决赛总分 = 工艺评审均分 × 0.4 + 三项测试加权均分 × 0.6。同分时依次比较测试均分、评委最低分，仍相同则玩家胜出。
                  </p>
                </div>
                <div>
                  <b>即时表演分</b>
                  <p>
                    锻打：完美 100 / 不错 72 / 失准 0；控温入淬：完美 100 / 不错 84 / 失准 50。最终分数为各次结果的算术平均。
                  </p>
                </div>
                <div>
                  <b>瑕疵</b>
                  <p>
                    淬火风险 = 钢材风险 + 介质风险 + 工艺修正 +（入淬失准 +2）。≥4 弯曲，≥5 开裂。回火可以消除弯曲，却无法挽回裂纹。
                  </p>
                </div>
                <div>
                  <b>工时</b>
                  <p>
                    打开图鉴、玩法、设置或暂停菜单时计时自动暂停；节奏小游戏中打开菜单也会暂停指针。倒计时归零会以仓促收尾强制送检。
                  </p>
                </div>
              </div>
              <div className="codexCosts">
                <span>基础工时</span>
                <i>选材 {COSTS.steel}s</i>
                <i>锻打 {COSTS.forgeBase}s</i>
                <i>热处理 {COSTS.heatBase}s</i>
                <i>研磨 {COSTS.grindBase}s</i>
                <i>送检 {COSTS.submit}s</i>
                <i>选柄 {COSTS.handleSelect}s</i>
                <i>装配 {COSTS.assemblyBase}s</i>
                <i>塑形 {COSTS.contourBase}s</i>
                <i>握柄 {COSTS.finalHandleBase}s</i>
              </div>
            </section>
          </div>

          <h3 className="codexSectionTitle">
            <Users size={16} /> 评审席
          </h3>
          <div className="codexJudgeGrid">
            {JUDGES.map((judge) => (
              <article key={judge.id} className="codexJudge panel" style={{ ['--judge-color' as string]: judge.color }}>
                <div className="codexJudge__head">
                  <span className="codexJudge__glyph">{judge.glyph}</span>
                  <div>
                    <h4>{judge.name}</h4>
                    <span>{judge.title}</span>
                  </div>
                </div>
                <p className="codexJudge__bio">{judge.bio}</p>
                <p className="codexJudge__tagline">“{judge.tagline}”</p>
                {([1, 2, 3] as RoundId[]).map((round) => (
                  <div key={round} className="codexJudge__weights">
                    <span>{ROUND_META[round].kicker}权重</span>
                    <div>
                      {Object.entries(judge.weights[round])
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 3)
                        .map(([key, w]) => (
                          <i key={key}>
                            {METRIC_LABELS[key] || key} {Math.round(w * 100)}%
                          </i>
                        ))}
                    </div>
                  </div>
                ))}
              </article>
            ))}
          </div>

          <h3 className="codexSectionTitle">本集主题规则</h3>
          <div className="codexThemeGrid">
            {THEMES.map((t) => (
              <article key={t.id} className="codexTheme panel" style={{ ['--theme-accent' as string]: t.accent }}>
                <span className="eyebrow">{t.badge}</span>
                <h4>{t.name}</h4>
                <p>{t.ruleText}</p>
              </article>
            ))}
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </Dialog.Content>
  );
}

function CodexTagList({ tags, max = 6 }: { tags: BonusTag[]; max?: number }) {
  if (tags.length === 0) return null;
  return (
    <div className="bonusChips">
      {tags.slice(0, max).map((tag) => (
        <span key={`${tag.label}-${tag.value}`} className={clsx('bonusChip', `bonusChip--${tag.tone}`)}>
          {tag.value === 0 ? tag.label : formatBonusValue(tag)}
        </span>
      ))}
    </div>
  );
}

// ===========================================================================
// 玩法说明
// ===========================================================================
function HelpContent() {
  return (
    <ModalFrame
      kind="help"
      icon={<CircleHelp size={20} />}
      title="玩法说明"
      subtitle="三分钟学会锻刀，然后去评审席上惊艳所有人。"
      footer={
        <Dialog.Close asChild>
          <button type="button" className="btn btn--ember btn--lg">
            <Check size={17} /> 明白了，开始锻造
          </button>
        </Dialog.Close>
      }
    >
      <div className="helpGrid">
        <section className="helpCard">
          <span className="helpCard__step">01</span>
          <h3>看懂赛制</h3>
          <p>
            四位刀匠，三轮淘汰：<b>第一回合</b>锻造刀身，淘汰一人；<b>第二回合</b>制作刀柄，再淘汰一人；
            <b>决赛</b>只剩两位，打造传奇武器并接受三项实战测试，总分最高者夺冠。
          </p>
          <div className="helpMini">
            <span>4</span>
            <ChevronRight size={13} />
            <span>3</span>
            <ChevronRight size={13} />
            <span>2</span>
            <ChevronRight size={13} />
            <b>1</b>
          </div>
        </section>

        <section className="helpCard">
          <span className="helpCard__step">02</span>
          <h3>看准时机，按下空格</h3>
          <p>
            所有小游戏都只需一个动作：当指针进入<b>金色区域</b>时按 <kbd>空格</kbd> / <kbd>回车</kbd>，或点击按钮。
            金色越居中越“完美”；橙色区域算“不错”；其余为“失准”。
          </p>
          <ul className="helpList">
            <li><Hammer size={13} /> 锻打：8 次（决赛 9 次）落锤，指针越快越考验手感。</li>
            <li><Droplets size={13} /> 控温入淬：看准 842°C 临界区，只出手一次。</li>
            <li><Scissors size={13} /> 研磨 / 装配 / 塑形：分别为 6 / 3 / 4 次节奏操作。</li>
            <li><Swords size={13} /> 决赛测试：每项一次“临场时机”，完美出手约等于 +0.6 分。</li>
          </ul>
        </section>

        <section className="helpCard">
          <span className="helpCard__step">03</span>
          <h3>材料与工艺不是越多越好</h3>
          <p>
            选材决定基础属性；工艺能提高指标，但每一项都会消耗<b>额外工时</b>。精修步骤能实时预览当前预估评分——根据剩余工时决定是否再“加一点”。
          </p>
          <ul className="helpList">
            <li><Flame size={13} /> 淬火风险 ≥4 会弯曲，≥5 会开裂。覆土烧刃 -1 风险并带来刃纹；多次回火能消除弯曲。</li>
            <li><Shield size={13} /> 第二回合默认“刀柄 75% + 刀身 25%”，在“巧手之夜”中刀身仅占 15%。</li>
            <li><Target size={13} /> 决赛要照着武器形制选钢、工艺、刃角与握柄——契合度越高，形制分越高。</li>
          </ul>
        </section>

        <section className="helpCard">
          <span className="helpCard__step">04</span>
          <h3>读懂评委与对手</h3>
          <p>
            三位评委各有侧重：周铁山看重热处理与结构，苏婉看重工艺与美感，秦刃只看实战表现。对手有自己的擅长与短板，会在屏幕左侧实时推进，也会在转播快讯里“出声”。
          </p>
          <p className="helpNote">
            <Clock size={13} /> 打开图鉴、玩法、设置或暂停菜单时，计时与小游戏会自动暂停；倒计时归零会强制仓促送检。
          </p>
        </section>
      </div>

      <div className="helpShortcuts">
        <span><kbd>空格</kbd> / <kbd>回车</kbd> 主动作</span>
        <span><kbd>Esc</kbd> 关闭弹窗</span>
        <span><Settings size={13} /> 右上角随时静音、查看图鉴与暂停</span>
        <span><Volume2 size={13} /> 首次点击页面后开启声音</span>
      </div>
    </ModalFrame>
  );
}

// ===========================================================================
// 设置
// ===========================================================================
function SettingsContent() {
  const playerName = useGameStore((s) => s.playerName);
  const difficulty = useGameStore((s) => s.difficulty);
  const audioSettings = useGameStore((s) => s.audioSettings);
  const career = useGameStore((s) => s.career);
  const episode = useGameStore((s) => s.episode);
  const screen = useGameStore((s) => s.screen);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const setAudioSettings = useGameStore((s) => s.setAudioSettings);
  const resetCareer = useGameStore((s) => s.resetCareer);
  const closeModal = useGameStore((s) => s.closeModal);

  const [nameDraft, setNameDraft] = useState(playerName);
  const [confirmReset, setConfirmReset] = useState(false);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => {
    setNameDraft(playerName);
  }, [playerName]);

  useEffect(
    () => () => {
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    },
    [],
  );

  const commitName = () => {
    const next = nameDraft.trim().slice(0, 12) || '陈烬';
    if (next !== playerName) setPlayerName(next);
    setNameDraft(next);
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      sfx('click');
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setConfirmReset(false), 3500);
      return;
    }
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    resetCareer();
    setConfirmReset(false);
    sfx('back');
    closeModal();
  };

  const midEpisode = screen !== 'title' && screen !== 'finale' && screen !== 'cast';

  return (
    <ModalFrame
      kind="settings"
      icon={<Settings size={20} />}
      title="设置"
      subtitle="调好音量、名号与难度，再回到炉火旁。"
      footer={
        <Dialog.Close asChild>
          <button type="button" className="btn btn--ember btn--lg">
            <Check size={17} /> 完成
          </button>
        </Dialog.Close>
      }
    >
      <div className="settingsGrid">
        <section className="settingsSection">
          <h3>
            <Volume2 size={16} /> 声音
          </h3>
          <div className="settingsRow">
            <div className="settingsRow__label">
              <span>配乐音量</span>
              <em>炉火与镜头之外的电影感</em>
            </div>
            <div className="settingsRow__control">
              <Slider.Root
                className="sliderRoot"
                min={0}
                max={1}
                step={0.01}
                value={[audioSettings.music]}
                onValueChange={([v]) => setAudioSettings({ music: v })}
                aria-label="配乐音量"
              >
                <Slider.Track className="sliderTrack">
                  <Slider.Range className="sliderRange" />
                </Slider.Track>
                <Slider.Thumb className="sliderThumb" />
              </Slider.Root>
              <b>{Math.round(audioSettings.music * 100)}%</b>
            </div>
          </div>
          <div className="settingsRow">
            <div className="settingsRow__label">
              <span>音效音量</span>
              <em>铁锤、淬火、研磨与评审鼓点</em>
            </div>
            <div className="settingsRow__control">
              <Slider.Root
                className="sliderRoot"
                min={0}
                max={1}
                step={0.01}
                value={[audioSettings.sfx]}
                onValueChange={([v]) => setAudioSettings({ sfx: v })}
                onValueCommit={() => sfx('hammerGood', { volume: 0.55 })}
                aria-label="音效音量"
              >
                <Slider.Track className="sliderTrack">
                  <Slider.Range className="sliderRange" />
                </Slider.Track>
                <Slider.Thumb className="sliderThumb" />
              </Slider.Root>
              <b>{Math.round(audioSettings.sfx * 100)}%</b>
            </div>
          </div>
          <div className="settingsRow settingsRow--inline">
            <div className="settingsRow__label">
              <span>静音</span>
              <em>一键关闭全部声音，画面上的倒计时不受影响</em>
            </div>
            <button
              type="button"
              className={clsx('toggleBtn', audioSettings.muted && 'is-on')}
              onClick={() => {
                const muted = !audioSettings.muted;
                setAudioSettings({ muted });
                if (muted) sfx('click');
              }}
              aria-pressed={audioSettings.muted}
            >
              {audioSettings.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              {audioSettings.muted ? '已静音' : '声音开启'}
            </button>
          </div>
        </section>

        <section className="settingsSection">
          <h3>
            <Users size={16} /> 刀匠名号
          </h3>
          <div className="settingsNameRow">
            <input
              className="nameInput"
              value={nameDraft}
              maxLength={12}
              spellCheck={false}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              aria-label="刀匠名号"
            />
            <button type="button" className="btn btn--ghost btn--sm" onClick={commitName}>
              保存名号
            </button>
          </div>
          <p className="settingsHint">名号会立刻出现在选手卡与转播条上，最多 12 个字符。</p>
        </section>

        <section className="settingsSection">
          <h3>
            <Trophy size={16} /> 难度
          </h3>
          <div className="difficultyGrid">
            {DIFFICULTIES.map((d) => (
              <button
                key={d.id}
                type="button"
                className={clsx('difficultyCard', difficulty === d.id && 'is-selected')}
                onClick={() => {
                  sfx('select', { volume: 0.6 });
                  setDifficulty(d.id);
                }}
                aria-pressed={difficulty === d.id}
              >
                <span className="difficultyCard__label">{d.label}</span>
                <em>{d.tagline}</em>
                <p>{d.desc}</p>
                {difficulty === d.id && (
                  <span className="difficultyCard__check">
                    <Check size={13} /> 当前
                  </span>
                )}
              </button>
            ))}
          </div>
          <p className="settingsHint">
            {midEpisode
              ? '难度变更将在下一集或“重新开始本集”时生效；当前对局不受影响。'
              : '难度决定对手的实力基准与成长速度。'}
          </p>
        </section>

        <section className="settingsSection settingsSection--danger">
          <h3>
            <RotateCcw size={16} /> 生涯进度
          </h3>
          <div className="settingsCareerRow">
            <div>
              <span>
                已播出 <b>{career.episodesPlayed}</b> 集 · 冠军 <b>{career.championships}</b> 次 · 累计奖金{' '}
                <b>{formatMoney(career.earnings)}</b>
              </span>
              <em>重置将清空冠军、奖金与历史战绩，但保留你的名号、难度与声音设置。</em>
            </div>
            <button
              type="button"
              className={clsx('btn btn--sm', confirmReset ? 'btn--danger' : 'btn--ghost')}
              onClick={handleReset}
            >
              {confirmReset ? '再次点击确认重置' : '重置生涯'}
            </button>
          </div>
        </section>
      </div>
    </ModalFrame>
  );
}

// ===========================================================================
// 暂停
// ===========================================================================
function PauseContent() {
  const episode = useGameStore((s) => s.episode);
  const round = useGameStore((s) => s.round);
  const timeLeftMs = useGameStore((s) => s.timeLeftMs);
  const timeLimitMs = useGameStore((s) => s.timeLimitMs);
  const retryEpisode = useGameStore((s) => s.retryEpisode);
  const returnToTitle = useGameStore((s) => s.returnToTitle);
  const openModal = useGameStore((s) => s.openModal);
  const closeModal = useGameStore((s) => s.closeModal);
  const theme = episode ? THEMES.find((t) => t.id === episode.themeId) : null;
  const weapon = episode ? WEAPONS.find((w) => w.id === episode.weaponId) : null;
  const meta = ROUND_META[round];
  const showTimer = timeLimitMs > 0;
  const [confirmHome, setConfirmHome] = useState(false);
  const homeTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (homeTimer.current !== null) window.clearTimeout(homeTimer.current);
    },
    [],
  );

  const handleReturnHome = () => {
    if (!confirmHome) {
      setConfirmHome(true);
      sfx('click');
      if (homeTimer.current !== null) window.clearTimeout(homeTimer.current);
      homeTimer.current = window.setTimeout(() => setConfirmHome(false), 3500);
      return;
    }
    if (homeTimer.current !== null) window.clearTimeout(homeTimer.current);
    setConfirmHome(false);
    sfx('back');
    returnToTitle();
  };

  return (
    <ModalFrame
      kind="pause"
      icon={<Pause size={20} />}
      title="暂停 · 导演喊卡"
      subtitle="炉火等你回来。打开菜单期间，倒计时与小游戏指针都会暂停。"
      footer={
        <Dialog.Close asChild>
          <button type="button" className="btn btn--ember btn--lg">
            <Play size={17} fill="currentColor" /> 继续比赛
          </button>
        </Dialog.Close>
      }
    >
      <div className="pauseSummary">
        <div className="pauseSummary__ep">
          <span className="eyebrow">EPISODE {String(episode?.number ?? 1).padStart(2, '0')}</span>
          <b>{episode ? `第 ${episode.number} 集` : '锻刀大赛'}</b>
          <em>主题 · {theme?.name || '经典锻造夜'}</em>
        </div>
        <div className="pauseSummary__round">
          <span className="eyebrow">{meta.kicker}</span>
          <b>{round === 3 && weapon ? weapon.name : meta.title}</b>
          <em>{meta.subtitle}</em>
        </div>
        {showTimer && timeLimitMs > 0 && (
          <div className="pauseSummary__timer">
            <span className="eyebrow">剩余工时</span>
            <b>{formatTimeMs(timeLeftMs)}</b>
            <em>已暂停</em>
          </div>
        )}
      </div>

      <div className="pauseActions">
        <button
          type="button"
          className="pauseAction"
          onClick={() => {
            sfx('click');
            openModal('help');
          }}
        >
          <CircleHelp size={17} />
          <span>
            <b>玩法说明</b>
            <em>再确认一下节奏与规则</em>
          </span>
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className="pauseAction"
          onClick={() => {
            sfx('click');
            openModal('codex');
          }}
        >
          <BookOpen size={17} />
          <span>
            <b>锻造图鉴</b>
            <em>查钢材、材料与武器契合</em>
          </span>
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className="pauseAction"
          onClick={() => {
            sfx('confirm');
            retryEpisode();
          }}
        >
          <RefreshCw size={17} />
          <span>
            <b>重新开始本集</b>
            <em>同样的对手与主题，重新排兵布阵</em>
          </span>
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className={clsx('pauseAction pauseAction--danger', confirmHome && 'is-confirming')}
          onClick={handleReturnHome}
        >
          <Home size={17} />
          <span>
            <b>{confirmHome ? '再次点击确认返回' : '返回主菜单'}</b>
            <em>{confirmHome ? '本集未完成进度将丢失（生涯记录已保存）' : '本集未完成的进度不会保留'}</em>
          </span>
          <ChevronRight size={16} />
        </button>
      </div>
      <p className="pauseHint">
        <Sparkles size={13} /> 小提示：本集剩余工时会在返回时重置，但生涯奖金与冠军记录只会在本集结束后结算。
      </p>
    </ModalFrame>
  );
}
