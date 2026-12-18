import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import { Radio } from 'lucide-react';
import { useGameStore } from '../game/store';

const FALLBACK_ITEMS = [
  '欢迎来到锻刀大赛！四位刀匠，三轮对决，只有一人能带走一万美元和冠军腰带。',
  '本节目由 黑曜石淬火油 · 炉心无烟煤 · 铁砧与歌 联合赞助。',
];

const KIND_CLASS: Record<string, string> = {
  host: 'is-host',
  judge: 'is-judge',
  rival: 'is-rival',
  system: 'is-system',
  player: 'is-player',
};

export function TickerBar() {
  const screen = useGameStore((s) => s.screen);
  const feed = useGameStore((s) => s.feed);
  const latest = feed.length > 0 ? feed[feed.length - 1] : null;
  const fallbackIndex = Math.abs(
    (latest?.id || 'fallback').split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0),
  ) % FALLBACK_ITEMS.length;
  const text = latest?.text || FALLBACK_ITEMS[fallbackIndex];
  const key = latest?.id || `fallback-${fallbackIndex}`;

  if (screen === 'title') return null;

  return (
    <footer className={clsx('ticker', `ticker--${screen}`)} aria-live="polite">
      <span className="ticker__tag">
        <Radio size={13} />
        现场快讯
      </span>
      <div className="ticker__viewport">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={key}
            className={clsx('ticker__text', latest && KIND_CLASS[latest.kind])}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          >
            {text}
          </motion.span>
        </AnimatePresence>
      </div>
      <span className="ticker__sponsor">本节目由 黑曜石淬火油 · 铁砧与歌 联合赞助</span>
    </footer>
  );
}
