import { useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import {
  ArrowRight,
  Check,
  Clock,
  Droplets,
  Flame,
  Hammer,
  Ruler,
  Scissors,
  Shield,
  Sparkles,
  Target,
  Wrench,
  Zap,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import type { EdgeAngle, QuenchMediumId, StrikeZone, TimingGrade } from '../game/types';
import {
  getTheme,
  getSteel,
  getQuench,
  getGuard,
  getHandle,
  getFinish,
  GUARDS,
  HANDLES,
  TECH_MAP,
  REFINE_MAP,
} from '../game/data';
import { METRIC_LABELS } from '../game/commentary';
import { COSTS, ROUND_META } from '../game/constants';
import { buildBladeResult, buildHandleResult, round2Total, scoreWithJudges } from '../game/scoring';
import { mulberry32 } from '../game/rng';
import { sfx, HAMMER_CUE, QUENCH_CUE } from '../game/sfx';
import { worldTrigger } from '../game/worldBridge';
import { RhythmGame, type RhythmHitEvent } from '../minigames/RhythmGame';
import { HeatTimingGame } from '../minigames/HeatTimingGame';
import {
  CtaBar,
  EdgeAngleSelector,
  FinishSelector,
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
import { GlyphAvatar, Pill } from '../components/ui';

// ===========================================================================
// 第一回合步骤
// ===========================================================================
function R1SteelStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const commitSteel = useGameStore((s) => s.commitSteel);
  const theme = getTheme(episode.themeId);
  const [selected, setSelected] = useState(draft.steelId || (theme.id === 'pattern' ? '15n20' : '1080'));

  return (
    <div className="step">
      <StepIntro
        icon={<Sparkles size={15} />}
        step="STEP 01 / 05 · 选材"
        title="选一块配得上你的钢"
        desc="不同的钢材拥有不同的硬度、韧性、易锻性与花纹潜力。没有最强的钢，只有最适合你打法的钢。"
      />
      <InfoCallout tone="ember" icon={<Flame size={14} />}>
        本集主题「{theme.name}」：{theme.ruleText}
      </InfoCallout>
      <SteelGrid selectedId={selected} onSelect={setSelected} />
      <CtaBar
        cost={COSTS.steel}
        label={`确认钢材 · ${getSteel(selected).name}`}
        icon={<ArrowRight size={17} />}
        onClick={() => commitSteel(selected)}
      />
    </div>
  );
}

function R1ForgeStep() {
  const episode = useGameStore((s) => s.episode)!;
  const startForge = useGameStore((s) => s.startForge);
  const theme = getTheme(episode.themeId);
  const [selected, setSelected] = useState<string[]>([]);
  const cost = COSTS.forgeBase + selected.reduce((s, id) => s + (TECH_MAP[id]?.timeCost || 0), 0);

  return (
    <div className="step">
      <StepIntro
        icon={<Hammer size={15} />}
        step="STEP 02 / 05 · 锻打"
        title="把钢坯锻成刀身"
        desc="选择至多 2 项锻打工艺，然后开炉落锤。每一次落锤都要看准节奏——完美命中越多，刀身成型分越高。"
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
      />
      <InfoCallout icon={<Hammer size={14} />}>
        落锤节奏：共 <b>8 锤</b>，指针扫过金色区域时按 <kbd>空格</kbd> 或点击「落锤」。金色区域越居中，成型分越高。
      </InfoCallout>
      <CtaBar
        cost={cost}
        label={selected.length > 0 ? `开炉锻打 · ${selected.length} 项工艺` : '开炉锻打 · 素锻'}
        icon={<Hammer size={17} />}
        onClick={() => startForge(selected)}
      />
    </div>
  );
}

function R1ForgeGameStep() {
  const finishForge = useGameStore((s) => s.finishForge);

  const handleHit = (event: RhythmHitEvent) => {
    worldTrigger({
      type: 'strike',
      quality: event.grade,
      zone: event.zone as StrikeZone,
      progress: event.progress,
    });
    sfx(HAMMER_CUE[event.grade], { quality: event.grade });
  };

  return (
    <RhythmGame
      variant="forge"
      kicker="STEP 02 / 05 · 锻打节奏"
      title="落锤成形"
      subtitle="八锤定形。把钢坯锻成你心中的刀身轮廓。"
      flavor="刀尖 · 刃线 · 刀背"
      totalHits={8}
      cycleMs={1060}
      sweetHalf={6.6}
      goodHalf={13.8}
      zones={[
        { key: 'tip', label: '刀尖' },
        { key: 'edge', label: '刃线' },
        { key: 'spine', label: '刀背' },
      ]}
      idleButtonLabel="握紧锤柄，开始锻打"
      buttonLabel="落锤！"
      onHit={handleHit}
      onComplete={(score) => {
        finishForge(score);
      }}
    />
  );
}

function R1HeatStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const startHeat = useGameStore((s) => s.startHeat);
  const theme = getTheme(episode.themeId);
  const steel = getSteel(draft.steelId);
  const [medium, setMedium] = useState<QuenchMediumId>(draft.quenchMedium || 'oil');
  const [selected, setSelected] = useState<string[]>([]);

  // 直接根据已选热处理工艺计算风险修正（无需依赖评分函数）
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
    COSTS.heatBase + mediumDef.timeCost + selected.reduce((s, id) => s + (TECH_MAP[id]?.timeCost || 0), 0);
  const totalRisk = steel.quenchRisk + mediumDef.risk + riskPreview.mod;
  const worst = totalRisk + 2;
  const riskText =
    worst >= 5
      ? '若入淬失准，风险值将达到 5 —— 刀身极可能开裂！'
      : worst >= 4
        ? '若入淬失准，风险值将达到 4 —— 刀身可能弯曲。'
        : '只要入淬不严重失准，风险可控。';

  return (
    <div className="step">
      <StepIntro
        icon={<Droplets size={15} />}
        step="STEP 03 / 05 · 热处理"
        title="一半靠火，一半靠油"
        desc="选择淬火介质与热处理工艺，然后亲自控温入淬。介质冷却越快，硬度越高、风险也越大。"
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
          {riskText}
          {riskPreview.ward ? ' 多次回火可消除弯曲。' : ''} 风险 ≥ 4 弯曲，≥ 5 开裂；入淬失准额外 +2。
        </p>
      </div>
      <CtaBar
        cost={cost}
        label={`控温入淬 · ${mediumDef.name}`}
        icon={<Droplets size={17} />}
        onClick={() => startHeat(medium, selected)}
      />
    </div>
  );
}

function R1HeatGameStep() {
  const draft = useGameStore((s) => s.draft);
  const finishHeat = useGameStore((s) => s.finishHeat);
  const steel = getSteel(draft.steelId);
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
      kicker="STEP 03 / 05 · 控温入淬"
      title="看准火候，一击入淬"
      subtitle={`${steel.name} × ${medium.name} · 指针即炉温`}
      idleLabel="点火测温"
      buttonLabel="入淬！"
      onQuenchNow={(timing) => {
        worldTrigger({ type: 'quench', medium: medium.id, quality: timing });
        sfx(QUENCH_CUE[medium.id], { medium: medium.id, quality: timing });
        if (timing !== 'miss') sfx('steam', { delay: 0.3, volume: 0.55 });
      }}
      onComplete={(timing) => finishHeat(timing)}
    />
  );
}

