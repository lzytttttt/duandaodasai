import type { TimingGrade } from '../game/types';

/**
 * 一个可暂停的往返扫描时钟：0 → 100 → 0 不断循环。
 * 时间一律由调用方传入（performance.now()），方便与 rAF / 输入事件同步。
 */
export class SweepClock {
  private readonly cycleMs: number;
  private startTime = 0;
  private started = false;
  private pausedAt: number | null = null;

  constructor(cycleMs: number) {
    this.cycleMs = Math.max(120, cycleMs);
  }

  start(now: number): void {
    this.startTime = now;
    this.started = true;
    this.pausedAt = null;
  }

  pause(now: number): void {
    if (!this.started || this.pausedAt !== null) return;
    this.pausedAt = now;
  }

  resume(now: number): void {
    if (!this.started || this.pausedAt === null) return;
    this.startTime += now - this.pausedAt;
    this.pausedAt = null;
  }

  /** 0..100 的当前位置 */
  position(now: number): number {
    if (!this.started) return 0;
    const t = (this.pausedAt ?? now) - this.startTime;
    const cycle = (t / this.cycleMs) % 2;
    const tri = cycle <= 1 ? cycle : 2 - cycle;
    return Math.min(100, Math.max(0, tri * 100));
  }

  get isStarted(): boolean {
    return this.started;
  }
}

export function gradeAtPosition(
  pos: number,
  center: number,
  sweetHalf: number,
  goodHalf: number,
): TimingGrade {
  const diff = Math.abs(pos - center);
  if (diff <= sweetHalf) return 'perfect';
  if (diff <= goodHalf) return 'good';
  return 'miss';
}

export function rhythmScore(grades: TimingGrade[]): number {
  if (grades.length === 0) return 0;
  const total = grades.reduce((sum, g) => sum + (g === 'perfect' ? 100 : g === 'good' ? 72 : 0), 0);
  return Math.round((total / grades.length) * 10) / 10;
}

export function randomTargetCenter(min = 24, max = 76, previous?: number): number {
  for (let i = 0; i < 12; i++) {
    const c = min + Math.random() * (max - min);
    if (previous === undefined || Math.abs(c - previous) > 9) return c;
  }
  return min + Math.random() * (max - min);
}

export const GRADE_LABEL: Record<TimingGrade, string> = {
  perfect: '完美',
  good: '不错',
  miss: '失准',
};
