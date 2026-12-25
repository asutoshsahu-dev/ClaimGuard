import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  FileWarning,
  MessageSquare,
  Package,
  Plus,
  Repeat,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { DashboardSummary, Item, ProtectionOverview, TimelineEvent } from '../api/types'
import { useAuth } from '../app/AuthContext'
import {
  Button,
  Card,
  EmptyState,
  Input,
  NoticeBanner,
  PageHeader,
  SkeletonRows,
  Tag,
  UrgencyBadge,
} from '../components/ui'
import { formatDate, formatDateTime, formatPaise, formatRemainingLabel } from '../lib/format'

const TYPE_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All' },
  { value: 'return', label: 'Returns' },
  { value: 'warranty', label: 'Warranties' },
  { value: 'subscription', label: 'Subscriptions' },
]

function ScoreRing({ score }: { score: number }) {
  const radius = 44
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, score))
  const dashOffset = circumference - (clamped / 100) * circumference
  const strokeColor =
    clamped >= 75 ? 'var(--accent)' : clamped >= 45 ? 'var(--ring-warn)' : 'var(--crit-ink)'

  return (
    <div className="relative flex h-[112px] w-[112px] shrink-0 items-center justify-center">
      <svg className="h-[112px] w-[112px] -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          stroke="var(--ring-track)"
          strokeWidth="10"
        />
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className="font-mono-data text-[26px] font-semibold leading-none"
          style={{ color: strokeColor }}
        >
          {clamped}
        </span>
        <span className="mt-1 text-[11px] text-[var(--ink-muted)]">/100</span>
      </div>
    </div>
  )
}

function itemWarrantySummary(item: Item): { label: string; tone: 'success' | 'warn' | 'neutral' } {
  const active = item.coverages.filter((c) => c.status !== 'void' && c.status !== 'claimed')
  if (active.length === 0) return { label: 'None', tone: 'neutral' }
  const soon = active.some((c) => c.days_remaining >= 0 && c.days_remaining <= 30)
  const valid = active.some((c) => c.days_remaining >= 0)
  if (!valid) return { label: 'Expired', tone: 'neutral' }
  if (soon) return { label: 'Expiring', tone: 'warn' }
  return { label: 'Protected', tone: 'success' }
}

