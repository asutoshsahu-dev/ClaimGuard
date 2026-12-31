import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Package, Plus, Search } from '../components/icons'
import { api, ApiError } from '../api/client'
import type { PaginatedItems, SearchHit } from '../api/types'
import {
  Button,
  Card,
  EmptyState,
  Input,
  NoticeBanner,
  PageHeader,
  SkeletonRows,
  Tag,
} from '../components/ui'
import { formatDate, formatPaise } from '../lib/format'

export function PurchasesPage() {
  const [q, setQ] = useState('')
  const [includeArchived, setIncludeArchived] = useState(false)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<PaginatedItems | null>(null)
  const [docHits, setDocHits] = useState<SearchHit[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const trimmed = q.trim()
      const [res, searchRes] = await Promise.all([
        api.listItems({
          q: trimmed || undefined,
          includeArchived,
          page,
          pageSize: 15,
        }),
        trimmed.length >= 2 ? api.search(trimmed) : Promise.resolve(null),
      ])
      setResult(res)
      setDocHits(searchRes ? searchRes.hits.filter((h) => h.hit_type !== 'item') : [])
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load purchases.')
    } finally {
      setLoading(false)
    }
  }, [q, includeArchived, page])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250)
    return () => window.clearTimeout(timer)
  }, [load])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchases"
        subtitle="Search by product, merchant, invoice number, or serial number."
        actions={
          <Link
            to="/purchases/new"
            className="inline-flex h-9 items-center gap-2 rounded-[2px] bg-[var(--btn-primary-bg)] px-3.5 text-[0.875rem] font-medium text-[var(--btn-primary-ink)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)]"
          >
            <Plus className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
            <span>Add purchase</span>
          </Link>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search purchases"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
            placeholder="Search purchases"
            className="pl-9"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[0.8125rem] text-[var(--ink-secondary)]">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => {
              setIncludeArchived(e.target.checked)
              setPage(1)
            }}
            className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
          />
          <span>Include archived</span>
        </label>
      </div>

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {loading ? (
        <SkeletonRows count={5} />
      ) : !result || result.data.length === 0 ? (
        <EmptyState
          icon={<Package className="h-8 w-8" strokeWidth={1.3} />}
          title={q ? 'No matching purchases' : 'No purchases yet'}
          description={
            q
              ? 'Try searching a different merchant, invoice number, or serial number.'
              : 'Upload an invoice or add a purchase manually to track returns and warranties.'
          }
          action={
            !q ? (
              <Link
                to="/purchases/new"
                className="inline-flex h-9 items-center rounded-[2px] bg-[var(--btn-primary-bg)] px-4 text-[0.875rem] font-medium text-[var(--btn-primary-ink)] hover:bg-[var(--btn-primary-hover)]"
              >
                Add purchase
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <Card className="overflow-hidden">
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[0.8125rem]">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[0.75rem] text-[var(--ink-secondary)]">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Product</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Merchant</th>
                    <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium">Invoice #</th>
                    <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium">Purchased</th>
                    <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium">Coverages</th>
                    <th scope="col" className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {result.data.map((item) => (
                    <tr key={item.id} className="hover:bg-[var(--bg-subtle)] transition-colors duration-150">
                      <td className="px-4 py-3">
                        <Link
                          to={`/purchases/${item.id}`}
                          className="font-medium text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline"
                        >
                          {item.name}
                        </Link>
                        {item.archived_at ? (
                          <span className="ml-2">
                            <Tag>Archived</Tag>
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-[var(--ink-secondary)]">
                        {item.merchant || item.brand || '-'}
                      </td>
                      <td className="font-mono-data whitespace-nowrap px-4 py-3 text-[0.75rem] text-[var(--ink-secondary)]">
                        {item.invoice_number || '-'}
                      </td>
                      <td className="font-mono-data whitespace-nowrap px-4 py-3 text-[0.75rem] text-[var(--ink-secondary)]">
                        {formatDate(item.purchase_date)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Tag mono>{item.coverages.length}</Tag>
                      </td>
                      <td className="font-mono-data whitespace-nowrap px-4 py-3 text-right text-[var(--ink-primary)]">
                        {formatPaise(item.price_paise, item.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked list */}
            <ul className="divide-y divide-[var(--border-subtle)] md:hidden" role="list">
              {result.data.map((item) => (
                <li key={item.id}>
                  <Link
                    to={`/purchases/${item.id}`}
                    className="block px-4 py-3.5 hover:bg-[var(--bg-subtle)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-medium text-[var(--ink-primary)]">{item.name}</p>
                      <span className="font-mono-data shrink-0 text-[0.8125rem] text-[var(--ink-primary)]">
                        {formatPaise(item.price_paise, item.currency)}
                      </span>
                    </div>
                    <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                      {item.merchant || item.brand || 'Manual'} · {formatDate(item.purchase_date)}
                      {item.invoice_number ? ` · ${item.invoice_number}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Tag mono>{item.coverages.length} {item.coverages.length === 1 ? 'warranty' : 'warranties'}</Tag>
                      {item.archived_at ? <Tag>Archived</Tag> : null}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>

          {result.total_pages > 1 ? (
            <div className="flex items-center justify-between text-[0.8125rem] text-[var(--ink-secondary)]">
              <span className="font-mono-data">
                Page {result.page} of {result.total_pages} ({result.total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= result.total_pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}

      {docHits.length > 0 ? (
        <section aria-labelledby="doc-matches-heading" className="space-y-3">
          <h2 id="doc-matches-heading" className="text-[1rem] font-medium text-[var(--ink-primary)]">
            Matches inside documents ({docHits.length})
          </h2>
          <Card className="overflow-hidden">
            <ul className="divide-y divide-[var(--border-subtle)]" role="list">
              {docHits.map((hit) => (
                <li key={`${hit.hit_type}-${hit.id}`}>
                  <Link
                    to={hit.action_url}
                    className="block px-4 py-3 transition-colors duration-150 hover:bg-[var(--bg-subtle)]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[0.875rem] font-medium text-[var(--ink-primary)]">
                        {hit.title}
                      </span>
                      {hit.page_number ? <Tag mono>p.{hit.page_number}</Tag> : null}
                      <Tag>{hit.hit_type === 'chunk' ? 'Document text' : 'File'}</Tag>
                    </div>
                    <p className="mt-1 text-[0.8125rem] text-[var(--ink-secondary)]">{hit.snippet}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}
    </div>
  )
}
