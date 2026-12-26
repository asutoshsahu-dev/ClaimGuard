import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileImage,
  FileText,
  MessageSquare,
  MoreHorizontal,
  RefreshCw,
  Search,
  Send,
  Tag as TagIcon,
  Trash2,
  Upload,
} from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { AskResponse, DocumentRecord } from '../api/types'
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
  EmptyState,
  Input,
  NoticeBanner,
  PageHeader,
  Select,
  SkeletonRows,
  Tag,
} from '../components/ui'
import { formatDate, formatFileSize } from '../lib/format'

const STATUS_TONE: Record<string, 'neutral' | 'accent' | 'success' | 'warn' | 'danger'> = {
  completed: 'success',
  needs_review: 'warn',
  failed: 'danger',
  processing: 'accent',
  uploaded: 'neutral',
  queued: 'neutral',
}

const STATUS_LABEL: Record<string, string> = {
  completed: 'Processed',
  needs_review: 'Needs review',
  failed: 'Failed',
  processing: 'Processing',
  uploaded: 'Uploaded',
  queued: 'Queued',
}

const DOC_TYPES: Array<{ value: string; label: string }> = [
  { value: 'invoice', label: 'Invoice' },
  { value: 'receipt', label: 'Receipt' },
  { value: 'warranty_card', label: 'Warranty card' },
  { value: 'user_manual', label: 'User manual' },
  { value: 'service_record', label: 'Service record' },
  { value: 'return_policy', label: 'Return policy' },
  { value: 'subscription_receipt', label: 'Subscription receipt' },
  { value: 'other', label: 'Other' },
]

function docIcon(mime: string) {
  if (mime.startsWith('image/')) {
    return <FileImage className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.6} aria-hidden="true" />
  }
  return <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.6} aria-hidden="true" />
}

const DOC_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  DOC_TYPES.map((t) => [t.value, t.label]),
)

const SUGGESTED_QUESTIONS = [
  'What warranty terms are stated in my uploaded documents?',
  'What return or replacement policy is mentioned?',
]

