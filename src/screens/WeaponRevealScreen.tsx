import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  Flame,
  MapPin,
  Scissors,
  Sword,
  Swords,
  Users,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import { getTheme } from '../game/data/themes';
import { getWeapon, TECH_MAP, STEEL_MAP, findHandlePackage } from '../game/data';
import { TEST_ORDER } from '../game/constants';
import { sfx } from '../game/sfx';
import { GlyphAvatar, Pill } from '../components/ui';
import type { TestId } from '../game/types';

const TEST_ICON: Record<TestId, typeof Sword> = {
  kill: Sword,
  strength: Activity,
  sharpness: Scissors,
};

const TEST_ORDER_LABEL: Record<TestId, string> = {
  kill: '斩杀测试',
  strength: '强度测试',
  sharpness: '锋利测试',
};

export function WeaponRevealScreen() {
  const episode = useGameStore((s) => s.episode);
  const history = useGameStore((s) => s.history);
  const enterFinalForge = useGameStore((s) => s.enterFinalForge);
  if (!episode) return null;

  const weapon = getWeapon(episode.weaponId);
  const theme = getTheme(episode.themeId);
  const player = episode.smiths.find((s) => s.isPlayer);
  const rival = episode.smiths.find((s) => !s.isPlayer && s.alive);
  const r2 = history[2];

  const idealTechs = weapon.idealTechIds.map((id) => TECH_MAP[id]?.name || id).filter(Boolean);
  const idealSteels = weapon.idealSteelIds.map((id) => STEEL_MAP[id]?.name || id).filter(Boolean);
  const idealPackage = weapon.handlePackages.find((p) => p.styleFit >= 0.95) || weapon.handlePackages[0];

  return (
    <div className="revealScreen">
      <div className="revealScreen__scrim" aria-hidden="true" />

      <motion.div
        className="revealLeft"
        initial={{ opacity: 0, x: -18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.55, delay: 0.1 }}
      >
        <div className="revealLeft__stamp">
          <span>FINAL ROUND</span>
          <b>终极武器</b>
          <em>WEAPON REVEAL</em>
        </div>
        <div className="revealLeft__matchup panel">
          <span className="eyebrow">
            <Users size={12} /> 决赛对阵
          </span>
          <div className="matchupRow">
            {player && (
              <div className="matchupSide">
                <GlyphAvatar glyph={player.glyph} color={player.color} size="md" you />
                <div>
                  <b>{player.name}</b>
                  <em>
                    第二回合 {r2?.finalTotals?.[player.id]?.toFixed(2) ?? '—'} 分
                  </em>
                </div>
              </div>
            )}
            <span className="matchupVS">VS</span>
            {rival && (
              <div className="matchupSide">
                <GlyphAvatar glyph={rival.glyph} color={rival.color} size="md" />
                <div>
                  <b>{rival.name}</b>
                  <em>
                    第二回合 {r2?.finalTotals?.[rival.id]?.toFixed(2) ?? '—'} 分
                  </em>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="revealLeft__host">
          <span className="hostBadge">程</span>
          <p>
            “两位决赛选手诞生！而你们即将打造的终极武器是——<b>{weapon.name}</b>！”
          </p>
        </div>
      </motion.div>

      <motion.aside
        className="revealPanel panel panel--scroll"
        initial={{ opacity: 0, y: 22 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="revealPanel__top">
          <span className="eyebrow">
            <Flame size={12} /> {theme.name} · 决赛题目
          </span>
          <Pill tone="gold">难度 {['', '入门', '进阶', '大师'][weapon.difficulty]}</Pill>
        </div>

        <h1 className="revealPanel__name">{weapon.name}</h1>
        <div className="revealPanel__en">{weapon.english}</div>
        <div className="revealPanel__meta">
          <span>
            <CalendarDays size={13} /> {weapon.era}
          </span>
          <span>
            <MapPin size={13} /> {weapon.origin}
          </span>
        </div>

        <p className="revealPanel__story">{weapon.story}</p>
        <p className="revealPanel__brief">{weapon.brief}</p>

        <div className="revealSpecs">
          {weapon.specs.map((spec) => (
            <div key={spec.label} className="revealSpec">
              <span>{spec.label}</span>
              <b>{spec.value}</b>
            </div>
          ))}
        </div>

        <section className="revealSection">
          <h3 className="revealSection__title">形制要求</h3>
          <ul className="revealReqs">
            {weapon.requirements.map((req) => (
              <li key={req}>
                <Check size={13} /> {req}
              </li>
            ))}
          </ul>
        </section>

        <section className="revealSection">
          <h3 className="revealSection__title">三项实战测试</h3>
          <div className="revealTests">
            {TEST_ORDER.map((id) => {
              const Icon = TEST_ICON[id];
              const info = weapon.tests[id];
              const weight = Math.round(weapon.testWeights[id] * 100);
              return (
                <div key={id} className="revealTest">
                  <span className="revealTest__icon">
                    <Icon size={16} />
                  </span>
                  <div className="revealTest__body">
                    <div className="revealTest__top">
                      <b>{TEST_ORDER_LABEL[id]}</b>
                      <span>{weight}%</span>
                    </div>
                    <em>目标 · {info.targetLabel}</em>
                    <p>{info.targetDesc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="revealSection revealSection--fit">
          <h3 className="revealSection__title">形制契合提示</h3>
          <div className="fitRow">
            <span>推荐钢坯</span>
            <div>{idealSteels.map((n) => <i key={n}>{n}</i>)}</div>
          </div>
          <div className="fitRow">
            <span>契合工艺</span>
            <div>{idealTechs.map((n) => <i key={n}>{n}</i>)}</div>
          </div>
          <div className="fitRow">
            <span>理想刃角</span>
            <div><i>{weapon.idealEdgeAngle}°</i><i>{idealPackage.guardName} / {idealPackage.materialName}</i></div>
          </div>
          <p className="fitNote">{weapon.passive}</p>
        </section>

        <div className="revealCta">
          <div className="revealCta__note">
            <span>决赛工时 7 分钟</span>
            <span>专业评审 40% + 实战测试 60%</span>
          </div>
          <button
            type="button"
            className="btn btn--ember btn--xl revealCta__btn"
            onClick={() => {
              sfx('confirm');
              enterFinalForge();
            }}
          >
            <Swords size={20} />
            <span>回到锻造坊 · 开始终极锻造</span>
            <ArrowRight size={18} />
          </button>
        </div>
      </motion.aside>
    </div>
  );
}
