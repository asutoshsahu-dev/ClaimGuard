import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, FileText, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { CoverageStatus, DocumentRecord, Item } from '../api/types'
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  NoticeBanner,
  PageHeader,
  Select,
  SkeletonRows,
  Tag,
  UrgencyBadge,
} from '../components/ui'
import { formatDate, formatPaise } from '../lib/format'

function coverageUrgency(days: number, status: string) {
  if (status === 'claimed' || status === 'void' || days < 0) return 'EXPIRED' as const
  if (days < 2) return 'CRITICAL' as const
  if (days < 15) return 'SOON' as const
  return 'SAFE' as const
}

export function PurchaseDetailPage() {
  const { itemId } = useParams<{ itemId: string }>()
  const navigate = useNavigate()
  const [item, setItem] = useState<Item | null>(null)
  const [docs, setDocs] = useState<DocumentRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Add coverage inline form
  const [addingCov, setAddingCov] = useState(false)
  const [partName, setPartName] = useState('')
  const [durationMonths, setDurationMonths] = useState('12')
  const [expiresOn, setExpiresOn] = useState('')
  const [covNotes, setCovNotes] = useState('')
  const [covSaving, setCovSaving] = useState(false)
  const [covError, setCovError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!itemId) return
    setLoading(true)
    setError(null)
    try {
      const [fetched, allDocs] = await Promise.all([api.getItem(itemId), api.listDocuments()])
      setItem(fetched)
      setDocs(allDocs.filter((d) => d.id === fetched.document_id || d.item_id === fetched.id))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Purchase not found.')
    } finally {
      setLoading(false)
    }
  }, [itemId])

  useEffect(() => {
    void load()
  }, [load])

  const handleAddCoverage = async (e: FormEvent) => {
    e.preventDefault()
    if (!item || !partName.trim()) {
      setCovError('Enter a component name.')
      return
    }
    setCovError(null)
    setCovSaving(true)
    try {
      await api.addCoverage(item.id, {
        part_name: partName.trim(),
        coverage_start_date: item.purchase_date,
        duration_months: expiresOn ? null : Number(durationMonths) || null,
        expires_on: expiresOn || null,
        source_type: 'user_entered',
        coverage_notes: covNotes.trim() || null,
      })
      setPartName('')
      setDurationMonths('12')
      setExpiresOn('')
      setCovNotes('')
      setAddingCov(false)
      await load()
    } catch (err) {
      setCovError(err instanceof ApiError ? err.message : 'Could not add coverage.')
    } finally {
      setCovSaving(false)
    }
  }

  const handleStatusChange = async (covId: string, status: CoverageStatus) => {
    try {
      await api.updateCoverage(covId, { status })
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update coverage status.')
    }
  }

  const handleDeleteCoverage = async (covId: string) => {
    try {
      await api.deleteCoverage(covId)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove coverage.')
    }
  }

  const handleArchiveToggle = async () => {
    if (!item) return
    try {
      await api.updateItem(item.id, { archived: !item.archived_at })
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update archive status.')
    }
  }

  const handleDeleteItem = async () => {
    if (!item) return
    setDeleting(true)
    try {
      await api.deleteItem(item.id)
      navigate('/purchases')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete purchase.')
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  if (loading) return <SkeletonRows count={4} />
  if (error || !item) {
    return (
      <div className="space-y-4">
        <NoticeBanner tone="danger">{error || 'Purchase not found.'}</NoticeBanner>
        <Link to="/purchases" className="text-[14px] font-medium text-[var(--accent-ink)] hover:underline">
          Back to purchases
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/purchases"
          className="inline-flex items-center gap-1.5 text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Purchases
        </Link>
      </div>

      <PageHeader
        title={item.name}
        subtitle={[item.brand, item.merchant, formatDate(item.purchase_date)].filter(Boolean).join(' · ')}
        actions={
          <>
            <Link
              to={`/purchases/${item.id}/claim-pack`}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[14px] font-medium text-[var(--btn-primary-ink)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)]"
            >
              <FileText className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              <span>Generate claim pack</span>
            </Link>
            <Button variant="secondary" onClick={handleArchiveToggle}>
              {item.archived_at ? 'Restore' : 'Archive'}
            </Button>
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          </>
        }
      />

      {/* Core ledger metadata */}
      <Card className="p-5">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-[var(--ink-muted)]">Amount paid</dt>
            <dd className="font-mono-data mt-1 text-[16px] font-medium text-[var(--ink-primary)]">
              {formatPaise(item.price_paise, item.currency)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--ink-muted)]">Invoice / order number</dt>
            <dd className="font-mono-data mt-1 text-[var(--ink-primary)]">{item.invoice_number || 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="text-[var(--ink-muted)]">Serial number / IMEI</dt>
            <dd className="font-mono-data mt-1 text-[var(--ink-primary)]">{item.serial_number || 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="text-[var(--ink-muted)]">Return deadline</dt>
            <dd className="mt-1 text-[var(--ink-primary)]">
              {item.return_deadline_date ? formatDate(item.return_deadline_date) : 'None recorded'}
            </dd>
          </div>
        </dl>
        {item.return_policy_source ? (
          <p className="mt-4 border-t border-[var(--border-subtle)] pt-3 text-[13px] text-[var(--ink-secondary)]">
            Return policy source: {item.return_policy_source}
          </p>
        ) : null}
        {item.notes ? (
          <p className="mt-3 text-[13px] text-[var(--ink-secondary)]">{item.notes}</p>
        ) : null}
      </Card>

      {/* Component warranties */}
      <section aria-labelledby="coverages-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="coverages-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
            Component warranties
          </h2>
          <Button size="sm" variant="secondary" onClick={() => setAddingCov((v) => !v)}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add coverage
          </Button>
        </div>

        {addingCov ? (
          <Card className="p-4">
            <form onSubmit={handleAddCoverage} className="space-y-3">
              {covError ? <NoticeBanner tone="danger">{covError}</NoticeBanner> : null}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <Field id="new-cov-part" label="Component" required>
                    <Input
                      id="new-cov-part"
                      value={partName}
                      onChange={(e) => setPartName(e.target.value)}
                      placeholder="Battery, Display, Charger"
                    />
                  </Field>
                </div>
                <Field id="new-cov-months" label="Duration (months)">
                  <Input
                    id="new-cov-months"
                    type="number"
                    min={1}
                    max={240}
                    value={durationMonths}
                    onChange={(e) => setDurationMonths(e.target.value)}
                    disabled={Boolean(expiresOn)}
                    className="font-mono-data"
                  />
                </Field>
                <Field id="new-cov-expiry" label="Or exact expiry">
                  <Input
                    id="new-cov-expiry"
                    type="date"
                    value={expiresOn}
                    onChange={(e) => setExpiresOn(e.target.value)}
                  />
                </Field>
              </div>
              <Field id="new-cov-notes" label="Notes / source">
                <Input id="new-cov-notes" value={covNotes} onChange={(e) => setCovNotes(e.target.value)} />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" size="sm" loading={covSaving}>
                  Save coverage
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setAddingCov(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        ) : null}

        <Card className="overflow-hidden">
          {item.coverages.length === 0 ? (
            <p className="p-5 text-[13px] text-[var(--ink-muted)]">
              No component warranties recorded yet. Add one for the main unit, battery, display, or charger.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]" role="list">
              {item.coverages.map((cov) => (
                <li
                  key={cov.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-medium text-[var(--ink-primary)]">
                        {cov.part_name}
                      </span>
                      <Tag>{cov.source_type.replace('_', ' ')}</Tag>
                      {cov.duration_months ? <Tag mono>{cov.duration_months} mo</Tag> : null}
                    </div>
                    <p className="font-mono-data mt-1 text-[12px] text-[var(--ink-muted)]">
                      {formatDate(cov.coverage_start_date)} to {formatDate(cov.expires_on)}
                      {' · '}
                      {cov.days_remaining >= 0
                        ? `${cov.days_remaining}d left`
                        : `${Math.abs(cov.days_remaining)}d ago`}
                    </p>
                    {cov.source_excerpt ? (
                      <p className="mt-1 text-[12px] text-[var(--ink-secondary)]">{cov.source_excerpt}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <UrgencyBadge urgency={coverageUrgency(cov.days_remaining, cov.status)} />
                    <Select
                      aria-label={`Status for ${cov.part_name}`}
                      value={cov.status}
                      onChange={(e) => handleStatusChange(cov.id, e.target.value as CoverageStatus)}
                      className="h-8 text-[12px]"
                    >
                      <option value="active">Active</option>
                      <option value="expiring_soon">Expiring soon</option>
                      <option value="expired">Expired</option>
                      <option value="claimed">Claimed</option>
                      <option value="void">Void</option>
                    </Select>
                    <button
                      type="button"
                      onClick={() => handleDeleteCoverage(cov.id)}
                      aria-label={`Delete ${cov.part_name} coverage`}
                      className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--crit-ink)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      {/* Linked documents */}
      <section aria-labelledby="docs-heading" className="space-y-3">
        <h2 id="docs-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
          Linked documents
        </h2>
        <Card className="overflow-hidden">
          {docs.length === 0 ? (
            <p className="p-4 text-[13px] text-[var(--ink-muted)]">No files attached to this purchase.</p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]" role="list">
              {docs.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      {d.original_filename}
                    </p>
                    <p className="font-mono-data text-[12px] text-[var(--ink-muted)]">
                      {d.mime_type} · {d.processing_status}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void api.downloadDocument(d)}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this purchase?"
        description="This permanently removes the purchase and all of its component warranty records. This action cannot be undone."
        confirmLabel="Delete purchase"
        danger
        loading={deleting}
        onConfirm={handleDeleteItem}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}