function R1GrindStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const startGrind = useGameStore((s) => s.startGrind);
  const theme = getTheme(episode.themeId);
  const [angle, setAngle] = useState<EdgeAngle>(draft.edgeAngle || 20);
  const [selected, setSelected] = useState<string[]>([]);
  const cost = COSTS.grindBase + selected.reduce((s, id) => s + (TECH_MAP[id]?.timeCost || 0), 0);

  return (
    <div className="step">
      <StepIntro
        icon={<Zap size={15} />}
        step="STEP 04 / 05 · 研磨"
        title="把刃口磨出锋芒"
        desc="选择刃角与至多 2 项研磨工艺，然后开动砂带机。17° 最锋利、25° 最耐用、20° 最均衡。"
      />
      <div className="selectMeta">
        <span>刃角</span>
        <span className="selectMeta__count">17° / 20° / 25°</span>
      </div>
      <EdgeAngleSelector value={angle} onChange={setAngle} />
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
      />
      <CtaBar
        cost={cost}
        label={`开动砂带机 · ${angle}° 刃角`}
        icon={<Scissors size={17} />}
        onClick={() => startGrind(angle, selected)}
      />
    </div>
  );
}

function R1GrindGameStep() {
  const finishGrind = useGameStore((s) => s.finishGrind);

  return (
    <RhythmGame
      variant="grind"
      kicker="STEP 04 / 05 · 研磨手感"
      title="贴紧砂带，稳住刃线"
      subtitle="六次推磨，从刃根一路磨到刀尖。"
      flavor="刃根 · 刃中 · 刀尖"
      totalHits={6}
      cycleMs={950}
      sweetHalf={5.8}
      goodHalf={12.2}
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
      onComplete={(score) => finishGrind(score)}
    />
  );
}

