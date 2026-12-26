import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  Plus,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import { api, ApiError, peekApiCache } from '../api/client'
import type { DashboardSummary, Item, PaginatedItems, Subscription, TimelineEvent } from '../api/types'
import { useAuth } from '../app/AuthContext'
import {
  Button,
  Card,
  NoticeBanner,
  PageHeader,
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

function itemWarrantySummary(item: Item): { label: string; tone: 'success' | 'warn' | 'neutral' } {
  const active = item.coverages.filter((c) => c.status !== 'void' && c.status !== 'claimed')
  if (active.length === 0) return { label: 'None', tone: 'neutral' }
  const soon = active.some((c) => c.days_remaining >= 0 && c.days_remaining <= 30)
  const valid = active.some((c) => c.days_remaining >= 0)
  if (!valid) return { label: 'Expired', tone: 'neutral' }
  if (soon) return { label: 'Expiring', tone: 'warn' }
  return { label: 'Protected', tone: 'success' }
}

function formatChargeEta(sub: Subscription): string {
  const hrs = sub.hours_until_charge
  if (hrs == null) return 'Upcoming'
  if (hrs < 0) return 'Past due'
  const rounded = Math.max(1, Math.round(hrs))
  return `In ${rounded}h`
}

export function DashboardPage() {
  const { user } = useAuth()
  const currency = user?.default_currency || 'INR'
  const checklistDismissKey = user?.id ? `claimguard_checklist_dismissed_${user.id}` : null

  const [summary, setSummary] = useState<DashboardSummary | null>(() =>
    peekApiCache<DashboardSummary>('/dashboard/summary'),
  )
  const [allEvents, setAllEvents] = useState<TimelineEvent[] | null>(() =>
    peekApiCache<TimelineEvent[]>('/timeline'),
  )
  const [items, setItems] = useState<Item[] | null>(() => {
    const cached = peekApiCache<PaginatedItems>('/items?page_size=4')
    return cached ? cached.data : null
  })
  const [subs, setSubs] = useState<Subscription[] | null>(() =>
    peekApiCache<Subscription[]>('/subscriptions'),
  )
  const [typeFilter, setTypeFilter] = useState('')
  const [includeExpired, setIncludeExpired] = useState(false)
  const [checklistDismissed, setChecklistDismissed] = useState<boolean>(() => {
    if (!checklistDismissKey) return false
    try {
      return localStorage.getItem(checklistDismissKey) === '1'
    } catch {
      return false
    }
  })
  const [loading, setLoading] = useState<boolean>(
    () => !peekApiCache<DashboardSummary>('/dashboard/summary'),
  )
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const boot = await api.dashboardBootstrap()
      setSummary(boot.summary)
      setAllEvents(boot.timeline)
      setItems(boot.recent_items)
      setSubs(boot.subscriptions)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load dashboard.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const events = useMemo(() => {
    if (!allEvents) return []
    return allEvents.filter((ev) => {
      if (!includeExpired && ev.urgency === 'EXPIRED') return false
      if (typeFilter && ev.event_type !== typeFilter) return false
      return true
    })
  }, [allEvents, includeExpired, typeFilter])

  const dismissChecklist = () => {
    setChecklistDismissed(true)
    if (checklistDismissKey) {
      try {
        localStorage.setItem(checklistDismissKey, '1')
      } catch {
        // ignore storage errors
      }
    }
  }

  const checklist = summary?.onboarding
  const checklistSteps = checklist
    ? [
        { done: checklist.has_purchase, label: 'Add your first purchase', to: '/purchases/new' },
        { done: checklist.has_document, label: 'Upload an invoice or receipt', to: '/purchases/new?tab=upload' },
        { done: checklist.has_warranty, label: 'Record component warranty coverage', to: '/coverage' },
        { done: checklist.has_subscription, label: 'Track a trial or subscription', to: '/subscriptions' },
      ]
    : []
  const completedCount = checklistSteps.filter((s) => s.done).length
  const checklistDone = checklistSteps.length > 0 && completedCount === checklistSteps.length
  const showChecklist = Boolean(checklist && !checklistDone && !checklistDismissed)

  const chargingSoon = (subs ?? []).filter(
    (sub) =>
      sub.high_risk_trial ||
      ((sub.status === 'trial_active' || sub.status === 'paid_active') &&
        sub.hours_until_charge != null &&
        sub.hours_until_charge >= 0 &&
        sub.hours_until_charge <= 72),
  )

  return (
    <div className="space-y-5">
      {/* 1. Header */}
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

      {/* 2. Four clickable KPI cards */}
      <section aria-label="Key protection metrics" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          to="/coverage"
          style={{ boxShadow: 'var(--card-highlight)' }}
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Returns Closing Soon</span>
            <RotateCcw className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 text-[24px] font-semibold leading-none text-[var(--ink-primary)] sm:text-[26px]">
            {summary ? (
              summary.returns_closing_soon
            ) : (
              <span className="cg-skeleton inline-block h-6 w-8 rounded align-top" aria-hidden="true" />
            )}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            Closing within 15 days
          </p>
        </Link>

        <Link
          to="/coverage"
          style={{ boxShadow: 'var(--card-highlight)' }}
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Active Warranties</span>
            <ShieldCheck className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 text-[24px] font-semibold leading-none text-[var(--ink-primary)] sm:text-[26px]">
            {summary ? (
              summary.warranties_active
            ) : (
              <span className="cg-skeleton inline-block h-6 w-8 rounded align-top" aria-hidden="true" />
            )}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            Current coverage records
          </p>
        </Link>

        <Link
          to="/subscriptions"
          style={{ boxShadow: 'var(--card-highlight)' }}
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Trials Charging Soon</span>
            <Clock className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 text-[24px] font-semibold leading-none text-[var(--ink-primary)] sm:text-[26px]">
            {summary ? (
              summary.trials_charging_soon
            ) : (
              <span className="cg-skeleton inline-block h-6 w-8 rounded align-top" aria-hidden="true" />
            )}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            Due within 72 hours
          </p>
        </Link>

        <Link
          to="/subscriptions"
          style={{ boxShadow: 'var(--card-highlight)' }}
          className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors duration-150 hover:border-[var(--accent-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[var(--ink-secondary)]">Trial Amount at Risk</span>
            <Repeat className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="font-mono-data mt-2.5 break-words text-[24px] font-semibold leading-none text-[var(--ink-primary)] sm:text-[26px]">
            {summary ? (
              formatPaise(summary.trial_amount_at_risk_paise, currency)
            ) : (
              <span className="cg-skeleton inline-block h-6 w-12 rounded align-top" aria-hidden="true" />
            )}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
            Trials renewing in 72 hours
          </p>
        </Link>
      </section>

      {/* 3. Main 2-column workspace: 65% Left / 35% Right above the fold */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
        {/* Left Column: Deadline Timeline + Recent Purchases */}
        <div className="min-w-0 space-y-5">
          <section className="min-w-0" aria-labelledby="timeline-heading">
            <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <h2 id="timeline-heading" className="text-[16px] font-semibold text-[var(--ink-primary)]">
                Deadline Timeline
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="flex max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
                  role="group"
                  aria-label="Filter timeline by type"
                >
                  {TYPE_FILTERS.map((f) => (
                    <button
                      key={f.label}
                      type="button"
                      onClick={() => setTypeFilter(f.value)}
                      className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors duration-150 ${
                        typeFilter === f.value
                          ? 'border-[var(--border-tab-active)] bg-[var(--bg-tab-active)] text-[var(--ink-tab-active)]'
                          : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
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

            {loading && !allEvents ? (
              <Card className="p-4">
                <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading">
                  <div className="flex items-center justify-between gap-4">
                    <div className="cg-skeleton h-3.5 w-2/5 max-w-[180px] rounded" />
                    <div className="cg-skeleton h-5 w-14 shrink-0 rounded-md" />
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="cg-skeleton h-3 w-3/5 max-w-[260px] rounded" />
                    <div className="cg-skeleton h-5 w-14 shrink-0 rounded-md" />
                  </div>
                </div>
              </Card>
            ) : events.length === 0 ? (
              <Card className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <CalendarClock
                  className="h-7 w-7 text-[var(--ink-muted)]"
                  strokeWidth={1.4}
                  aria-hidden="true"
                />
                <p className="mt-2.5 text-[14px] text-[var(--ink-secondary)]">
                  No upcoming deadlines yet.
                </p>
                <Link
                  to="/purchases/new"
                  className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3.5 text-[13px] font-medium text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  <span>Add purchase</span>
                </Link>
              </Card>
            ) : (
              <Card className="overflow-hidden">
                <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                  {events.map((ev) => (
                    <li key={`${ev.event_type}-${ev.target_id}`}>
                      <Link
                        to={ev.action_url}
                        className="flex flex-col gap-2 px-4 py-3 transition-colors duration-150 hover:bg-[var(--bg-subtle)] sm:flex-row sm:items-center sm:justify-between"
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
                        <div className="flex shrink-0 flex-wrap items-center gap-2.5 sm:gap-3">
                          {ev.amount_paise != null ? (
                            <span className="font-mono-data text-[13px] text-[var(--ink-secondary)]">
                              {formatPaise(ev.amount_paise, currency)}
                            </span>
                          ) : null}
                          <span className="font-mono-data text-[12px] text-[var(--ink-secondary)] sm:min-w-[68px] sm:text-right">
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

          <section aria-labelledby="recent-heading">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 id="recent-heading" className="text-[16px] font-semibold text-[var(--ink-primary)]">
                Recent Purchases
              </h2>
              <Link
                to="/purchases"
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
              >
                <span>View all</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
            <Card className="overflow-hidden">
              {loading && !items ? (
                <div className="px-4 py-3.5" role="status" aria-busy="true" aria-label="Loading">
                  <div className="cg-skeleton h-3.5 w-1/3 max-w-[160px] rounded" />
                </div>
              ) : !items || items.length === 0 ? (
                <p className="px-4 py-3.5 text-[13px] text-[var(--ink-muted)]">
                  No purchases recorded yet.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                  {items.slice(0, 4).map((item) => {
                    const ws = itemWarrantySummary(item)
                    return (
                      <li key={item.id}>
                        <Link
                          to={`/purchases/${item.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors duration-150 hover:bg-[var(--bg-subtle)] min-[400px]:flex-nowrap min-[400px]:gap-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                              {item.name}
                            </p>
                            <p className="truncate text-[12px] text-[var(--ink-muted)]">
                              {item.merchant || item.brand || 'Manual'} · {formatDate(item.purchase_date)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2.5">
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
        </div>

        {/* Right Column (Action Rail): Setup checklist + Charging within 72 hours */}
        <aside className="min-w-0 space-y-5">
          {loading && !summary && !checklistDismissed ? (
            <Card className="p-4">
              <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading checklist">
                <div className="space-y-1.5">
                  <div className="cg-skeleton h-3.5 w-28 rounded" />
                  <div className="cg-skeleton h-2.5 w-20 rounded" />
                </div>
                <div className="cg-skeleton h-1.5 w-full rounded-full" />
                <div className="space-y-2.5 pt-0.5">
                  <div className="cg-skeleton h-3.5 w-4/5 rounded" />
                  <div className="cg-skeleton h-3.5 w-3/4 rounded" />
                  <div className="cg-skeleton h-3.5 w-5/6 rounded" />
                  <div className="cg-skeleton h-3.5 w-2/3 rounded" />
                </div>
              </div>
            </Card>
          ) : showChecklist ? (
            <Card className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">
                    Setup checklist
                  </h2>
                  <p className="font-mono-data mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    {completedCount} of 4 completed
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissChecklist}
                  aria-label="Dismiss setup checklist"
                  className="rounded-md p-1 text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                </button>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
                <div
                  className="cg-progress-fill bg-[var(--accent)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{ transform: `scaleX(${completedCount / 4})` }}
                />
              </div>
              <ul className="mt-3 space-y-2 text-[13px]">
                {checklistSteps.map((step) => (
                  <li key={step.label}>
                    <Link
                      to={step.to}
                      className="flex items-center gap-2.5 rounded-md px-1 py-0.5 text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                    >
                      {step.done ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[var(--accent)]"
                          strokeWidth={1.7}
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="h-4 w-4 shrink-0 text-[var(--ink-muted)]"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      )}
                      <span className={step.done ? 'line-through text-[var(--ink-muted)]' : ''}>
                        {step.label}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">
                Charging within 72 hours
              </h2>
              <Link
                to="/subscriptions"
                className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
              >
                Manage
              </Link>
            </div>
            {loading && !subs ? (
              <div className="mt-2.5" role="status" aria-busy="true" aria-label="Loading charges">
                <div className="cg-skeleton h-3.5 w-2/3 rounded" />
              </div>
            ) : chargingSoon.length === 0 ? (
              <p className="mt-2.5 text-[13px] text-[var(--ink-muted)]">
                No charges due in the next 72 hours.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--border-subtle)]" role="list">
                {chargingSoon.map((sub) => (
                  <li key={sub.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-[var(--ink-primary)]">
                        {sub.high_risk_trial ? (
                          <AlertCircle
                            className="h-3.5 w-3.5 shrink-0 text-[var(--crit-ink)]"
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="truncate">{sub.service_name}</span>
                      </p>
                      <p className="font-mono-data text-[11px] text-[var(--ink-muted)]">
                        {formatChargeEta(sub)}
                        {sub.status === 'trial_active' ? ' · Trial' : ''}
                      </p>
                    </div>
                    <span className="font-mono-data shrink-0 text-[13px] font-medium text-[var(--ink-primary)]">
                      {formatPaise(sub.renewal_amount_paise, sub.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>
    </div>
  )
}
