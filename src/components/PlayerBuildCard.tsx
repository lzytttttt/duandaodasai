import { useGameStore } from '../game/store';
import { usePlayer } from '../game/selectors';
import { getSteel } from '../game/data/steels';
import { getFinish, getGuard, getHandle } from '../game/data/materials';
import { getWeapon } from '../game/data/weapons';
import { TECH_MAP, REFINE_MAP } from '../game/data/techniques';
import { getTheme } from '../game/data/themes';
import { ROUND_META } from '../game/constants';
import { GlyphAvatar } from './ui';

function names(ids: string[] | undefined): string {
  if (!ids || ids.length === 0) return '—';
  return ids.map((id) => TECH_MAP[id]?.name || id).join(' + ');
}

function Row({
  label,
  value,
  badge,
  swatch,
  muted,
}: {
  label: string;
  value: string;
  badge?: string;
  swatch?: string;
  muted?: boolean;
}) {
  return (
    <div className="buildRow">
      <span className="buildRow__label">{label}</span>
      <span className={value === '—' || value === '待选择' ? 'buildRow__value is-empty' : 'buildRow__value'}>
        {swatch && <i className="swatchDot" style={{ background: swatch }} />}
        {value}
      </span>
      {badge && <span className="buildRow__badge">{badge}</span>}
      {muted && <span className="buildRow__badge">—</span>}
    </div>
  );
}