export function DashboardPage() {
  const { user } = useAuth()
  const currency = user?.default_currency || 'INR'
  const navigate = useNavigate()
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [overview, setOverview] = useState<ProtectionOverview | null>(null)
  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [typeFilter, setTypeFilter] = useState('')
  const [includeExpired, setIncludeExpired] = useState(false)
  const [alertsDismissed, setAlertsDismissed] = useState(false)
  const [copilotPrompt, setCopilotPrompt] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, ov, t, i] = await Promise.all([
        api.summary(),
        api.protectionOverview(),
        api.timeline({ includeExpired, eventType: typeFilter || undefined }),
        api.listItems({ pageSize: 5 }),
      ])
      setSummary(s)
      setOverview(ov)
      setEvents(t)
      setItems(i.data)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load dashboard.')
    } finally {
      setLoading(false)
    }
  }, [includeExpired, typeFilter])

  useEffect(() => {
    void load()
  }, [load])

  const handleCopilotSubmit = (e: FormEvent) => {
    e.preventDefault()
    const q = copilotPrompt.trim()
    navigate(q ? `/assistant?q=${encodeURIComponent(q)}` : '/assistant')
  }

  const checklist = summary?.onboarding
  const checklistDone =
    checklist &&
    checklist.has_purchase &&
    checklist.has_document &&
    checklist.has_warranty &&
    checklist.has_subscription

  const kpis = overview?.kpis
  const score = overview?.protection_score
  const report = overview?.weekly_report
  const hasDocs = (summary?.total_documents ?? 0) > 0
  const hasPurchases = (kpis?.purchases_tracked ?? summary?.total_purchases ?? 0) > 0

  const copilotPrompts = hasDocs
    ? ['What expires in 30 days?', 'Find my latest invoice', 'Summarize renewals']
    : hasPurchases
      ? ['What should I take care of this week?', 'What expires in 30 days?', 'Summarize renewals']
      : ['What should I set up first?', 'How are return deadlines tracked?', 'Summarize renewals']

  return (
    <div className="space-y-6">
      {/* 1. Header bar */}
      <PageHeader
        title="Dashboard"
        subtitle="Coverage, return deadlines, and renewals at a glance."
        actions={
          <>
            <Link
              to="/purchases/new?tab=upload"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3.5 text-[13px] font-medium text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)]"
            >
              <Upload className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
              <span>Upload invoice</span>
            </Link>
            <Link
              to="/purchases/new"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[13px] font-medium text-[var(--btn-primary-ink)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)]"
            >
              <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              <span>Add purchase</span>
            </Link>
          </>
        }
      />

      {error ? (
        <NoticeBanner tone="danger">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button size="sm" variant="secondary" onClick={load}>
              Retry
            </Button>
          </div>
        </NoticeBanner>
      ) : null}

      {/* 2. Four clickable KPI cards with honest zero-data guidance */}
      <section aria-label="Key protection metrics" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          to={kpis && kpis.purchases_tracked === 0 ? '/purchases/new' : '/purchases'}
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Purchases Tracked</span>
            <Package className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 text-[26px] font-semibold leading-none text-[var(--ink-primary)]">
            {kpis ? kpis.purchases_tracked : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            {kpis
              ? kpis.purchases_tracked === 0
                ? 'Add your first purchase'
                : kpis.total_purchase_paise > 0
                  ? `${formatPaise(kpis.total_purchase_paise, currency)} total recorded`
                  : 'No purchase amounts recorded'
              : 'Loading'}
          </p>
        </Link>

        <Link
          to={kpis && kpis.purchases_tracked === 0 ? '/purchases/new' : '/coverage'}
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Active Warranties</span>
            <ShieldCheck className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 text-[26px] font-semibold leading-none text-[var(--ink-primary)]">
            {kpis ? kpis.active_warranties : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            {kpis
              ? kpis.purchases_tracked === 0
                ? 'Track a purchase to add coverage'
                : kpis.active_warranties === 0
                  ? 'Add warranty dates to protect items'
                  : `${kpis.expiring_warranties_30d} expiring within 30d`
              : 'Loading'}
          </p>
        </Link>

        <Link
          to={kpis && kpis.purchases_tracked === 0 ? '/purchases/new' : '/coverage'}
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Returns Closing Soon</span>
            <RotateCcw className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 text-[26px] font-semibold leading-none text-[var(--ink-primary)]">
            {kpis ? kpis.returns_closing_soon : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            {kpis
              ? kpis.purchases_tracked === 0
                ? 'No return deadlines recorded'
                : kpis.nearest_return_days != null
                  ? `Nearest closes in ${kpis.nearest_return_days}d`
                  : 'No return windows closing in 15d'
              : 'Loading'}
          </p>
        </Link>

        <Link
          to="/subscriptions"
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Upcoming Subscriptions</span>
            <Repeat className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 text-[26px] font-semibold leading-none text-[var(--ink-primary)]">
            {kpis
              ? kpis.active_subscriptions_count === 0 || kpis.upcoming_subscription_30d_paise === 0
                ? '0'
                : formatPaise(kpis.upcoming_subscription_30d_paise, currency)
              : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            {kpis
              ? kpis.active_subscriptions_count === 0
                ? 'Add a free trial or subscription'
                : kpis.trials_charging_72h > 0
                  ? `${kpis.trials_charging_72h} trial charging within 72h`
                  : kpis.upcoming_sub_count_30d > 0
                    ? `${kpis.upcoming_sub_count_30d} renewal(s) in next 30d`
                    : `${kpis.active_subscriptions_count} active · none due in 30d`
              : 'Loading'}
          </p>
        </Link>
      </section>

      {/* 3. Important Alerts banner */}
      {!alertsDismissed && overview && overview.alerts.length > 0 ? (
        <section
          aria-label="Important protection alerts"
          className="rounded-xl border border-[var(--alert-border)] bg-[var(--alert-bg)] p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--alert-icon-bg)] text-[var(--alert-ink)]">
                <AlertTriangle className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1.5">
                <h2 className="text-[14px] font-semibold text-[var(--alert-ink)]">
                  Important Alerts ({overview.alert_count})
                </h2>
                <ul className="space-y-1 text-[13px] text-[var(--ink-primary)]" role="list">
                  {overview.alerts.map((alert, idx) => (
                    <li key={idx}>
                      <Link to={alert.action_url} className="hover:underline">
                        {alert.message}
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link
                  to="/assistant?q=What%20should%20I%20take%20care%20of%20this%20week%3F"
                  className="inline-flex items-center gap-1.5 pt-1 text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                  <span>Ask AI Assistant about these alerts</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAlertsDismissed(true)}
              aria-label="Dismiss alerts banner"
              className="rounded-md p-1 text-[var(--alert-ink)] opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.7} />
            </button>
          </div>
        </section>
      ) : null}

      {/* 4 & 5. Centerpiece two-column section: Protection Score + Weekly Protection Report */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Purchase Protection Score */}
        <Card className="flex flex-col justify-between gap-5 p-5 lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--ink-primary)]">
                Purchase Protection Score
              </h2>
              {score ? (
                score.status === 'setup' ? (
                  <span className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    Setup
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-ink)]">
                    <Sparkles className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                    {score.narrative_source === 'ai' ? 'Verified data + AI note' : 'Verified data'}
                  </span>
                )
              ) : null}
            </div>

            {loading || !score ? (
              <div className="mt-4">
                <SkeletonRows count={3} />
              </div>
            ) : score.status === 'setup' || score.total_score === null ? (
              <div className="mt-5 space-y-5">
                <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] p-5 text-center">
                  <ShieldCheck
                    className="mx-auto h-8 w-8 text-[var(--ink-muted)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <h3 className="mt-2.5 text-[15px] font-semibold text-[var(--ink-primary)]">
                    Set up your protection score
                  </h3>
                  <p className="mx-auto mt-1 max-w-md text-[13px] text-[var(--ink-secondary)]">
                    Track your first purchase to calculate your score.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <Link
                      to="/purchases/new?tab=upload"
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3.5 text-[13px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                      Upload invoice
                    </Link>
                    <Link
                      to="/purchases/new"
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-transparent px-3.5 text-[13px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add purchase
                    </Link>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {score.breakdown.map((metric) => (
                    <div
                      key={metric.key}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-[13px]"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--ink-primary)]">{metric.label}</span>
                        <span className="ml-2 text-[11px] text-[var(--ink-muted)]">
                          {metric.weight}% weight
                        </span>
                        <p className="text-[11px] text-[var(--ink-muted)]">{metric.detail}</p>
                      </div>
                      <Tag>N/A</Tag>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
                  <ScoreRing score={score.total_score} />
                  <div className="w-full min-w-0 flex-1 space-y-3">
                    {score.breakdown.map((metric) => {
                      const isNa = metric.score === null
                      const barColor =
                        isNa
                          ? 'var(--ring-track)'
                          : metric.score! >= 70
                            ? 'var(--accent)'
                            : metric.score! >= 40
                              ? 'var(--ring-warn)'
                              : 'var(--crit-ink)'
                      return (
                        <div key={metric.key} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[13px]">
                            <span className="min-w-0 truncate font-medium text-[var(--ink-primary)]">
                              {metric.label}
                              <span className="ml-1.5 text-[11px] font-normal text-[var(--ink-muted)]">
                                ({metric.weight}%)
                              </span>
                            </span>
                            <span className="font-mono-data shrink-0 font-medium text-[var(--ink-primary)]">
                              {isNa ? 'N/A' : metric.score}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
                            {!isNa ? (
                              <div
                                className="h-2 rounded-full"
                                style={{
                                  width: `${Math.max(metric.score! > 0 ? 4 : 0, metric.score!)}%`,
                                  backgroundColor: barColor,
                                }}
                              />
                            ) : null}
                          </div>
                          <p className="text-[11px] text-[var(--ink-muted)]">{metric.detail}</p>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <details className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12px] text-[var(--ink-secondary)]">
                  <summary className="cursor-pointer font-medium text-[var(--ink-primary)]">
                    How this score is calculated
                  </summary>
                  <p className="mt-1.5 leading-relaxed">{score.calculation_note}</p>
                  <p className="mt-1 text-[var(--ink-muted)]">
                    Factual baseline: {score.factual_summary}
                  </p>
                </details>
              </div>
            )}
          </div>

          {score && score.status === 'scored' ? (
            <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-[var(--accent-ink)]">
                  {score.narrative_source === 'ai' ? 'AI-generated recommendation' : 'Rule-based recommendation'}
                </p>
                <Tag tone="accent">{score.narrative_source === 'ai' ? 'Generated insight' : 'Deterministic'}</Tag>
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-primary)]">
                {score.recommendations}
              </p>
            </div>
          ) : null}
        </Card>

        {/* AI Weekly Protection Report */}
        <Card className="flex flex-col justify-between gap-4 p-5 lg:col-span-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[16px] font-semibold text-[var(--ink-primary)]">
                  Weekly Protection Report
                </h2>
                {report ? (
                  <p className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-[var(--ink-muted)]">
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                    {report.range_label}
                  </p>
                ) : null}
              </div>
              {report ? (
                !report.has_records ? (
                  <span className="inline-flex shrink-0 items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    Onboarding
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-ink)]">
                    <Sparkles className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                    {report.narrative_source === 'ai' ? 'AI' : 'Summary'}
                  </span>
                )
              ) : null}
            </div>

            {loading || !report ? (
              <SkeletonRows count={3} />
            ) : !report.has_records ? (
              <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] p-5 text-center">
                <CalendarClock
                  className="mx-auto h-7 w-7 text-[var(--ink-muted)]"
                  strokeWidth={1.4}
                  aria-hidden="true"
                />
                <h3 className="mt-2.5 text-[14px] font-semibold text-[var(--ink-primary)]">
                  No activity this week
                </h3>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                  Upload an invoice or add a subscription to see weekly alerts.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Link
                    to="/purchases/new?tab=upload"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    Upload invoice
                  </Link>
                  <Link
                    to="/subscriptions"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 text-[12px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                  >
                    Add subscription
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl bg-[var(--bg-subtle)] p-3 text-center">
                    <Clock className="mx-auto h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
                    <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">Due in 7d</p>
                    <p className="font-mono-data mt-1 text-[15px] font-semibold text-[var(--accent-ink)]">
                      {report.due_7d_count}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-subtle)] p-3 text-center">
                    <AlertTriangle className="mx-auto h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
                    <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">At risk (7d)</p>
                    <p className="font-mono-data mt-1 text-[13px] font-semibold text-[var(--crit-ink)]">
                      {report.at_risk_7d_paise > 0 ? formatPaise(report.at_risk_7d_paise, currency) : 'None'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-subtle)] p-3 text-center">
                    <FileWarning className="mx-auto h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
                    <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">Missing docs</p>
                    <p className="font-mono-data mt-1 text-[15px] font-semibold text-[var(--ink-primary)]">
                      {report.missing_docs_count}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12px] text-[var(--ink-secondary)]">
                  <p className="font-medium text-[var(--ink-primary)]">Verified records</p>
                  <p className="mt-0.5 leading-relaxed">{report.factual_summary}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                    <span>Warranties expiring (30d): {report.expiring_warranties_30d}</span>
                    <span>
                      Renewals (30d):{' '}
                      {report.upcoming_sub_count_30d > 0
                        ? `${report.upcoming_sub_count_30d} (${formatPaise(report.upcoming_sub_30d_paise, currency)})`
                        : 'None'}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-[var(--accent-ink)]">
                      {report.narrative_source === 'ai' ? 'AI-generated insight' : 'Suggested next step'}
                    </p>
                    <Tag tone="accent">
                      {report.narrative_source === 'ai' ? 'Generated' : 'Rule-based'}
                    </Tag>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-primary)]">
                    {report.suggestion}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
            <Link
              to="/assistant?q=What%20should%20I%20take%20care%20of%20this%20week%3F"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent-ink)] hover:underline"
            >
              <span>Ask Assistant for details</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link to="/insights" className="text-[12px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:underline">
              View Insights
            </Link>
          </div>
        </Card>
      </div>

      {/* 6, 7, 8. Lower two-column section: Deadline Timeline + Recent Purchases & AI Copilot */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Deadline Timeline */}
        <section className="min-w-0 lg:col-span-7" aria-labelledby="timeline-heading">
          <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="timeline-heading" className="text-[16px] font-semibold text-[var(--ink-primary)]">
              Deadline Timeline
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
                role="group"
                aria-label="Filter timeline by type"
              >
                {TYPE_FILTERS.map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    onClick={() => setTypeFilter(f.value)}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors duration-150 ${
                      typeFilter === f.value
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={includeExpired}
                  onChange={(e) => setIncludeExpired(e.target.checked)}
                  className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
                />
                <span>Expired</span>
              </label>
            </div>
          </div>

          {loading ? (
            <SkeletonRows count={5} />
          ) : events.length === 0 ? (
            <EmptyState
              icon={<Circle className="h-8 w-8" strokeWidth={1.3} />}
              title="No matching deadlines"
              description="Add a purchase with a return or warranty date, or track a free trial to see upcoming events here."
              action={
                <Link
                  to="/purchases/new"
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-4 text-[13px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Add purchase
                </Link>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                {events.map((ev) => (
                  <li key={`${ev.event_type}-${ev.target_id}`}>
                    <Link
                      to={ev.action_url}
                      className="flex flex-col gap-2 px-4 py-3.5 transition-colors duration-150 hover:bg-[var(--bg-subtle)] sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[var(--ink-primary)]">
                            {ev.title}
                          </span>
                          <Tag>{ev.source_label}</Tag>
                        </div>
                        <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                          {ev.subtitle}
                          {' · '}
                          {ev.deadline_at ? formatDateTime(ev.deadline_at) : formatDate(ev.deadline_date)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {ev.amount_paise != null ? (
                          <span className="font-mono-data text-[13px] text-[var(--ink-secondary)]">
                            {formatPaise(ev.amount_paise, currency)}
                          </span>
                        ) : null}
                        <span className="font-mono-data min-w-[68px] text-right text-[12px] text-[var(--ink-secondary)]">
                          {formatRemainingLabel(ev)}
                        </span>
                        <UrgencyBadge urgency={ev.urgency} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>

        {/* Right column: Setup checklist (if incomplete) + Recent Purchases + AI Copilot */}
        <aside className="space-y-5 lg:col-span-5">
          {checklist && !checklistDone ? (
            <Card className="p-4">
              <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">Setup checklist</h2>
              <ul className="mt-3 space-y-2 text-[13px]">
                {[
                  { done: checklist.has_purchase, label: 'Add your first purchase', to: '/purchases/new' },
                  { done: checklist.has_document, label: 'Upload an invoice or receipt', to: '/purchases/new?tab=upload' },
                  { done: checklist.has_warranty, label: 'Record component warranty coverage', to: '/coverage' },
                  { done: checklist.has_subscription, label: 'Track a trial or subscription', to: '/subscriptions' },
                ].map((step) => (
                  <li key={step.label}>
                    <Link
                      to={step.to}
                      className="flex items-center gap-2.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    >
                      {step.done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.7} aria-hidden="true" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.5} aria-hidden="true" />
                      )}
                      <span className={step.done ? 'line-through text-[var(--ink-muted)]' : ''}>{step.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <section aria-labelledby="recent-heading">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="recent-heading" className="text-[16px] font-semibold text-[var(--ink-primary)]">
                Recent Purchases
              </h2>
              <Link
                to="/purchases"
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
              >
                View all
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
            <Card className="overflow-hidden">
              {items.length === 0 ? (
                <p className="p-4 text-[13px] text-[var(--ink-muted)]">No purchases recorded yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                  {items.map((item) => {
                    const ws = itemWarrantySummary(item)
                    return (
                      <li key={item.id}>
                        <Link
                          to={`/purchases/${item.id}`}
                          className="flex items-center justify-between gap-3 px-4 py-3 transition-colors duration-150 hover:bg-[var(--bg-subtle)]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                              {item.name}
                            </p>
                            <p className="truncate text-[12px] text-[var(--ink-muted)]">
                              {item.merchant || item.brand || 'Manual'} · {formatDate(item.purchase_date)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <Tag tone={ws.tone}>{ws.label}</Tag>
                            <span className="font-mono-data text-[13px] text-[var(--ink-primary)]">
                              {formatPaise(item.price_paise, item.currency)}
                            </span>
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
          </section>

          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.7} aria-hidden="true" />
                <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">AI Copilot</h2>
              </div>
              <Link
                to="/assistant"
                className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
              >
                Open chat
              </Link>
            </div>
            <form onSubmit={handleCopilotSubmit} className="flex gap-2">
              <Input
                aria-label="Ask ClaimGuard AI Copilot"
                value={copilotPrompt}
                onChange={(e) => setCopilotPrompt(e.target.value)}
                placeholder="Ask about warranties, invoices, or claims"
                className="h-9 text-[13px]"
              />
              <Button type="submit" size="sm" aria-label="Open Copilot with prompt">
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </form>
            <div className="flex flex-wrap gap-1.5">
              {copilotPrompts.map((p) => (
                <Link
                  key={p}
                  to={`/assistant?q=${encodeURIComponent(p)}`}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[12px] text-[var(--ink-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-ink)]"
                >
                  {p}
                </Link>
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  )
}
