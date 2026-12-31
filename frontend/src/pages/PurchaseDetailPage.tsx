import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Eye,
  FileImage,
  FileText,
  FileUp,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from '../components/icons'
import { useToast } from '../components/ToastContext'
import { api, ApiError } from '../api/client'
import type { CoverageStatus, DocumentRecord, Item, WarrantyCoverage } from '../api/types'
import { DocumentPreviewModal } from '../components/DocumentPreviewModal'
import {
  friendlyUploadError,
  UploadProgressCard,
  UploadToast,
  useUploadFeedback,
  validateUploadFile,
} from '../components/UploadFeedback'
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
  Textarea,
  UrgencyBadge,
} from '../components/ui'
import {
  formatDate,
  formatFileSize,
  formatPaise,
  rupeesInputToPaise,
} from '../lib/format'

function coverageUrgency(days: number, status: string) {
  if (status === 'claimed' || status === 'void' || days < 0) return 'EXPIRED' as const
  if (days < 2) return 'CRITICAL' as const
  if (days < 15) return 'SOON' as const
  return 'SAFE' as const
}

function warrantyRemainingPct(startIso: string, endIso: string, daysRemaining: number): number {
  const startMs = Date.parse(`${startIso}T00:00:00Z`)
  const endMs = Date.parse(`${endIso}T00:00:00Z`)
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return daysRemaining > 0 ? 100 : 0
  }
  const totalDays = Math.max(1, (endMs - startMs) / 86_400_000)
  return Math.max(0, Math.min(100, Math.round((daysRemaining / totalDays) * 100)))
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      title={copied ? 'Copied' : `Copy ${label}`}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-[var(--success-icon)]" strokeWidth={2} aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
      )}
    </button>
  )
}

function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close modal overlay"
        className="fixed inset-0 bg-black/45"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="cg-fade-up relative z-10 w-full max-w-[540px] max-h-[92dvh] overflow-y-auto rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[1rem] font-semibold text-[var(--ink-primary)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-[2px] p-1.5 text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function docIcon(mime: string) {
  if (mime.startsWith('image/')) {
    return <FileImage className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
  }
  return <FileText className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.6} aria-hidden="true" />
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
}

