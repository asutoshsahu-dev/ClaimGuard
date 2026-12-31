import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, Plus, RotateCcw, Search, ShieldCheck } from '../components/icons'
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

const WARRANTY_STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'expiring_soon', label: 'Expiring soon' },
  { value: 'expired', label: 'Expired' },
  { value: 'claimed', label: 'Claimed' },
  { value: 'void', label: 'Void' },
]

const RETURN_STATUS_OPTIONS = [
  { value: 'not_started', label: 'Not started' },
  { value: 'eligible', label: 'Eligible per policy' },
  { value: 'return_requested', label: 'Return requested' },
  { value: 'returned', label: 'Returned' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'deadline_passed', label: 'Deadline passed' },
  { value: 'needs_verification', label: 'Needs verification' },
]

const RETURN_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...RETURN_STATUS_OPTIONS,
]

function StatusDropdown({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string }>
  onChange: (next: string) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const activeOption = options.find((o) => o.value === value) || options[0]

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative w-full shrink-0 sm:w-[176px]">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 text-[0.8125rem] text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] cursor-pointer"
      >
        <span className="truncate">{activeOption.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] `}
          strokeWidth={1.7}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-label={label}
          className="cg-fade-up absolute right-0 z-30 mt-1.5 w-full overflow-hidden rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1"
        >
          {options.map((opt) => {
            const selected = opt.value === value
            return (
              <li key={opt.value || 'all'} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(opt.value)
                    setOpen(false)
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[0.8125rem] transition-colors duration-100 cursor-pointer ${
                    selected
                      ? 'bg-[var(--bg-subtle)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {selected ? (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

export function ReturnsWarrantiesPage() {
  const [tab, setTab] = useState<'warranties' | 'returns'>('warranties')
  const [warrantyStatus, setWarrantyStatus] = useState('')
  const [returnStatus, setReturnStatus] = useState('')
  const [query, setQuery] = useState('')
  const [allWarranties, setAllWarranties] = useState<WarrantyListEntry[]>([])
  const [allReturns, setAllReturns] = useState<ReturnEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [w, r] = await Promise.all([api.listWarranties(), api.listReturns()])
      setAllWarranties(w)
      setAllReturns(r)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load coverage records.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const normalizedQuery = query.trim().toLowerCase()

  const filteredWarranties = useMemo(() => {
    return allWarranties.filter((w) => {
      if (warrantyStatus && w.status !== warrantyStatus) return false
      if (normalizedQuery) {
        const hay = `${w.item_name} ${w.part_name} ${w.coverage_type} ${w.provider || ''}`.toLowerCase()
        if (!hay.includes(normalizedQuery)) return false
      }
      return true
    })
  }, [allWarranties, warrantyStatus, normalizedQuery])

  const filteredReturns = useMemo(() => {
    return allReturns.filter((r) => {
      if (returnStatus && r.return_status !== returnStatus) return false
      if (normalizedQuery) {
        const hay = `${r.item_name} ${r.merchant || ''} ${r.return_policy_type}`.toLowerCase()
        if (!hay.includes(normalizedQuery)) return false
      }
      return true
    })
  }, [allReturns, returnStatus, normalizedQuery])

  const hasActiveFilter =
    tab === 'warranties'
      ? Boolean(warrantyStatus || normalizedQuery)
      : Boolean(returnStatus || normalizedQuery)

  const clearFilters = () => {
    setQuery('')
    if (tab === 'warranties') setWarrantyStatus('')
    else setReturnStatus('')
  }

  const handleReturnStatus = async (itemId: string, newStatus: string) => {
    try {
      await api.updateReturn(itemId, { return_status: newStatus })
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update return status.')
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Returns & Warranties"
        subtitle="Track component warranties and return deadlines."
        actions={
          <Link
            to="/purchases/new"
            className="inline-flex h-9 items-center gap-2 rounded-[2px] bg-[var(--btn-primary-bg)] px-3.5 text-[0.8125rem] font-medium text-[var(--btn-primary-ink)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)]"
          >
            <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
            <span>Add purchase</span>
          </Link>
        }
      />

      {/* Single horizontal toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex w-full max-w-full overflow-x-auto rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:w-auto"
          role="tablist"
          aria-label="Coverage view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'warranties'}
            onClick={() => setTab('warranties')}
            className={`flex-1 rounded-[2px] px-3.5 py-1.5 text-[0.8125rem] font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 sm:flex-none ${
              tab === 'warranties'
                ? 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                : 'border border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Warranties ({allWarranties.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'returns'}
            onClick={() => setTab('returns')}
            className={`flex-1 rounded-[2px] px-3.5 py-1.5 text-[0.8125rem] font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 sm:flex-none ${
              tab === 'returns'
                ? 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                : 'border border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Return windows ({allReturns.length})
          </button>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-[210px] sm:flex-none">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                tab === 'warranties' ? 'Search product or part...' : 'Search product or seller...'
              }
              aria-label={tab === 'warranties' ? 'Search warranties' : 'Search return windows'}
              className="h-9 w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-input)] pl-8 pr-3 text-[0.8125rem] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors duration-150 focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          {tab === 'warranties' ? (
            <StatusDropdown
              label="Filter warranties by status"
              value={warrantyStatus}
              options={WARRANTY_STATUS_OPTIONS}
              onChange={setWarrantyStatus}
            />
          ) : (
            <StatusDropdown
              label="Filter return windows by status"
              value={returnStatus}
              options={RETURN_FILTER_OPTIONS}
              onChange={setReturnStatus}
            />
          )}
        </div>
      </div>

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {loading ? (
        <SkeletonRows count={4} />
      ) : tab === 'warranties' ? (
        filteredWarranties.length === 0 ? (
          allWarranties.length === 0 || !hasActiveFilter ? (
            <EmptyState
              icon={<ShieldCheck className="h-8 w-8" strokeWidth={1.3} />}
              title="No warranties tracked yet"
              description="Add a purchase to track component warranties and expiry dates."
              action={
                <Link
                  to="/purchases/new"
                  className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3.5 text-[0.8125rem] font-medium text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                  <span>Add purchase</span>
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={<ShieldCheck className="h-8 w-8" strokeWidth={1.3} />}
              title="No warranties match"
              description="Try adjusting your search or status filter."
              action={
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-[0.8125rem] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              }
            />
          )
        ) : (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-[var(--border-subtle)]" role="list">
              {filteredWarranties.map((w) => (
                <li
                  key={w.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/purchases/${w.item_id}`}
                        className="text-[0.875rem] font-medium text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline"
                      >
                        {w.item_name}: {w.part_name}
                      </Link>
                      <Tag>{w.coverage_type}</Tag>
                      <Tag>{w.source_type.replace('_', ' ')}</Tag>
                    </div>
                    <p className="font-mono-data mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                      {formatDate(w.coverage_start_date)} to {formatDate(w.expires_on)} ·{' '}
                      {w.days_remaining >= 0
                        ? `${w.days_remaining}d left`
                        : `${Math.abs(w.days_remaining)}d ago`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <UrgencyBadge urgency={covUrgency(w.days_remaining, w.status)} />
                    <Link
                      to={`/purchases/${w.item_id}/claim-pack`}
                      className="inline-flex h-8 items-center rounded-[2px] border border-[var(--border-strong)] px-3 text-[0.75rem] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Claim pack
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )
      ) : filteredReturns.length === 0 ? (
        allReturns.length === 0 || !hasActiveFilter ? (
          <EmptyState
            icon={<RotateCcw className="h-8 w-8" strokeWidth={1.3} />}
            title="No return deadlines yet"
            description="Add a return deadline on any purchase to track it here."
            action={
              <Link
                to="/purchases/new"
                className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3.5 text-[0.8125rem] font-medium text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                <span>Add purchase</span>
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={<RotateCcw className="h-8 w-8" strokeWidth={1.3} />}
            title="No return windows match"
            description="Try adjusting your search or status filter."
            action={
              <button
                type="button"
                onClick={clearFilters}
                className="text-[0.8125rem] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            }
          />
        )
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-[var(--border-subtle)]" role="list">
            {filteredReturns.map((r) => (
              <li
                key={r.item_id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/purchases/${r.item_id}`}
                      className="text-[0.875rem] font-medium text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline"
                    >
                      {r.item_name}
                    </Link>
                    <Tag>{r.return_policy_type}</Tag>
                  </div>
                  <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                    {r.merchant || 'Merchant not set'} · Deadline {formatDate(r.return_deadline_date)} ·{' '}
                    {r.days_remaining >= 0 ? `${r.days_remaining}d left` : `${Math.abs(r.days_remaining)}d ago`}
                    {r.price_paise != null ? ` · ${formatPaise(r.price_paise, r.currency)}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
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
                    compact
                    aria-label={`Return status for ${r.item_name}`}
                    value={r.return_status}
                    onChange={(e) => void handleReturnStatus(r.item_id, e.target.value)}
                    className="h-9 w-full min-[420px]:h-8 min-[420px]:w-[160px]"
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
