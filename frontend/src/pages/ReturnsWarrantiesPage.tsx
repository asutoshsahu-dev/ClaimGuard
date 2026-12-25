import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { ReturnEntry, WarrantyListEntry } from '../api/types'
import {
  Card,
  EmptyState,
  NoticeBanner,
  PageHeader,
  Select,
  SkeletonRows,
  Tag,
  UrgencyBadge,
} from '../components/ui'
import { formatDate, formatPaise } from '../lib/format'

function covUrgency(days: number, status: string) {
  if (status === 'claimed' || status === 'void' || days < 0) return 'EXPIRED' as const
  if (days < 2) return 'CRITICAL' as const
  if (days < 15) return 'SOON' as const
  return 'SAFE' as const
}

const RETURN_STATUS_OPTIONS = [
  { value: 'not_started', label: 'Not started' },
  { value: 'eligible', label: 'Eligible per policy' },
  { value: 'return_requested', label: 'Return requested' },
  { value: 'returned', label: 'Returned' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'deadline_passed', label: 'Deadline passed' },
  { value: 'needs_verification', label: 'Needs verification' },
]

export function ReturnsWarrantiesPage() {
  const [tab, setTab] = useState<'warranties' | 'returns'>('warranties')
  const [statusFilter, setStatusFilter] = useState('')
  const [warranties, setWarranties] = useState<WarrantyListEntry[]>([])
  const [returns, setReturns] = useState<ReturnEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [w, r] = await Promise.all([
        api.listWarranties(statusFilter || undefined),
        api.listReturns(),
      ])
      setWarranties(w)
      setReturns(r)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load coverage records.')
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  const handleReturnStatus = async (itemId: string, newStatus: string) => {
    try {
      await api.updateReturn(itemId, { return_status: newStatus })
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update return status.')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Returns & Warranties"
        subtitle="Review every component warranty and active retailer return window in one place."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
          role="tablist"
          aria-label="Coverage view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'warranties'}
            onClick={() => setTab('warranties')}
            className={`rounded-md px-3.5 py-1.5 text-[13px] font-medium cursor-pointer transition-colors duration-150 ${
              tab === 'warranties'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-subtle)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-transparent'
            }`}
          >
            Warranties ({warranties.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'returns'}
            onClick={() => setTab('returns')}
            className={`rounded-md px-3.5 py-1.5 text-[13px] font-medium cursor-pointer transition-colors duration-150 ${
              tab === 'returns'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-subtle)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-transparent'
            }`}
          >
            Return windows ({returns.length})
          </button>
        </div>

        {tab === 'warranties' ? (
          <Select
            aria-label="Filter warranties by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 w-auto min-w-[160px] text-[13px]"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="expiring_soon">Expiring soon</option>
            <option value="expired">Expired</option>
            <option value="claimed">Claimed</option>
            <option value="void">Void</option>
          </Select>
        ) : null}
      </div>

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {loading ? (
        <SkeletonRows count={4} />
      ) : tab === 'warranties' ? (
        warranties.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-8 w-8" strokeWidth={1.3} />}
            title="No warranties match"
            description="Add component warranty coverage from any purchase detail page."
          />
        ) : (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-[var(--border-subtle)]" role="list">
              {warranties.map((w) => (
                <li
                  key={w.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/purchases/${w.item_id}`}
                        className="text-[14px] font-medium text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline"
                      >
                        {w.item_name} — {w.part_name}
                      </Link>
                      <Tag>{w.coverage_type}</Tag>
                      <Tag>{w.source_type.replace('_', ' ')}</Tag>
                    </div>
                    <p className="font-mono-data mt-1 text-[12px] text-[var(--ink-muted)]">
                      {formatDate(w.coverage_start_date)} to {formatDate(w.expires_on)} ·{' '}
                      {w.days_remaining >= 0
                        ? `${w.days_remaining}d left`
                        : `${Math.abs(w.days_remaining)}d ago`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <UrgencyBadge urgency={covUrgency(w.days_remaining, w.status)} />
                    <Link
                      to={`/purchases/${w.item_id}/claim-pack`}
                      className="inline-flex h-8 items-center rounded-lg border border-[var(--border-strong)] px-3 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Claim pack
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )
      ) : returns.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-8 w-8" strokeWidth={1.3} />}
          title="No return windows tracked"
          description="Set a return deadline when adding or editing a purchase."
        />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-[var(--border-subtle)]" role="list">
            {returns.map((r) => (
              <li
                key={r.item_id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/purchases/${r.item_id}`}
                      className="text-[14px] font-medium text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline"
                    >
                      {r.item_name}
                    </Link>
                    <Tag>{r.return_policy_type}</Tag>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
                    {r.merchant || 'Merchant not set'} · Deadline {formatDate(r.return_deadline_date)} ·{' '}
                    {r.days_remaining >= 0 ? `${r.days_remaining}d left` : `${Math.abs(r.days_remaining)}d ago`}
                    {r.price_paise != null ? ` · ${formatPaise(r.price_paise, r.currency)}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <UrgencyBadge
                    urgency={
                      r.return_status === 'returned' || r.return_status === 'refunded'
                        ? 'SAFE'
                        : r.days_remaining < 0
                          ? 'EXPIRED'
                          : r.days_remaining < 2
                            ? 'CRITICAL'
                            : r.days_remaining < 15
                              ? 'SOON'
                              : 'SAFE'
                    }
                  />
                  <Select
                    aria-label={`Return status for ${r.item_name}`}
                    value={r.return_status}
                    onChange={(e) => void handleReturnStatus(r.item_id, e.target.value)}
                    className="h-8 text-[12px]"
                  >
                    {RETURN_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
