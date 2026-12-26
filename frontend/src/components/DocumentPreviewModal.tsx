import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  MessageSquare,
  Search,
  Unlink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { api, ApiError } from '../api/client'
import type {
  DocumentExtractionResponse,
  DocumentRecord,
  ExtractedField,
  Item,
} from '../api/types'
import { DOC_TYPES } from './documentMeta'
import { Button, Field, Input, NoticeBanner, Select, SkeletonRows, Tag, Textarea } from './ui'
import { ExtractionWarningNotice } from './UploadFeedback'
import { formatDate, formatFileSize } from '../lib/format'

const EXTRACTION_LABELS: Array<{ key: keyof DocumentExtractionResponse['extraction']; label: string }> = [
  { key: 'product_name', label: 'Product name' },
  { key: 'brand', label: 'Brand' },
  { key: 'merchant', label: 'Merchant / Seller' },
  { key: 'category', label: 'Category' },
  { key: 'purchase_date', label: 'Purchase date' },
  { key: 'total_amount', label: 'Total amount' },
  { key: 'currency', label: 'Currency' },
  { key: 'invoice_number', label: 'Invoice number' },
  { key: 'serial_number', label: 'Serial number' },
  { key: 'warranty_text', label: 'Warranty terms' },
  { key: 'return_policy_text', label: 'Return policy' },
]

