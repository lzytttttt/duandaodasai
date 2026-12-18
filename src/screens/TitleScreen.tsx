import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  CircleHelp,
  Coins,
  Flame,
  Play,
  RotateCcw,
  Star,
  Trophy,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import { nextEpisodeNumber, themeForEpisode } from '../game/episode';
import { DIFFICULTY_MAP } from '../game/data/themes';
import { formatMoney } from '../game/format';
import { sfx } from '../game/sfx';
import { DEFAULT_PLAYER_NAME } from '../game/episode';

const DIFFICULTY_ORDER = ['novice', 'journeyman', 'master'] as const;

const HISTORY_WORD: Record<string, string> = {
  champion: '冠军',
  runnerUp: '亚军',
  eliminated: '止步',
};

export function TitleScreen() {
  const playerName = useGameStore((s) => s.playerName);
  const career = useGameStore((s) => s.career);
  const difficulty = useGameStore((s) => s.difficulty);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const startEpisode = useGameStore((s) => s.startEpisode);
  const openModal = useGameStore((s) => s.openModal);

  const [nameDraft, setNameDraft] = useState(playerName);
  useEffect(() => {
    setNameDraft(playerName);
  }, [playerName]);

  const episodeNumber = nextEpisodeNumber(career);
  const theme = themeForEpisode(episodeNumber);
  const difficultyDef = DIFFICULTY_MAP[difficulty];
  const lastRecord = career.history[career.history.length - 1];

  const commitName = () => {
    const next = nameDraft.trim().slice(0, 12) || DEFAULT_PLAYER_NAME;
    if (next !== playerName) setPlayerName(next);
    setNameDraft(next);
  };

  const cycleDifficulty = () => {
    const idx = DIFFICULTY_ORDER.indexOf(difficulty);
    const next = DIFFICULTY_ORDER[(idx + 1) % DIFFICULTY_ORDER.length];
    sfx('select', { volume: 0.7 });
    setDifficulty(next);
  };

  const handleStart = () => {
    const next = nameDraft.trim().slice(0, 12) || DEFAULT_PLAYER_NAME;
    if (next !== playerName) setPlayerName(next);
    sfx('confirm');
    startEpisode(episodeNumber);
  };

  return (
    <div className="titleScreen">
      <div className="titleScreen__scrim" aria-hidden="true" />
      <motion.div
        className="titleHero"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="titleHero__kicker">
          <span className="titleHero__rule" />
          VULCAN TV 原创锻造竞技节目
          <span className="titleHero__kickerEn">SEASON 01</span>
        </div>

        <h1 className="titleLogo">
          <span className="titleLogo__cn">锻刀大赛</span>
          <span className="titleLogo__stamp">炽刃</span>
        </h1>
        <div className="titleLogo__en">
          FORGED IN FIRE <i>◆</i> BLADES OF GLORY
        </div>

        <p className="titleHero__tagline">
          四把刀，三轮对决，一座熔炉。
          <br />
          <b>下一把传奇，由你亲手锻出。</b>
        </p>

        <div className="titleTicket panel">
          <div className="titleTicket__stub">
            <span>EPISODE</span>
            <b>{String(episodeNumber).padStart(2, '0')}</b>
            <em>第 {episodeNumber} 集</em>
          </div>
          <div className="titleTicket__main">
            <div className="titleTicket__themeRow">
              <span className="eyebrow">本集主题</span>
              <span className="themeBadge" style={{ color: theme.accent, borderColor: `${theme.accent}55` }}>
                {theme.badge}
              </span>
            </div>
            <h3 className="titleTicket__themeName">
              「{theme.name}」<small>{theme.tagline}</small>
            </h3>
            <p className="titleTicket__rule">{theme.ruleText}</p>

            <div className="titleTicket__profile">
              <label className="nameField">
                <span>刀匠名号</span>
                <input
                  value={nameDraft}
                  maxLength={12}
                  spellCheck={false}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label="刀匠名号"
                  placeholder="输入你的名号"
                />
              </label>
              <button
                type="button"
                className="difficultyBtn"
                onClick={cycleDifficulty}
                title={`${difficultyDef.desc}（点击切换难度）`}
              >
                <span className="eyebrow">难度 · 点击切换</span>
                <b>{difficultyDef.label}</b>
                <em>{difficultyDef.tagline}</em>
              </button>
            </div>
          </div>
          <div className="titleTicket__career">
            <div className="careerStat">
              <Trophy size={15} />
              <b>{career.championships}</b>
              <span>冠军</span>
            </div>
            <div className="careerStat">
              <Coins size={15} />
              <b>{formatMoney(career.earnings)}</b>
              <span>累计奖金</span>
            </div>
            <div className="careerStat">
              <Star size={15} />
              <b>{career.episodesPlayed}</b>
              <span>已完成集数</span>
            </div>
            {lastRecord && (
              <div className="careerLast">
                上一集：{HISTORY_WORD[lastRecord.outcome] || lastRecord.outcome}
                {lastRecord.outcome !== 'champion' && lastRecord.round ? ` · 第 ${lastRecord.round} 回合` : ''} ·{' '}
                {lastRecord.score.toFixed(2)} 分
              </div>
            )}
          </div>
        </div>

        <div className="titleActions">
          <button type="button" className="btn btn--ember btn--xl titleActions__start" onClick={handleStart}>
            <Play size={20} fill="currentColor" />
            <span>{career.episodesPlayed > 0 ? `继续征战 · 第 ${episodeNumber} 集` : '开始比赛'}</span>
            <span className="btn__sub">EP. {String(episodeNumber).padStart(2, '0')}</span>
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--lg"
            onClick={() => {
              sfx('click');
              openModal('codex');
            }}
          >
            <BookOpen size={17} /> 锻造图鉴
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--lg"
            onClick={() => {
              sfx('click');
              openModal('help');
            }}
          >
            <CircleHelp size={17} /> 玩法说明
          </button>
          {career.episodesPlayed > 0 && (
            <button
              type="button"
              className="btn btn--text btn--sm"
              onClick={() => {
                sfx('click');
                openModal('settings');
              }}
              title="在设置中重置生涯"
            >
              <RotateCcw size={14} /> 生涯设置
            </button>
          )}
        </div>

        <div className="titleHero__meta">
          <span>
            <Flame size={13} /> 建议佩戴耳机，体验炉火与铁锤
          </span>
          <span>空格 / 回车完成全部节奏操作</span>
          <span>打开图鉴或菜单时工时会自动暂停</span>
        </div>
      </motion.div>

      <div className="titleSideMark" aria-hidden="true">
        <span>熔炉</span>
        <i />
        <span>铁砧</span>
        <i />
        <span>淬火</span>
        <i />
        <span>传奇</span>
      </div>
    </div>
  );
}