export function PurchaseDetailPage() {
  const { itemId } = useParams<{ itemId: string }>()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [item, setItem] = useState<Item | null>(null)
  const [docs, setDocs] = useState<DocumentRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Header overflow menu & delete item
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Edit purchase modal
  const [editingItem, setEditingItem] = useState(false)
  const [editName, setEditName] = useState('')
  const [editBrand, setEditBrand] = useState('')
  const [editMerchant, setEditMerchant] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editPrice, setEditPrice] = useState('')
  const [editInvoice, setEditInvoice] = useState('')
  const [editSerial, setEditSerial] = useState('')
  const [editReturnDate, setEditReturnDate] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  // Add coverage inline form
  const [addingCov, setAddingCov] = useState(false)
  const [partName, setPartName] = useState('')
  const [durationMonths, setDurationMonths] = useState('12')
  const [expiresOn, setExpiresOn] = useState('')
  const [covNotes, setCovNotes] = useState('')
  const [covSaving, setCovSaving] = useState(false)
  const [covError, setCovError] = useState<string | null>(null)

  // Edit warranty modal
  const [editCov, setEditCov] = useState<WarrantyCoverage | null>(null)
  const [ecPart, setEcPart] = useState('')
  const [ecStart, setEcStart] = useState('')
  const [ecMonths, setEcMonths] = useState('')
  const [ecExpiry, setEcExpiry] = useState('')
  const [ecStatus, setEcStatus] = useState<CoverageStatus>('active')
  const [ecNotes, setEcNotes] = useState('')
  const [ecSaving, setEcSaving] = useState(false)
  const [ecError, setEcError] = useState<string | null>(null)

  // Linked documents upload / preview / delete
  const fileRef = useRef<HTMLInputElement>(null)
  const lastFileRef = useRef<File | null>(null)
  const upload = useUploadFeedback()
  const [dragActive, setDragActive] = useState(false)
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null)
  const [deleteDocTarget, setDeleteDocTarget] = useState<DocumentRecord | null>(null)
  const [deletingDoc, setDeletingDoc] = useState(false)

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

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const openEditItem = () => {
    if (!item) return
    setEditName(item.name)
    setEditBrand(item.brand || '')
    setEditMerchant(item.merchant || '')
    setEditDate(item.purchase_date)
    setEditPrice(
      item.price_paise != null
        ? (item.price_paise / 100).toFixed(item.price_paise % 100 === 0 ? 0 : 2)
        : '',
    )
    setEditInvoice(item.invoice_number || '')
    setEditSerial(item.serial_number || '')
    setEditReturnDate(item.return_deadline_date || '')
    setEditNotes(item.notes || '')
    setEditError(null)
    setEditingItem(true)
  }

  const handleSaveItem = async (e: FormEvent) => {
    e.preventDefault()
    if (!item) return
    if (!editName.trim()) {
      setEditError('Enter a product name.')
      return
    }
    if (!editDate) {
      setEditError('Select a purchase date.')
      return
    }
    const parsedPaise = editPrice.trim() ? rupeesInputToPaise(editPrice) : null
    if (editPrice.trim() && parsedPaise === null) {
      setEditError('Enter a valid amount (e.g. 12999 or 12999.50).')
      return
    }
    if (editReturnDate && editReturnDate < editDate) {
      setEditError('Return deadline cannot be earlier than the purchase date.')
      return
    }
    setEditError(null)
    setEditSaving(true)
    try {
      await api.updateItem(item.id, {
        name: editName.trim(),
        brand: editBrand.trim() || null,
        merchant: editMerchant.trim() || null,
        purchase_date: editDate,
        price_paise: parsedPaise,
        invoice_number: editInvoice.trim() || null,
        serial_number: editSerial.trim() || null,
        return_deadline_date: editReturnDate || null,
        notes: editNotes.trim() || null,
      })
      setEditingItem(false)
      await load()
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Could not update purchase.')
    } finally {
      setEditSaving(false)
    }
  }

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

  const openEditCoverage = (cov: WarrantyCoverage) => {
    setEditCov(cov)
    setEcPart(cov.part_name)
    setEcStart(cov.coverage_start_date)
    setEcMonths(cov.duration_months ? String(cov.duration_months) : '')
    setEcExpiry(cov.expires_on)
    setEcStatus(cov.status)
    setEcNotes(cov.coverage_notes || '')
    setEcError(null)
  }

  const handleSaveCoverage = async (e: FormEvent) => {
    e.preventDefault()
    if (!editCov) return
    if (!ecPart.trim()) {
      setEcError('Enter a coverage name.')
      return
    }
    if (!ecStart) {
      setEcError('Select a start date.')
      return
    }
    if (!ecExpiry && (!ecMonths || Number(ecMonths) <= 0)) {
      setEcError('Enter duration months or an expiry date.')
      return
    }
    setEcError(null)
    setEcSaving(true)
    try {
      await api.updateCoverage(editCov.id, {
        part_name: ecPart.trim(),
        coverage_start_date: ecStart,
        duration_months: ecMonths ? Number(ecMonths) : null,
        expires_on: ecExpiry || null,
        status: ecStatus,
        coverage_notes: ecNotes.trim() || null,
      })
      setEditCov(null)
      await load()
    } catch (err) {
      setEcError(err instanceof ApiError ? err.message : 'Could not update warranty.')
    } finally {
      setEcSaving(false)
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
    setMenuOpen(false)
    const targetId = item.id
    const nextArchived = !item.archived_at
    try {
      await api.updateItem(targetId, { archived: nextArchived })
      await load()
      showToast(nextArchived ? 'Purchase archived.' : 'Purchase restored.', {
        tone: 'success',
        actionLabel: 'Undo',
        onAction: () => {
          void api.updateItem(targetId, { archived: !nextArchived }).then(() => load())
        },
      })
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

  const handleUpload = async (file: File) => {
    if (!item || upload.isBusy) return
    lastFileRef.current = file
    const validationErr = validateUploadFile(file)
    if (validationErr) {
      upload.fail(validationErr, file.name, 'inline')
      return
    }
    upload.start(file.name, file.size)
    try {
      const uploaded = await api.uploadDocument(file, item.id, upload.reportUploadProgress)
      await load()
      if (uploaded.processing_status === 'failed' && uploaded.processing_error) {
        upload.fail(uploaded.processing_error, uploaded.original_filename, 'inline')
      } else {
        upload.succeed('Document attached to this purchase.', 'toast')
      }
    } catch (err) {
      upload.fail(friendlyUploadError(err, 'Upload failed. Please try again.'), file.name, 'inline')
    }
  }

  const handleDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragActive(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleUpload(file)
  }

  const handleDeleteDoc = async () => {
    if (!deleteDocTarget) return
    setDeletingDoc(true)
    try {
      await api.deleteDocument(deleteDocTarget.id)
      if (previewDoc?.id === deleteDocTarget.id) setPreviewDoc(null)
      setDeleteDocTarget(null)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete document.')
    } finally {
      setDeletingDoc(false)
    }
  }

  const handleClosePreview = useCallback(() => setPreviewDoc(null), [])

  if (loading) return <SkeletonRows count={4} />
  if (error || !item) {
    return (
      <div className="space-y-4">
        <NoticeBanner tone="danger">{error || 'Purchase not found.'}</NoticeBanner>
        <Link to="/purchases" className="text-[0.875rem] font-medium text-[var(--accent-ink)] hover:underline">
          Back to purchases
        </Link>
      </div>
    )
  }

  const symbol = CURRENCY_SYMBOLS[item.currency.toUpperCase()] || '₹'

  return (
    <div className="space-y-6 pb-6">
      <div>
        <Link
          to="/purchases"
          className="inline-flex items-center gap-1.5 text-[0.8125rem] text-[var(--ink-secondary)] transition-colors duration-150 hover:text-[var(--ink-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Purchases</span>
        </Link>
      </div>

      {/* 1. Header & Action Hierarchy */}
      <PageHeader
        title={item.name}
        subtitle={
          [item.brand, item.merchant, formatDate(item.purchase_date)].filter(Boolean).join(' · ') +
          (item.archived_at ? ' · Archived' : '')
        }
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Link
              to={`/purchases/${item.id}/claim-pack`}
              className="inline-flex h-9 items-center gap-2 rounded-[2px] bg-[var(--btn-primary-bg)] px-3.5 text-[0.8125rem] font-medium text-[var(--btn-primary-ink)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)]"
            >
              <FileText className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              <span>Generate claim pack</span>
            </Link>
            <Button variant="secondary" onClick={openEditItem}>
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>Edit</span>
            </Button>
            <div ref={menuRef} className="relative ml-auto sm:ml-0">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="More purchase actions"
                onClick={() => setMenuOpen((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <MoreHorizontal className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              </button>
              {menuOpen ? (
                <div
                  role="menu"
                  aria-label="Purchase actions"
                  className="cg-fade-up absolute right-0 z-30 mt-1.5 w-[168px] overflow-hidden rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleArchiveToggle}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors duration-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    {item.archived_at ? (
                      <ArchiveRestore className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                    ) : (
                      <Archive className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                    )}
                    <span>{item.archived_at ? 'Restore' : 'Archive'}</span>
                  </button>
                  <div className="my-1 border-t border-[var(--border-subtle)]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      setConfirmDelete(true)
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--crit-ink)] transition-colors duration-100 hover:bg-[var(--crit-bg)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        }
      />

      {/* 2. Purchase Summary Card */}
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] text-[0.8125rem] min-[420px]:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <div className="p-4 sm:p-5">
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Amount paid</dt>
            <dd className="font-mono-data mt-1.5 text-[1.125rem] font-semibold leading-tight text-[var(--ink-primary)]">
              {formatPaise(item.price_paise, item.currency)}
            </dd>
          </div>
          <div className="p-4 sm:p-5">
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Invoice / order number</dt>
            <dd className="mt-1.5 flex items-center justify-between gap-2">
              <span
                className={`font-mono-data truncate text-[0.875rem] ${
                  item.invoice_number ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {item.invoice_number || 'Not recorded'}
              </span>
              {item.invoice_number ? (
                <CopyButton value={item.invoice_number} label="invoice number" />
              ) : null}
            </dd>
          </div>
          <div className="p-4 sm:p-5">
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Serial number / IMEI</dt>
            <dd className="mt-1.5 flex items-center justify-between gap-2">
              <span
                className={`font-mono-data truncate text-[0.875rem] ${
                  item.serial_number ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {item.serial_number || 'Not recorded'}
              </span>
              {item.serial_number ? (
                <CopyButton value={item.serial_number} label="serial number" />
              ) : null}
            </dd>
          </div>
          <div className="p-4 sm:p-5">
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Return deadline</dt>
            <dd
              className={`mt-1.5 text-[0.875rem] ${
                item.return_deadline_date
                  ? 'font-mono-data text-[var(--ink-primary)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              {item.return_deadline_date ? formatDate(item.return_deadline_date) : 'None recorded'}
            </dd>
          </div>
        </dl>

        {item.return_policy_source ? (
          <div className="border-t border-[var(--border-subtle)] px-4 py-3 text-[0.8125rem] sm:px-5">
            <span className="block text-[0.6875rem] font-medium uppercase tracking-wide text-[var(--ink-muted)]">
              Return policy source
            </span>
            <p className="mt-1 text-[var(--ink-secondary)]">{item.return_policy_source}</p>
          </div>
        ) : null}

        {item.notes ? (
          <div className="border-t border-[var(--border-subtle)] px-4 py-3 text-[0.8125rem] sm:px-5">
            <span className="block text-[0.6875rem] font-medium uppercase tracking-wide text-[var(--ink-muted)]">
              Notes
            </span>
            <p className="mt-1 whitespace-pre-line text-[var(--ink-secondary)]">{item.notes}</p>
          </div>
        ) : null}
      </Card>

      {/* 3. Component Warranties Section */}
      <section aria-labelledby="coverages-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="coverages-heading" className="text-[1rem] font-semibold text-[var(--ink-primary)]">
            Component warranties
          </h2>
          <Button size="sm" variant="secondary" onClick={() => setAddingCov((v) => !v)}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add coverage</span>
          </Button>
        </div>

        {addingCov ? (
          <Card className="cg-fade-up p-4 sm:p-5">
            <form onSubmit={handleAddCoverage} className="space-y-3">
              {covError ? <NoticeBanner tone="danger">{covError}</NoticeBanner> : null}
              <div className="grid grid-cols-1 items-start gap-3 min-[480px]:grid-cols-2 sm:grid-cols-4">
                <div className="min-[480px]:col-span-2">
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
            <p className="p-5 text-[0.8125rem] text-[var(--ink-muted)]">
              No component warranties recorded yet. Add one for the main unit, battery, display, or charger.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]" role="list">
              {item.coverages.map((cov) => {
                const urgency = coverageUrgency(cov.days_remaining, cov.status)
                const remainPct =
                  cov.status === 'claimed' || cov.status === 'void'
                    ? 0
                    : warrantyRemainingPct(
                        cov.coverage_start_date,
                        cov.expires_on,
                        cov.days_remaining,
                      )
                const barColor =
                  urgency === 'CRITICAL'
                    ? 'var(--crit-ink)'
                    : urgency === 'SOON'
                      ? 'var(--ring-warn)'
                      : urgency === 'EXPIRED'
                        ? 'var(--exp-ink)'
                        : 'var(--accent)'

                return (
                  <li key={cov.id} className="space-y-3 p-4 sm:px-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[0.875rem] font-medium text-[var(--ink-primary)]">
                            {cov.part_name}
                          </span>
                          <Tag>{cov.source_type.replace('_', ' ')}</Tag>
                          {cov.duration_months ? <Tag mono>{cov.duration_months} mo</Tag> : null}
                        </div>
                        <p className="font-mono-data text-[0.75rem] text-[var(--ink-muted)]">
                          {formatDate(cov.coverage_start_date)} to {formatDate(cov.expires_on)}
                          {' · '}
                          {cov.days_remaining >= 0
                            ? `${cov.days_remaining}d left`
                            : `${Math.abs(cov.days_remaining)}d ago`}
                        </p>
                      </div>

                      {/* Single horizontal control row */}
                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                        <UrgencyBadge urgency={urgency} />
                        <Select
                          compact
                          aria-label={`Status for ${cov.part_name}`}
                          value={cov.status}
                          onChange={(e) =>
                            void handleStatusChange(cov.id, e.target.value as CoverageStatus)
                          }
                          className="h-8 w-[124px]"
                        >
                          <option value="active">Active</option>
                          <option value="expiring_soon">Expiring soon</option>
                          <option value="expired">Expired</option>
                          <option value="claimed">Claimed</option>
                          <option value="void">Void</option>
                        </Select>
                        <button
                          type="button"
                          onClick={() => openEditCoverage(cov)}
                          aria-label={`Edit ${cov.part_name} coverage`}
                          title="Edit warranty"
                          className="flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCoverage(cov.id)}
                          aria-label={`Delete ${cov.part_name} coverage`}
                          title="Delete warranty"
                          className="flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--crit-bg)] hover:text-[var(--crit-ink)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                        </button>
                      </div>
                    </div>

                    {/* Subtle warranty remaining progress timeline */}
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--ring-track)]">
                        <div
                          className="cg-progress-fill transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                          style={{
                            transform: `scaleX(${(remainPct > 0 ? Math.max(3, remainPct) : 0) / 100})`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[0.6875rem] text-[var(--ink-muted)]">
                        <span>{formatDate(cov.coverage_start_date)}</span>
                        <span className="font-mono-data">{remainPct}% remaining</span>
                        <span>{formatDate(cov.expires_on)}</span>
                      </div>
                    </div>

                    {cov.source_excerpt || cov.coverage_notes ? (
                      <p className="text-[0.75rem] text-[var(--ink-secondary)]">
                        {cov.coverage_notes || cov.source_excerpt}
                      </p>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </section>

      {/* 4. Linked Documents Section */}
      <section aria-labelledby="docs-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="docs-heading" className="text-[1rem] font-semibold text-[var(--ink-primary)]">
            Linked documents
          </h2>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            disabled={upload.isBusy}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void handleUpload(file)
              e.target.value = ''
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            loading={upload.isBusy}
            disabled={upload.isBusy}
            onClick={() => fileRef.current?.click()}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Upload document</span>
          </Button>
        </div>

        <UploadProgressCard
          phase={upload.phase}
          fileName={upload.fileName}
          progress={upload.progress}
          errorMessage={upload.errorMessage}
          onRetry={lastFileRef.current ? () => void handleUpload(lastFileRef.current!) : undefined}
          onDismiss={upload.reset}
        />

        {docs.length === 0 ? (
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload document for this purchase"
            onClick={() => {
              if (!upload.isBusy) fileRef.current?.click()
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !upload.isBusy) {
                e.preventDefault()
                fileRef.current?.click()
              }
            }}
            onDragOver={(e) => {
              e.preventDefault()
              if (!upload.isBusy) setDragActive(true)
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`group flex flex-col items-center justify-center rounded-[2px] border border-dashed px-6 py-9 text-center transition-colors duration-200 cursor-pointer ${
              dragActive
                ? 'border-[var(--accent)] bg-[var(--bg-hover)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <FileUp
              className={`h-7 w-7 transition-transform duration-200 ${
                dragActive
                  ? '-translate-y-0.5 text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] group-'
              }`}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <p className="mt-2.5 text-[0.875rem] font-medium text-[var(--ink-primary)]">
              No files attached to this purchase
            </p>
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
              Upload receipts, invoices, or warranty PDFs
            </p>
            <span className="mt-3.5 inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-3 text-[0.75rem] font-medium text-[var(--ink-primary)]">
              <Upload className="h-3.5 w-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
              <span>Choose file</span>
            </span>
          </div>
        ) : (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-[var(--border-subtle)]" role="list">
              {docs.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {docIcon(d.mime_type)}
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(d)}
                        className="block max-w-full truncate text-left text-[0.8125rem] font-medium text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline cursor-pointer"
                      >
                        {d.original_filename}
                      </button>
                      <p className="font-mono-data text-[0.75rem] text-[var(--ink-muted)]">
                        {formatFileSize(d.file_size_bytes)} · {d.document_type.replace('_', ' ')} ·{' '}
                        {d.processing_status.replace('_', ' ')}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Preview ${d.original_filename}`}
                      onClick={() => setPreviewDoc(d)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Preview</span>
                    </Button>
                    <button
                      type="button"
                      onClick={() => void api.downloadDocument(d)}
                      aria-label={`Download ${d.original_filename}`}
                      title="Download"
                      className="flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteDocTarget(d)}
                      aria-label={`Delete ${d.original_filename}`}
                      title="Delete"
                      className="flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--crit-bg)] hover:text-[var(--crit-ink)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      {/* Edit Purchase Modal */}
      <Modal open={editingItem} title="Edit purchase" onClose={() => setEditingItem(false)}>
        <form onSubmit={handleSaveItem} noValidate className="space-y-4">
          {editError ? <NoticeBanner tone="danger">{editError}</NoticeBanner> : null}
          <Field id="edit-name" label="Product name" required>
            <Input id="edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} />
          </Field>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            <Field id="edit-brand" label="Brand">
              <Input id="edit-brand" value={editBrand} onChange={(e) => setEditBrand(e.target.value)} />
            </Field>
            <Field id="edit-merchant" label="Merchant / seller">
              <Input id="edit-merchant" value={editMerchant} onChange={(e) => setEditMerchant(e.target.value)} />
            </Field>
            <Field id="edit-date" label="Purchase date" required>
              <Input id="edit-date" type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
            </Field>
            <Field id="edit-price" label="Amount paid">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[0.875rem] text-[var(--ink-muted)]"
                >
                  {symbol}
                </span>
                <Input
                  id="edit-price"
                  inputMode="decimal"
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  className="font-mono-data pl-7"
                />
              </div>
            </Field>
            <Field id="edit-invoice" label="Invoice / order number">
              <Input
                id="edit-invoice"
                value={editInvoice}
                onChange={(e) => setEditInvoice(e.target.value)}
                className="font-mono-data"
              />
            </Field>
            <Field id="edit-serial" label="Serial number / IMEI">
              <Input
                id="edit-serial"
                value={editSerial}
                onChange={(e) => setEditSerial(e.target.value)}
                className="font-mono-data"
              />
            </Field>
          </div>
          <Field id="edit-return" label="Return deadline">
            <Input
              id="edit-return"
              type="date"
              value={editReturnDate}
              onChange={(e) => setEditReturnDate(e.target.value)}
            />
          </Field>
          <Field id="edit-notes" label="Notes">
            <Textarea id="edit-notes" rows={3} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditingItem(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={editSaving}>
              Save changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Warranty Modal */}
      <Modal
        open={editCov !== null}
        title="Edit warranty coverage"
        onClose={() => setEditCov(null)}
      >
        <form onSubmit={handleSaveCoverage} noValidate className="space-y-4">
          {ecError ? <NoticeBanner tone="danger">{ecError}</NoticeBanner> : null}
          <Field id="ec-part" label="Coverage name" required>
            <Input id="ec-part" value={ecPart} onChange={(e) => setEcPart(e.target.value)} />
          </Field>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            <Field id="ec-start" label="Start date" required>
              <Input id="ec-start" type="date" value={ecStart} onChange={(e) => setEcStart(e.target.value)} />
            </Field>
            <Field id="ec-months" label="Duration (months)">
              <Input
                id="ec-months"
                type="number"
                min={1}
                max={240}
                value={ecMonths}
                onChange={(e) => {
                  setEcMonths(e.target.value)
                  if (e.target.value) setEcExpiry('')
                }}
                className="font-mono-data"
              />
            </Field>
            <Field id="ec-expiry" label="End / expiry date">
              <Input id="ec-expiry" type="date" value={ecExpiry} onChange={(e) => setEcExpiry(e.target.value)} />
            </Field>
            <Field id="ec-status" label="Status">
              <Select
                id="ec-status"
                value={ecStatus}
                onChange={(e) => setEcStatus(e.target.value as CoverageStatus)}
              >
                <option value="active">Active</option>
                <option value="expiring_soon">Expiring soon</option>
                <option value="expired">Expired</option>
                <option value="claimed">Claimed</option>
                <option value="void">Void</option>
              </Select>
            </Field>
          </div>
          <Field id="ec-notes" label="Notes">
            <Textarea id="ec-notes" rows={2} value={ecNotes} onChange={(e) => setEcNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditCov(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={ecSaving}>
              Save warranty
            </Button>
          </div>
        </form>
      </Modal>

      <DocumentPreviewModal
        doc={previewDoc}
        onClose={handleClosePreview}
        onUpdated={(updated) => {
          setPreviewDoc(updated)
          void load()
        }}
      />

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

      <ConfirmDialog
        open={deleteDocTarget !== null}
        title="Delete this document?"
        description={`Deleting ${deleteDocTarget?.original_filename ?? 'this file'} permanently removes it from your vault and unlinks it from this purchase.`}
        confirmLabel="Delete document"
        danger
        loading={deletingDoc}
        onConfirm={handleDeleteDoc}
        onCancel={() => setDeleteDocTarget(null)}
      />

      <UploadToast toast={upload.toast} onDismiss={upload.dismissToast} />
    </div>
  )
}
