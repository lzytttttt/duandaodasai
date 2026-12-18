import clsx from 'clsx';
import { Check, Timer } from 'lucide-react';
import { useGameStore } from '../game/store';
import { ROUND_META, STEP_LABELS } from '../game/constants';
import { GlyphAvatar, LiveDot } from './ui';

const VERBOSE_STEP: Record<string, string> = {
  steel: '挑选钢材',
  forge: '锻打准备',
  forgeGame: '落锤锻打',
  heat: '热处理',
  heatGame: '控温入淬',
  grind: '研磨准备',
  grindGame: '开刃研磨',
  refine: '精修送检',
  handleSelect: '挑选护手与柄材',
  assembly: '装配准备',
  assemblyGame: '装配对位',
  contour: '表面处理准备',
  contourGame: '握柄塑形',
  handle: '握柄终饰',
};

const STEP_ORDERS: Record<number, string[]> = {
  1: ['steel', 'forge', 'heat', 'grind', 'refine'],
  2: ['handleSelect', 'assembly', 'contour', 'refine'],
  3: ['steel', 'forge', 'heat', 'grind', 'handle', 'refine'],
};

function playerProgressFor(round: number, step: string): { progress: number; label: string; index: number; total: number } {
  const order = STEP_ORDERS[round] || STEP_ORDERS[1];
  const base = step.replace(/Game$/, '');
  let idx = order.indexOf(base);
  if (idx < 0) idx = 0;
  const total = order.length;
  const isGame = step !== base;
  const fraction = base === 'refine' ? 0.94 : isGame ? 0.62 : 0.28;
  return {
    progress: Math.min(0.98, (idx + fraction) / total),
    label: VERBOSE_STEP[step] || STEP_LABELS[step] || '进行中',
    index: idx + 1,
    total,
  };
}

export function RivalsPanel() {
  const episode = useGameStore((s) => s.episode);
  const round = useGameStore((s) => s.round);
  const step = useGameStore((s) => s.step);
  if (!episode) return null;

  const alive = episode.smiths.filter((s) => s.alive);
  const playerInfo = playerProgressFor(round, step);
  const meta = ROUND_META[round];

  return (
    <aside className="rivals panelGlass" aria-label="刀匠实况">
      <header className="rivals__head">
        <div>
          <span className="eyebrow">FORGE CAM · {meta.kicker}</span>
          <h2 className="rivals__title">刀匠实况</h2>
        </div>
        <div className="rivals__live">
          <LiveDot label="LIVE" />
          <span className="rivals__count">{alive.length} 人晋级</span>
        </div>
      </header>

      <div className="rivals__list">
        {alive.map((sm) => {
          const isPlayer = sm.isPlayer;
          const progress = isPlayer ? playerInfo.progress : Math.max(sm.progress, 0);
          const label = isPlayer ? playerInfo.label : sm.currentTask || '准备中';
          const finished = !isPlayer && sm.finished;
          const percent = Math.round(progress * 100);
          return (
            <div
              key={sm.id}
              className={clsx('rivalRow', isPlayer && 'is-player', finished && 'is-finished')}
            >
              <GlyphAvatar glyph={sm.glyph} color={sm.color} size="sm" you={isPlayer} />
              <div className="rivalRow__main">
                <div className="rivalRow__top">
                  <span className="rivalRow__name">{sm.name}</span>
                  {isPlayer ? (
                    <span className="youTag">你</span>
                  ) : (
                    <span className="rivalRow__style">{sm.nickname}</span>
                  )}
                </div>
                <div className="rivalRow__bottom">
                  <span className="rivalRow__task">{finished ? '已提交作品' : label}</span>
                  <span className="rivalRow__pct">
                    {finished ? (
                      <Check size={13} />
                    ) : isPlayer ? (
                      <>
                        <Timer size={11} /> {playerInfo.index}/{playerInfo.total}
                      </>
                    ) : (
                      `${percent}%`
                    )}
                  </span>
                </div>
                <div className="rivalRow__bar" aria-hidden="true">
                  <span style={{ width: `${finished ? 100 : Math.max(4, percent)}%` }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
