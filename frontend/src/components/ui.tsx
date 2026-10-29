// Shared presentational components. Forest & Sage styling stays semantic so
// the same primitives render correctly in light and dark themes.
import type { ReactNode } from 'react';
import {
  CircleCheck,
  CircleX,
  Inbox,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';

export function Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-line bg-surface p-4 shadow-soft ${className}`}>
      {children}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-col gap-1">
        {eyebrow && (
          <span className="text-[11px] font-semibold uppercase tracking-wider text-brand">
            {eyebrow}
          </span>
        )}
        <h1 className="text-[clamp(26px,3vw,34px)] font-bold leading-[1.08] tracking-[-0.045em] text-ink">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 max-w-[650px] text-[13px] leading-[1.5] text-muted">{subtitle}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          {actions}
        </div>
      )}
    </header>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled = false,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-brand px-4 text-[13px] font-semibold text-on-brand shadow-soft transition-colors enabled:hover:bg-brand-dark enabled:hover:text-on-brand-dark enabled:active:bg-brand-dark enabled:active:text-on-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  disabled = false,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-[13px] font-medium text-ink-2 transition-colors hover:border-brand hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const badgeStyles: Record<BadgeTone, string> = {
  success: 'border-brand-soft bg-brand-pale text-brand',
  warning: 'border-warning/25 bg-warning-soft text-warning',
  error: 'border-coral-soft bg-coral-soft text-coral',
  info: 'border-info/25 bg-info-soft text-info',
  neutral: 'border-line bg-surface-muted text-ink-2',
};

export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex h-[22px] items-center whitespace-nowrap rounded-md border px-2 text-[11px] font-semibold tracking-wide ${badgeStyles[tone]}`}
    >
      {children}
    </span>
  );
}

export function MetricCard({
  label,
  value,
  sub,
  unavailable = false,
}: {
  label: string;
  value: string;
  sub: string;
  unavailable?: boolean;
}) {
  return (
    <div className="flex h-28 flex-col justify-between rounded-xl border border-line bg-surface p-3 shadow-soft">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
        {label}
      </span>
      <div>
        <div
          className={`tnum text-[28px] font-semibold leading-[34px] tracking-tight ${
            unavailable ? 'text-muted' : 'text-ink'
          }`}
        >
          {value}
        </div>
        <p className="mt-0.5 truncate text-[12px] text-muted">{sub}</p>
      </div>
    </div>
  );
}

export function LoadingState({ message }: { message: string }) {
  return (
    <div
      className="flex items-center gap-3 rounded-xl border border-line bg-surface p-6 shadow-soft"
      role="status"
      aria-live="polite"
    >
      <LoaderCircle
        className="h-5 w-5 animate-spin text-brand"
        aria-hidden="true"
      />
      <p className="text-[13px] text-ink-2">{message}</p>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center justify-center rounded-xl border border-line bg-surface p-12 text-center shadow-soft">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-surface-soft text-brand">
        {icon}
      </div>
      <h2 className="mb-1 text-[18px] font-semibold text-ink">{title}</h2>
      <p className="mb-6 max-w-lg text-[15px] text-muted">{body}</p>
      {action}
    </div>
  );
}

export function ErrorState({
  title,
  body,
  retry,
}: {
  title: string;
  body: string;
  retry?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-coral-soft bg-coral-soft p-4">
      <div className="flex items-center gap-2 text-coral">
        <CircleX className="h-4 w-4" aria-hidden="true" />
        <span className="text-[13px] font-semibold">{title}</span>
      </div>
      <p className="text-[13px] text-on-coral-soft">{body}</p>
      {retry && <div className="mt-1">{retry}</div>}
    </div>
  );
}

export function NoticeState({
  tone,
  title,
  body,
}: {
  tone: 'success' | 'warning' | 'info';
  title: string;
  body: string;
}) {
  const styles = {
    success: 'border-brand-soft bg-brand-pale text-brand',
    warning: 'border-warning/25 bg-warning-soft text-warning',
    info: 'border-info/25 bg-info-soft text-info',
  } as const;
  const Icon =
    tone === 'success' ? CircleCheck : tone === 'warning' ? TriangleAlert : Inbox;
  return (
    <div
      className={`flex items-start gap-2 rounded-xl border p-4 ${styles[tone]}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>
        <p className="text-[13px] font-semibold">{title}</p>
        <p className="text-[13px] opacity-90">{body}</p>
      </div>
    </div>
  );
}
