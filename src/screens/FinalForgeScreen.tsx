import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import {
  ArrowRight,
  Check,
  Droplets,
  Flame,
  Hammer,
  Ruler,
  Scissors,
  Shield,
  Sparkles,
  Star,
  Target,
  Wrench,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import type { EdgeAngle, QuenchMediumId, StrikeZone } from '../game/types';
import { getTheme, getSteel, getQuench, getWeapon, TECH_MAP, REFINE_MAP } from '../game/data';
import { METRIC_LABELS } from '../game/commentary';
import { COSTS, ROUND_META, TEST_ORDER } from '../game/constants';
import { buildFinalResult, computeTestsAvg, computeTestScore, scoreWithJudges } from '../game/scoring';
import { mulberry32, hashSeed } from '../game/rng';
import { sfx, HAMMER_CUE, QUENCH_CUE } from '../game/sfx';
import { worldTrigger } from '../game/worldBridge';
import { RhythmGame, type RhythmHitEvent } from '../minigames/RhythmGame';
import { HeatTimingGame } from '../minigames/HeatTimingGame';
import {
  CtaBar,
  EdgeAngleSelector,
  InfoCallout,
  MediumSelector,
  MetricPreview,
  RefineSelector,
  SteelGrid,
  StepIntro,
  TechSelector,
} from '../panels/ForgePanels';
import { RivalsPanel } from '../components/RivalsPanel';
import { PlayerBuildCard } from '../components/PlayerBuildCard';
import { GlyphAvatar, Meter, Pill } from '../components/ui';

// ===========================================================================
// 决赛步骤
// ===========================================================================
function FSteelStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const commitFinalSteel = useGameStore((s) => s.commitFinalSteel);
  const weapon = getWeapon(episode.weaponId);
  const theme = getTheme(episode.themeId);
  const recommended = weapon.idealSteelIds[0] || '1080';
  const [selected, setSelected] = useState(draft.steelId || recommended);

  return (
    <div className="step">
      <StepIntro
        icon={<Sparkles size={15} />}
        step="STEP 01 / 06 · 审图选材"
        title={`为「${weapon.name}」选一块好钢`}
        desc={weapon.brief}
      />
      <InfoCallout tone="ember" icon={<Target size={14} />}>
        形制要求：{weapon.requirements.join('；')}。带 <Star size={11} /> 的钢材与这件武器的形制更契合。
      </InfoCallout>
      <div className="selectMeta">
        <span>珍藏钢坯（契合武器者标星）</span>
        <span className="selectMeta__count">主题 · {theme.name}</span>
      </div>
      <SteelGrid selectedId={selected} onSelect={setSelected} idealSteelIds={weapon.idealSteelIds} />
      <CtaBar
        cost={COSTS.finalSteel}
        label={`确认钢坯 · ${getSteel(selected).name}`}
        icon={<ArrowRight size={17} />}
        onClick={() => commitFinalSteel(selected)}
      />
    </div>
  );
}

function FForgeStep() {
  const episode = useGameStore((s) => s.episode)!;
  const startFinalForge = useGameStore((s) => s.startFinalForge);
  const weapon = getWeapon(episode.weaponId);
  const theme = getTheme(episode.themeId);
  const [selected, setSelected] = useState<string[]>([]);
  const cost = COSTS.finalForgeBase + selected.reduce((s, id) => s + (TECH_MAP[id]?.timeCost || 0), 0);

  return (
    <div className="step">
      <StepIntro
        icon={<Hammer size={15} />}
        step="STEP 02 / 06 · 锻造成型"
        title="把钢坯锻成传奇的轮廓"
        desc="选择至多 2 项锻打工艺。这一轮共 9 次落锤，节奏比第一回合更快、金色区域更窄——但武器形制的契合度会给你额外回报。"
      />
      <div className="selectMeta">
        <span>锻打工艺（至多 2 项）</span>
        <span className="selectMeta__count">{selected.length} / 2</span>
      </div>
      <TechSelector
        category="forge"
        selected={selected}
        onChange={setSelected}
        max={2}
        favoredIds={theme.favoredTechIds}
        idealIds={weapon.idealTechIds}
      />
      <InfoCallout icon={<Hammer size={14} />}>
        9 次落锤，指针扫过金色区域时按 <kbd>空格</kbd> 或点击「落锤」。标有「武器契合」的工艺会让形制还原分更高。
      </InfoCallout>
      <CtaBar
        cost={cost}
        label={selected.length > 0 ? `开炉锻造 · ${selected.length} 项工艺` : '开炉锻造 · 素锻'}
        icon={<Hammer size={17} />}
        onClick={() => startFinalForge(selected)}
      />
    </div>
  );
}

