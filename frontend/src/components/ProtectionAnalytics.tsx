import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Clock,
  FileWarning,
  Plus,
  ShieldCheck,
  Upload,
} from './icons'
import type { ProtectionOverview } from '../api/types'
import { Card, SkeletonRows, Tag } from './ui'
import { formatPaise } from '../lib/format'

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
          strokeLinecap="butt"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className="font-mono-data text-[1.625rem] font-semibold leading-none"
          style={{ color: strokeColor }}
        >
          {clamped}
        </span>
        <span className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">/100</span>
      </div>
    </div>
  )
}

export function ProtectionAnalyticsSection({
  overview,
  loading,
  currency,
}: {
  overview: ProtectionOverview | null
  loading: boolean
  currency: string
}) {
  const score = overview?.protection_score
  const report = overview?.weekly_report

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      {/* Purchase Protection Score */}
      <Card className="flex flex-col gap-4 p-5 lg:col-span-7">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[1rem] font-semibold text-[var(--ink-primary)]">
              Purchase Protection Score
            </h2>
            {score ? (
              score.status === 'setup' ? (
                <span className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                  Setup
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-[2px] bg-[var(--accent-soft)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--accent-ink)]">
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
            <div className="mt-5 space-y-4">
              <div className="rounded-[2px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] p-5 text-center">
                <ShieldCheck
                  className="mx-auto h-7 w-7 text-[var(--ink-muted)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h3 className="mt-2.5 text-[0.9375rem] font-semibold text-[var(--ink-primary)]">
                  Set up your protection score
                </h3>
                <p className="mx-auto mt-1 max-w-md text-[0.8125rem] text-[var(--ink-secondary)]">
                  Track your first purchase to calculate your score.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Link
                    to="/purchases/new?tab=upload"
                    className="inline-flex h-9 items-center gap-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3.5 text-[0.8125rem] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                    Upload invoice
                  </Link>
                  <Link
                    to="/purchases/new"
                    className="inline-flex h-9 items-center gap-2 rounded-[2px] border border-[var(--border-subtle)] bg-transparent px-3.5 text-[0.8125rem] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add purchase
                  </Link>
                </div>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {score.breakdown.map((metric) => (
                  <div
                    key={metric.key}
                    className="flex items-center justify-between gap-3 py-2 text-[0.8125rem]"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--ink-primary)]">{metric.label}</span>
                      <span className="ml-2 text-[0.6875rem] text-[var(--ink-muted)]">
                        {metric.weight}% weight
                      </span>
                      <p className="text-[0.6875rem] text-[var(--ink-muted)]">{metric.detail}</p>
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
                    const barColor = isNa
                      ? 'var(--ring-track)'
                      : metric.score! >= 70
                        ? 'var(--accent)'
                        : metric.score! >= 40
                          ? 'var(--ring-warn)'
                          : 'var(--crit-ink)'
                    return (
                      <div key={metric.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[0.8125rem]">
                          <span className="min-w-0 truncate font-medium text-[var(--ink-primary)]">
                            {metric.label}
                            <span className="ml-1.5 text-[0.6875rem] font-normal text-[var(--ink-muted)]">
                              ({metric.weight}%)
                            </span>
                          </span>
                          <span className="font-mono-data shrink-0 font-medium text-[var(--ink-primary)]">
                            {isNa ? 'N/A' : metric.score}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-[2px] bg-[var(--ring-track)]">
                          {!isNa ? (
                            <div
                              className="cg-progress-fill transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                              style={{
                                transform: `scaleX(${Math.max(metric.score! > 0 ? 4 : 0, metric.score!) / 100})`,
                                backgroundColor: barColor,
                              }}
                            />
                          ) : null}
                        </div>
                        <p className="text-[0.6875rem] text-[var(--ink-muted)]">{metric.detail}</p>
                      </div>
                    )
                  })}
                </div>
              </div>

              <details className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[0.75rem] text-[var(--ink-secondary)]">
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
          <div className="rounded-[2px] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[0.8125rem] font-semibold text-[var(--accent-ink)]">
                {score.narrative_source === 'ai'
                  ? 'AI-generated recommendation'
                  : 'Rule-based recommendation'}
              </p>
              <Tag tone="accent">
                {score.narrative_source === 'ai' ? 'Generated insight' : 'Deterministic'}
              </Tag>
            </div>
            <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--ink-primary)]">
              {score.recommendations}
            </p>
          </div>
        ) : null}
      </Card>

      {/* Weekly Protection Report */}
      <Card className="flex flex-col gap-4 p-5 lg:col-span-5">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[1rem] font-semibold text-[var(--ink-primary)]">
                Weekly Protection Report
              </h2>
              {report ? (
                <p className="mt-0.5 inline-flex items-center gap-1 text-[0.75rem] text-[var(--ink-muted)]">
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  {report.range_label}
                </p>
              ) : null}
            </div>
            {report ? (
              !report.has_records ? (
                <span className="inline-flex shrink-0 items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                  Onboarding
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-[2px] bg-[var(--accent-soft)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--accent-ink)]">
                  {report.narrative_source === 'ai' ? 'AI' : 'Summary'}
                </span>
              )
            ) : null}
          </div>

          {loading || !report ? (
            <SkeletonRows count={3} />
          ) : !report.has_records ? (
            <div className="rounded-[2px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] p-5 text-center">
              <CalendarClock
                className="mx-auto h-7 w-7 text-[var(--ink-muted)]"
                strokeWidth={1.4}
                aria-hidden="true"
              />
              <h3 className="mt-2.5 text-[0.875rem] font-semibold text-[var(--ink-primary)]">
                No activity this week
              </h3>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[var(--ink-secondary)]">
                Upload an invoice or add a subscription to see weekly alerts.
              </p>
              <div className="mt-4 flex justify-center">
                <Link
                  to="/subscriptions"
                  className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3 text-[0.75rem] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Add subscription
                </Link>
              </div>
            </div>
          ) : (
            <>
              <dl className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink-secondary)]">
                    <Clock className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
                    <span>Due in 7 days</span>
                  </dt>
                  <dd className="font-mono-data text-[0.9375rem] font-semibold text-[var(--accent-ink)]">
                    {report.due_7d_count}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink-secondary)]">
                    <AlertTriangle className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
                    <span>At risk (7 days)</span>
                  </dt>
                  <dd className="font-mono-data text-[0.875rem] font-semibold text-[var(--crit-ink)]">
                    {report.at_risk_7d_paise > 0 ? formatPaise(report.at_risk_7d_paise, currency) : 'None'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink-secondary)]">
                    <FileWarning className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
                    <span>Missing docs</span>
                  </dt>
                  <dd className="font-mono-data text-[0.9375rem] font-semibold text-[var(--ink-primary)]">
                    {report.missing_docs_count}
                  </dd>
                </div>
              </dl>

              <div className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[0.75rem] text-[var(--ink-secondary)]">
                <p className="font-medium text-[var(--ink-primary)]">Verified records</p>
                <p className="mt-0.5 leading-relaxed">{report.factual_summary}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-[var(--ink-muted)]">
                  <span>Warranties expiring (30d): {report.expiring_warranties_30d}</span>
                  <span>
                    Renewals (30d):{' '}
                    {report.upcoming_sub_count_30d > 0
                      ? `${report.upcoming_sub_count_30d} (${formatPaise(report.upcoming_sub_30d_paise, currency)})`
                      : 'None'}
                  </span>
                </div>
              </div>

              <div className="rounded-[2px] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[0.8125rem] font-semibold text-[var(--accent-ink)]">
                    {report.narrative_source === 'ai' ? 'AI-generated insight' : 'Suggested next step'}
                  </p>
                  <Tag tone="accent">
                    {report.narrative_source === 'ai' ? 'Generated' : 'Rule-based'}
                  </Tag>
                </div>
                <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--ink-primary)]">
                  {report.suggestion}
                </p>
              </div>
            </>
          )}
        </div>

        <div className="border-t border-[var(--border-subtle)] pt-3">
          <Link
            to="/assistant?q=What%20should%20I%20take%20care%20of%20this%20week%3F"
            className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-[var(--accent-ink)] hover:underline"
          >
            <span>Ask Assistant for details</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </Card>
    </div>
  )
}