function R1RefineStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const submitRound1 = useGameStore((s) => s.submitRound1);
  const theme = getTheme(episode.themeId);
  const [refineId, setRefineId] = useState<string | undefined>(undefined);

  const previewBlade = useMemo(
    () => buildBladeResult({ ...draft, refinementId: refineId }, theme.id),
    [draft, refineId, theme.id],
  );
  const previewScores = useMemo(
    () => scoreWithJudges(1, previewBlade.metrics, previewBlade.flaws, mulberry32(7)),
    [previewBlade],
  );
  const refineCost = refineId ? REFINE_MAP[refineId]?.timeCost || 0 : 0;
  const cost = refineCost + COSTS.submit;

  return (
    <div className="step">
      <StepIntro
        icon={<Target size={15} />}
        step="STEP 05 / 05 · 精修送检"
        title="最后再摸一摸你的刀"
        desc="还有一点工时？挑一项精修，或者保留余量直接送检。下面是根据你当前作品实时计算的预估评分。"
      />
      <MetricPreview
        title="刀身预估评分"
        metrics={[
          { label: METRIC_LABELS.form, value: previewBlade.metrics.form },
          { label: METRIC_LABELS.heat, value: previewBlade.metrics.heat },
          { label: METRIC_LABELS.edge, value: previewBlade.metrics.edge },
          { label: METRIC_LABELS.pattern, value: previewBlade.metrics.pattern },
          { label: METRIC_LABELS.finish, value: previewBlade.metrics.finish },
        ]}
        flaws={previewBlade.flaws}
        scoreValue={previewScores.avg.toFixed(2)}
        scoreLabel="预估评审均分"
        scoreSub="三位评委加权 / 10 分"
        note="预估分基于当前选择实时计算；评审实际亮分与之基本一致（不含 AI 对手）。"
      />
      <div className="selectMeta selectMeta--gap">
        <span>可选精修</span>
        <span className="selectMeta__count">至多 1 项</span>
      </div>
      <RefineSelector round={1} value={refineId} onChange={setRefineId} />
      <CtaBar
        cost={cost}
        label={refineId ? `精修并送检 · ${REFINE_MAP[refineId]?.name}` : '直接送交评审'}
        icon={<ArrowRight size={17} />}
        onClick={() => {
          worldTrigger({ type: 'polish' });
          submitRound1(refineId);
        }}
      />
    </div>
  );
}

