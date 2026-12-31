import { useEffect, useState } from 'react'
import { BarChart3 } from '../components/icons'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, ApiError } from '../api/client'
import type {
  InsightsOverview,
  InsightsSpending,
  InsightsWarranties,
  ProtectionOverview,
} from '../api/types'
import { useAuth } from '../app/AuthContext'
import { ProtectionAnalyticsSection } from '../components/ProtectionAnalytics'
import { Card, NoticeBanner, PageHeader, SkeletonRows, Tag } from '../components/ui'
import { formatPaise } from '../lib/format'

export function InsightsPage() {
  const { user } = useAuth()
  const currency = user?.default_currency || 'INR'
  const [overview, setOverview] = useState<InsightsOverview | null>(null)
  const [protection, setProtection] = useState<ProtectionOverview | null>(null)
  const [spending, setSpending] = useState<InsightsSpending | null>(null)
  const [warranties, setWarranties] = useState<InsightsWarranties | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([
      api.insightsOverview(),
      api.insightsSpending(),
      api.insightsWarranties(),
      api.protectionOverview().catch(() => null),
    ])
      .then(([ov, sp, wt, prot]) => {
        if (!active) return
        setOverview(ov)
        setSpending(sp)
        setWarranties(wt)
        setProtection(prot)
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Could not load insights.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  if (loading) {
    return (
      <div className="space-y-5">
        <PageHeader title="Insights" subtitle="Coverage health, weekly alerts, and spending trends." />
        <SkeletonRows count={4} />
      </div>
    )
  }

  const maxCat = Math.max(1, ...(spending?.by_category.map((c) => c.amount_paise) || [1]))

  return (
    <div className="space-y-5">
      <PageHeader
        title="Insights"
        subtitle="Coverage health, weekly alerts, and spending trends."
      />

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      <ProtectionAnalyticsSection overview={protection} loading={loading} currency={currency} />

      {overview && overview.total_purchases === 0 && overview.active_subscriptions === 0 ? (
        <Card className="flex flex-col items-center justify-center px-6 py-7 text-center">
          <BarChart3 className="h-7 w-7 text-[var(--ink-muted)]" strokeWidth={1.3} aria-hidden="true" />
          <h3 className="mt-2.5 text-[0.9375rem] font-medium text-[var(--ink-primary)]">
            No spending data yet
          </h3>
          <p className="mt-1 max-w-md text-[0.8125rem] text-[var(--ink-muted)]">
            Add purchases and subscriptions to see monthly spending, category totals, and warranty coverage.
          </p>
        </Card>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4" aria-label="Insights KPIs">
            <Card className="min-w-0 p-4 sm:p-5">
              <p className="text-[0.8125rem] text-[var(--ink-secondary)]">Total purchase value</p>
              <p className="font-mono-data mt-2 break-words text-[1.375rem] font-medium leading-none text-[var(--ink-primary)] sm:text-[1.625rem]">
                {formatPaise(overview?.total_purchase_paise, currency)}
              </p>
              <p className="mt-2 text-[0.75rem] text-[var(--ink-muted)]">{overview?.total_purchases ?? 0} active item(s)</p>
            </Card>
            <Card className="min-w-0 p-4 sm:p-5">
              <p className="text-[0.8125rem] text-[var(--ink-secondary)]">Past 12 months</p>
              <p className="font-mono-data mt-2 break-words text-[1.375rem] font-medium leading-none text-[var(--ink-primary)] sm:text-[1.625rem]">
                {formatPaise(overview?.annual_purchase_paise, currency)}
              </p>
              <p className="mt-2 text-[0.75rem] text-[var(--ink-muted)]">
                {formatPaise(overview?.monthly_purchase_paise, currency)} in last 30d
              </p>
            </Card>
            <Card className="min-w-0 p-4 sm:p-5">
              <p className="text-[0.8125rem] text-[var(--ink-secondary)]">Active warranties</p>
              <p className="font-mono-data mt-2 text-[1.375rem] font-medium leading-none text-[var(--ink-primary)] sm:text-[1.625rem]">
                {overview?.active_warranties ?? 0}
              </p>
              <p className="mt-2 text-[0.75rem] text-[var(--ink-muted)]">
                {overview?.expiring_warranties_30d ?? 0} expiring in 30d
              </p>
            </Card>
            <Card className="min-w-0 p-4 sm:p-5">
              <p className="text-[0.8125rem] text-[var(--ink-secondary)]">Est. annual plans</p>
              <p className="font-mono-data mt-2 break-words text-[1.375rem] font-medium leading-none text-[var(--ink-primary)] sm:text-[1.625rem]">
                {formatPaise(overview?.annual_subscription_paise, currency)}
              </p>
              <p className="mt-2 text-[0.75rem] text-[var(--ink-muted)]">
                {formatPaise(overview?.upcoming_subscription_30d_paise, currency)} due in 30d
              </p>
            </Card>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Primary chart: monthly spending */}
            <Card className="min-w-0 p-4 sm:p-5 lg:col-span-8">
              <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">Monthly purchase spending</h2>
              <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Values in {currency} from saved purchase records.</p>
              <div className="mt-4 h-[220px] w-full sm:h-[280px]">
                {spending && spending.monthly_spending.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={spending.monthly_spending} margin={{ left: -12, right: 8, top: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                      <XAxis dataKey="month" interval="preserveStartEnd" tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} axisLine={false} tickLine={false} />
                      <YAxis width={52} tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        cursor={{ fill: 'var(--bg-subtle)' }}
                        formatter={(value) => [formatPaise(Math.round(Number(value ?? 0) * 100), currency), 'Spending']}
                        contentStyle={{
                          borderRadius: 2,
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--ink-primary)',
                          fontSize: 13,
                        }}
                      />
                      <Bar dataKey="amount_rupees" fill="var(--accent)" radius={[0, 0, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="pt-12 text-center text-[0.8125rem] text-[var(--ink-muted)]">No dated purchases to chart.</p>
                )}
              </div>
            </Card>

            {/* Category breakdown list with thin bars (visual variety) */}
            <Card className="p-5 lg:col-span-4 space-y-4">
              <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">Spending by category</h2>
              {spending && spending.by_category.length > 0 ? (
                <ul className="space-y-3" role="list">
                  {spending.by_category.map((c) => {
                    const pct = Math.max(4, Math.round((c.amount_paise / maxCat) * 100))
                    return (
                      <li key={c.category} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[0.8125rem]">
                          <span className="truncate text-[var(--ink-primary)]">{c.category}</span>
                          <span className="font-mono-data shrink-0 text-[var(--ink-secondary)]">
                            {formatPaise(c.amount_paise, currency)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--bg-subtle)]">
                          <div
                            className="cg-progress-fill bg-[var(--accent)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                            style={{ transform: `scaleX(${pct / 100})` }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">No categories recorded.</p>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="p-5 space-y-3">
              <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">Warranty overview</h2>
              {warranties ? (
                <dl className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-[0.8125rem]">
                  {Object.entries(warranties.status_counts).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[var(--ink-secondary)] capitalize">{k.replace('_', ' ')}</dt>
                      <dd className="font-mono-data font-medium text-[var(--ink-primary)]">{v}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </Card>

            <Card className="p-5 space-y-3">
              <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">Active subscriptions breakdown</h2>
              {spending && spending.subscriptions.length > 0 ? (
                <ul className="divide-y divide-[var(--border-subtle)] text-[0.8125rem]" role="list">
                  {spending.subscriptions.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--ink-primary)]">{s.service_name}</p>
                        <div className="mt-0.5 flex gap-1.5">
                          <Tag>{s.billing_cycle}</Tag>
                          <Tag>{s.status === 'trial_active' ? 'Trial' : 'Paid'}</Tag>
                        </div>
                      </div>
                      <span className="font-mono-data shrink-0 text-[var(--ink-primary)]">
                        {formatPaise(s.renewal_amount_paise, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">No active subscriptions or trials.</p>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