export function PlayerBuildCard() {
  const player = usePlayer();
  const round = useGameStore((s) => s.round);
  const step = useGameStore((s) => s.step);
  const draft = useGameStore((s) => s.draft);
  const blade = useGameStore((s) => s.blade);
  const episode = useGameStore((s) => s.episode);
  const history = useGameStore((s) => s.history);

  if (!player || !episode) return null;
  const theme = getTheme(episode.themeId);
  const weapon = getWeapon(episode.weaponId);
  const meta = ROUND_META[round];
  const inRefine = step === 'refine';
  const r1JudgeAvg = history[1]?.judgeAvg?.['player'];

  return (
    <aside className={`buildCard buildCard--r${round}`} aria-label="你的作品进度">
      <header className="buildCard__head">
        <GlyphAvatar glyph={player.glyph} color={player.color} size="md" you />
        <div className="buildCard__id">
          <span className="eyebrow">YOUR BUILD</span>
          <strong>{player.name}</strong>
        </div>
        <span className="buildCard__round">
          {meta.kicker} · {meta.short}
        </span>
      </header>

      <div className="buildCard__rows">
        {round === 1 && (
          <>
            <Row
              label="钢材"
              value={draft.steelId ? getSteel(draft.steelId).name : '待选择'}
              swatch={draft.steelId ? getSteel(draft.steelId).swatch : undefined}
            />
            <Row
              label="锻打"
              value={names(draft.forgeTechIds)}
              badge={typeof draft.forgeGame === 'number' ? `${Math.round(draft.forgeGame)} 分` : undefined}
            />
            <Row
              label="热处理"
              value={
                draft.quenchMedium
                  ? `${names(draft.heatTechIds)} · ${
                      { oil: '油淬', water: '水淬', brine: '盐水', polymer: '聚合物' }[draft.quenchMedium]
                    }`
                  : names(draft.heatTechIds)
              }
              badge={
                draft.heatTiming
                  ? { perfect: '完美', good: '不错', miss: '失准' }[draft.heatTiming]
                  : undefined
              }
            />
            <Row
              label="刃口"
              value={
                draft.edgeAngle
                  ? `${draft.edgeAngle}° · ${names(draft.grindTechIds)}`
                  : names(draft.grindTechIds)
              }
              badge={typeof draft.grindGame === 'number' ? `${Math.round(draft.grindGame)} 分` : undefined}
            />
            {inRefine && (
              <Row
                label="精修"
                value={draft.refinementId ? REFINE_MAP[draft.refinementId]?.name || '—' : '待确认'}
              />
            )}
          </>
        )}

        {round === 2 && (
          <>
            <Row
              label="刀身"
              value={
                blade
                  ? `${getSteel(blade.steelId).name} · ${( { oil: '油淬', water: '水淬', brine: '盐水', polymer: '聚合物' } as const)[blade.quenchMedium]}`
                  : '来自第一回合'
              }
              badge={typeof r1JudgeAvg === 'number' ? `刀身 ${r1JudgeAvg.toFixed(2)}` : undefined}
            />
            <Row
              label="护手"
              value={draft.guardId ? getGuard(draft.guardId).name : '待选择'}
              swatch={draft.guardId ? getGuard(draft.guardId).swatch : undefined}
            />
            <Row
              label="柄材"
              value={draft.handleId ? getHandle(draft.handleId).name : '待选择'}
              swatch={draft.handleId ? getHandle(draft.handleId).swatch : undefined}
            />
            <Row
              label="装配"
              value={draft.assemblyTechId ? TECH_MAP[draft.assemblyTechId]?.name || '—' : '—'}
              badge={
                typeof draft.assemblyGame === 'number'
                  ? `${draft.assemblyGame >= 82 ? '完美' : draft.assemblyGame >= 58 ? '不错' : '失准'} ${Math.round(draft.assemblyGame)}`
                  : undefined
              }
            />
            <Row
              label="表面"
              value={draft.finishId ? getFinish(draft.finishId).name : '待选择'}
              badge={
                typeof draft.contourGame === 'number'
                  ? `${draft.contourGame >= 82 ? '完美' : draft.contourGame >= 58 ? '不错' : '失准'} ${Math.round(draft.contourGame)}`
                  : undefined
              }
            />
            {inRefine && (
              <Row
                label="精修"
                value={draft.refinementId ? REFINE_MAP[draft.refinementId]?.name || '—' : '待确认'}
              />
            )}
          </>
        )}

        {round === 3 && (
          <>
            <Row label="终极武器" value={weapon.name} badge={`${meta.kicker}`} />
            <Row
              label="钢坯"
              value={draft.steelId ? getSteel(draft.steelId).name : '待选择'}
              swatch={draft.steelId ? getSteel(draft.steelId).swatch : undefined}
            />
            <Row
              label="锻打"
              value={names(draft.forgeTechIds)}
              badge={typeof draft.forgeGame === 'number' ? `${Math.round(draft.forgeGame)} 分` : undefined}
            />
            <Row
              label="热处理"
              value={
                draft.quenchMedium
                  ? `${names(draft.heatTechIds)} · ${
                      { oil: '油淬', water: '水淬', brine: '盐水', polymer: '聚合物' }[draft.quenchMedium]
                    }`
                  : names(draft.heatTechIds)
              }
              badge={
                draft.heatTiming
                  ? { perfect: '完美', good: '不错', miss: '失准' }[draft.heatTiming]
                  : undefined
              }
            />
            <Row
              label="刃口"
              value={
                draft.edgeAngle
                  ? `${draft.edgeAngle}° · ${names(draft.grindTechIds)}`
                  : names(draft.grindTechIds)
              }
              badge={typeof draft.grindGame === 'number' ? `${Math.round(draft.grindGame)} 分` : undefined}
            />
            <Row
              label="握柄"
              value={
                draft.handlePackageId
                  ? weapon.handlePackages.find((p) => p.id === draft.handlePackageId)?.name || '—'
                  : '待选择'
              }
            />
            {inRefine && (
              <Row
                label="精修"
                value={draft.refinementId ? REFINE_MAP[draft.refinementId]?.name || '—' : '待确认'}
              />
            )}
          </>
        )}
      </div>

      <footer className="buildCard__foot">
        <span>主题 · {theme.name}</span>
        <span>{round === 2 ? '刀柄 75% + 刀身 25%' : round === 3 ? '评审 40% + 测试 60%' : '刀身 100%'}</span>
      </footer>
    </aside>
  );
}