// ===========================================================================
// 第二回合步骤
// ===========================================================================
function R2HandleStep() {
  const draft = useGameStore((s) => s.draft);
  const commitHandle = useGameStore((s) => s.commitHandle);
  const [guardId, setGuardId] = useState(draft.guardId || 'brass_guard');
  const [handleId, setHandleId] = useState(draft.handleId || 'walnut');
  const guard = getGuard(guardId);
  const handle = getHandle(handleId);

  return (
    <div className="step">
      <StepIntro
        icon={<Wrench size={15} />}
        step="STEP 01 / 04 · 选柄"
        title="为刀身配一副好骨架"
        desc="护手决定安全与视觉重心，柄材决定握持手感。选定之后，3D 场景里的刀身会立刻装上护手与握柄预览。"
      />
      <div className="selectMeta">
        <span>护手</span>
        <span className="selectMeta__count">{guard.name}</span>
      </div>
      <div className="guardGrid">
        {GUARDS.map((g) => {
          const active = g.id === guardId;
          return (
            <button
              key={g.id}
              type="button"
              className={clsx('materialCard', active && 'is-selected')}
              onClick={() => {
                sfx('select', { volume: 0.6 });
                setGuardId(g.id);
              }}
              aria-pressed={active}
            >
              <span className="materialCard__swatch" style={{ background: g.swatch }} />
              <span className="materialCard__body">
                <strong>{g.name}</strong>
                <em>{g.subtitle}</em>
                <span className="materialCard__stats">
                  <i>贴合 {g.stats.fit}</i>
                  <i>强度 {g.stats.strength}</i>
                  <i>美感 {g.stats.beauty}</i>
                </span>
              </span>
              {active && (
                <span className="materialCard__check">
                  <Check size={13} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="detailBox detailBox--compact">
        <p className="detailBox__desc">{guard.desc}</p>
      </div>

      <div className="selectMeta selectMeta--gap">
        <span>柄材</span>
        <span className="selectMeta__count">{handle.name}</span>
      </div>
      <div className="handleGrid">
        {HANDLES.map((h) => {
          const active = h.id === handleId;
          return (
            <button
              key={h.id}
              type="button"
              className={clsx('materialCard', 'materialCard--handle', active && 'is-selected')}
              onClick={() => {
                sfx('select', { volume: 0.6 });
                setHandleId(h.id);
              }}
              aria-pressed={active}
            >
              <span className="materialCard__swatch materialCard__swatch--round" style={{ background: h.swatch }} />
              <span className="materialCard__body">
                <strong>{h.name}</strong>
                <em>{h.subtitle}</em>
                <span className="materialCard__stats">
                  <i>防滑 {h.stats.grip}</i>
                  <i>舒适 {h.stats.comfort}</i>
                  <i>美感 {h.stats.beauty}</i>
                </span>
              </span>
              {active && (
                <span className="materialCard__check">
                  <Check size={13} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="detailBox detailBox--compact">
        <p className="detailBox__desc">{handle.desc}</p>
      </div>
      <CtaBar
        cost={COSTS.handleSelect}
        label={`确认 ${guard.name} + ${handle.name}`}
        icon={<ArrowRight size={17} />}
        onClick={() => commitHandle(guardId, handleId)}
      />
    </div>
  );
}

function R2AssemblyStep() {
  const draft = useGameStore((s) => s.draft);
  const startAssembly = useGameStore((s) => s.startAssembly);
  const guard = getGuard(draft.guardId);
  const handle = getHandle(draft.handleId);
  const [selected, setSelected] = useState<string | undefined>(draft.assemblyTechId);
  const cost = COSTS.assemblyBase + (selected ? TECH_MAP[selected]?.timeCost || 0 : 0);

  return (
    <div className="step">
      <StepIntro
        icon={<Wrench size={15} />}
        step="STEP 02 / 04 · 装配"
        title="把护手与握柄装上去"
        desc="选择一项装配工艺（可选），然后进行三次对位敲击：护手对中、销钉定位、铆实固定。"
      />
      <div className="loadoutStrip">
        <span className="loadoutChip">
          <i style={{ background: guard.swatch }} /> 护手 · {guard.name}
        </span>
        <span className="loadoutChip">
          <i style={{ background: handle.swatch }} /> 柄材 · {handle.name}
        </span>
      </div>
      <div className="selectMeta">
        <span>装配工艺（至多 1 项，可不选）</span>
        <span className="selectMeta__count">{selected ? '已选 1 / 1' : '未选择'}</span>
      </div>
      <TechSelector
        category="assembly"
        selected={selected ? [selected] : []}
        onChange={(ids) => setSelected(ids[ids.length - 1])}
        max={1}
      />
      <InfoCallout icon={<Wrench size={14} />}>
        装配对位共 <b>3 次</b>：对中、销钉、铆实。失准会导致护手松动，直接拉低贴合与强度评分。
      </InfoCallout>
      <CtaBar
        cost={cost}
        label={selected ? `开始装配 · ${TECH_MAP[selected]?.name}` : '开始装配 · 基础铆接'}
        icon={<Wrench size={17} />}
        onClick={() => startAssembly(selected)}
      />
    </div>
  );
}

function R2AssemblyGameStep() {
  const finishAssembly = useGameStore((s) => s.finishAssembly);
  return (
    <RhythmGame
      variant="assembly"
      kicker="STEP 02 / 04 · 装配对位"
      title="护手对中，销钉铆实"
      subtitle="三次敲击：对中、定位、固定。每一锤都要敲在节拍上。"
      flavor="对中 · 销钉 · 铆实"
      totalHits={3}
      cycleMs={960}
      sweetHalf={6.4}
      goodHalf={13.6}
      zones={[
        { key: 'align', label: '护手对中' },
        { key: 'pin', label: '销钉定位' },
        { key: 'peen', label: '铆实固定' },
      ]}
      idleButtonLabel="扶稳刀身，开始对位"
      buttonLabel="敲下去！"
      onHit={(event) => {
        worldTrigger({ type: 'assemblyTap', quality: event.grade });
        sfx('assemblyTap', { quality: event.grade });
      }}
      onComplete={(score) => finishAssembly(score)}
    />
  );
}

function R2ContourStep() {
  const draft = useGameStore((s) => s.draft);
  const startContour = useGameStore((s) => s.startContour);
  const [finishId, setFinishId] = useState(draft.finishId || 'wax');
  const finish = getFinish(finishId);
  const cost = COSTS.contourBase + finish.timeCost;

  return (
    <div className="step">
      <StepIntro
        icon={<Ruler size={15} />}
        step="STEP 03 / 04 · 塑形与表面"
        title="磨出掌心记得住的弧度"
        desc="选择表面处理，再进行四次塑形推刨。镜面与镶嵌更惊艳，皮革与伞绳更防滑；当然，它们也更花时间。"
      />
      <div className="selectMeta">
        <span>表面处理</span>
        <span className="selectMeta__count">{finish.name} · {finish.timeCost}s</span>
      </div>
      <FinishSelector value={finishId} onChange={setFinishId} />
      <InfoCallout icon={<Ruler size={14} />}>
        握柄塑形共 <b>4 次</b>：掌心弧度、指槽、掌根收束、最终收光。节奏越稳，舒适与美感越高。
      </InfoCallout>
      <CtaBar
        cost={cost}
        label={`开始塑形 · ${finish.name}`}
        icon={<Ruler size={17} />}
        onClick={() => startContour(finishId)}
      />
    </div>
  );
}

function R2ContourGameStep() {
  const finishContour = useGameStore((s) => s.finishContour);
  return (
    <RhythmGame
      variant="contour"
      kicker="STEP 03 / 04 · 握柄塑形"
      title="一推一刨，磨出好手感"
      subtitle="四次推磨：弧度、指槽、掌根、收光。"
      flavor="掌心 · 指槽 · 掌根 · 收光"
      totalHits={4}
      cycleMs={1000}
      sweetHalf={6.3}
      goodHalf={13.8}
      zones={[
        { key: 'palm', label: '掌心弧度' },
        { key: 'groove', label: '指槽' },
        { key: 'heel', label: '掌根收束' },
        { key: 'polish', label: '最终收光' },
      ]}
      idleButtonLabel="拿起锉刀，开始塑形"
      buttonLabel="推刨塑形！"
      onHit={(event) => {
        worldTrigger({ type: 'assemblyTap', quality: event.grade });
        sfx('assemblyTap', { quality: event.grade });
      }}
      onComplete={(score) => finishContour(score)}
    />
  );
}

function R2RefineStep() {
  const episode = useGameStore((s) => s.episode)!;
  const draft = useGameStore((s) => s.draft);
  const history = useGameStore((s) => s.history);
  const submitRound2 = useGameStore((s) => s.submitRound2);
  const theme = getTheme(episode.themeId);
  const [refineId, setRefineId] = useState<string | undefined>(undefined);

  const previewHandle = useMemo(
    () => buildHandleResult({ ...draft, refinementId: refineId }, theme.id),
    [draft, refineId, theme.id],
  );
  const previewScores = useMemo(
    () => scoreWithJudges(2, previewHandle.metrics, previewHandle.flaws, mulberry32(11)),
    [previewHandle],
  );
  const r1Avg = history[1]?.judgeAvg?.['player'];
  const projectedTotal = round2Total(previewScores.avg, r1Avg ?? previewScores.avg, theme.r2CarryRatio);
  const refineCost = refineId ? REFINE_MAP[refineId]?.timeCost || 0 : 0;
  const cost = refineCost + COSTS.submit;

  return (
    <div className="step">
      <StepIntro
        icon={<Target size={15} />}
        step="STEP 04 / 04 · 精修送检"
        title="给刀柄最后一点讲究"
        desc="刀柄是握住刀的地方，也是评委最先触摸到的地方。挑一项精修，或保留余量直接送检。"
      />
      <MetricPreview
        title="刀柄预估评分"
        metrics={[
          { label: METRIC_LABELS.fit, value: previewHandle.metrics.fit },
          { label: METRIC_LABELS.comfort, value: previewHandle.metrics.comfort },
          { label: METRIC_LABELS.strength, value: previewHandle.metrics.strength },
          { label: METRIC_LABELS.beauty, value: previewHandle.metrics.beauty },
        ]}
        flaws={previewHandle.flaws}
        scoreValue={projectedTotal.toFixed(2)}
        scoreLabel="预估第二回合总分"
        scoreSub={`刀柄评审 ${previewScores.avg.toFixed(2)} × ${Math.round((1 - theme.r2CarryRatio) * 100)}% + 刀身 ${(r1Avg ?? previewScores.avg).toFixed(2)} × ${Math.round(theme.r2CarryRatio * 100)}%`}
        note="总分 = 第二回合评审分与第一回合刀身延续分的加权；第三位选手将被淘汰。"
      />
      <div className="selectMeta selectMeta--gap">
        <span>可选精修</span>
        <span className="selectMeta__count">至多 1 项</span>
      </div>
      <RefineSelector round={2} value={refineId} onChange={setRefineId} />
      <CtaBar
        cost={cost}
        label={refineId ? `精修并送检 · ${REFINE_MAP[refineId]?.name}` : '直接送交评审'}
        icon={<ArrowRight size={17} />}
        onClick={() => submitRound2(refineId)}
      />
    </div>
  );
}

// ===========================================================================
// 主界面
// ===========================================================================
const STEP_TRAIL: Record<number, { key: string; label: string }[]> = {
  1: [
    { key: 'steel', label: '选材' },
    { key: 'forge', label: '锻打' },
    { key: 'heat', label: '热处理' },
    { key: 'grind', label: '研磨' },
    { key: 'refine', label: '精修' },
  ],
  2: [
    { key: 'handleSelect', label: '选柄' },
    { key: 'assembly', label: '装配' },
    { key: 'contour', label: '塑形' },
    { key: 'refine', label: '精修' },
  ],
};

function renderStep(round: number, step: string) {
  if (round === 1) {
    switch (step) {
      case 'steel':
        return <R1SteelStep />;
      case 'forge':
        return <R1ForgeStep />;
      case 'forgeGame':
        return <R1ForgeGameStep />;
      case 'heat':
        return <R1HeatStep />;
      case 'heatGame':
        return <R1HeatGameStep />;
      case 'grind':
        return <R1GrindStep />;
      case 'grindGame':
        return <R1GrindGameStep />;
      case 'refine':
      case 'handleSelect':
        return <R1RefineStep />;
      default:
        return null;
    }
  }
  switch (step) {
    case 'handleSelect':
      return <R2HandleStep />;
    case 'assembly':
      return <R2AssemblyStep />;
    case 'assemblyGame':
      return <R2AssemblyGameStep />;
    case 'contour':
      return <R2ContourStep />;
    case 'contourGame':
      return <R2ContourGameStep />;
    case 'refine':
      return <R2RefineStep />;
    default:
      return <R2HandleStep />;
  }
}

export function ForgeScreen() {
  const round = useGameStore((s) => s.round);
  const step = useGameStore((s) => s.step);
  if (round !== 1 && round !== 2) return null;
  const base = step.replace(/Game$/, '');
  const trail = STEP_TRAIL[round];
  let activeIdx = trail.findIndex((t) => t.key === base);
  if (activeIdx < 0) activeIdx = 0;
  const meta = ROUND_META[round];

  return (
    <div className={clsx('forge-layout', `forge-layout--r${round}`)}>
      <RivalsPanel />
      <PlayerBuildCard />
      <section className="workbench panel" aria-label={`${meta.title}操作台`}>
        <header className="workbench__head">
          <div className="stepTrail" aria-label="步骤进度">
            {trail.map((t, i) => (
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
                {i < trail.length - 1 && <i className="stepTrail__line" />}
              </div>
            ))}
          </div>
          <div className="workbench__tag">
            {meta.kicker} · {round === 1 ? '刀身' : '刀柄'}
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
              {renderStep(round, step)}
            </motion.div>
          </AnimatePresence>
        </div>
      </section>
    </div>
  );
}
