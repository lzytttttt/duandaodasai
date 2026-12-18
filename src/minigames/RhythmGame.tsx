import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { CircleDot, Hammer, Ruler, Wrench, Zap } from 'lucide-react';
import { useGameStore } from '../game/store';
import type { TimingGrade } from '../game/types';
import { sfx } from '../game/sfx';
import { SweepClock, gradeAtPosition, randomTargetCenter, rhythmScore } from './sweep';
import { useKeyAction } from './useKeyAction';

export type RhythmVariant = 'forge' | 'grind' | 'assembly' | 'contour';

export interface RhythmZone {
  key: string;
  label: string;
}

export interface RhythmHitEvent {
  grade: TimingGrade;
  zone: string;
  zoneLabel: string;
  progress: number;
  index: number;
}

interface RhythmGameProps {
  variant: RhythmVariant;
  kicker: string;
  title: string;
  subtitle: string;
  flavor: string;
  totalHits: number;
  cycleMs: number;
  sweetHalf: number;
  goodHalf: number;
  zones: RhythmZone[];
  buttonLabel: string;
  idleButtonLabel: string;
  hint?: string;
  onHit: (event: RhythmHitEvent) => void;
  onComplete: (score: number, grades: TimingGrade[]) => void;
}

type Phase = 'idle' | 'playing' | 'settling';

const VARIANT_ICON = {
  forge: Hammer,
  grind: Zap,
  assembly: Wrench,
  contour: Ruler,
} as const;

const GRADE_TEXT: Record<TimingGrade, string> = {
  perfect: '完美命中！',
  good: '稳！',
  miss: '偏了一点…',
};

