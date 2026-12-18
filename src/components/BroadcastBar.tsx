import { useEffect, useRef } from 'react';
import clsx from 'clsx';
import {
  BookOpen,
  CircleHelp,
  Flame,
  Pause,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useGameStore } from '../game/store';
import { getTheme, DIFFICULTY_MAP } from '../game/data/themes';
import { getWeapon } from '../game/data/weapons';
import { ROUND_META } from '../game/constants';
import { formatTimeMs } from '../game/format';
import { sfx } from '../game/sfx';
import { LiveDot } from './ui';

const NON_FORGE_TITLES: Record<string, { kicker: string; title: string }> = {
  title: { kicker: 'VULCAN TV', title: '锻造竞技模拟节目' },
  cast: { kicker: '赛前', title: '选手亮相' },
  weaponReveal: { kicker: '决赛题目', title: '终极武器揭晓' },
  finalTests: { kicker: '决赛', title: '三项实战测试' },
  judging: { kicker: '评审时间', title: '决定命运的时刻' },
  finale: { kicker: '本集终章', title: '荣耀时刻' },
};

export function BroadcastBar() {
  const screen = useGameStore((s) => s.screen);
  const round = useGameStore((s) => s.round);
  const episode = useGameStore((s) => s.episode);
  const timeLeftMs = useGameStore((s) => s.timeLeftMs);
  const timeLimitMs = useGameStore((s) => s.timeLimitMs);
  const muted = useGameStore((s) => s.audioSettings.muted);
  const setAudioSettings = useGameStore((s) => s.setAudioSettings);
  const openModal = useGameStore((s) => s.openModal);
  const difficulty = useGameStore((s) => s.difficulty);
  const career = useGameStore((s) => s.career);
  const judgingRound = useGameStore((s) => s.judgingRound);

  const timerActive = screen === 'forge' || screen === 'finalForge';
  const theme = episode ? getTheme(episode.themeId) : null;
  const weapon = episode ? getWeapon(episode.weaponId) : null;
  const secondsLeft = Math.ceil(timeLeftMs / 1000);
  const lastSecRef = useRef(secondsLeft);

  // 倒计时进入最后 30 秒时给出听觉提示
  useEffect(() => {
    if (!timerActive || !episode) {
      lastSecRef.current = secondsLeft;
      return;
    }
    if (secondsLeft !== lastSecRef.current) {
      const prev = lastSecRef.current;
      lastSecRef.current = secondsLeft;
      const paused = useGameStore.getState().modal !== null;
      if (!paused) {
        if (secondsLeft === 0 && prev > 0) {
          sfx('timeUp');
        } else if (secondsLeft <= 10 && secondsLeft > 0) {
          sfx('timerUrgent', { volume: 0.55 });
        } else if (secondsLeft <= 30 && secondsLeft > 0 && secondsLeft % 5 === 0) {
          sfx('timerTick', { volume: 0.5 });
        }
      }
    }
  }, [secondsLeft, timerActive, episode]);

  const ratio = timeLimitMs > 0 ? Math.max(0, Math.min(1, timeLeftMs / timeLimitMs)) : 0;
  const timerTone = secondsLeft <= 10 ? 'critical' : secondsLeft <= 30 ? 'urgent' : 'normal';
  const roundMeta = ROUND_META[round];
  const nonForgeTitle = NON_FORGE_TITLES[screen] || { kicker: '', title: '' };

  const handleMute = () => {
    setAudioSettings({ muted: !muted });
    if (muted) sfx('click');
  };

  const open = (kind: 'codex' | 'help' | 'settings' | 'pause') => {
    sfx('click');
    openModal(kind);
  };

  const pauseAvailable = screen === 'forge' || screen === 'finalForge' || screen === 'finalTests';

  return (
    <header className={clsx('topbar', `topbar--${screen}`)}>
      <div className="topbar__brand" aria-label="锻刀大赛 · 炽刃">
        <span className="brandEmblem" aria-hidden="true">
          <Flame size={22} strokeWidth={2.2} />
        </span>
        <span className="brandWords">
          <span className="brandWords__cn">锻刀大赛</span>
          <span className="brandWords__en">炽刃 · FORGED IN FIRE</span>
        </span>
      </div>

      <div className="topbar__center">
        {timerActive && episode ? (
          <>
            <div className="topbar__round">
              <span className="topbar__kicker">
                {round === 3 ? '决赛' : `第 ${episode.number} 集 · 第 ${round} 回合`}
              </span>
              <span className="topbar__roundTitle">
                {round === 3 ? weapon?.name : roundMeta.title}
                <i>·</i>
                <em>{round === 3 ? '终极武器' : theme?.name}</em>
              </span>
            </div>
            <div className={clsx('timer', `timer--${timerTone}`)} aria-label={`剩余工时 ${formatTimeMs(timeLeftMs)}`}>
              <span className="timer__label">剩余工时</span>
              <span className="timer__digits">{formatTimeMs(timeLeftMs, secondsLeft <= 10)}</span>
              <span className="timer__track">
                <span className="timer__fill" style={{ width: `${ratio * 100}%` }} />
              </span>
            </div>
          </>
        ) : (
          <div className="topbar__round topbar__round--static">
            <span className="topbar__kicker">
              {screen === 'title'
                ? `${DIFFICULTY_MAP[difficulty].label} · 第 ${career.episodesPlayed + 1} 集`
                : nonForgeTitle.kicker}
            </span>
            <span className="topbar__roundTitle">
              {screen === 'title' ? '下一把传奇，由你亲手锻出' : nonForgeTitle.title}
              {screen === 'judging' && (
                <>
                  <i>·</i>
                  <em>第 {judgingRound ?? round} 回合</em>
                </>
              )}
            </span>
          </div>
        )}
      </div>

      <div className="topbar__actions">
        <div className="topbar__live">
          <LiveDot label={screen === 'title' ? 'ON AIR' : 'LIVE'} />
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => open('codex')}
          aria-label="打开锻造图鉴"
          title="锻造图鉴"
        >
          <BookOpen size={18} />
          <span className="icon-btn__label">图鉴</span>
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => open('help')}
          aria-label="打开玩法说明"
          title="玩法说明"
        >
          <CircleHelp size={18} />
          <span className="icon-btn__label">玩法</span>
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => open('settings')}
          aria-label="打开设置"
          title="设置"
        >
          <Settings size={18} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={handleMute}
          aria-label={muted ? '开启声音' : '静音'}
          title={muted ? '开启声音' : '静音'}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        {pauseAvailable && (
          <button
            type="button"
            className="icon-btn icon-btn--pause"
            onClick={() => open('pause')}
            aria-label="暂停比赛"
            title="暂停（打开菜单时工时会暂停）"
          >
            <Pause size={18} />
          </button>
        )}
      </div>
    </header>
  );
}
