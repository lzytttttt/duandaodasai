import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Droplets, Flame, ShieldAlert } from 'lucide-react';
import type { QuenchMediumDef, TimingGrade } from '../game/types';
import { useGameStore } from '../game/store';
import { sfx } from '../game/sfx';
import { SweepClock, gradeAtPosition } from './sweep';
import { useKeyAction } from './useKeyAction';

interface HeatTimingGameProps {
  steelName: string;
  steelRisk: number;
  medium: QuenchMediumDef;
  /** 已选热处理工艺对风险值的修正（覆土 -1、差异化 +1 等） */
  riskMod: number;
  /** 是否拥有消除弯曲的手段（多次回火） */
  negatesWarp: boolean;
  kicker: string;
  title: string;
  subtitle: string;
  idleLabel: string;
  buttonLabel: string;
  onQuenchNow: (timing: TimingGrade) => void;
  onComplete: (timing: TimingGrade) => void;
}

type Phase = 'idle' | 'playing' | 'settling';

const TEMP_MIN = 650;
const TEMP_MAX = 1020;
const TEMP_IDEAL = 842;
const SWEET_TEMP = 22;
const GOOD_TEMP = 48;
const CYCLE_MS = 2000;

const CX = 160;
const CY = 170;
const R = 118;

function polar(radius: number, t: number): { x: number; y: number } {
  const angle = Math.PI * (1 - t);
  return { x: CX + radius * Math.cos(angle), y: CY - radius * Math.sin(angle) };
}