export function RhythmGame({
  variant,
  kicker,
  title,
  subtitle,
  flavor,
  totalHits,
  cycleMs,
  sweetHalf,
  goodHalf,
  zones,
  buttonLabel,
  idleButtonLabel,
  hint,
  onHit,
  onComplete,
}: RhythmGameProps) {
  const paused = useGameStore((s) => s.modal !== null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [hitIndex, setHitIndex] = useState(0);
  const [target, setTarget] = useState({ center: 50, zoneIndex: 0 });
  const [results, setResults] = useState<TimingGrade[]>([]);
  const [flash, setFlash] = useState<{ grade: TimingGrade; text: string; key: number } | null>(null);

  const clockRef = useRef<SweepClock | null>(null);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const hitIndexRef = useRef(0);
  const targetRef = useRef({ center: 50, zoneIndex: 0 });
  const resultsRef = useRef<TimingGrade[]>([]);
  const timerRef = useRef<number | null>(null);

  const Icon = VARIANT_ICON[variant];
  const isPaused = paused || phase === 'settling';
  const currentNumber = Math.min(totalHits, hitIndex + 1);
  const activeZone = zones[target.zoneIndex % Math.max(1, zones.length)] || { key: 'center', label: '中心' };

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // 指针的 60fps 驱动（直接改 DOM，避免整棵组件树高频重渲染）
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

  // 弹窗/帮助打开时暂停指针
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

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const makeTarget = (index: number) => {
    const prev = index === 0 ? undefined : targetRef.current.center;
    return {
      center: randomTargetCenter(24, 76, prev),
      zoneIndex: index % Math.max(1, zones.length),
    };
  };

  const startGame = () => {
    if (phaseRef.current !== 'idle' || paused || document.hidden) return;
    const clock = new SweepClock(cycleMs);
    clockRef.current = clock;
    clock.start(performance.now());
    phaseRef.current = 'playing';
    setPhase('playing');
    hitIndexRef.current = 0;
    setHitIndex(0);
    resultsRef.current = [];
    setResults([]);
    const nextTarget = makeTarget(0);
    targetRef.current = nextTarget;
    setTarget(nextTarget);
    setFlash(null);
    if (needleRef.current) needleRef.current.style.left = '0%';
    sfx('fireWhoosh', { volume: 0.6 });
  };

  const strike = () => {
    if (phaseRef.current !== 'playing') return;
    if (useGameStore.getState().modal !== null || document.hidden) return;
    const clock = clockRef.current;
    if (!clock) return;
    const pos = clock.position(performance.now());
    const cur = targetRef.current;
    const index = hitIndexRef.current;
    const zone = zones[cur.zoneIndex % Math.max(1, zones.length)] || { key: 'center', label: '中心' };
    const grade = gradeAtPosition(pos, cur.center, sweetHalf, goodHalf);
    const nextResults = [...resultsRef.current, grade];
    resultsRef.current = nextResults;
    setResults(nextResults);
    setFlash({ grade, text: GRADE_TEXT[grade], key: Date.now() + Math.random() });
    onHit({
      grade,
      zone: zone.key,
      zoneLabel: zone.label,
      progress: (index + 1) / totalHits,
      index,
    });

    if (nextResults.length >= totalHits) {
      phaseRef.current = 'settling';
      setPhase('settling');
      const score = rhythmScore(nextResults);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        onComplete(score, nextResults);
      }, 520);
      return;
    }

    const nextIndex = index + 1;
    hitIndexRef.current = nextIndex;
    setHitIndex(nextIndex);
    const nextTarget = makeTarget(nextIndex);
    targetRef.current = nextTarget;
    setTarget(nextTarget);
  };

  const primaryAction = () => {
    if (phaseRef.current === 'idle') startGame();
    else if (phaseRef.current === 'playing') strike();
  };

  useKeyAction(!paused && phase !== 'settling', primaryAction);

  return (
    <div className={clsx('mg', `mg--${variant}`, phase === 'idle' && 'is-idle', phase === 'settling' && 'is-settling')}>
      <div className="mg__head">
        <div className="mg__headText">
          <div className="eyebrow">{kicker}</div>
          <h3 className="mg__title">{title}</h3>
          <p className="mg__subtitle">{subtitle}</p>
        </div>
        <div className="mg__counter" aria-label={`第 ${currentNumber} 次，共 ${totalHits} 次`}>
          <b>{String(Math.min(hitIndex + 1, totalHits)).padStart(2, '0')}</b>
          <span>/ {String(totalHits).padStart(2, '0')}</span>
        </div>
      </div>

      <div className="mg__targetRow">
        <span className="mg__targetChip">
          <CircleDot size={13} />
          {zones.length > 1 ? `本击部位 · ${activeZone.label}` : activeZone.label}
        </span>
        <span className="mg__flavor">{flavor}</span>
      </div>

      <div className="mg-rail" aria-hidden="true">
        <div className="mg-rail__inner">
          <div className="mg-rail__glow" />
          {[0, 25, 50, 75, 100].map((tickValue) => (
            <span key={tickValue} className="mg-rail__tick" style={{ left: `${tickValue}%` }} />
          ))}
          <div
            className="mg-zone mg-zone--good"
            style={{ left: `${target.center - goodHalf}%`, width: `${goodHalf * 2}%` }}
          >
            <span>不错</span>
          </div>
          <div
            className="mg-zone mg-zone--sweet"
            style={{ left: `${target.center - sweetHalf}%`, width: `${sweetHalf * 2}%` }}
          >
            <span>完美</span>
          </div>
          <div className="mg-rail__center" style={{ left: `${target.center}%` }} />
          <div className="mg-needle" ref={needleRef}>
            <span className="mg-needle__cap" />
          </div>
        </div>
      </div>

      <div className="mg__feedbackRow">
        <div className="mg__dots">
          {Array.from({ length: totalHits }).map((_, i) => {
            const grade = results[i];
            return (
              <span
                key={i}
                className={clsx(
                  'mg-dot',
                  grade && `mg-dot--${grade}`,
                  !grade && i === hitIndex && phase === 'playing' && 'mg-dot--current',
                  !grade && i > hitIndex && 'mg-dot--pending',
                )}
              />
            );
          })}
        </div>
        {flash && phase !== 'idle' && (
          <span key={flash.key} className={clsx('mg-flash', `mg-flash--${flash.grade}`)}>
            {flash.text}
          </span>
        )}
      </div>

      <button
        type="button"
        className="btn btn--ember btn--xl mg__hitBtn"
        onClick={primaryAction}
        disabled={paused || phase === 'settling'}
      >
        <Icon size={20} />
        <span>{phase === 'idle' ? idleButtonLabel : buttonLabel}</span>
        <kbd>空格</kbd>
      </button>

      <p className="mg__hint">
        {phase === 'idle'
          ? hint || '指针进入金色区域时按下空格或点击按钮。金色越深，判定越完美。'
          : phase === 'settling'
            ? '收工！让评委看看这一手功夫……'
            : goodHalf <= 10
              ? '屏住呼吸——金色区域很窄，看准了再出手！'
              : '指针进入金色区域时出手！'}
      </p>
    </div>
  );
}