function FForgeGameStep() {
  const finishFinalForge = useGameStore((s) => s.finishFinalForge);
  return (
    <RhythmGame
      variant="forge"
      kicker="STEP 02 / 06 · 终极锻打"
      title="九锤定乾坤"
      subtitle="更快、更准、更狠。这是决定冠军归属的九次落锤。"
      flavor="刀尖 · 刃线 · 刀背"
      totalHits={9}
      cycleMs={990}
      sweetHalf={6.0}
      goodHalf={12.6}
      zones={[
        { key: 'tip', label: '刀尖' },
        { key: 'edge', label: '刃线' },
        { key: 'spine', label: '刀背' },
      ]}
      idleButtonLabel="屏住呼吸，开始锻造"
      buttonLabel="落锤！"
      onHit={(event: RhythmHitEvent) => {
        worldTrigger({
          type: 'strike',
          quality: event.grade,
          zone: event.zone as StrikeZone,
          progress: event.progress,
        });
        sfx(HAMMER_CUE[event.grade], { quality: event.grade });
      }}
      onComplete={(score) => finishFinalForge(score)}
    />
  );
}

function FHeatStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const startFinalHeat = useGameStore((s) => s.startFinalHeat);
  const weapon = getWeapon(episode.weaponId);
  const theme = getTheme(episode.themeId);
  const steel = getSteel(draft.steelId || weapon.idealSteelIds[0]);
  const [medium, setMedium] = useState<QuenchMediumId>(draft.quenchMedium || 'oil');
  const [selected, setSelected] = useState<string[]>([]);

  const riskPreview = useMemo(() => {
    let mod = 0;
    let ward = false;
    for (const id of selected) {
      const b = TECH_MAP[id]?.bonuses;
      if (!b) continue;
      mod += b.quenchRisk || 0;
      if (b.negatesWarp) ward = true;
    }
    return { mod, ward };
  }, [selected]);

  const mediumDef = getQuench(medium);
  const cost =
    COSTS.finalHeatBase + mediumDef.timeCost + selected.reduce((s, id) => s + (TECH_MAP[id]?.timeCost || 0), 0);
  const totalRisk = steel.quenchRisk + mediumDef.risk + riskPreview.mod;
  const worst = totalRisk + 2;
  const tuned = theme.metricBonus.heat ?? 0;

  return (
    <div className="step">
      <StepIntro
        icon={<Droplets size={15} />}
        step="STEP 03 / 06 · 终极热处理"
        title="一淬定生死"
        desc="决赛的淬火槽不会给你第二次机会。选好介质与热处理工艺，再亲自把控入淬时机。"
      />
      <div className="selectMeta">
        <span>淬火介质 · 钢材 {steel.name}</span>
        <span className="selectMeta__count">开裂风险 {mediumDef.risk}</span>
      </div>
      <MediumSelector value={medium} onChange={setMedium} />
      <div className="selectMeta selectMeta--gap">
        <span>热处理工艺（至多 2 项）</span>
        <span className="selectMeta__count">{selected.length} / 2</span>
      </div>
      <TechSelector
        category="heat"
        selected={selected}
        onChange={setSelected}
        max={2}
        favoredIds={theme.favoredTechIds}
        idealIds={weapon.idealTechIds}
      />
      <div className={clsx('riskBox', worst >= 5 ? 'is-danger' : worst >= 4 ? 'is-warn' : 'is-safe')}>
        <div className="riskBox__head">
          <Shield size={14} />
          <span>
            风险预览：钢材 +{steel.quenchRisk} · 介质 +{mediumDef.risk}
            {riskPreview.mod !== 0 && ` · 工艺 ${riskPreview.mod > 0 ? '+' : ''}${riskPreview.mod}`} → 当前{' '}
            <b>{totalRisk}</b>，失准 <b>{worst}</b>
          </span>
        </div>
        <p>
          {worst >= 5
            ? '入淬失准将导致刀身开裂，工艺评审与强度测试都会遭到重创。'
            : worst >= 4
              ? '入淬失准会让刀身弯曲，最好用多次回火或覆土烧刃把风险压下去。'
              : '只要不严重失准，风险可控。'}
          {riskPreview.ward ? ' 多次回火可消除弯曲。' : ''}
          {tuned > 0 ? ` 炉火试炼：热处理指标 +${tuned}。` : ''}
        </p>
      </div>
      <CtaBar
        cost={cost}
        label={`控温入淬 · ${mediumDef.name}`}
        icon={<Droplets size={17} />}
        onClick={() => startFinalHeat(medium, selected)}
      />
    </div>
  );
}

function FHeatGameStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const finishFinalHeat = useGameStore((s) => s.finishFinalHeat);
  const weapon = getWeapon(episode.weaponId);
  const steel = getSteel(draft.steelId || weapon.idealSteelIds[0]);
  const medium = getQuench(draft.quenchMedium);
  const riskInfo = useMemo(() => {
    let mod = 0;
    let ward = false;
    for (const id of draft.heatTechIds) {
      const b = TECH_MAP[id]?.bonuses;
      if (!b) continue;
      mod += b.quenchRisk || 0;
      if (b.negatesWarp) ward = true;
    }
    return { mod, ward };
  }, [draft.heatTechIds]);

  return (
    <HeatTimingGame
      steelName={steel.name}
      steelRisk={steel.quenchRisk}
      medium={medium}
      riskMod={riskInfo.mod}
      negatesWarp={riskInfo.ward}
      kicker="STEP 03 / 06 · 终极限定淬火"
      title="成败在此一淬"
      subtitle={`${steel.name} × ${medium.name} · 看准临界区`}
      idleLabel="点火升温"
      buttonLabel="入淬！"
      onQuenchNow={(timing) => {
        worldTrigger({ type: 'quench', medium: medium.id, quality: timing });
        sfx(QUENCH_CUE[medium.id], { medium: medium.id, quality: timing });
        if (timing !== 'miss') sfx('steam', { delay: 0.3, volume: 0.55 });
      }}
      onComplete={(timing) => finishFinalHeat(timing)}
    />
  );
}

function FGrindStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const startFinalGrind = useGameStore((s) => s.startFinalGrind);
  const weapon = getWeapon(episode.weaponId);
  const theme = getTheme(episode.themeId);
  const [angle, setAngle] = useState<EdgeAngle>(draft.edgeAngle || weapon.idealEdgeAngle);
  const [selected, setSelected] = useState<string[]>([]);
  const cost = COSTS.finalGrindBase + selected.reduce((s, id) => s + (TECH_MAP[id]?.timeCost || 0), 0);

  return (
    <div className="step">
      <StepIntro
        icon={<Scissors size={15} />}
        step="STEP 04 / 06 · 刃口精研"
        title="磨出配得上冠军的刃口"
        desc={`这件武器的理想刃角是 ${weapon.idealEdgeAngle}°。选择刃角与至多 2 项研磨工艺，再完成 6 次推磨。`}
      />
      <div className="selectMeta">
        <span>刃角</span>
        <span className="selectMeta__count">理想 {weapon.idealEdgeAngle}°</span>
      </div>
      <EdgeAngleSelector value={angle} onChange={setAngle} idealAngle={weapon.idealEdgeAngle} />
      <div className="selectMeta selectMeta--gap">
        <span>研磨工艺（至多 2 项）</span>
        <span className="selectMeta__count">{selected.length} / 2</span>
      </div>
      <TechSelector
        category="grind"
        selected={selected}
        onChange={setSelected}
        max={2}
        favoredIds={theme.favoredTechIds}
        idealIds={weapon.idealTechIds}
      />
      <CtaBar
        cost={cost}
        label={`开动砂带机 · ${angle}° 刃角`}
        icon={<Scissors size={17} />}
        onClick={() => startFinalGrind(angle, selected)}
      />
    </div>
  );
}

function FGrindGameStep() {
  const finishFinalGrind = useGameStore((s) => s.finishFinalGrind);
  return (
    <RhythmGame
      variant="grind"
      kicker="STEP 04 / 06 · 终极研磨"
      title="刃口定锋芒"
      subtitle="六次推磨，砂带转速更快。最后一磨，决定它是否足够锋利。"
      flavor="刃根 · 刃中 · 刀尖"
      totalHits={6}
      cycleMs={910}
      sweetHalf={5.4}
      goodHalf={11.6}
      zones={[
        { key: 'root', label: '刃根' },
        { key: 'mid', label: '刃中' },
        { key: 'tip', label: '刀尖' },
      ]}
      idleButtonLabel="启动砂带机"
      buttonLabel="贴合研磨！"
      onHit={(event) => {
        worldTrigger({ type: 'grindPass', quality: event.grade });
        sfx('grindPass', { quality: event.grade });
      }}
      onComplete={(score) => finishFinalGrind(score)}
    />
  );
}

const FIT_LABEL = (fit: number) => (fit >= 0.95 ? '原汁原味' : fit >= 0.75 ? '形制契合' : '个性演绎');

function FHandleStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const commitFinalHandle = useGameStore((s) => s.commitFinalHandle);
  const weapon = getWeapon(episode.weaponId);
  const packages = weapon.handlePackages;
  const [selected, setSelected] = useState(draft.handlePackageId || packages[0].id);
  const pkg = packages.find((p) => p.id === selected) || packages[0];

  return (
    <div className="step">
      <StepIntro
        icon={<Wrench size={15} />}
        step="STEP 05 / 06 · 握柄终饰"
        title="给传奇配一副握柄"
        desc={`握柄占最终工艺评分的四分之一，也影响实战测试里的平衡与发力。为「${weapon.name}」选择一套握柄方案。`}
      />
      <div className="pkgGrid">
        {packages.map((p) => {
          const active = p.id === pkg.id;
          return (
            <button
              key={p.id}
              type="button"
              className={clsx('pkgCard', active && 'is-selected', p.styleFit >= 0.95 && 'is-ideal')}
              onClick={() => {
                sfx('select', { volume: 0.6 });
                setSelected(p.id);
              }}
              aria-pressed={active}
            >
              <span className="pkgCard__top">
                <span className="pkgCard__colors">
                  <i style={{ background: p.guardColor }} />
                  <i style={{ background: p.handleColor }} />
                </span>
                <span className="pkgCard__title">
                  <strong>{p.name}</strong>
                  <em>{p.guardName} · {p.materialName}</em>
                </span>
                <span className="pkgCard__cost">
                  +{p.timeCost}s
                </span>
              </span>
              <span className="pkgCard__desc">{p.desc}</span>
              <span className="pkgCard__foot">
                <span className="pkgCard__stats">
                  <i>舒适 {p.stats.comfort}</i>
                  <i>强度 {p.stats.strength}</i>
                  <i>美感 {p.stats.beauty}</i>
                  <i>平衡 {p.stats.balance}</i>
                </span>
                <span className={clsx('pkgFit', p.styleFit >= 0.95 ? 'is-perfect' : p.styleFit >= 0.75 ? 'is-good' : 'is-free')}>
                  {FIT_LABEL(p.styleFit)} · {Math.round(p.styleFit * 100)}%
                </span>
              </span>
              {active && (
                <span className="pkgCard__check">
                  <Check size={13} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="detailBox detailBox--compact">
        <p className="detailBox__desc">{pkg.desc}</p>
        <div className="detailBox__meters detailBox__meters--4">
          <Meter label="舒适" value={pkg.stats.comfort} compact />
          <Meter label="强度" value={pkg.stats.strength} compact />
          <Meter label="美感" value={pkg.stats.beauty} compact />
          <Meter label="平衡" value={pkg.stats.balance} compact />
        </div>
      </div>
      <CtaBar
        cost={COSTS.finalHandleBase + pkg.timeCost}
        label={`装配握柄 · ${pkg.name}`}
        icon={<Wrench size={17} />}
        onClick={() => commitFinalHandle(pkg.id)}
      />
    </div>
  );
}

function FRefineStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const submitFinal = useGameStore((s) => s.submitFinal);
  const weapon = getWeapon(episode.weaponId);
  const theme = getTheme(episode.themeId);
  const [refineId, setRefineId] = useState<string | undefined>(undefined);

  const previewFinal = useMemo(
    () => buildFinalResult({ ...draft, refinementId: refineId }, weapon.id, theme.id),
    [draft, refineId, weapon.id, theme.id],
  );
  const previewTests = useMemo(() => {
    const rng = mulberry32(hashSeed(episode.seed, 'preview-tests'));
    return TEST_ORDER.map((testId) => computeTestScore(testId, previewFinal, weapon, 'good', rng));
  }, [episode.seed, previewFinal, weapon]);
  const previewTestsAvg = computeTestsAvg(previewTests, weapon);
  const refineCost = refineId ? REFINE_MAP[refineId]?.timeCost || 0 : 0;
  const cost = refineCost + COSTS.submit;

  return (
    <div className="step">
      <StepIntro
        icon={<Target size={15} />}
        step="STEP 06 / 06 · 终极抛光"
        title="最后一抛，然后交给测试场"
        desc="选择一项终极精修，或保留工时直接交付。下面是你当前武器的工艺评审预估分与测试属性参考。"
      />
      <MetricPreview
        title={`${weapon.name} · 工艺评审预估`}
        metrics={[
          { label: METRIC_LABELS.style, value: previewFinal.metrics.style },
          { label: METRIC_LABELS.craft, value: previewFinal.metrics.craft },
          { label: METRIC_LABELS.heat, value: previewFinal.metrics.heat },
          { label: METRIC_LABELS.edgeCraft, value: previewFinal.metrics.edgeCraft },
          { label: METRIC_LABELS.handle, value: previewFinal.metrics.handle },
        ]}
        flaws={previewFinal.flaws}
        scoreValue={previewFinal.judgeAvg.toFixed(2)}
        scoreLabel="工艺评审分（占 40%）"
        scoreSub={`形制契合 ${Math.round(previewFinal.styleFit * 100)}%`}
        note="最终总分 = 工艺评审 × 40% + 三项实战测试 × 60%。测试表现取决于你的属性、刃角与临场时机。"
      >
        <div className="previewAttrs">
          <span>
            锋利 <b>{Math.round(previewFinal.attrs.sharpness)}</b>
          </span>
          <span>
            耐久 <b>{Math.round(previewFinal.attrs.durability)}</b>
          </span>
          <span>
            平衡 <b>{Math.round(previewFinal.attrs.balance)}</b>
          </span>
          <span>
            参考测试均分 <b>{previewTestsAvg.toFixed(2)}</b>
            <em>（按“不错”时机估算）</em>
          </span>
        </div>
      </MetricPreview>
      <div className="selectMeta selectMeta--gap">
        <span>终极精修</span>
        <span className="selectMeta__count">至多 1 项</span>
      </div>
      <RefineSelector round={3} value={refineId} onChange={setRefineId} />
      <CtaBar
        cost={cost}
        label="完成终极锻造 · 进入实战测试"
        icon={<ArrowRight size={17} />}
        onClick={() => {
          worldTrigger({ type: 'polish' });
          submitFinal(refineId);
        }}
      />
    </div>
  );
}

// ===========================================================================
// 主界面
// ===========================================================================
const FINAL_TRAIL = [
  { key: 'steel', label: '选材' },
  { key: 'forge', label: '锻打' },
  { key: 'heat', label: '热处理' },
  { key: 'grind', label: '研磨' },
  { key: 'handle', label: '握柄' },
  { key: 'refine', label: '终饰' },
];

function renderFinalStep(step: string) {
  switch (step) {
    case 'steel':
      return <FSteelStep />;
    case 'forge':
      return <FForgeStep />;
    case 'forgeGame':
      return <FForgeGameStep />;
    case 'heat':
      return <FHeatStep />;
    case 'heatGame':
      return <FHeatGameStep />;
    case 'grind':
      return <FGrindStep />;
    case 'grindGame':
      return <FGrindGameStep />;
    case 'handle':
      return <FHandleStep />;
    case 'refine':
      return <FRefineStep />;
    default:
      return <FSteelStep />;
  }
}

export function FinalForgeScreen() {
  const step = useGameStore((s) => s.step);
  const episode = useGameStore((s) => s.episode);
  if (!episode) return null;
  const weapon = getWeapon(episode.weaponId);
  const theme = getTheme(episode.themeId);
  const base = step.replace(/Game$/, '');
  let activeIdx = FINAL_TRAIL.findIndex((t) => t.key === base);
  if (activeIdx < 0) activeIdx = 0;
  const meta = ROUND_META[3];

  return (
    <div className="forge-layout forge-layout--r3">
      <RivalsPanel />
      <PlayerBuildCard />
      <section className="workbench panel workbench--final" aria-label="终极锻造操作台">
        <header className="workbench__head workbench__head--final">
          <div className="workbench__finalBanner">
            <span className="eyebrow">FINAL FORGE</span>
            <strong>{weapon.name}</strong>
            <em>
              <GlyphAvatar
                glyph={episode.smiths.find((s) => s.isPlayer)?.glyph || '你'}
                color="#f08a3c"
                size="sm"
                you
              />
              你的锻造坊 · {theme.name}
            </em>
          </div>
          <div className="stepTrail stepTrail--final" aria-label="决赛步骤进度">
            {FINAL_TRAIL.map((t, i) => (
              <div
                key={t.key}
                className={clsx(
                  'stepTrail__item',
                  i < activeIdx && 'is-done',
                  i === activeIdx && 'is-active',
                  i > activeIdx && 'is-todo',
                )}
              >
                <span className="stepTrail__dot">{i < activeIdx ? <Check size={11} /> : i + 1}</span>
                <em>{t.label}</em>
                {i < FINAL_TRAIL.length - 1 && <i className="stepTrail__line" />}
              </div>
            ))}
          </div>
        </header>
        <div className="workbench__body">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
            >
              {renderFinalStep(step)}
            </motion.div>
          </AnimatePresence>
        </div>
      </section>
    </div>
  );
}
