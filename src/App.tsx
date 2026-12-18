import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import { audio } from './audio';
import type { AudioScene } from './audio';
import { useGameStore } from './game/store';
import type { Screen } from './game/types';
import { ForgeCanvas } from './components/ForgeCanvas';
import { BroadcastBar } from './components/BroadcastBar';
import { TickerBar } from './components/TickerBar';
import { Modals } from './components/Modals';
import { TitleScreen } from './screens/TitleScreen';
import { CastScreen } from './screens/CastScreen';
import { ForgeScreen } from './screens/ForgeScreen';
import { WeaponRevealScreen } from './screens/WeaponRevealScreen';
import { FinalForgeScreen } from './screens/FinalForgeScreen';
import { FinalTestsScreen } from './screens/FinalTestsScreen';
import { JudgingScreen } from './screens/JudgingScreen';
import { FinaleScreen } from './screens/FinaleScreen';

// 仅开发环境暴露调试句柄，方便自动化测试验证暂停 / 超时 / 音效状态；生产构建不生效。
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__forgeStore = useGameStore;
  (window as unknown as Record<string, unknown>).__forgeAudio = audio;
}

const SCREEN_TITLES: Record<Screen, string> = {
  title: '锻刀大赛 · 炽刃',
  cast: '选手亮相 · 锻刀大赛',
  forge: '锻造中 · 锻刀大赛',
  weaponReveal: '终极武器揭晓 · 锻刀大赛',
  finalForge: '终极锻造 · 锻刀大赛',
  finalTests: '实战测试 · 锻刀大赛',
  judging: '评审时间 · 锻刀大赛',
  finale: '本集终章 · 锻刀大赛',
};

/** 把剧集/回合状态映射为音频场景，并实时同步音量。 */
function AudioDirector() {
  const screen = useGameStore((s) => s.screen);
  const round = useGameStore((s) => s.round);
  const finaleOutcome = useGameStore((s) => s.finaleOutcome);
  const audioSettings = useGameStore((s) => s.audioSettings);

  useEffect(() => {
    let scene: AudioScene = 'title';
    if (screen === 'title') scene = 'title';
    else if (screen === 'cast') scene = 'cast';
    else if (screen === 'forge') scene = round === 2 ? 'round2' : 'forge';
    else if (screen === 'weaponReveal') scene = 'reveal';
    else if (screen === 'finalForge') scene = 'finalForge';
    else if (screen === 'finalTests') scene = 'tests';
    else if (screen === 'judging') scene = 'judging';
    else if (screen === 'finale') scene = finaleOutcome === 'champion' ? 'champion' : 'defeat';
    try {
      audio.setScene(scene);
      audio.setTension(
        screen === 'judging' ? 0.7 : screen === 'finalTests' ? 0.5 : screen === 'finalForge' ? 0.35 : 0.12,
      );
    } catch (err) {
      console.warn('[audio] scene sync failed', err);
    }
  }, [screen, round, finaleOutcome]);

  useEffect(() => {
    try {
      audio.setMusicVolume(audioSettings.music);
      audio.setSfxVolume(audioSettings.sfx);
      audio.setMuted(audioSettings.muted);
    } catch (err) {
      console.warn('[audio] volume sync failed', err);
    }
  }, [audioSettings]);

  return null;
}

/** 比赛主循环：每 100ms 推进倒计时与 AI 实时进度（弹窗打开时由 store 自动暂停）。 */
function useGameLoop() {
  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      const s = useGameStore.getState();
      if (s.screen === 'forge' || s.screen === 'finalForge') {
        s.tick(dt);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, []);
}

function renderScreen(screen: Screen) {
  switch (screen) {
    case 'title':
      return <TitleScreen />;
    case 'cast':
      return <CastScreen />;
    case 'forge':
      return <ForgeScreen />;
    case 'weaponReveal':
      return <WeaponRevealScreen />;
    case 'finalForge':
      return <FinalForgeScreen />;
    case 'finalTests':
      return <FinalTestsScreen />;
    case 'judging':
      return <JudgingScreen />;
    case 'finale':
      return <FinaleScreen />;
    default:
      return null;
  }
}

export default function App() {
  const screen = useGameStore((s) => s.screen);
  useGameLoop();

  // 启动：移除 HTML 启动屏，注册首次手势解锁音频
  useEffect(() => {
    const splash = document.getElementById('boot-splash');
    if (splash) {
      const removeTimer = window.setTimeout(() => splash.remove(), 900);
      requestAnimationFrame(() => splash.classList.add('is-hidden'));
      return () => window.clearTimeout(removeTimer);
    }
  }, []);

  useEffect(() => {
    const unlock = () => {
      try {
        audio.unlock();
      } catch (err) {
        console.warn('[audio] unlock failed', err);
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    document.title = SCREEN_TITLES[screen] || '锻刀大赛 · 炽刃';
  }, [screen]);

  return (
    <div className={clsx('app', `app--${screen}`)}>
      <ForgeCanvas />
      <AudioDirector />
      <BroadcastBar />
      <main className="screen-host" id="main">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={screen}
            className="screenFrame"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          >
            {renderScreen(screen)}
          </motion.div>
        </AnimatePresence>
      </main>
      <TickerBar />
      <Modals />
    </div>
  );
}
