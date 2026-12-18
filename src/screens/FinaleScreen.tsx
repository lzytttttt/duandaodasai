import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  ArrowRight,
  BookOpen,
  Check,
  Coins,
  Copy,
  Crown,
  Flame,
  Home,
  Medal,
  Quote,
  RotateCcw,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import { getTheme } from '../game/data/themes';
import { getWeapon } from '../game/data/weapons';
import { roundLabel } from '../game/evaluation';
import { formatMoney, formatScore } from '../game/format';
import { PRIZES, ROUND_META } from '../game/constants';
import { sfx } from '../game/sfx';
import { GlyphAvatar, Pill } from '../components/ui';

const OUTCOME_COPY = {
  champion: {
    title: '冠军',
    en: 'CHAMPION',
    tagline: '锻造之王，今夜加冕',
    color: 'gold',
  },
  runnerUp: {
    title: '亚军',
    en: 'RUNNER-UP',
    tagline: '只差一步，传奇未完',
    color: 'silver',
  },
  eliminated: {
    title: '止步',
    en: 'ELIMINATED',
    tagline: '炉火未熄，下一次更强',
    color: 'ember',
  },
} as const;

const CONF_COLORS = ['#ffd27a', '#ff9a4a', '#f6eee2', '#d04b2f', '#e9b45a', '#a7b4bd'];

