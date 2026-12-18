import { motion } from 'framer-motion';
import clsx from 'clsx';
import { ChevronRight, Flame, MapPin, Quote, Swords } from 'lucide-react';
import { useGameStore } from '../game/store';
import { getTheme } from '../game/data/themes';
import { JUDGES } from '../game/data/judges';
import { HOST } from '../game/data/opponents';
import { avgSkill } from '../game/episode';
import { ROUND_META } from '../game/constants';
import { sfx } from '../game/sfx';
import { GlyphAvatar, Pill } from '../components/ui';
import type { SmithState } from '../game/types';

const SKILL_LABEL: Record<string, string> = {
  forge: '锻造',
  heat: '热处理',
  edge: '刃口研磨',
  handle: '握柄制作',
  finish: '工艺细节',
};

function traitsFor(sm: SmithState): string[] {
  if (sm.isPlayer) return ['自由锻造', '志在冠军', '均衡发展'];
  const entries = Object.entries(sm.skills).sort((a, b) => b[1] - a[1]);
  return entries.slice(0, 2).map(([key]) => `擅长${SKILL_LABEL[key] || key}`);
}

export function CastScreen() {
  const episode = useGameStore((s) => s.episode);
  const beginRound1 = useGameStore((s) => s.beginRound1);
  const openModal = useGameStore((s) => s.openModal);
  if (!episode) return null;

  const theme = getTheme(episode.themeId);
  const rivals = episode.smiths.filter((s) => !s.isPlayer);
  const topRival = [...rivals].sort((a, b) => avgSkill(b) - avgSkill(a))[0];
  const meta = ROUND_META[1];

  return (
    <div className="castScreen">
      <div className="castScreen__scrim" aria-hidden="true" />
      <motion.header
        className="castHead"
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
      >
        <div>
          <div className="eyebrow">
            EPISODE {String(episode.number).padStart(2, '0')} · 赛前亮相
          </div>
          <h1 className="castHead__title">
            四位刀匠，<em>一座熔炉</em>
          </h1>
          <p className="castHead__sub">
            本集主题 <b>「{theme.name}」</b> {theme.tagline} <span className="dotSep">·</span> 终极武器将在决赛揭晓
          </p>
        </div>
        <div className="castHead__format" aria-label="赛制：四进三，三进二，最终决战">
          <span>4</span>
          <ChevronRight size={16} />
          <span>3</span>
          <ChevronRight size={16} />
          <span>2</span>
          <ChevronRight size={16} />
          <b>1</b>
        </div>
      </motion.header>

      <div className="castGrid">
        {episode.smiths.map((sm, i) => {
          const isTopRival = !sm.isPlayer && topRival?.id === sm.id;
          return (
            <motion.article
              key={sm.id}
              className={clsx('castCard panel', sm.isPlayer && 'is-player', isTopRival && 'is-rival')}
              initial={{ opacity: 0, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12 + i * 0.08, duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="castCard__ribbon">
                {sm.isPlayer ? (
                  <>
                    <Flame size={13} /> 你的刀匠
                  </>
                ) : isTopRival ? (
                  <>
                    <Swords size={13} /> 头号劲敌
                  </>
                ) : (
                  <>选手 {String(i).padStart(2, '0')}</>
                )}
              </div>
              <div className="castCard__head">
                <GlyphAvatar glyph={sm.glyph} color={sm.color} size="xl" you={sm.isPlayer} />
                <div className="castCard__nameBlock">
                  <h3>{sm.name}</h3>
                  <span>“{sm.nickname}”</span>
                </div>
              </div>
              <div className="castCard__meta">
                <MapPin size={12} /> {sm.region}
                <i />
                {sm.style}
              </div>
              <p className="castCard__bio">{sm.bio}</p>
              <div className="castCard__quote">
                <Quote size={13} />
                {sm.catchphrase}
              </div>
              <div className="castCard__traits">
                {traitsFor(sm).map((t) => (
                  <Pill key={t} tone={sm.isPlayer ? 'ember' : isTopRival ? 'gold' : 'default'}>
                    {t}
                  </Pill>
                ))}
              </div>
              <div className="castCard__foot">{sm.temperament}</div>
            </motion.article>
          );
        })}
      </div>

      <div className="castBottom">
        <motion.section
          className="castBriefing panel"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45, duration: 0.5 }}
        >
          <div className="castBriefing__host">
            <span className="hostBadge">程</span>
            <div>
              <span className="eyebrow">主持人 · {HOST.name}</span>
              <p>“{theme.hostLine}”</p>
            </div>
          </div>
          <p className="castBriefing__text">{theme.briefing}</p>
          <div className="castBriefing__rule">
            <span className="eyebrow">本集规则</span>
            <span>{theme.ruleText}</span>
          </div>
          <ul className="castBriefing__tips">
            {theme.tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </motion.section>

        <motion.section
          className="castCta panel"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55, duration: 0.5 }}
        >
          <div className="castCta__rounds">
            <div className="castRound">
              <span>ROUND 1</span>
              <b>{meta.title}</b>
              <em>四进三 · 淘汰 1 人</em>
            </div>
            <div className="castRound">
              <span>ROUND 2</span>
              <b>刀柄定乾坤</b>
              <em>三进二 · 淘汰 1 人</em>
            </div>
            <div className="castRound">
              <span>FINAL</span>
              <b>神秘终极武器</b>
              <em>决赛揭晓 · 三项实战测试</em>
            </div>
          </div>

          <div className="castCta__judges">
            <span className="eyebrow">评审席</span>
            {JUDGES.map((j) => (
              <span key={j.id} className="judgeMini">
                <i style={{ background: j.color }}>{j.glyph}</i>
                <span>
                  <b>{j.name}</b>
                  <em>{j.title}</em>
                </span>
              </span>
            ))}
          </div>

          <div className="castCta__actions">
            <button
              type="button"
              className="btn btn--ember btn--xl"
              onClick={() => {
                sfx('confirm');
                beginRound1();
              }}
            >
              <Flame size={20} />
              <span>进入第一回合：刀身锻造</span>
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                sfx('click');
                openModal('help');
              }}
            >
              先看看怎么玩
            </button>
          </div>
        </motion.section>
      </div>
    </div>
  );
}
