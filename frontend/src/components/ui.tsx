import {
  forwardRef,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { AlertTriangle, CheckCircle2, CircleSlash, Clock, Loader2, ShieldCheck, X } from 'lucide-react'
import type { UrgencyLevel } from '../api/types'

export function BrandMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 3L4.5 6.2V11.8C4.5 16.4 7.7 20.1 12 21.3C16.3 20.1 19.5 16.4 19.5 11.8V6.2L12 3Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M8.8 12.1L11 14.3L15.4 9.9"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'sm' | 'md'
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled,
    className = '',
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  const base =
    'inline-flex max-w-full items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50'
  const sizes = {
    sm: 'h-8 px-3 text-[13px]',
    md: 'h-9 px-4 text-[14px]',
  }
  const variants: Record<ButtonVariant, string> = {
    primary:
      'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] hover:bg-[var(--btn-primary-hover)]',
    secondary:
      'bg-[var(--bg-secondary-btn)] text-[var(--ink-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-hover)]',
    ghost: 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]',
    danger: 'bg-[var(--crit-ink)] text-white hover:bg-[#912018]',
  }
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  )
})

export function Card({
  className = '',
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <div
      style={{ boxShadow: 'var(--card-highlight)' }}
      className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${className}`}
    >
      {children}
    </div>
  )
}

const URGENCY_META: Record<
  UrgencyLevel,
  { label: string; icon: typeof AlertTriangle; cls: string }
> = {
  CRITICAL: {
    label: 'Critical',
    icon: AlertTriangle,
    cls: 'text-[var(--crit-ink)] bg-[var(--crit-bg)] border-[var(--crit-border)]',
  },
  SOON: {
    label: 'Soon',
    icon: Clock,
    cls: 'text-[var(--soon-ink)] bg-[var(--soon-bg)] border-[var(--soon-border)]',
  },
  SAFE: {
    label: 'Safe',
    icon: ShieldCheck,
    cls: 'text-[var(--safe-ink)] bg-[var(--safe-bg)] border-[var(--safe-border)]',
  },
  EXPIRED: {
    label: 'Expired',
    icon: CircleSlash,
    cls: 'text-[var(--exp-ink)] bg-[var(--exp-bg)] border-[var(--exp-border)]',
  },
}

export function UrgencyBadge({ urgency }: { urgency: UrgencyLevel }) {
  const meta = URGENCY_META[urgency] || URGENCY_META.SAFE
  const Icon = meta.icon
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-medium whitespace-nowrap ${meta.cls}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  )
}

export function Tag({
  children,
  tone = 'neutral',
  mono = false,
}: {
  children: ReactNode
  tone?: 'neutral' | 'accent' | 'success' | 'warn' | 'danger'
  mono?: boolean
}) {
  const tones = {
    neutral: 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-subtle)]',
    accent: 'bg-[var(--accent-soft)] text-[var(--accent-ink)] border-[var(--accent-border)]',
    success: 'bg-[var(--safe-bg)] text-[var(--safe-ink)] border-[var(--safe-border)]',
    warn: 'bg-[var(--soon-bg)] text-[var(--soon-ink)] border-[var(--soon-border)]',
    danger: 'bg-[var(--crit-bg)] text-[var(--crit-ink)] border-[var(--crit-border)]',
  }
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[12px] whitespace-nowrap ${tones[tone]} ${mono ? 'font-mono-data' : ''}`}
    >
      {children}
    </span>
  )
}

export function Field({
  id,
  label,
  hint,
  error,
  required,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium text-[var(--ink-primary)]">
        {label}
        {required ? <span className="ml-0.5 text-[var(--crit-ink)]" aria-hidden="true">*</span> : null}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-[12px] text-[var(--ink-muted)]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[12px] text-[var(--crit-ink)]">
          {error}
        </p>
      ) : null}
    </div>
  )
}

const controlBase =
  'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 text-[14px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors duration-150 focus:border-[var(--accent)] focus:outline-none disabled:bg-[var(--bg-subtle)] disabled:opacity-70'

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`h-10 ${controlBase} ${className}`} {...props} />
}

export function Select({
  className = '',
  compact = false,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean }) {
  const sizing = compact
    ? 'h-7 w-auto rounded-md px-2 text-[12px]'
    : 'h-10 w-full rounded-lg px-3 text-[14px]'
  const shared =
    'border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors duration-150 focus:border-[var(--accent)] focus:outline-none disabled:bg-[var(--bg-subtle)] disabled:opacity-70'
  return (
    <select className={`${sizing} ${shared} ${className}`} {...props}>
      {children}
    </select>
  )
}

export function Textarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`py-2.5 ${controlBase} ${className}`} {...props} />
}

export function ErrorSummary({
  title = 'There is a problem',
  items,
}: {
  title?: string
  items: Array<{ fieldId?: string; message: string }>
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (items.length > 0) ref.current?.focus()
  }, [items])

  if (items.length === 0) return null
  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="rounded-lg border border-[var(--crit-border)] bg-[var(--crit-bg)] p-4 text-[13px] text-[var(--crit-ink)]"
    >
      <p className="font-medium">{title}</p>
      <ul className="mt-1.5 list-disc space-y-1 pl-5">
        {items.map((item, idx) => (
          <li key={idx}>
            {item.fieldId ? (
              <a href={`#${item.fieldId}`} className="underline">
                {item.message}
              </a>
            ) : (
              item.message
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function NoticeBanner({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'success' | 'warn' | 'danger'
  children: ReactNode
}) {
  const styles = {
    neutral: 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]',
    success: 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-ink)]',
    warn: 'border-[var(--soon-border)] bg-[var(--soon-bg)] text-[var(--soon-ink)]',
    danger: 'border-[var(--crit-border)] bg-[var(--crit-bg)] text-[var(--crit-ink)]',
  }
  const Icon = tone === 'success' ? CheckCircle2 : AlertTriangle
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] ${styles[tone]}`}
    >
      {tone !== 'neutral' ? <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" /> : null}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-12 text-center">
      <div className="mb-3 text-[var(--ink-muted)]">{icon}</div>
      <h3 className="text-[15px] font-medium text-[var(--ink-primary)]">{title}</h3>
      <p className="mt-1 max-w-sm text-[13px] text-[var(--ink-secondary)]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-2.5" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex h-14 items-center justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <div className="cg-skeleton h-3 w-2/5 max-w-[190px] rounded" />
            <div className="cg-skeleton h-2.5 w-3/5 max-w-[280px] rounded" />
          </div>
          <div className="cg-skeleton h-5 w-16 shrink-0 rounded-md" />
        </div>
      ))}
    </div>
  )
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  danger?: boolean
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])

  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div className="cg-fade-up max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="confirm-dialog-title" className="text-[16px] font-medium text-[var(--ink-primary)]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>
        <p className="mt-2 text-[14px] text-[var(--ink-secondary)]">{description}</p>
        <div className="mt-5 flex flex-col-reverse gap-2 min-[380px]:flex-row min-[380px]:justify-end">
          <Button ref={cancelRef} variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="break-words text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--ink-primary)] sm:text-[24px]">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 text-[14px] text-[var(--ink-secondary)]">{subtitle}</p>
        ) : null}
      </div>
      {actions ? <div className="flex w-full max-w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">{actions}</div> : null}
    </div>
  )
}