export function FinaleScreen() {
  const episode = useGameStore((s) => s.episode);
  const outcome = useGameStore((s) => s.finaleOutcome);
  const eliminatedRound = useGameStore((s) => s.eliminatedRound) ?? 1;
  const evaluation = useGameStore((s) => s.evaluation);
  const history = useGameStore((s) => s.history);
  const career = useGameStore((s) => s.career);
  const nextEpisode = useGameStore((s) => s.nextEpisode);
  const returnToTitle = useGameStore((s) => s.returnToTitle);
  const openModal = useGameStore((s) => s.openModal);
  const [copied, setCopied] = useState(false);

  const confetti = useMemo(
    () =>
      Array.from({ length: 72 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 2.6,
        duration: 3.2 + Math.random() * 2.8,
        size: 5 + Math.random() * 8,
        color: CONF_COLORS[i % CONF_COLORS.length],
        rotate: Math.random() * 360,
        round: i % 4 === 0,
      })),
    [],
  );

  if (!episode || !outcome) return null;

  const player = episode.smiths.find((s) => s.isPlayer);
  if (!player) return null;
  const theme = getTheme(episode.themeId);
  const weapon = getWeapon(episode.weaponId);
  const meta = ROUND_META[outcome === 'eliminated' ? eliminatedRound : 3];
  const copy = OUTCOME_COPY[outcome];
  const prize = PRIZES[outcome];
  const finalTotal = evaluation?.finalTotals?.['player'] ?? 0;
  const isFinal = outcome === 'champion' || outcome === 'runnerUp';
  // 决赛对手只能从决赛评分中找到（淘汰的对手 alive=false，不能用“当前存活”判断）
  const finalOpponent = isFinal
    ? (evaluation?.ranking || [])
        .map((id) => episode.smiths.find((sm) => sm.id === id))
        .find((sm) => Boolean(sm) && !sm!.isPlayer) || null
    : null;
  const rivalTotal = outcome === 'runnerUp' ? evaluation?.finalTotals?.[finalOpponent?.id || ''] ?? 0 : null;

  const r1 = history[1]?.judgeAvg?.['player'];
  const r2 = history[2]?.finalTotals?.['player'];
  const r3Craft = history[3]?.judgeAvg?.['player'];
  const r3Tests = history[3]?.testsAvg?.['player'];

  const nextEpisodeNumber = career.episodesPlayed + 1;

  const quote = (() => {
    if (outcome === 'champion') {
      return `锻造之王，今夜加冕！${player.name} 用一把「${weapon.name}」征服了评委、测试场与全场观众。`;
    }
    if (outcome === 'runnerUp') {
      return `只差一步。${finalOpponent?.name || '对手'} 带走了腰带，但你用「${weapon.name}」证明了自己属于这个舞台。下一集，再把冠军带回家。`;
    }
    if (eliminatedRound === 1) {
      return `第一回合止步。刀身是一切的根基——下一次，把火候与时间都握得更紧一些。`;
    }
    return `第二回合止步。刀柄是刀的衣装，也是它的灵魂——下一次，别让最后 25% 拖了后腿。`;
  })();

  const lesson = (() => {
    if (eliminatedRound === 1) {
      return [
        '热处理时机决定命脉：金色区域出手，别让风险值冲上 5。',
        '工艺不是越多越好：先保证锻打、淬火、研磨三项基础分在线。',
        '精修要趁早：剩余工时别浪费，但也不要在最后关头耗尽时间。',
      ];
    }
    return [
      '护手与柄材要互补：防滑、舒适、美感、强度，至少抓住两项。',
      '装配对位与握柄塑形是最容易丢分的地方，宁可放弃一项工艺，也别把节奏敲乱。',
      '第二回合的刀身延续分只占一部分，把精力放在刀柄本身，回报更高。',
    ];
  })();

  const buildReport = () => {
    if (outcome === 'champion') {
      return `【锻刀大赛 · 炽刃】第 ${episode.number} 集：我打造「${weapon.name}」，以决赛总分 ${finalTotal.toFixed(2)} 分夺得冠军！工艺评审 ${(r3Craft ?? 0).toFixed(2)} · 实战测试均分 ${(r3Tests ?? 0).toFixed(2)}。`;
    }
    if (outcome === 'runnerUp') {
      return `【锻刀大赛 · 炽刃】第 ${episode.number} 集：我打造「${weapon.name}」，以 ${finalTotal.toFixed(2)} 分获得亚军，${finalOpponent?.name || '对手'} 以 ${(rivalTotal ?? 0).toFixed(2)} 分夺冠。下一集，冠军是我的。`;
    }
    return `【锻刀大赛 · 炽刃】第 ${episode.number} 集：我在第 ${eliminatedRound} 回合止步，主题「${theme.name}」。下一次，我要走得更远。`;
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildReport());
      setCopied(true);
      sfx('click');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const nextEpisodeHandler = () => {
    sfx('confirm');
    nextEpisode();
  };

  const titleHandler = () => {
    sfx('back');
    returnToTitle();
  };

  return (
    <div className={clsx('finaleScreen', `finaleScreen--${outcome}`)}>
      {outcome === 'champion' && (
        <div className="confettiLayer" aria-hidden="true">
          {confetti.map((c, i) => (
            <span
              key={i}
              className={clsx('confettiPiece', c.round && 'is-round')}
              style={{
                left: `${c.left}%`,
                width: `${c.size}px`,
                height: `${c.size * (c.round ? 1 : 1.8)}px`,
                background: c.color,
                animationDelay: `${c.delay}s`,
                animationDuration: `${c.duration}s`,
                ['--rot' as string]: `${c.rotate}deg`,
              }}
            />
          ))}
        </div>
      )}

      <div className="finaleScreen__scrim" aria-hidden="true" />

      <motion.div
        className="finaleHero"
        initial={{ opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="eyebrow finaleHero__eyebrow">
          EPISODE {String(episode.number).padStart(2, '0')} · 本集终章 · {theme.name}
        </div>

        <div className="finaleTitleBlock">
          <span className="finaleTitleBlock__icon">
            {outcome === 'champion' ? (
              <Crown size={44} fill="currentColor" />
            ) : outcome === 'runnerUp' ? (
              <Medal size={44} />
            ) : (
              <Flame size={44} />
            )}
          </span>
          <h1 className={clsx('finaleTitle', `finaleTitle--${copy.color}`)}>
            <span>{copy.title}</span>
            {outcome === 'eliminated' && (
              <small>
                第{eliminatedRound === 1 ? '一' : '二'}回合
              </small>
            )}
          </h1>
          <div className="finaleTitle__en">{copy.en}</div>
        </div>

        <div className="finaleNameRow">
          <GlyphAvatar glyph={player.glyph} color={player.color} size="xl" you />
          <div>
            <h2>{outcome === 'champion' ? `${player.name}，你是冠军！` : player.name}</h2>
            <p>{copy.tagline}</p>
          </div>
        </div>

        <div className="finaleQuote">
          <Quote size={18} />
          <p>{quote}</p>
        </div>

        <div className="finaleActions">
          <button type="button" className="btn btn--ember btn--xl" onClick={nextEpisodeHandler}>
            {outcome === 'eliminated' ? <RotateCcw size={19} /> : <ArrowRight size={19} />}
            <span>
              {outcome === 'champion'
                ? `下一集：卫冕之战 · 第 ${nextEpisodeNumber} 集`
                : outcome === 'runnerUp'
                  ? `下一集：夺回腰带 · 第 ${nextEpisodeNumber} 集`
                  : `再战一集 · 第 ${nextEpisodeNumber} 集`}
            </span>
          </button>
          <button type="button" className="btn btn--ghost btn--lg" onClick={titleHandler}>
            <Home size={17} /> 返回主菜单
          </button>
          <button type="button" className="btn btn--ghost btn--lg" onClick={handleCopy}>
            {copied ? <Check size={17} /> : <Copy size={17} />} {copied ? '战报已复制' : '复制战报'}
          </button>
          <button
            type="button"
            className="btn btn--text btn--sm"
            onClick={() => {
              sfx('click');
              openModal('codex');
            }}
          >
            <BookOpen size={14} /> 锻造图鉴
          </button>
        </div>

        <div className="finaleHero__meta">
          <span>
            <Star size={13} /> 主题「{theme.name}」
          </span>
          <span>
            <Swords size={13} /> {isFinal ? `终极武器「${weapon.name}」` : `第 ${episode.number} 集`}
          </span>
          <span>
            <Trophy size={13} /> 累计冠军 {career.championships} 次
          </span>
        </div>
      </motion.div>

      <motion.aside
        className="finaleCard panel"
        initial={{ opacity: 0, x: 26 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.55, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="finaleCard__head">
          <div>
            <span className="eyebrow">EPISODE REPORT · 本集战报</span>
            <h3>{outcome === 'eliminated' ? '征途回顾' : '决赛成绩单'}</h3>
          </div>
          <Pill tone={outcome === 'champion' ? 'gold' : outcome === 'runnerUp' ? 'cool' : 'default'}>
            {meta.kicker} · {roundLabel(outcome === 'eliminated' ? eliminatedRound : 3).split('·')[1]?.trim()}
          </Pill>
        </div>

        {isFinal && (
          <>
            <div className="finaleWeaponCard">
              <span className="finaleWeaponCard__badge">
                {isFinal ? <Swords size={18} /> : <Flame size={18} />}
              </span>
              <div>
                <span className="eyebrow">终极武器</span>
                <b>{weapon.name}</b>
                <em>
                  {weapon.english} · {weapon.origin}
                </em>
              </div>
              <div className="finaleWeaponCard__score">
                <span>决赛总分</span>
                <b>{finalTotal.toFixed(2)}</b>
              </div>
            </div>

            <div className="finaleBreakdown">
              <div className="finaleBreakdown__row">
                <span>工艺评审（40%）</span>
                <b>{formatScore(r3Craft)}</b>
                <div className="finaleBreakdown__bar">
                  <span style={{ width: `${((r3Craft ?? 0) / 10) * 100}%` }} />
                </div>
              </div>
              <div className="finaleBreakdown__row">
                <span>实战测试均分（60%）</span>
                <b>{formatScore(r3Tests)}</b>
                <div className="finaleBreakdown__bar">
                  <span style={{ width: `${((r3Tests ?? 0) / 10) * 100}%` }} />
                </div>
              </div>
            </div>

            {history[3]?.testScores?.['player'] && (
              <div className="finaleTests">
                {history[3].testScores['player'].map((t) => (
                  <div key={t.testId} className="finaleTest">
                    <span>{t.title.replace('测试', '')}</span>
                    <b>{t.score.toFixed(1)}</b>
                    <em>{t.resultLabel}</em>
                  </div>
                ))}
              </div>
            )}

            <div className="finaleH2H">
              <div className={clsx('finaleH2H__side', outcome === 'champion' && 'is-winner')}>
                <GlyphAvatar glyph={player.glyph} color={player.color} size="sm" you />
                <div>
                  <b>{player.name}</b>
                  <em>{outcome === 'champion' ? '冠军' : '亚军'}</em>
                </div>
                <strong>{finalTotal.toFixed(2)}</strong>
              </div>
              {finalOpponent && (
                <div className={clsx('finaleH2H__side', outcome === 'runnerUp' && 'is-winner')}>
                  <GlyphAvatar glyph={finalOpponent.glyph} color={finalOpponent.color} size="sm" />
                  <div>
                    <b>{finalOpponent.name}</b>
                    <em>{outcome === 'runnerUp' ? '冠军' : '亚军'}</em>
                  </div>
                  <strong>{formatScore(evaluation?.finalTotals?.[finalOpponent.id])}</strong>
                </div>
              )}
            </div>
          </>
        )}

        {outcome === 'eliminated' && (
          <>
            <div className="finaleJourney">
              <div className={clsx('finaleJourney__step', r1 !== undefined && 'is-done')}>
                <span>第一回合</span>
                <b>{r1 !== undefined ? r1.toFixed(2) : '—'}</b>
                <em>刀身评审均分</em>
              </div>
              <div className={clsx('finaleJourney__step', eliminatedRound >= 2 && 'is-active')}>
                <span>第二回合</span>
                <b>{r2 !== undefined ? r2.toFixed(2) : '—'}</b>
                <em>{r2 !== undefined ? '刀柄 + 刀身延续' : '未进入'}</em>
              </div>
              <div className="finaleJourney__step is-locked">
                <span>决赛</span>
                <b>—</b>
                <em>未进入</em>
              </div>
            </div>
            <div className="finaleElimSummary">
              <span>
                止步于 <b>{roundLabel(eliminatedRound)}</b>
              </span>
              <span>
                本集总分 <b>{finalTotal.toFixed(2)}</b>
              </span>
            </div>
            <div className="finaleLesson">
              <span className="eyebrow">教练复盘</span>
              <ul>
                {lesson.map((item) => (
                  <li key={item}>
                    <Flame size={12} /> {item}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        <div className="finaleReward">
          <span className="finaleReward__icon">
            <Coins size={18} />
          </span>
          <div>
            <span>{outcome === 'champion' ? '冠军奖金' : outcome === 'runnerUp' ? '亚军奖金' : '出场费'}</span>
            <b>+{formatMoney(prize)}</b>
          </div>
          <div className="finaleReward__career">
            <span>累计奖金</span>
            <b>{formatMoney(career.earnings)}</b>
          </div>
        </div>

        <div className="finaleCard__foot">
          <span>
            <Trophy size={13} /> 冠军 {career.championships} 次
          </span>
          <span>
            <Medal size={13} /> 亚军 {career.runnerUps} 次
          </span>
          <span>已播出 {career.episodesPlayed} 集</span>
        </div>
      </motion.aside>

      {/* 只有装饰用的小注脚 */}
      <div className="finaleFoot" aria-hidden="true">
        VULCAN TV · FORGED IN FIRE · 本节目为虚构演绎，请勿在家模仿危险锻造操作
      </div>
    </div>
  );
}
