import type { ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowRight, Check, Clock, Droplets, Flame, ShieldAlert, Star, Target } from 'lucide-react';
import type {
  EdgeAngle,
  FinishDef,
  Flaw,
  QuenchMediumId,
  RefinementDef,
  RoundId,
  SteelDef,
  TechniqueCategory,
  TechniqueDef,
  TechBonuses,
} from '../game/types';
import { STEELS, QUENCH_MEDIUMS, FINISHES, refinementsForRound, techniquesByCategory } from '../game/data';
import { bonusTags, finishTags, formatBonusValue, mediumTags, type BonusTag } from '../game/format';
import { sfx } from '../game/sfx';
import { Meter, Pill } from '../components/ui';

// ---------------------------------------------------------------------------
// 共享：加成标签
// ---------------------------------------------------------------------------
export function BonusChips({ bonuses, max = 5 }: { bonuses: TechBonuses; max?: number }) {
  const tags = bonusTags(bonuses, max);
  if (tags.length === 0) return null;
  return (
    <div className="bonusChips">
      {tags.map((tag) => (
        <span key={`${tag.label}-${tag.value}`} className={clsx('bonusChip', `bonusChip--${tag.tone}`)}>
          {formatBonusValue(tag)}
        </span>
      ))}
    </div>
  );
}

