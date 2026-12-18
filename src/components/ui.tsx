import type { CSSProperties, ReactNode } from 'react';
import clsx from 'clsx';

export function GlyphAvatar({
  glyph,
  color,
  size = 'md',
  dead = false,
  you = false,
  title,
}: {
  glyph: string;
  color: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  dead?: boolean;
  you?: boolean;
  title?: string;
}) {
  return (
    <span
      className={clsx('glyph', `glyph--${size}`, dead && 'is-dead', you && 'is-you')}
      style={{ '--glyph-color': color } as CSSProperties}
      title={title}
      aria-hidden="true"
    >
      <span>{glyph}</span>
    </span>
  );
}

export function Meter({
  label,
  value,
  tone = 'ember',
  suffix,
  compact = false,
  hint,
  delta,
}: {
  label: ReactNode;
  value: number;
  tone?: 'ember' | 'gold' | 'cool' | 'danger' | 'plain';
  suffix?: string;
  compact?: boolean;
  hint?: string;
  delta?: number;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={clsx('meter', `meter--${tone}`, compact && 'meter--compact')} title={hint}>
      <div className="meter__top">
        <span className="meter__label">{label}</span>
        <span className="meter__value">
          {Math.round(value)}
          {suffix}
          {typeof delta === 'number' && delta !== 0 && (
            <em className={delta > 0 ? 'is-up' : 'is-down'}>
              {delta > 0 ? '+' : ''}
              {delta}
            </em>
          )}
        </span>
      </div>
      <div className="meter__track">
        <span className="meter__fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Pill({
  children,
  tone = 'default',
  icon,
  className,
  title,
}: {
  children: ReactNode;
  tone?: 'default' | 'ember' | 'gold' | 'good' | 'warn' | 'danger' | 'cool' | 'dark';
  icon?: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span className={clsx('pill', `pill--${tone}`, className)} title={title}>
      {icon}
      {children}
    </span>
  );
}

export function CornerTicks() {
  return (
    <>
      <span className="corner corner--tl" aria-hidden="true" />
      <span className="corner corner--tr" aria-hidden="true" />
      <span className="corner corner--bl" aria-hidden="true" />
      <span className="corner corner--br" aria-hidden="true" />
    </>
  );
}

export function LiveDot({ label = 'LIVE' }: { label?: string }) {
  return (
    <span className="liveDot">
      <span className="liveDot__pulse" />
      {label}
    </span>
  );
}
