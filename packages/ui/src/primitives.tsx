import type { ComponentPropsWithoutRef } from 'react';

function cx(...parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(' ');
}

export type CardProps = ComponentPropsWithoutRef<'div'>;

export function Card({ className, ...props }: CardProps) {
  return (
    <div
      className={cx(
        'rounded-lg border border-[var(--pl-border)] bg-[var(--pl-card)] shadow-xs',
        className,
      )}
      {...props}
    />
  );
}

export type BadgeTone = 'neutral' | 'green' | 'blue' | 'amber' | 'purple' | 'red' | 'brand';

export interface BadgeProps extends ComponentPropsWithoutRef<'span'> {
  tone?: BadgeTone;
}

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--pl-canvas-muted)] text-[var(--pl-sidebar)] border-[var(--pl-border)]',
  green: 'bg-emerald-50 text-[var(--pl-status-green)] border-emerald-200',
  blue: 'bg-blue-50 text-[var(--pl-status-blue)] border-blue-200',
  amber: 'bg-amber-50 text-[var(--pl-status-amber)] border-amber-200',
  purple: 'bg-violet-50 text-[var(--pl-status-purple)] border-violet-200',
  red: 'bg-red-50 text-[var(--pl-status-red)] border-red-200',
  brand: 'bg-orange-50 text-[var(--pl-brand)] border-orange-200',
};

export function Badge({ tone = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
        BADGE_TONES[tone],
        className,
      )}
      {...props}
    />
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends ComponentPropsWithoutRef<'button'> {
  variant?: ButtonVariant;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--pl-brand)] text-white hover:bg-[var(--pl-brand-vivid)] border-transparent',
  secondary:
    'bg-[var(--pl-card)] text-[var(--pl-sidebar)] border-[var(--pl-border)] hover:bg-[var(--pl-canvas-muted)]',
  ghost:
    'bg-transparent text-[var(--pl-sidebar)] border-transparent hover:bg-[var(--pl-canvas-muted)]',
  danger:
    'bg-[var(--pl-status-red)] text-white border-transparent hover:opacity-90',
};

export function Button({
  variant = 'primary',
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-md border px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-brand)] disabled:pointer-events-none disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}
