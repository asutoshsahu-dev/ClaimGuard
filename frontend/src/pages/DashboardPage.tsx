import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Circle, Plus, Upload } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { DashboardSummary, Item, Subscription, TimelineEvent } from '../api/types'
import {
  Button,
  Card,
  EmptyState,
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

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [subs, setSubs] = useState<Subscription[]>([])
  const [typeFilter, setTypeFilter] = useState('')
  const [includeExpired, setIncludeExpired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, t, i, sub] = await Promise.all([
        api.summary(),
        api.timeline({ includeExpired, eventType: typeFilter || undefined }),
        api.listItems({ pageSize: 5 }),
        api.listSubscriptions(),
      ])
      setSummary(s)
      setEvents(t)
      setItems(i.data)
      setSubs(sub)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load dashboard.')
    } finally {
      setLoading(false)
    }
  }, [includeExpired, typeFilter])

  useEffect(() => {
    void load()
  }, [load])

  const highRiskTrials = subs.filter((s) => s.high_risk_trial)
  const checklist = summary?.onboarding
  const checklistDone =
    checklist &&
    checklist.has_purchase &&
    checklist.has_document &&
    checklist.has_warranty &&
    checklist.has_subscription

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        subtitle="Prioritized return deadlines, component warranties, and upcoming renewals."
        actions={
          <>
            <Link
              to="/purchases/new?tab=upload"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[14px] font-medium text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)]"
            >
              <Upload className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
              <span>Upload invoice</span>
            </Link>
            <Link
              to="/purchases/new"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 text-[14px] font-medium text-white transition-colors duration-150 hover:bg-[var(--accent-hover)]"
            >
              <Plus className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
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

      {/* Compact numbers-only KPI strip */}
      <section aria-label="Summary metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4 sm:p-5">
          <p className="text-[13px] text-[var(--ink-secondary)]">Returns closing soon</p>
          <p className="font-mono-data mt-2 text-[28px] font-medium leading-none text-[var(--ink-primary)]">
            {summary ? summary.returns_closing_soon : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">Within 15 days</p>
        </Card>
        <Card className="p-4 sm:p-5">
          <p className="text-[13px] text-[var(--ink-secondary)]">Warranties active</p>
          <p className="font-mono-data mt-2 text-[28px] font-medium leading-none text-[var(--ink-primary)]">
            {summary ? summary.warranties_active : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">Component coverages</p>
        </Card>
        <Card className="p-4 sm:p-5">
          <p className="text-[13px] text-[var(--ink-secondary)]">Trials charging soon</p>
          <p className="font-mono-data mt-2 text-[28px] font-medium leading-none text-[var(--ink-primary)]">
            {summary ? summary.trials_charging_soon : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">Next 72 hours</p>
        </Card>
        <Card className="p-4 sm:p-5">
          <p className="text-[13px] text-[var(--ink-secondary)]">Trial amount at risk</p>
          <p className="font-mono-data mt-2 text-[28px] font-medium leading-none text-[var(--ink-primary)]">
            {summary ? formatPaise(summary.trial_amount_at_risk_paise) : '—'}
          </p>
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">Estimated renewal total</p>
        </Card>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main deadline timeline */}
        <section className="min-w-0 lg:col-span-8" aria-labelledby="timeline-heading">
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="timeline-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
              Deadline timeline
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5" role="group" aria-label="Filter timeline by type">
                {TYPE_FILTERS.map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    onClick={() => setTypeFilter(f.value)}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors duration-150 ${
                      typeFilter === f.value
                        ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-subtle)]'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-transparent'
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
                <span>Show expired</span>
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
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-[14px] font-medium text-white hover:bg-[var(--accent-hover)]"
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
                          <span className="text-[14px] font-medium text-[var(--ink-primary)]">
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
                            {formatPaise(ev.amount_paise)}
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

        {/* Right rail */}
        <aside className="space-y-6 lg:col-span-4">
          {highRiskTrials.length > 0 ? (
            <section aria-labelledby="trials-risk-heading">
              <div className="mb-3 flex items-center justify-between">
                <h2 id="trials-risk-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
                  Trials charging within 72h
                </h2>
                <Link to="/subscriptions" className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline">
                  Manage
                </Link>
              </div>
              <Card className="divide-y divide-[var(--border-subtle)] border-[var(--crit-border)]">
                {highRiskTrials.map((s) => (
                  <div key={s.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium text-[var(--ink-primary)]">
                          {s.service_name}
                        </p>
                        <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                          {s.payment_method} · ~{Math.max(1, Math.round(s.hours_until_charge))}h left
                        </p>
                      </div>
                      <span className="font-mono-data text-[14px] font-medium text-[var(--crit-ink)]">
                        {formatPaise(s.renewal_amount_paise, s.currency)}
                      </span>
                    </div>
                  </div>
                ))}
              </Card>
            </section>
          ) : null}

          {checklist && !checklistDone ? (
            <section aria-labelledby="checklist-heading">
              <h2 id="checklist-heading" className="mb-3 text-[16px] font-medium text-[var(--ink-primary)]">
                Setup checklist
              </h2>
              <Card className="p-4">
                <ul className="space-y-2.5 text-[13px]">
                  {[
                    { done: checklist.has_purchase, label: 'Add your first purchase', to: '/purchases/new' },
                    { done: checklist.has_document, label: 'Upload an invoice or receipt', to: '/purchases/new?tab=upload' },
                    { done: checklist.has_warranty, label: 'Record component warranty coverage', to: '/purchases' },
                    { done: checklist.has_subscription, label: 'Track a trial or subscription', to: '/subscriptions' },
                  ].map((step) => (
                    <li key={step.label}>
                      <Link
                        to={step.to}
                        className="flex items-center gap-2.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      >
                        {step.done ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--safe-ink)]" strokeWidth={1.7} aria-hidden="true" />
                        ) : (
                          <Circle className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.5} aria-hidden="true" />
                        )}
                        <span className={step.done ? 'line-through text-[var(--ink-muted)]' : ''}>{step.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ) : null}

          <section aria-labelledby="recent-heading">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="recent-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
                Recent purchases
              </h2>
              <Link to="/purchases" className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-ink)] hover:underline">
                View all
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
            <Card className="overflow-hidden">
              {items.length === 0 ? (
                <p className="p-4 text-[13px] text-[var(--ink-muted)]">No purchases recorded yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                  {items.map((item) => (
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
                        <span className="font-mono-data shrink-0 text-[13px] text-[var(--ink-secondary)]">
                          {formatPaise(item.price_paise, item.currency)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>

          <section aria-labelledby="copilot-prompts-heading">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="copilot-prompts-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
                AI Assistant
              </h2>
              <Link to="/assistant" className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-ink)] hover:underline">
                Open chat
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
            <Card className="p-4 space-y-2">
              <p className="text-[12px] text-[var(--ink-muted)]">
                Ask grounded questions across your purchases, deadlines, and uploaded invoices.
              </p>
              {[
                'What should I take care of this week?',
                'Which warranties expire in the next 30 days?',
                'Summarize my upcoming subscription renewals.',
              ].map((prompt) => (
                <Link
                  key={prompt}
                  to={`/assistant?q=${encodeURIComponent(prompt)}`}
                  className="block rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-[13px] text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)]"
                >
                  {prompt}
                </Link>
              ))}
            </Card>
          </section>
        </aside>
      </div>
    </div>
  )
}
