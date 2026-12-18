import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Activity, Crosshair, Scissors, Sword } from 'lucide-react';
import type { TestId, TimingGrade } from '../game/types';
import { useGameStore } from '../game/store';
import { sfx } from '../game/sfx';
import { SweepClock, gradeAtPosition, randomTargetCenter } from './sweep';
import { useKeyAction } from './useKeyAction';

interface TestTimingGameProps {
  testId: TestId;
  title: string;
  targetLabel: string;
  challenge: string;
  cycleMs: number;
  sweetHalf: number;
  goodHalf: number;
  onCommit: (timing: TimingGrade) => void;
}

type Phase = 'idle' | 'playing' | 'done';

const TEST_META: Record<
  TestId,
  { icon: typeof Sword; kicker: string; left: string; mid: string; right: string; idleLabel: string; buttonLabel: string; startHint: string; playHint: string }
> = {
  kill: {
    icon: Sword,
    kicker: '斩杀测试',
    left: '收势',
    mid: '斩击线',
    right: '过势',
    idleLabel: '调整呼吸，开始挥砍',
    buttonLabel: '挥刀斩击！',
    startHint: '目标是靶标的“斩击线”。按下按钮或空格，看准时机出手。',
    playHint: '指针进入金色斩击线时出手——早一分则软，晚一分则偏！',
  },
  strength: {
    icon: Activity,
    kicker: '强度测试',
    left: '蓄力不足',
    mid: '爆发点',
    right: '力竭',
    idleLabel: '沉腰立马，开始蓄力',
    buttonLabel: '全力劈下！',
    startHint: '听自己的呼吸。按下按钮或空格，在力量爆发的瞬间劈下去。',
    playHint: '指针扫过金色爆发点时出手——这是对刀身最残酷的考验！',
  },
  sharpness: {
    icon: Scissors,
    kicker: '锋利测试',
    left: '偏轻',
    mid: '顺滑切入',
    right: '拖刀',
    idleLabel: '稳住刀身，准备下刀',
    buttonLabel: '顺势切入！',
    startHint: '刃口已经就位。按下按钮或空格，在顺滑切入的瞬间下刀。',
    playHint: '指针进入金色区域时下刀——让刃口自己去完成剩下的事。',
  },
};

export function TestTimingGame({
  testId,
  title,
  targetLabel,
  challenge,
  cycleMs,
  sweetHalf,
  goodHalf,
  onCommit,
}: TestTimingGameProps) {
  const paused = useGameStore((s) => s.modal !== null);
  const meta = TEST_META[testId];
  const Icon = meta.icon;
  const [phase, setPhase] = useState<Phase>('idle');
  const [center] = useState(() => randomTargetCenter(38, 62));
  const clockRef = useRef<SweepClock | null>(null);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<Phase>('idle');

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (phase !== 'playing') return;
    let raf = 0;
    const loop = () => {
      const clock = clockRef.current;
      if (clock && needleRef.current) {
        needleRef.current.style.left = `${clock.position(performance.now()).toFixed(2)}%`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const clock = clockRef.current;
    if (!clock) return;
    if (paused) clock.pause(performance.now());
    else clock.resume(performance.now());
  }, [paused, phase]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const onChange = () => {
      const clock = clockRef.current;
      if (!clock) return;
      if (document.hidden || useGameStore.getState().modal !== null) clock.pause(performance.now());
      else clock.resume(performance.now());
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [phase]);

  const start = () => {
    if (phaseRef.current !== 'idle' || paused || document.hidden) return;
    const clock = new SweepClock(cycleMs);
    clockRef.current = clock;
    clock.start(performance.now());
    phaseRef.current = 'playing';
    setPhase('playing');
    sfx('whoosh', { volume: 0.5 });
  };

  const commit = () => {
    if (phaseRef.current !== 'playing') return;
    if (useGameStore.getState().modal !== null || document.hidden) return;
    const clock = clockRef.current;
    if (!clock) return;
    const pos = clock.position(performance.now());
    const timing = gradeAtPosition(pos, center, sweetHalf, goodHalf);
    phaseRef.current = 'done';
    setPhase('done');
    onCommit(timing);
  };

  const primaryAction = () => {
    if (phaseRef.current === 'idle') start();
    else if (phaseRef.current === 'playing') commit();
  };

  useKeyAction(!paused && phase !== 'done', primaryAction);

  return (
    <div className={clsx('mg', 'testmg', `testmg--${testId}`, phase === 'idle' && 'is-idle')}>
      <div className="mg__head">
        <div className="mg__headText">
          <div className="eyebrow">
            <Icon size={13} /> {meta.kicker}
          </div>
          <h3 className="mg__title">{title}</h3>
          <p className="mg__subtitle">目标：{targetLabel}</p>
        </div>
        <div className="testmg__crosshair" aria-hidden="true">
          <Crosshair size={26} />
        </div>
      </div>

      <p className="testmg__challenge">{challenge}</p>

      <div className="mg-rail mg-rail--test" aria-hidden="true">
        <div className="mg-rail__inner">
          <div className="mg-rail__glow" />
          {[0, 25, 50, 75, 100].map((t) => (
            <span key={t} className="mg-rail__tick" style={{ left: `${t}%` }} />
          ))}
          <div className="mg-zone mg-zone--good" style={{ left: `${center - goodHalf}%`, width: `${goodHalf * 2}%` }}>
            <span>不错</span>
          </div>
          <div className="mg-zone mg-zone--sweet" style={{ left: `${center - sweetHalf}%`, width: `${sweetHalf * 2}%` }}>
            <span>完美</span>
          </div>
          <div className="mg-rail__center" style={{ left: `${center}%` }} />
          <div className="mg-needle" ref={needleRef}>
            <span className="mg-needle__cap" />
          </div>
        </div>
      </div>
      <div className="mg-scaleLabels">
        <span>{meta.left}</span>
        <span className="is-mid">{meta.mid}</span>
        <span>{meta.right}</span>
      </div>

      <button
        type="button"
        className="btn btn--ember btn--xl mg__hitBtn"
        onClick={primaryAction}
        disabled={paused || phase === 'done'}
      >
        <Icon size={20} />
        <span>{phase === 'idle' ? meta.idleLabel : meta.buttonLabel}</span>
        <kbd>空格</kbd>
      </button>

      <p className="mg__hint">
        {phase === 'idle' ? meta.startHint : phase === 'playing' ? meta.playHint : '出手！'}
      </p>
    </div>
  );
}