function DeltaChips({ tags, max = 5 }: { tags: BonusTag[]; max?: number }) {
  return (
    <div className="bonusChips">
      {tags.slice(0, max).map((tag) => (
        <span key={`${tag.label}-${tag.value}`} className={clsx('bonusChip', `bonusChip--${tag.tone}`)}>
          {tag.value === 0 ? tag.label : `${tag.label} ${tag.value > 0 ? '+' : ''}${tag.value}`}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 钢材选择
// ---------------------------------------------------------------------------
export function SteelGrid({
  selectedId,
  onSelect,
  idealSteelIds = [],
}: {
  selectedId: string;
  onSelect: (id: string) => void;
  idealSteelIds?: string[];
}) {
  const current: SteelDef = STEELS.find((s) => s.id === selectedId) || STEELS[0];
  return (
    <div className="steelPicker">
      <div className="steelGrid">
        {STEELS.map((steel) => {
          const active = steel.id === current.id;
          const ideal = idealSteelIds.includes(steel.id);
          return (
            <button
              key={steel.id}
              type="button"
              className={clsx('steelCard', active && 'is-selected', ideal && 'is-ideal')}
              onClick={() => {
                sfx('select', { volume: 0.6 });
                onSelect(steel.id);
              }}
              aria-pressed={active}
            >
              <span className="steelCard__bar" style={{ background: steel.swatch }} />
              <span className="steelCard__body">
                <span className="steelCard__name">{steel.name}</span>
                <span className="steelCard__meta">{steel.category} · 风险 {steel.quenchRisk}</span>
              </span>
              {ideal && (
                <span className="steelCard__star" title="与终极武器形制契合">
                  <Star size={12} />
                </span>
              )}
              {active && (
                <span className="steelCard__check">
                  <Check size={13} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="detailBox">
        <div className="detailBox__head">
          <span className="detailBox__swatch" style={{ background: current.swatch }} />
          <div className="detailBox__title">
            <strong>{current.name}</strong>
            <span>
              {current.code} · {current.origin}
            </span>
          </div>
          <Pill tone={current.quenchRisk >= 2 ? 'danger' : current.quenchRisk === 1 ? 'warn' : 'good'}>
            淬火风险 {current.quenchRisk}
          </Pill>
        </div>
        <p className="detailBox__desc">{current.desc}</p>
        <div className="detailBox__meters">
          <Meter label="硬度" value={current.stats.hardness} compact />
          <Meter label="韧性" value={current.stats.toughness} compact />
          <Meter label="刃口" value={current.stats.edge} compact />
          <Meter label="易锻" value={current.stats.forge} compact />
          <Meter label="花纹" value={current.stats.pattern} compact />
        </div>
        <div className="detailBox__tags">
          {current.tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
        </div>
        <p className="detailBox__lore">“{current.lore}”</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 工艺选择
// ---------------------------------------------------------------------------
export function TechSelector({
  category,
  selected,
  onChange,
  max,
  favoredIds = [],
  idealIds = [],
}: {
  category: TechniqueCategory;
  selected: string[];
  onChange: (ids: string[]) => void;
  max: number;
  favoredIds?: string[];
  idealIds?: string[];
}) {
  const techs = techniquesByCategory(category);
  const toggle = (id: string) => {
    const isSelected = selected.includes(id);
    if (isSelected) {
      sfx('back', { volume: 0.45 });
      onChange(selected.filter((x) => x !== id));
      return;
    }
    sfx('select', { volume: 0.6 });
    if (selected.length >= max) onChange([...selected.slice(selected.length - max + 1), id]);
    else onChange([...selected, id]);
  };
  return (
    <div className="techGrid">
      {techs.map((tech) => {
        const active = selected.includes(tech.id);
        const favored = favoredIds.includes(tech.id);
        const ideal = idealIds.includes(tech.id);
        return (
          <TechCard
            key={tech.id}
            tech={tech}
            active={active}
            favored={favored}
            ideal={ideal}
            onClick={() => toggle(tech.id)}
          />
        );
      })}
    </div>
  );
}

export function TechCard({
  tech,
  active,
  favored = false,
  ideal = false,
  onClick,
}: {
  tech: TechniqueDef;
  active: boolean;
  favored?: boolean;
  ideal?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={clsx('techCard', active && 'is-selected', favored && 'is-favored', ideal && 'is-ideal')}
      onClick={onClick}
      aria-pressed={active}
    >
      <span className="techCard__top">
        <span className="techCard__nameRow">
          <strong>{tech.name}</strong>
          <em>{tech.subtitle}</em>
        </span>
        <span className="techCard__check">
          {active ? <Check size={13} /> : <span className="techCard__cost"><Clock size={11} /> {tech.timeCost}s</span>}
        </span>
      </span>
      <span className="techCard__desc">{tech.desc}</span>
      <span className="techCard__foot">
        <BonusChips bonuses={tech.bonuses} max={4} />
        {(favored || ideal) && (
          <span className="techCard__flags">
            {favored && <span className="flag flag--favored">主题偏好 ×1.35</span>}
            {ideal && <span className="flag flag--ideal">武器契合</span>}
          </span>
        )}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// 淬火介质
// ---------------------------------------------------------------------------
export function MediumSelector({
  value,
  onChange,
}: {
  value: QuenchMediumId;
  onChange: (id: QuenchMediumId) => void;
}) {
  return (
    <div className="mediumGrid">
      {QUENCH_MEDIUMS.map((medium) => {
        const active = medium.id === value;
        const tags = mediumTags(medium);
        return (
          <button
            key={medium.id}
            type="button"
            className={clsx('mediumCard', active && 'is-selected')}
            onClick={() => {
              sfx('select', { volume: 0.6 });
              onChange(medium.id);
            }}
            aria-pressed={active}
          >
            <span className="mediumCard__top">
              <span className="mediumCard__icon" style={{ color: medium.swatch, background: `${medium.swatch}1f` }}>
                <Droplets size={16} />
              </span>
              <span className="mediumCard__title">
                <strong>{medium.name}</strong>
                <em>{medium.code}</em>
              </span>
              <Pill tone={medium.risk >= 3 ? 'danger' : medium.risk === 2 ? 'warn' : 'good'}>
                风险 +{medium.risk}
              </Pill>
            </span>
            <span className="mediumCard__desc">{medium.desc}</span>
            <DeltaChips tags={tags} max={4} />
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 刃角
// ---------------------------------------------------------------------------
const ANGLE_META: Record<EdgeAngle, { name: string; sub: string; chips: string[] }> = {
  17: { name: '剃刀锋芒', sub: '极薄刃口，切开阻力最小', chips: ['锋利 ↑↑', '耐久 ↓', '适合切革斩席'] },
  20: { name: '攻守均衡', sub: '锋利与强度兼顾的万用刃角', chips: ['锋利 ↔', '耐久 ↔', '百搭'] },
  25: { name: '重刃强韧', sub: '厚实刃口，专为硬碰硬而生', chips: ['锋利 ↓', '耐久 ↑↑', '适合劈砍硬物'] },
};

export function EdgeAngleSelector({
  value,
  onChange,
  idealAngle,
}: {
  value: EdgeAngle;
  onChange: (angle: EdgeAngle) => void;
  idealAngle?: EdgeAngle;
}) {
  return (
    <div className="angleGrid">
      {([17, 20, 25] as EdgeAngle[]).map((angle) => {
        const meta = ANGLE_META[angle];
        const active = value === angle;
        const ideal = idealAngle === angle;
        return (
          <button
            key={angle}
            type="button"
            className={clsx('angleCard', active && 'is-selected', ideal && 'is-ideal')}
            onClick={() => {
              sfx('select', { volume: 0.6 });
              onChange(angle);
            }}
            aria-pressed={active}
          >
            <span className="angleCard__deg">
              {angle}
              <i>°</i>
            </span>
            <span className="angleCard__name">
              {meta.name}
              {ideal && (
                <span className="angleCard__ideal">
                  <Target size={11} /> 契合
                </span>
              )}
            </span>
            <span className="angleCard__sub">{meta.sub}</span>
            <span className="angleCard__chips">
              {meta.chips.map((c) => (
                <i key={c}>{c}</i>
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 精修
// ---------------------------------------------------------------------------
export function RefineSelector({
  round,
  value,
  onChange,
}: {
  round: RoundId;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
}) {
  const refinements = refinementsForRound(round);
  return (
    <div className="refineGrid">
      {refinements.map((refine) => (
        <RefineCard
          key={refine.id}
          refine={refine}
          active={value === refine.id}
          onClick={() => {
            sfx(value === refine.id ? 'back' : 'select', { volume: 0.55 });
            onChange(value === refine.id ? undefined : refine.id);
          }}
        />
      ))}
      <button
        type="button"
        className={clsx('refineCard refineCard--skip', value === undefined && 'is-selected')}
        onClick={() => {
          sfx('back', { volume: 0.45 });
          onChange(undefined);
        }}
        aria-pressed={value === undefined}
      >
        <span className="refineCard__top">
          <strong>不再精修</strong>
          <span className="refineCard__cost">0s</span>
        </span>
        <span className="refineCard__desc">保留更多工时余量，直接把当前作品送交评审。</span>
        <span className="refineCard__check">{value === undefined ? <Check size={13} /> : null}</span>
      </button>
    </div>
  );
}

function RefineCard({ refine, active, onClick }: { refine: RefinementDef; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={clsx('refineCard', active && 'is-selected')}
      onClick={onClick}
      aria-pressed={active}
    >
      <span className="refineCard__top">
        <strong>{refine.name}</strong>
        <em>{refine.subtitle}</em>
        <span className="refineCard__cost">
          <Clock size={11} /> {refine.timeCost}s
        </span>
      </span>
      <span className="refineCard__desc">{refine.desc}</span>
      <span className="refineCard__foot">
        <BonusChips bonuses={refine.bonuses} max={4} />
      </span>
      <span className="refineCard__check">{active ? <Check size={13} /> : null}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// 表面处理
// ---------------------------------------------------------------------------
export function FinishSelector({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="finishGrid">
      {FINISHES.map((finish) => (
        <FinishCard
          key={finish.id}
          finish={finish}
          active={finish.id === value}
          onClick={() => {
            sfx('select', { volume: 0.6 });
            onChange(finish.id);
          }}
        />
      ))}
    </div>
  );
}

function FinishCard({ finish, active, onClick }: { finish: FinishDef; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={clsx('finishCard', active && 'is-selected')}
      onClick={onClick}
      aria-pressed={active}
    >
      <span className="finishCard__top">
        <span className="finishCard__swatch" style={{ background: finish.swatch }} />
        <span className="finishCard__title">
          <strong>{finish.name}</strong>
          <em>{finish.subtitle}</em>
        </span>
        <span className="finishCard__cost">
          <Clock size={11} /> {finish.timeCost}s
        </span>
      </span>
      <span className="finishCard__desc">{finish.desc}</span>
      <DeltaChips tags={finishTags(finish)} max={4} />
      <span className="finishCard__check">{active ? <Check size={13} /> : null}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// 评分预览
// ---------------------------------------------------------------------------
export function MetricPreview({
  metrics,
  flaws = [],
  title = '当前状态预览',
  note,
  scoreLabel,
  scoreValue,
  scoreSub,
  children,
}: {
  metrics: { label: string; value: number }[];
  flaws?: Flaw[];
  title?: string;
  note?: string;
  scoreLabel?: string;
  scoreValue?: string | number;
  scoreSub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="previewCard">
      <div className="previewCard__head">
        <div>
          <span className="eyebrow">SIMULATION</span>
          <strong>{title}</strong>
        </div>
        {scoreValue !== undefined && (
          <div className="previewCard__score">
            <span>{scoreLabel || '预估评审分'}</span>
            <b>{scoreValue}</b>
            {scoreSub && <em>{scoreSub}</em>}
          </div>
        )}
      </div>
      <div className="previewCard__meters">
        {metrics.map((m) => (
          <Meter key={m.label} label={m.label} value={m.value} compact />
        ))}
      </div>
      {flaws.length > 0 && (
        <div className="previewCard__flaws">
          {flaws.map((flaw) => (
            <span key={flaw.id} className={clsx('flawChip', `flawChip--s${flaw.severity}`)} title={flaw.desc}>
              <ShieldAlert size={12} />
              {flaw.label}
            </span>
          ))}
        </div>
      )}
      {children}
      {note && <p className="previewCard__note">{note}</p>}
    </div>
  );
}

export function StepIntro({
  step,
  title,
  desc,
  icon,
}: {
  step: string;
  title: string;
  desc: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="stepIntro">
      <div className="eyebrow stepIntro__eyebrow">
        {icon}
        {step}
      </div>
      <h2 className="stepIntro__title">{title}</h2>
      <p className="stepIntro__desc">{desc}</p>
    </div>
  );
}

export function CtaBar({
  cost,
  label,
  onClick,
  icon,
  extra,
  disabled = false,
}: {
  cost: number;
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  extra?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="ctaBar">
      <div className="ctaBar__meta">
        <span className="ctaBar__cost">
          <Clock size={13} /> 本步工时 <b>-{cost}s</b>
        </span>
        {extra}
      </div>
      <button
        type="button"
        className="btn btn--ember btn--lg ctaBar__btn"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          sfx('confirm');
          onClick();
        }}
      >
        {icon}
        <span>{label}</span>
        <ArrowRight size={16} className="ctaBar__arrow" />
      </button>
    </div>
  );
}

export function InfoCallout({
  tone = 'default',
  icon,
  children,
}: {
  tone?: 'default' | 'warn' | 'good' | 'ember';
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={clsx('callout', `callout--${tone}`)}>
      {icon || <Flame size={14} />}
      <div>{children}</div>
    </div>
  );
}