function DocumentActionsMenu({
  doc,
  isFailed,
  retrying,
  onDownload,
  onReprocess,
  onChangeType,
  onDelete,
}: {
  doc: DocumentRecord
  isFailed: boolean
  retrying: boolean
  onDownload: () => void
  onReprocess: () => void
  onChangeType: (nextType: string) => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const [showTypes, setShowTypes] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      setShowTypes(false)
      return
    }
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
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${doc.original_filename}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={`Actions for ${doc.original_filename}`}
          className="cg-fade-up absolute right-0 z-30 mt-1.5 w-[196px] overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1 shadow-lg"
        >
          {showTypes ? (
            <>
              <button
                type="button"
                onClick={() => setShowTypes(false)}
                className="flex w-full items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 text-left text-[12px] font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <span>Back</span>
              </button>
              {DOC_TYPES.map((t) => {
                const active = doc.document_type === t.value
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      onChangeType(t.value)
                      setOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-[var(--bg-subtle)] cursor-pointer ${
                      active ? 'font-medium text-[var(--ink-primary)]' : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    <span>{t.label}</span>
                    {active ? <Check className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" /> : null}
                  </button>
                )
              })}
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDownload()
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span>Download</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={retrying}
                onClick={() => {
                  onReprocess()
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span>{isFailed ? 'Retry processing' : 'Reprocess'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => setShowTypes(true)}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <TagIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                  <span>Change type</span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
              </button>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDelete()
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-[var(--crit-ink)] hover:bg-[var(--crit-bg)] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

export function DocumentsPage() {
  const fileRef = useRef<HTMLInputElement>(null)
  const lastFileRef = useRef<File | null>(null)
  const upload = useUploadFeedback()
  const [allDocs, setAllDocs] = useState<DocumentRecord[]>([])
  const [q, setQ] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [retryingId, setRetryingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Grounded assistant panel
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [selectedDocId, setSelectedDocId] = useState<string>('')
  const [askResult, setAskResult] = useState<AskResponse | null>(null)
  const [askError, setAskError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // Load full user document list so assistant gating and counts stay accurate while filtering locally
      setAllDocs(await api.listDocuments())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load documents.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const processedDocs = useMemo(
    () => allDocs.filter((d) => d.has_text && d.processing_status !== 'failed'),
    [allDocs],
  )
  const failedCount = useMemo(
    () => allDocs.filter((d) => d.processing_status === 'failed').length,
    [allDocs],
  )
  const reviewCount = useMemo(
    () => allDocs.filter((d) => d.processing_status === 'needs_review').length,
    [allDocs],
  )

  const filteredDocs = useMemo(() => {
    const query = q.trim().toLowerCase()
    return allDocs.filter((doc) => {
      if (typeFilter && doc.document_type !== typeFilter) return false
      if (statusFilter && doc.processing_status !== statusFilter) return false
      if (query) {
        const hay = `${doc.original_filename} ${doc.item_name ?? ''} ${doc.document_type}`.toLowerCase()
        if (!hay.includes(query)) return false
      }
      return true
    })
  }, [allDocs, q, typeFilter, statusFilter])

  const hasActiveFilters = Boolean(q.trim() || typeFilter || statusFilter)
  const assistantEnabled = processedDocs.length > 0

  useEffect(() => {
    if (selectedDocId && !processedDocs.some((d) => d.id === selectedDocId)) {
      setSelectedDocId('')
    }
  }, [processedDocs, selectedDocId])

  const handleUpload = async (file: File) => {
    if (upload.isBusy) return
    lastFileRef.current = file
    setError(null)
    const validationErr = validateUploadFile(file)
    if (validationErr) {
      upload.fail(validationErr, file.name, 'inline')
      return
    }
    upload.start(file.name, file.size)
    try {
      const uploaded = await api.uploadDocument(file)
      await load()
      if (uploaded.processing_status === 'failed' && uploaded.processing_error) {
        upload.fail(uploaded.processing_error, uploaded.original_filename, 'inline')
      } else {
        upload.succeed('Document uploaded — ready for review.', 'toast')
      }
    } catch (err) {
      upload.fail(friendlyUploadError(err, 'Upload failed. Please try again.'), file.name, 'inline')
    }
  }

  const handleReprocess = async (docId: string) => {
    setRetryingId(docId)
    setError(null)
    try {
      await api.reprocessDocument(docId)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reprocess document.')
    } finally {
      setRetryingId(null)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.deleteDocument(deleteTarget.id)
      if (selectedDocId === deleteTarget.id) setSelectedDocId('')
      if (previewDoc?.id === deleteTarget.id) setPreviewDoc(null)
      setDeleteTarget(null)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete document.')
    } finally {
      setDeleting(false)
    }
  }

  const submitQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim()
    if (!assistantEnabled || trimmed.length < 2) return
    setQuestion(trimmed)
    setAsking(true)
    setAskError(null)
    try {
      setAskResult(await api.askAssistant(trimmed, selectedDocId || undefined))
    } catch (err) {
      setAskError(err instanceof ApiError ? err.message : 'Could not search documents.')
    } finally {
      setAsking(false)
    }
  }

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault()
    await submitQuestion(question)
  }

  const handleClosePreview = useCallback(() => setPreviewDoc(null), [])

  const openCitationDoc = (docId: string) => {
    const match = allDocs.find((d) => d.id === docId)
    if (match) setPreviewDoc(match)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        subtitle="Store invoices, receipts, and warranty cards securely."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              disabled={upload.isBusy}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleUpload(file)
                e.target.value = ''
              }}
            />
            <Button
              loading={upload.isBusy}
              disabled={upload.isBusy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Upload document</span>
            </Button>
          </>
        }
      />

      <UploadProgressCard
        phase={upload.phase}
        fileName={upload.fileName}
        errorMessage={upload.errorMessage}
        onRetry={lastFileRef.current ? () => void handleUpload(lastFileRef.current!) : undefined}
        onDismiss={upload.reset}
      />

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {/* Summary strip when files exist */}
      {allDocs.length > 0 ? (
        <section
          aria-label="Document library summary"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <Card className="p-3.5">
            <p className="text-[12px] text-[var(--ink-muted)]">Total stored</p>
            <p className="font-mono-data mt-1 text-[20px] font-semibold leading-none text-[var(--ink-primary)]">
              {allDocs.length}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[12px] text-[var(--ink-muted)]">Searchable</p>
            <p className="font-mono-data mt-1 text-[20px] font-semibold leading-none text-[var(--ink-primary)]">
              {processedDocs.length}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[12px] text-[var(--ink-muted)]">Needs review</p>
            <p
              className={`font-mono-data mt-1 text-[20px] font-semibold leading-none ${
                reviewCount > 0 ? 'text-[var(--soon-ink)]' : 'text-[var(--ink-primary)]'
              }`}
            >
              {reviewCount}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[12px] text-[var(--ink-muted)]">Failed</p>
            <p
              className={`font-mono-data mt-1 text-[20px] font-semibold leading-none ${
                failedCount > 0 ? 'text-[var(--crit-ink)]' : 'text-[var(--ink-primary)]'
              }`}
            >
              {failedCount}
            </p>
          </Card>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Document library */}
        <section className="min-w-0 space-y-4 lg:col-span-7" aria-labelledby="vault-list-heading">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="vault-list-heading" className="text-[16px] font-semibold text-[var(--ink-primary)]">
                Document library
              </h2>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setQ('')
                    setTypeFilter('')
                    setStatusFilter('')
                  }}
                  className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              ) : null}
            </div>

            {allDocs.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="relative sm:col-span-6">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    aria-label="Search documents by filename or purchase"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search filename or purchase"
                    className="h-9 pl-9 text-[13px]"
                  />
                </div>
                <Select
                  aria-label="Filter by document type"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="h-9 text-[13px] sm:col-span-3"
                >
                  <option value="">All types</option>
                  {DOC_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Filter by processing status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-9 text-[13px] sm:col-span-3"
                >
                  <option value="">All statuses</option>
                  <option value="completed">Processed</option>
                  <option value="needs_review">Needs review</option>
                  <option value="failed">Failed</option>
                  <option value="processing">Processing</option>
                </Select>
              </div>
            ) : null}
          </div>

          {loading ? (
            <SkeletonRows count={3} />
          ) : allDocs.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-9 w-9" strokeWidth={1.3} />}
              title="Your document vault is empty"
              description="Upload invoices, receipts, or warranty cards (PDF, JPG, PNG, WebP)."
              action={
                <Button disabled={upload.isBusy} loading={upload.isBusy} onClick={() => fileRef.current?.click()}>
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Upload your first document</span>
                </Button>
              }
            />
          ) : filteredDocs.length === 0 ? (
            <EmptyState
              icon={<Search className="h-8 w-8" strokeWidth={1.3} />}
              title="No documents match your filters"
              description="Try clearing the search query or switching the type and status filters."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQ('')
                    setTypeFilter('')
                    setStatusFilter('')
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <Card>
              <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                {filteredDocs.map((doc) => {
                  const isProcessed = doc.has_text && doc.processing_status !== 'failed'
                  const isFailed = doc.processing_status === 'failed'
                  const typeLabel = DOC_TYPE_LABEL[doc.document_type] || doc.document_type
                  return (
                    <li key={doc.id} className="space-y-2.5 p-4">
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {docIcon(doc.mime_type)}
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(doc)}
                              className="max-w-full truncate text-left text-[14px] font-medium text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline cursor-pointer"
                            >
                              {doc.original_filename}
                            </button>
                            <Tag tone={STATUS_TONE[doc.processing_status] || 'neutral'}>
                              {STATUS_LABEL[doc.processing_status] || doc.processing_status.replace('_', ' ')}
                            </Tag>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[var(--ink-muted)]">
                            <span className="font-mono-data">
                              {formatFileSize(doc.file_size_bytes)} · {formatDate(doc.uploaded_at)} ·{' '}
                              <span className="font-sans">{typeLabel}</span>
                            </span>
                            {doc.item_id && doc.item_name ? (
                              <Link
                                to={`/purchases/${doc.item_id}`}
                                className="inline-flex items-center gap-1 font-medium text-[var(--accent-ink)] hover:underline"
                              >
                                <span className="max-w-[180px] truncate">{doc.item_name}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                              </Link>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            aria-label={`Preview ${doc.original_filename}`}
                            onClick={() => setPreviewDoc(doc)}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Preview</span>
                          </Button>
                          {isProcessed ? (
                            <Button
                              size="sm"
                              variant={selectedDocId === doc.id ? 'secondary' : 'ghost'}
                              onClick={() => setSelectedDocId(doc.id === selectedDocId ? '' : doc.id)}
                            >
                              {selectedDocId === doc.id ? 'Selected' : 'Ask'}
                            </Button>
                          ) : null}
                          <DocumentActionsMenu
                            doc={doc}
                            isFailed={isFailed}
                            retrying={retryingId === doc.id}
                            onDownload={() => void api.downloadDocument(doc)}
                            onReprocess={() => void handleReprocess(doc.id)}
                            onChangeType={(nextType) => {
                              void api
                                .updateDocumentType(doc.id, nextType)
                                .then(() => load())
                                .catch((err) =>
                                  setError(
                                    err instanceof ApiError ? err.message : 'Could not update document type.',
                                  ),
                                )
                            }}
                            onDelete={() => setDeleteTarget(doc)}
                          />
                        </div>
                      </div>

                      {doc.processing_error ? (
                        <NoticeBanner tone="warn">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>{doc.processing_error}</span>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={retryingId === doc.id}
                              onClick={() => void handleReprocess(doc.id)}
                            >
                              Retry processing
                            </Button>
                          </div>
                        </NoticeBanner>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </Card>
          )}
        </section>

        {/* Grounded Document AI Assistant */}
        <section className="min-w-0 space-y-3 lg:col-span-5" aria-labelledby="ask-heading">
          <h2 id="ask-heading" className="text-[16px] font-semibold text-[var(--ink-primary)]">
            Ask my documents
          </h2>
          <Card className="space-y-4 p-5">
            <p className="text-[13px] text-[var(--ink-secondary)]">
              Answers cite your uploaded files directly.
            </p>

            {!loading && !assistantEnabled ? (
              <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] p-4 text-center">
                <MessageSquare
                  className="mx-auto h-7 w-7 text-[var(--ink-muted)]"
                  strokeWidth={1.4}
                  aria-hidden="true"
                />
                <h3 className="mt-2.5 text-[14px] font-medium text-[var(--ink-primary)]">
                  Upload a document to start asking questions.
                </h3>
                {failedCount > 0 ? (
                  <p className="mt-1 text-[12px] text-[var(--ink-secondary)]">
                    {failedCount} file(s) failed extraction — retry or upload a readable PDF.
                  </p>
                ) : null}
                <div className="mt-3.5">
                  <Button size="sm" disabled={upload.isBusy} loading={upload.isBusy} onClick={() => fileRef.current?.click()}>
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Upload document</span>
                  </Button>
                </div>
              </div>
            ) : null}

            {assistantEnabled && selectedDocId ? (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-[var(--accent-ink)]">
                <span className="truncate">
                  Scoped to: {processedDocs.find((d) => d.id === selectedDocId)?.original_filename || 'document'}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDocId('')}
                  className="shrink-0 font-medium underline cursor-pointer"
                >
                  All files
                </button>
              </div>
            ) : null}

            <form onSubmit={handleAsk} className="flex items-center gap-2">
              <Input
                aria-label="Ask a question about your documents"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={!assistantEnabled || loading}
                placeholder={
                  assistantEnabled
                    ? 'Ask about terms, serial numbers, or dates'
                    : 'Upload a document first to ask questions'
                }
                className="flex-1"
              />
              <Button
                type="submit"
                disabled={!assistantEnabled || loading || question.trim().length < 2}
                loading={asking}
                aria-label="Submit question"
                className="h-10 w-10 shrink-0 px-0"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>

            {askError ? <NoticeBanner tone="danger">{askError}</NoticeBanner> : null}

            {askResult ? (
              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag tone={askResult.insufficient_evidence ? 'warn' : 'success'}>
                    {askResult.insufficient_evidence ? 'Insufficient evidence' : 'Grounded'}
                  </Tag>
                  <Tag mono>{askResult.retrieval_mode}</Tag>
                </div>
                <p className="whitespace-pre-line text-[13px] leading-relaxed text-[var(--ink-primary)]">
                  {askResult.answer}
                </p>
                {askResult.citations.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-[12px] font-medium text-[var(--ink-secondary)]">Sources</p>
                    {askResult.citations.map((c, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-[12px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openCitationDoc(c.document_id)}
                              className="font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
                            >
                              {c.document_name}
                            </button>
                            {c.page_number ? <Tag mono>p.{c.page_number}</Tag> : null}
                          </div>
                          {selectedDocId !== c.document_id ? (
                            <button
                              type="button"
                              onClick={() => setSelectedDocId(c.document_id)}
                              className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
                            >
                              Focus file
                            </button>
                          ) : null}
                        </div>
                        <p className="mt-1 text-[var(--ink-secondary)]">“{c.excerpt}”</p>
                      </div>
                    ))}
                  </div>
                ) : null}
                {askResult.notice ? (
                  <p className="text-[12px] text-[var(--ink-muted)]">{askResult.notice}</p>
                ) : null}
              </div>
            ) : assistantEnabled ? (
              <div className="space-y-2 text-[12px]">
                <p className="font-medium text-[var(--ink-secondary)]">Try asking:</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTED_QUESTIONS.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      disabled={asking}
                      onClick={() => void submitQuestion(promptText)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-left text-[12px] text-[var(--ink-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] disabled:opacity-50 cursor-pointer"
                    >
                      {promptText}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>
        </section>
      </div>

      <DocumentPreviewModal doc={previewDoc} onClose={handleClosePreview} />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete this document?"
        description={`Deleting ${deleteTarget?.original_filename ?? 'this file'} permanently removes the stored file, extracted text, searchable chunks, and embeddings.`}
        confirmLabel="Delete document"
        danger
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <UploadToast toast={upload.toast} onDismiss={upload.dismissToast} />
    </div>
  )
}