function arcPath(radius: number, t0: number, t1: number): string {
  const a = polar(radius, t0);
  const b = polar(radius, t1);
  const large = t1 - t0 > 0.5 ? 1 : 0;
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

const toT = (temp: number) => (temp - TEMP_MIN) / (TEMP_MAX - TEMP_MIN);
const toTemp = (pos: number) => TEMP_MIN + (pos / 100) * (TEMP_MAX - TEMP_MIN);

const CENTER_POS = ((TEMP_IDEAL - TEMP_MIN) / (TEMP_MAX - TEMP_MIN)) * 100;
const SWEET_HALF = (SWEET_TEMP / (TEMP_MAX - TEMP_MIN)) * 100;
const GOOD_HALF = (GOOD_TEMP / (TEMP_MAX - TEMP_MIN)) * 100;

const GRADE_TEXT: Record<TimingGrade, string> = {
  perfect: '完美入淬！',
  good: '时机不错',
  miss: '淬火失准',
};

const GRADE_SUB: Record<TimingGrade, string> = {
  perfect: '温度正好落在非磁临界区，晶粒细密。',
  good: '略有偏差，但还在可控范围内。',
  miss: '温度偏离理想区间，热应力将变大。',
};

export function HeatTimingGame({
  steelName,
  steelRisk,
  medium,
  riskMod,
  negatesWarp,
  kicker,
  title,
  subtitle,
  idleLabel,
  buttonLabel,
  onQuenchNow,
  onComplete,
}: HeatTimingGameProps) {
  const paused = useGameStore((s) => s.modal !== null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<TimingGrade | null>(null);
  const clockRef = useRef<SweepClock | null>(null);
  const needleRef = useRef<SVGGElement | null>(null);
  const tempRef = useRef<SVGTSpanElement | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const timerRef = useRef<number | null>(null);

  const totalRisk = steelRisk + medium.risk + riskMod;
  const finalRisk = totalRisk + 2; // 时间失准的最坏情况
  const riskLabel = finalRisk >= 5 ? '失准将开裂' : finalRisk >= 4 ? '失准将弯曲' : '风险可控';

  const paths = useMemo(
    () => ({
      track: arcPath(R, 0, 1),
      good: arcPath(R, toT(TEMP_IDEAL - GOOD_TEMP), toT(TEMP_IDEAL + GOOD_TEMP)),
      sweet: arcPath(R, toT(TEMP_IDEAL - SWEET_TEMP), toT(TEMP_IDEAL + SWEET_TEMP)),
      ticks: Array.from({ length: 13 }, (_, i) => {
        const t = i / 12;
        const p1 = polar(R + 12, t);
        const p2 = polar(R + (i % 3 === 0 ? 24 : 18), t);
        return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, major: i % 3 === 0, value: Math.round(TEMP_MIN + t * (TEMP_MAX - TEMP_MIN)) };
      }),
    }),
    [],
  );

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (phase !== 'playing') return;
    let raf = 0;
    const loop = () => {
      const clock = clockRef.current;
      if (clock) {
        const pos = clock.position(performance.now());
        const t = pos / 100;
        const deg = (t - 0.5) * 180;
        needleRef.current?.setAttribute('transform', `rotate(${deg.toFixed(2)} ${CX} ${CY})`);
        const temp = Math.round(toTemp(pos));
        if (tempRef.current) {
          tempRef.current.textContent = String(temp);
          const diff = Math.abs(temp - TEMP_IDEAL);
          tempRef.current.style.color = diff <= SWEET_TEMP ? '#ffd27a' : diff <= GOOD_TEMP ? '#ffb066' : '#f6eee2';
        }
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

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const start = () => {
    if (phaseRef.current !== 'idle' || paused || document.hidden) return;
    const clock = new SweepClock(CYCLE_MS);
    clockRef.current = clock;
    clock.start(performance.now());
    phaseRef.current = 'playing';
    setPhase('playing');
    setResult(null);
    needleRef.current?.setAttribute('transform', `rotate(-90 ${CX} ${CY})`);
    sfx('fireWhoosh', { volume: 0.55 });
  };

  const quench = () => {
    if (phaseRef.current !== 'playing') return;
    if (useGameStore.getState().modal !== null || document.hidden) return;
    const clock = clockRef.current;
    if (!clock) return;
    const pos = clock.position(performance.now());
    const grade = gradeAtPosition(pos, CENTER_POS, SWEET_HALF, GOOD_HALF);
    phaseRef.current = 'settling';
    setPhase('settling');
    setResult(grade);
    onQuenchNow(grade);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onComplete(grade);
    }, 900);
  };

  const primaryAction = () => {
    if (phaseRef.current === 'idle') start();
    else if (phaseRef.current === 'playing') quench();
  };

  useKeyAction(!paused && phase !== 'settling', primaryAction);

  return (
    <div className={clsx('mg', 'heat', `heat--${medium.id}`, phase === 'idle' && 'is-idle')}>
      <div className="mg__head">
        <div className="mg__headText">
          <div className="eyebrow">{kicker}</div>
          <h3 className="mg__title">{title}</h3>
          <p className="mg__subtitle">{subtitle}</p>
        </div>
        <div className="heat__mediumBadge" style={{ borderColor: `${medium.swatch}88` }}>
          <Droplets size={15} style={{ color: medium.swatch }} />
          <span>{medium.name}</span>
        </div>
      </div>

      <div className="heat__dialWrap">
        <svg className="heat__dial" viewBox="0 0 320 250" role="img" aria-label="炉温表盘：理想入淬温度约 842 摄氏度">
          <defs>
            <linearGradient id="heatTrack" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#4b6f86" />
              <stop offset="38%" stopColor="#b3572f" />
              <stop offset="66%" stopColor="#ff8a3a" />
              <stop offset="86%" stopColor="#ffd27a" />
              <stop offset="100%" stopColor="#fff4d6" />
            </linearGradient>
            <radialGradient id="heatHalo" cx="50%" cy="62%" r="55%">
              <stop offset="0%" stopColor="#ff8a3a" stopOpacity="0.22" />
              <stop offset="70%" stopColor="#ff8a3a" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#ff8a3a" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={CX} cy={CY - 20} r="138" fill="url(#heatHalo)" />
          {paths.ticks.map((tick, i) => (
            <line
              key={i}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke="rgba(255,230,200,0.32)"
              strokeWidth={tick.major ? 2 : 1}
            />
          ))}
          <path d={paths.track} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="26" strokeLinecap="round" />
          <path d={paths.track} fill="none" stroke="url(#heatTrack)" strokeWidth="18" strokeLinecap="round" opacity="0.85" />
          <path d={paths.good} fill="none" stroke="#ffb45e" strokeWidth="21" strokeLinecap="round" opacity="0.42" />
          <path d={paths.sweet} fill="none" stroke="#ffe0a0" strokeWidth="22" strokeLinecap="butt" opacity="0.95" />
          <path d={paths.sweet} fill="none" stroke="#fff7e6" strokeWidth="6" strokeLinecap="butt" opacity="0.9" />

          {/* 刻度数字 */}
          <text x="20" y="212" className="heat__scaleText" textAnchor="start">
            650°C
          </text>
          <text x={CX} y="36" className="heat__scaleText heat__scaleText--ideal" textAnchor="middle">
            临界区 842°C
          </text>
          <text x="300" y="212" className="heat__scaleText" textAnchor="end">
            1020°C
          </text>

          <g ref={needleRef} transform={`rotate(-90 ${CX} ${CY})`}>
            <line x1={CX} y1={CY} x2={CX} y2={CY - 102} stroke="#fff3df" strokeWidth="3.2" strokeLinecap="round" />
            <line x1={CX} y1={CY} x2={CX} y2={CY - 102} stroke="#ff8a3a" strokeWidth="7" strokeLinecap="round" opacity="0.28" />
            <circle cx={CX} cy={CY - 102} r="5" fill="#ffe4b8" />
          </g>
          <circle cx={CX} cy={CY} r="12" fill="#1a120d" stroke="rgba(255,214,160,0.55)" strokeWidth="2" />
          <circle cx={CX} cy={CY} r="4" fill="#ffb45e" />

          <text x={CX} y="214" textAnchor="middle" className="heat__readout">
            <tspan ref={tempRef} className="heat__temp">
              650
            </tspan>
            <tspan className="heat__unit">°C</tspan>
          </text>
          <text x={CX} y="238" textAnchor="middle" className="heat__caption">
            指针即炉温 · 看准金色临界区
          </text>
        </svg>

        {phase === 'settling' && result && (
          <div className={clsx('heat__result', `heat__result--${result}`)}>
            <span className="heat__resultIcon">
              {result === 'perfect' ? <Flame size={20} /> : <Droplets size={20} />}
            </span>
            <div>
              <b>{GRADE_TEXT[result]}</b>
              <p>{GRADE_SUB[result]}</p>
            </div>
          </div>
        )}
      </div>

      <div className="heat__info">
        <div className="heat__chips">
          <span className="chip">钢材 {steelName}</span>
          <span className="chip">钢材风险 +{steelRisk}</span>
          <span className="chip">介质风险 +{medium.risk}</span>
          {riskMod !== 0 && (
            <span className={clsx('chip', riskMod < 0 ? 'chip--good' : 'chip--warn')}>
              工艺修正 {riskMod > 0 ? `+${riskMod}` : riskMod}
            </span>
          )}
        </div>
        <div className={clsx('heat__risk', finalRisk >= 5 ? 'is-danger' : finalRisk >= 4 ? 'is-warn' : 'is-safe')}>
          <ShieldAlert size={14} />
          <span>
            入淬失准：风险 {totalRisk} → <b>{finalRisk}</b>（{riskLabel}）
            {negatesWarp ? ' · 多次回火可抵消弯曲' : ''}
          </span>
        </div>
      </div>

      <button
        type="button"
        className="btn btn--ember btn--xl mg__hitBtn"
        onClick={primaryAction}
        disabled={paused || phase === 'settling'}
      >
        <Flame size={20} />
        <span>{phase === 'idle' ? idleLabel : buttonLabel}</span>
        <kbd>空格</kbd>
      </button>

      <p className="mg__hint">
        {phase === 'idle'
          ? '指针即炉温。点击开始或按空格点火，等指针扫过金色临界区时立刻入淬！'
          : phase === 'playing'
            ? '别急——等指针滑进金色区域再出手！失准会让风险值 +2。'
            : '滋——！白雾升腾，钢正在完成它的蜕变。'}
      </p>
    </div>
  );
}