export function PurchasePickerModal({
  open,
  doc,
  purchases,
  onSelect,
  onClose,
}: {
  open: boolean
  doc: DocumentRecord | null
  purchases: Item[]
  onSelect: (itemId: string | null) => Promise<void>
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setError(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return purchases
    return purchases.filter((p) =>
      `${p.name} ${p.brand ?? ''} ${p.merchant ?? ''} ${p.invoice_number ?? ''}`
        .toLowerCase()
        .includes(q),
    )
  }, [purchases, query])

  if (!open || !doc) return null

  const choose = async (itemId: string | null) => {
    setSaving(true)
    setError(null)
    try {
      await onSelect(itemId)
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update linked purchase.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Link to purchase"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{ boxShadow: 'var(--card-highlight)' }}
        className="cg-fade-up flex max-h-[90dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[var(--ink-primary)]">Link to purchase</h2>
            <p className="truncate text-[12px] text-[var(--ink-muted)]">{doc.original_filename}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close purchase picker"
            className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <div className="space-y-3 p-4">
          {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <Input
              type="search"
              autoFocus
              aria-label="Search purchases to link"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by product, merchant, or invoice #"
              className="h-9 pl-9 text-[13px]"
            />
          </div>

          <div className="max-h-[260px] overflow-y-auto rounded-lg border border-[var(--border-subtle)]">
            {filtered.length === 0 ? (
              <div className="px-4 py-8 text-center text-[13px] text-[var(--ink-muted)]">
                {purchases.length === 0
                  ? 'No purchases added yet.'
                  : 'No purchases match your search.'}
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]" role="listbox" aria-label="Purchases">
                {filtered.map((item) => {
                  const selected = doc.item_id === item.id
                  return (
                    <li key={item.id} role="presentation">
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={saving}
                        onClick={() => void choose(item.id)}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                          selected
                            ? 'bg-[var(--accent-soft)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                            {item.name}
                          </p>
                          <p className="truncate text-[12px] text-[var(--ink-muted)]">
                            {[item.merchant || item.brand, formatDate(item.purchase_date)]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        {selected ? (
                          <Tag tone="accent">Linked</Tag>
                        ) : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {doc.item_id ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => void choose(null)}
                className="text-[var(--crit-ink)] hover:bg-[var(--crit-bg)] hover:text-[var(--crit-ink)]"
              >
                <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unlink purchase</span>
              </Button>
            ) : (
              <span />
            )}
            <Button size="sm" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function DocumentPreviewModal({
  doc,
  onClose,
  onUpdated,
  onAskAboutDoc,
  purchases: suppliedPurchases,
}: {
  doc: DocumentRecord | null
  onClose: () => void
  onUpdated?: (updated: DocumentRecord) => void
  onAskAboutDoc?: (doc: DocumentRecord) => void
  purchases?: Item[]
}) {
  const [rightTab, setRightTab] = useState<'details' | 'extracted'>('details')
  const [zoom, setZoom] = useState(100)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewMime, setPreviewMime] = useState<string>('')
  const [textContent, setTextContent] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)

  const [extraction, setExtraction] = useState<DocumentExtractionResponse | null>(null)
  const [extLoading, setExtLoading] = useState(false)
  const [extError, setExtError] = useState<string | null>(null)

  // Editable metadata state
  const [filename, setFilename] = useState('')
  const [docType, setDocType] = useState('invoice')
  const [linkedItemId, setLinkedItemId] = useState<string>('')
  const [notes, setNotes] = useState('')
  const [purchaseSearch, setPurchaseSearch] = useState('')
  const [fetchedPurchases, setFetchedPurchases] = useState<Item[]>([])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const loadedExtDocIdRef = useRef<string | null>(null)

  const purchases = suppliedPurchases ?? fetchedPurchases

  useEffect(() => {
    if (!doc) return
    setRightTab('details')
    setZoom(100)
    setFilename(doc.original_filename)
    setDocType(doc.document_type)
    setLinkedItemId(doc.item_id ?? '')
    setNotes(doc.notes ?? '')
    setPurchaseSearch('')
    setSaveError(null)
    setSavedMsg(null)
    loadedExtDocIdRef.current = null
    setExtraction(null)
    setExtError(null)
    setTextContent(null)
    setPreviewError(null)

    let active = true
    let objectUrl: string | null = null
    setPreviewLoading(true)

    api
      .fetchDocumentPreview(doc.id)
      .then(({ blob, text, contentType }) => {
        if (!active) return
        setPreviewMime(contentType)
        if (text !== null) {
          setTextContent(text)
        } else if (blob) {
          objectUrl = URL.createObjectURL(blob)
          setPreviewUrl(objectUrl)
        }
      })
      .catch((err) => {
        if (!active) return
        setPreviewError(err instanceof ApiError ? err.message : 'Could not load document preview.')
      })
      .finally(() => {
        if (active) setPreviewLoading(false)
      })

    if (!suppliedPurchases) {
      api
        .listItems({ pageSize: 100 })
        .then((res) => {
          if (active) setFetchedPurchases(res.data || [])
        })
        .catch(() => {
          // keep picker gracefully empty if items endpoint fails
        })
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)

    return () => {
      active = false
      window.removeEventListener('keydown', onKey)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setPreviewUrl(null)
    }
  }, [doc?.id, suppliedPurchases])

  useEffect(() => {
    if (!doc || rightTab !== 'extracted') return
    if (loadedExtDocIdRef.current === doc.id) return
    let active = true
    setExtLoading(true)
    setExtError(null)
    api
      .getExtraction(doc.id)
      .then((res) => {
        if (!active) return
        loadedExtDocIdRef.current = doc.id
        setExtraction(res)
        setExtLoading(false)
      })
      .catch((err) => {
        if (!active) return
        setExtError(
          err instanceof ApiError && err.status === 404
            ? 'No extracted fields are stored for this document yet.'
            : err instanceof ApiError
              ? err.message
              : 'Could not load extracted details.',
        )
        setExtLoading(false)
      })
    return () => {
      active = false
    }
  }, [doc?.id, rightTab])

  const filteredPurchases = useMemo(() => {
    const q = purchaseSearch.trim().toLowerCase()
    if (!q) return purchases
    return purchases.filter((p) =>
      `${p.name} ${p.brand ?? ''} ${p.merchant ?? ''}`.toLowerCase().includes(q),
    )
  }, [purchases, purchaseSearch])

  if (!doc) return null

  const isPdf = previewMime.includes('pdf') || doc.mime_type.includes('pdf')
  const isImage = previewMime.startsWith('image/') || doc.mime_type.startsWith('image/')
  const isNeedsReview = doc.processing_status === 'needs_review'
  const isProcessed = doc.has_text && doc.processing_status !== 'failed'

  const persistMetadata = async (markReviewed = false) => {
    const cleanName = filename.trim()
    if (!cleanName) {
      setSaveError('Enter a filename.')
      return
    }
    setSaving(true)
    setSaveError(null)
    setSavedMsg(null)
    try {
      const updated = await api.updateDocument(doc.id, {
        original_filename: cleanName,
        document_type: docType,
        item_id: linkedItemId || null,
        notes: notes.trim() || null,
        ...(markReviewed ? { processing_status: 'completed' as const } : {}),
      })
      setFilename(updated.original_filename)
      setDocType(updated.document_type)
      setLinkedItemId(updated.item_id ?? '')
      setNotes(updated.notes ?? '')
      setSavedMsg(markReviewed ? 'Marked as verified.' : 'Details saved.')
      onUpdated?.(updated)
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Could not save document details.')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveSubmit = (e: FormEvent) => {
    e.preventDefault()
    void persistMetadata(false)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-0 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{ boxShadow: 'var(--card-highlight)' }}
        className="cg-fade-up flex h-dvh w-full max-w-6xl flex-col overflow-hidden rounded-none border-0 bg-[var(--bg-surface)] shadow-xl sm:h-auto sm:max-h-[92dvh] sm:rounded-xl sm:border sm:border-[var(--border-strong)]"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 sm:gap-3 sm:px-5 sm:pt-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.7} aria-hidden="true" />
              <h2
                id="doc-preview-title"
                className="truncate text-[15px] font-semibold text-[var(--ink-primary)]"
              >
                {doc.original_filename}
              </h2>
              {isNeedsReview ? (
                <Tag tone="warn">Needs review</Tag>
              ) : doc.processing_status === 'completed' ? (
                <Tag tone="success">Verified</Tag>
              ) : doc.processing_status === 'failed' ? (
                <Tag tone="danger">Failed</Tag>
              ) : null}
            </div>
            <p className="font-mono-data mt-0.5 text-[12px] text-[var(--ink-muted)]">
              {formatFileSize(doc.file_size_bytes)} · Uploaded {formatDate(doc.uploaded_at)}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {onAskAboutDoc && isProcessed ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onAskAboutDoc(doc)
                  onClose()
                }}
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ask about file</span>
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => void api.downloadDocument(doc)}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.7} />
            </button>
          </div>
        </div>

        {/* Split body: Left preview + Right editable metadata */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden">
          {/* Left: Document Preview with Zoom */}
          <div className="flex min-h-[340px] flex-col border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3 sm:p-4 lg:col-span-7 lg:min-h-0 lg:border-b-0 lg:border-r">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--ink-secondary)]">Preview</span>
              <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                <button
                  type="button"
                  aria-label="Zoom out"
                  disabled={zoom <= 50}
                  onClick={() => setZoom((z) => Math.max(50, z - 25))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 cursor-pointer"
                >
                  <ZoomOut className="h-3.5 w-3.5" strokeWidth={1.7} />
                </button>
                <button
                  type="button"
                  aria-label="Reset zoom"
                  onClick={() => setZoom(100)}
                  className="font-mono-data min-w-[44px] rounded-md px-1.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  {zoom}%
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  disabled={zoom >= 250}
                  onClick={() => setZoom((z) => Math.min(250, z + 25))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" strokeWidth={1.7} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {previewLoading ? (
                <div className="p-4">
                  <SkeletonRows count={4} />
                </div>
              ) : previewError ? (
                <div className="p-4">
                  <NoticeBanner tone="danger">{previewError}</NoticeBanner>
                </div>
              ) : isPdf && previewUrl ? (
                <iframe
                  src={previewUrl}
                  title={`Preview of ${doc.original_filename}`}
                  style={{
                    width: `${Math.max(100, zoom)}%`,
                    height: `${Math.max(420, Math.round(520 * (zoom / 100)))}px`,
                  }}
                  className="block border-0 bg-white"
                />
              ) : isImage && previewUrl ? (
                <div className="flex min-h-[300px] items-start justify-center p-3">
                  <img
                    src={previewUrl}
                    alt={doc.original_filename}
                    style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? '100%' : 'none' }}
                    className="h-auto rounded object-contain transition-[width] duration-150"
                  />
                </div>
              ) : textContent !== null ? (
                <pre
                  style={{ fontSize: `${Math.round(12 * (zoom / 100))}px` }}
                  className="whitespace-pre-wrap break-words p-4 font-mono-data leading-relaxed text-[var(--ink-primary)]"
                >
                  {textContent}
                </pre>
              ) : (
                <div className="p-4">
                  <NoticeBanner tone="neutral">
                    Inline preview is not available for this file format. Use Download to inspect it directly.
                  </NoticeBanner>
                </div>
              )}
            </div>
          </div>

          {/* Right: Editable Metadata & Extracted Details */}
          <div className="flex min-h-0 flex-col lg:col-span-5">
            <div
              className="flex gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 pt-2"
              role="tablist"
              aria-label="Document metadata tabs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'details'}
                onClick={() => setRightTab('details')}
                className={`rounded-t-lg border border-b-0 px-3 py-1.5 text-[13px] font-medium cursor-pointer transition-colors ${
                  rightTab === 'details'
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                    : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                Details
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'extracted'}
                onClick={() => setRightTab('extracted')}
                className={`rounded-t-lg border border-b-0 px-3 py-1.5 text-[13px] font-medium cursor-pointer transition-colors ${
                  rightTab === 'extracted'
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                    : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                Extracted details
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5">
              {rightTab === 'details' ? (
                <form onSubmit={handleSaveSubmit} className="space-y-4">
                  {saveError ? <NoticeBanner tone="danger">{saveError}</NoticeBanner> : null}
                  {savedMsg ? <NoticeBanner tone="success">{savedMsg}</NoticeBanner> : null}

                  <Field id="preview-doc-name" label="Filename" required>
                    <Input
                      id="preview-doc-name"
                      value={filename}
                      onChange={(e) => setFilename(e.target.value)}
                    />
                  </Field>

                  <Field id="preview-doc-type" label="Document type">
                    <Select
                      id="preview-doc-type"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                    >
                      {DOC_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="preview-doc-purchase"
                      className="text-[13px] font-medium text-[var(--ink-secondary)]"
                    >
                      Linked purchase
                    </label>
                    {purchases.length > 5 ? (
                      <Input
                        type="search"
                        value={purchaseSearch}
                        onChange={(e) => setPurchaseSearch(e.target.value)}
                        placeholder="Filter purchases..."
                        className="h-8 text-[12px]"
                      />
                    ) : null}
                    <Select
                      id="preview-doc-purchase"
                      value={linkedItemId}
                      onChange={(e) => setLinkedItemId(e.target.value)}
                    >
                      <option value="">Not linked</option>
                      {doc.item_id &&
                      doc.item_name &&
                      !filteredPurchases.some((p) => p.id === doc.item_id) ? (
                        <option value={doc.item_id}>{doc.item_name}</option>
                      ) : null}
                      {filteredPurchases.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.merchant ? ` · ${p.merchant}` : ''}
                        </option>
                      ))}
                    </Select>
                    {linkedItemId ? (
                      <Link
                        to={`/purchases/${linkedItemId}`}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
                      >
                        <span>View purchase</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>

                  <Field id="preview-doc-notes" label="Notes">
                    <Textarea
                      id="preview-doc-notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional note about this file..."
                    />
                  </Field>

                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                    {isNeedsReview ? (
                      <Button
                        type="button"
                        loading={saving}
                        onClick={() => void persistMetadata(true)}
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Mark as reviewed</span>
                      </Button>
                    ) : null}
                    <Button
                      type="submit"
                      variant={isNeedsReview ? 'secondary' : 'primary'}
                      loading={saving}
                    >
                      Save changes
                    </Button>
                  </div>
                </form>
              ) : extLoading ? (
                <SkeletonRows count={4} />
              ) : extError ? (
                <NoticeBanner tone="warn">{extError}</NoticeBanner>
              ) : extraction ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ink-secondary)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag tone="accent">
                        {extraction.model_provider === 'groq' ? 'AI extracted' : extraction.model_provider || 'Extracted'}
                      </Tag>
                      {extraction.model_name ? <Tag mono>{extraction.model_name}</Tag> : null}
                    </div>
                    <span className="text-[var(--ink-muted)]">
                      Extracted {formatDate(extraction.created_at)}
                    </span>
                  </div>

                  {extraction.extraction.warnings.length > 0 ? (
                    <ExtractionWarningNotice
                      warnings={extraction.extraction.warnings}
                      extraction={extraction.extraction}
                    />
                  ) : null}

                  <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                    <table className="w-full min-w-[320px] text-left text-[12px]">
                      <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                        <tr>
                          <th scope="col" className="px-3 py-2 font-medium">Field</th>
                          <th scope="col" className="px-3 py-2 font-medium">Value</th>
                          <th scope="col" className="px-3 py-2 font-medium">Conf.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {EXTRACTION_LABELS.map(({ key, label }) => {
                          const field = extraction.extraction[key] as ExtractedField
                          return (
                            <tr key={key}>
                              <td className="whitespace-nowrap px-3 py-2 font-medium text-[var(--ink-secondary)]">
                                {label}
                              </td>
                              <td className="px-3 py-2 text-[var(--ink-primary)]">
                                {field.value ? (
                                  <div>
                                    <div>{field.value}</div>
                                    {field.evidence ? (
                                      <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                                        “{field.evidence}”
                                        {field.page_number ? (
                                          <span className="font-mono-data ml-1">p.{field.page_number}</span>
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span className="text-[var(--ink-muted)]">Not detected</span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2">
                                {field.confidence != null ? (
                                  <Tag
                                    mono
                                    tone={
                                      field.confidence >= 0.8
                                        ? 'success'
                                        : field.confidence >= 0.5
                                          ? 'warn'
                                          : 'neutral'
                                    }
                                  >
                                    {Math.round(field.confidence * 100)}%
                                  </Tag>
                                ) : (
                                  <span className="text-[var(--ink-muted)]">—</span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {!doc.item_id ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2.5 text-[12px] text-[var(--ink-secondary)]">
                      <span>Not linked to a purchase record yet.</span>
                      <Link
                        to="/purchases/new?tab=upload"
                        onClick={onClose}
                        className="font-medium text-[var(--accent-ink)] hover:underline"
                      >
                        Create purchase from invoice
                      </Link>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
