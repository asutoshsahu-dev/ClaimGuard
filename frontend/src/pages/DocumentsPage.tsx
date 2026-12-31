import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  Eye,
  FileImage,
  FileText,
  Link2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from '../components/icons'
import { api, ApiError } from '../api/client'
import type { AskResponse, DocumentRecord, Item } from '../api/types'
import { DOC_TYPES, DOC_TYPE_LABEL } from '../components/documentMeta'
import { DocumentPreviewModal, PurchasePickerModal } from '../components/DocumentPreviewModal'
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
  Field,
  Input,
  NoticeBanner,
  PageHeader,
  Select,
  SkeletonRows,
  Tag,
  Textarea,
} from '../components/ui'
import { formatDate, formatFileSize } from '../lib/format'

type StatFilter = 'all' | 'searchable' | 'needs_review' | 'failed'

const SUGGESTED_QUESTIONS = [
  'What warranty terms are stated in my uploaded documents?',
  'What return or replacement policy is mentioned?',
]

function DocumentThumbnail({ doc }: { doc: DocumentRecord }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null)
  const isImage = doc.mime_type.startsWith('image/')

  useEffect(() => {
    if (!isImage) return
    let active = true
    let objectUrl: string | null = null
    api
      .fetchDocumentPreview(doc.id)
      .then(({ blob }) => {
        if (!active || !blob) return
        objectUrl = URL.createObjectURL(blob)
        setThumbUrl(objectUrl)
      })
      .catch(() => {
        // Fallback to icon
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [doc.id, isImage])

  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={`Thumbnail preview of ${doc.original_filename}`}
          width={40}
          height={40}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : isImage ? (
        <FileImage className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.6} />
      ) : (
        <FileText className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.6} />
      )}
    </span>
  )
}

function DocumentActionsMenu({
  doc,
  retrying,
  onEdit,
  onLinkPurchase,
  onMarkReviewed,
  onDownload,
  onRescan,
  onDelete,
}: {
  doc: DocumentRecord
  retrying: boolean
  onEdit: () => void
  onLinkPurchase: () => void
  onMarkReviewed: () => void
  onDownload: () => void
  onRescan: () => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const isNeedsReview = doc.processing_status === 'needs_review'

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
    <div ref={rootRef} className="relative ml-auto sm:ml-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${doc.original_filename}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={`Actions for ${doc.original_filename}`}
          className="cg-fade-up absolute right-0 top-full z-30 mt-1.5 w-[206px] origin-top-right overflow-hidden rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onEdit()
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Edit details / Rename</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onLinkPurchase()
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Link to purchase</span>
          </button>
          {isNeedsReview ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onMarkReviewed()
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>Mark as reviewed</span>
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onDownload()
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Download</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={retrying}
            onClick={() => {
              setOpen(false)
              onRescan()
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Re-scan document</span>
          </button>
          <div className="my-1 border-t border-[var(--border-subtle)]" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onDelete()
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--crit-ink)] transition-colors hover:bg-[var(--crit-bg)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

function EditDocumentModal({
  doc,
  onSave,
  onClose,
}: {
  doc: DocumentRecord | null
  onSave: (
    docId: string,
    payload: { original_filename: string; document_type: string; notes: string | null },
  ) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [docType, setDocType] = useState('invoice')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!doc) return
    setName(doc.original_filename)
    setDocType(doc.document_type)
    setNotes(doc.notes ?? '')
    setError(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc, onClose])

  if (!doc) return null

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError('Enter a filename.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSave(doc.id, {
        original_filename: name.trim(),
        document_type: docType,
        notes: notes.trim() || null,
      })
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save document details.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit document details"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="cg-fade-up max-h-[90dvh] w-full max-w-[460px] overflow-y-auto rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[1rem] font-semibold text-[var(--ink-primary)]">
            Edit document details
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit details"
            className="rounded-[2px] p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}
          <Field id="edit-doc-name" label="Filename" required>
            <Input
              id="edit-doc-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field id="edit-doc-type" label="Document type">
            <Select
              id="edit-doc-type"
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
          <Field id="edit-doc-notes" label="Notes">
            <Textarea
              id="edit-doc-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note about this file..."
            />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save changes
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

function renderStatusBadge(doc: DocumentRecord, onReview: () => void) {
  if (doc.processing_status === 'needs_review') {
    return (
      <button
        type="button"
        onClick={onReview}
        aria-label={`Review ${doc.original_filename}`}
        className="inline-flex items-center rounded-[2px] border border-[var(--soon-border)] bg-[var(--soon-bg)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--soon-ink)] transition-opacity hover:opacity-85 cursor-pointer whitespace-nowrap"
      >
        Needs review
      </button>
    )
  }
  if (doc.processing_status === 'completed') {
    return <Tag tone="success">Verified</Tag>
  }
  if (doc.processing_status === 'failed') {
    return <Tag tone="danger">Failed</Tag>
  }
  if (doc.processing_status === 'processing') {
    return <Tag tone="accent">Processing</Tag>
  }
  return <Tag>{doc.processing_status === 'queued' ? 'Queued' : 'Uploaded'}</Tag>
}

export function DocumentsPage() {
  const fileRef = useRef<HTMLInputElement>(null)
  const lastFileRef = useRef<File | null>(null)
  const dragCounterRef = useRef(0)
  const upload = useUploadFeedback()

  const [allDocs, setAllDocs] = useState<DocumentRecord[]>([])
  const [purchases, setPurchases] = useState<Item[]>([])
  const [q, setQ] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statFilter, setStatFilter] = useState<StatFilter>('all')
  const [loading, setLoading] = useState(true)
  const [retryingId, setRetryingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  // Modals
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null)
  const [editDoc, setEditDoc] = useState<DocumentRecord | null>(null)
  const [linkDoc, setLinkDoc] = useState<DocumentRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Multi-select & bulk delete
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const selectAllRef = useRef<HTMLInputElement>(null)

  // Slide-over Ask documents drawer
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [selectedDocId, setSelectedDocId] = useState<string>('')
  const [askResult, setAskResult] = useState<AskResponse | null>(null)
  const [askError, setAskError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [docsRes, itemsRes] = await Promise.all([
        api.listDocuments(),
        api.listItems({ pageSize: 100 }).catch(() => ({ data: [] as Item[] })),
      ])
      setAllDocs(docsRes)
      setPurchases(itemsRes.data || [])
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load documents.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !previewDoc && !editDoc && !linkDoc && !deleteTarget) {
        setDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen, previewDoc, editDoc, linkDoc, deleteTarget])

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
      if (statFilter === 'searchable' && !(doc.has_text && doc.processing_status !== 'failed')) {
        return false
      }
      if (statFilter === 'needs_review' && doc.processing_status !== 'needs_review') return false
      if (statFilter === 'failed' && doc.processing_status !== 'failed') return false
      if (typeFilter && doc.document_type !== typeFilter) return false
      if (query) {
        const hay = `${doc.original_filename} ${doc.item_name ?? ''} ${doc.document_type} ${doc.notes ?? ''}`.toLowerCase()
        if (!hay.includes(query)) return false
      }
      return true
    })
  }, [allDocs, q, typeFilter, statFilter])

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev
      const valid = new Set(allDocs.map((d) => d.id))
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [allDocs])

  useEffect(() => {
    if (!selectMode) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !drawerOpen && !previewDoc && !editDoc && !linkDoc && !deleteTarget && !bulkConfirmOpen) {
        setSelectMode(false)
        setSelectedIds(new Set())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectMode, drawerOpen, previewDoc, editDoc, linkDoc, deleteTarget, bulkConfirmOpen])

  const hasActiveFilters = Boolean(q.trim() || typeFilter || statFilter !== 'all')
  const assistantEnabled = processedDocs.length > 0

  const visibleSelectedCount = useMemo(
    () => filteredDocs.filter((d) => selectedIds.has(d.id)).length,
    [filteredDocs, selectedIds],
  )
  const allVisibleSelected = filteredDocs.length > 0 && visibleSelectedCount === filteredDocs.length
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected
    }
  }, [someVisibleSelected, selectMode])

  const exitSelectMode = useCallback(() => {
    setSelectMode(false)
    setSelectedIds(new Set())
    setBulkConfirmOpen(false)
  }, [])

  const toggleSelectOne = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        filteredDocs.forEach((d) => next.delete(d.id))
      } else {
        filteredDocs.forEach((d) => next.add(d.id))
      }
      return next
    })
  }, [allVisibleSelected, filteredDocs])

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
      const uploaded = await api.uploadDocument(file, undefined, upload.reportUploadProgress)
      await load()
      if (uploaded.processing_status === 'failed' && uploaded.processing_error) {
        upload.fail(uploaded.processing_error, uploaded.original_filename, 'inline')
      } else {
        upload.succeed('Document uploaded: ready for review.', 'toast')
      }
    } catch (err) {
      upload.fail(friendlyUploadError(err, 'Upload failed. Please try again.'), file.name, 'inline')
    }
  }

  const onDragEnter = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current += 1
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true)
    }
  }

  const onDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isDragging && e.dataTransfer.types.includes('Files')) {
      setIsDragging(true)
    }
  }

  const onDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current -= 1
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0
      setIsDragging(false)
    }
  }

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current = 0
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleUpload(file)
  }

  const replaceDocInState = useCallback((updated: DocumentRecord) => {
    setAllDocs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
    setPreviewDoc((prev) => (prev?.id === updated.id ? updated : prev))
  }, [])

  const handleMarkReviewed = async (doc: DocumentRecord) => {
    setError(null)
    try {
      const updated = await api.updateDocument(doc.id, { processing_status: 'completed' })
      replaceDocInState(updated)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark document as reviewed.')
    }
  }

  const handleSaveEdit = async (
    docId: string,
    payload: { original_filename: string; document_type: string; notes: string | null },
  ) => {
    const updated = await api.updateDocument(docId, payload)
    replaceDocInState(updated)
  }

  const handleLinkPurchase = async (docId: string, itemId: string | null) => {
    const updated = await api.updateDocument(docId, { item_id: itemId })
    replaceDocInState(updated)
  }

  const handleRescan = async (docId: string) => {
    setRetryingId(docId)
    setError(null)
    try {
      const updated = await api.reprocessDocument(docId)
      replaceDocInState(updated)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not re-scan document.')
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

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    setBulkDeleting(true)
    setError(null)
    const results = await Promise.allSettled(ids.map((id) => api.deleteDocument(id)))
    const succeededIds = ids.filter((_, idx) => results[idx].status === 'fulfilled')
    const failedTotal = ids.length - succeededIds.length
    if (succeededIds.includes(selectedDocId)) setSelectedDocId('')
    if (previewDoc && succeededIds.includes(previewDoc.id)) setPreviewDoc(null)
    setBulkConfirmOpen(false)
    await load()
    if (failedTotal === 0) {
      exitSelectMode()
      upload.succeed(
        `Deleted ${succeededIds.length} ${succeededIds.length === 1 ? 'document' : 'documents'}.`,
        'toast',
      )
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        succeededIds.forEach((id) => next.delete(id))
        return next
      })
      setError(
        succeededIds.length > 0
          ? `Deleted ${succeededIds.length} ${succeededIds.length === 1 ? 'document' : 'documents'}, but ${failedTotal} failed. Please retry.`
          : 'Could not delete the selected documents. Please try again.',
      )
    }
    setBulkDeleting(false)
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
  const handleCloseEdit = useCallback(() => setEditDoc(null), [])
  const handleCloseLink = useCallback(() => setLinkDoc(null), [])

  const openCitationDoc = (docId: string) => {
    const match = allDocs.find((d) => d.id === docId)
    if (match) setPreviewDoc(match)
  }

  const openDrawerForDoc = useCallback((doc: DocumentRecord) => {
    setSelectedDocId(doc.id)
    setDrawerOpen(true)
  }, [])

  const toggleStatFilter = (next: StatFilter) => {
    setStatFilter((curr) => (curr === next && next !== 'all' ? 'all' : next))
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Documents"
        subtitle="Store invoices, receipts, and warranty cards securely."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
            <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
              <MessageSquare className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              <span>Ask documents</span>
            </Button>
            <Button
              loading={upload.isBusy}
              disabled={upload.isBusy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              <span>Upload document</span>
            </Button>
          </div>
        }
      />

      <UploadProgressCard
        phase={upload.phase}
        fileName={upload.fileName}
        progress={upload.progress}
        errorMessage={upload.errorMessage}
        onRetry={lastFileRef.current ? () => void handleUpload(lastFileRef.current!) : undefined}
        onDismiss={upload.reset}
      />

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {/* Compact, interactive stat strip */}
      {allDocs.length > 0 ? (
        <section
          aria-label="Document library summary"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          {(
            [
              {
                id: 'all' as const,
                label: 'Total stored',
                value: allDocs.length,
                valueClass: 'text-[var(--ink-primary)]',
              },
              {
                id: 'searchable' as const,
                label: 'Searchable',
                value: processedDocs.length,
                valueClass: 'text-[var(--ink-primary)]',
              },
              {
                id: 'needs_review' as const,
                label: 'Needs review',
                value: reviewCount,
                valueClass: reviewCount > 0 ? 'text-[var(--soon-ink)]' : 'text-[var(--ink-primary)]',
              },
              {
                id: 'failed' as const,
                label: 'Failed',
                value: failedCount,
                valueClass: failedCount > 0 ? 'text-[var(--crit-ink)]' : 'text-[var(--ink-primary)]',
              },
            ]
          ).map((stat) => {
            const active = statFilter === stat.id
            return (
              <button
                key={stat.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleStatFilter(stat.id)}
                className={`rounded-[2px] border bg-[var(--bg-surface)] px-3.5 py-2.5 text-left transition-colors duration-150 cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent-border)]'
                    : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                }`}
              >
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{stat.label}</p>
                <p className={`font-mono-data mt-1 text-[1.25rem] font-semibold leading-none ${stat.valueClass}`}>
                  {stat.value}
                </p>
              </button>
            )
          })}
        </section>
      ) : null}

      {/* Full-width Document Library with Drag & Drop */}
      <section
        aria-labelledby="vault-list-heading"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className="relative min-w-0 space-y-3"
      >
        {isDragging ? (
          <div
            aria-live="polite"
            className="pointer-events-none fixed inset-4 z-30 flex items-center justify-center rounded-[2px] border-2 border-dashed border-[var(--accent)] bg-[var(--accent-soft)] sm:absolute sm:-inset-2 sm:rounded-[2px]"
          >
            <div className="flex flex-col items-center gap-2 text-center">
              <Upload className="h-7 w-7 text-[var(--accent)]" strokeWidth={1.6} aria-hidden="true" />
              <p className="text-[0.875rem] font-medium text-[var(--ink-primary)]">
                Drop file to upload
              </p>
              <p className="text-[0.75rem] text-[var(--ink-muted)]">
                PDF, JPG, PNG, or WebP up to 10 MB
              </p>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 id="vault-list-heading" className="text-[0.9375rem] font-semibold text-[var(--ink-primary)]">
              Document library
            </h2>
            {allDocs.length > 0 ? (
              <span className="font-mono-data text-[0.75rem] text-[var(--ink-muted)]">
                {filteredDocs.length}
              </span>
            ) : null}
          </div>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setQ('')
                setTypeFilter('')
                setStatFilter('all')
              }}
              className="text-[0.75rem] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          ) : null}
        </div>

        {allDocs.length > 0 ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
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
                placeholder="Search filename, purchase, or notes"
                className="h-9 pl-9 text-[0.8125rem]"
              />
            </div>
            <div className="flex items-center gap-2 sm:shrink-0">
              <Select
                aria-label="Filter by document type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-9 min-w-0 flex-1 text-[0.8125rem] sm:w-[190px] sm:flex-none"
              >
                <option value="">All types</option>
                {DOC_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={selectMode}
                onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
                className={`h-9 shrink-0 ${
                  selectMode ? 'border-[var(--accent)] text-[var(--accent-ink)]' : ''
                }`}
              >
                {selectMode ? (
                  <span>Done</span>
                ) : (
                  <>
                    <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                    <span>Select</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : null}

        {selectMode && allDocs.length > 0 ? (
          <div
            role="region"
            aria-label="Bulk actions"
            className="cg-fade-up flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-2.5"
          >
            <label className="inline-flex items-center gap-2.5 text-[0.8125rem] font-medium text-[var(--ink-primary)] cursor-pointer select-none">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allVisibleSelected}
                disabled={filteredDocs.length === 0}
                onChange={toggleSelectAllVisible}
                aria-label="Select all documents"
                className="h-4 w-4 rounded accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed"
              />
              <span>Select all</span>
              <span className="font-mono-data text-[0.75rem] font-normal text-[var(--ink-muted)]">
                {selectedIds.size} selected
              </span>
            </label>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="danger"
                disabled={selectedIds.size === 0 || bulkDeleting}
                onClick={() => setBulkConfirmOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                <span>Delete selected</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkDeleting}
                onClick={exitSelectMode}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <SkeletonRows count={3} />
        ) : allDocs.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-8 w-8" strokeWidth={1.3} />}
            title="Your document vault is empty"
            description="Upload invoices, receipts, or warranty cards (PDF, JPG, PNG, WebP): or drag and drop a file here."
            action={
              <Button
                variant="secondary"
                disabled={upload.isBusy}
                loading={upload.isBusy}
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Upload your first document</span>
              </Button>
            }
          />
        ) : filteredDocs.length === 0 ? (
          <EmptyState
            icon={<Search className="h-8 w-8" strokeWidth={1.3} />}
            title="No documents match your filters"
            description="Try clearing the search query or switching the stat or type filter."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setQ('')
                  setTypeFilter('')
                  setStatFilter('all')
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
                const typeLabel = DOC_TYPE_LABEL[doc.document_type] || doc.document_type
                const isSelected = selectMode && selectedIds.has(doc.id)
                return (
                  <li
                    key={doc.id}
                    onClick={selectMode ? () => toggleSelectOne(doc.id) : undefined}
                    className={`space-y-2.5 px-4 py-3.5 transition-colors duration-150 sm:px-5 ${
                      selectMode
                        ? isSelected
                          ? 'bg-[var(--accent-soft)]/55 ring-1 ring-inset ring-[var(--accent-border)] cursor-pointer select-none'
                          : 'hover:bg-[var(--bg-subtle)]/60 cursor-pointer select-none'
                        : 'hover:bg-[var(--bg-subtle)]/45'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      {/* Left: Optional checkbox + Thumbnail/icon + bold filename + type tag + linked purchase pill + metadata */}
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {selectMode ? (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleSelectOne(doc.id)}
                            aria-label={`Select ${doc.original_filename}`}
                            className="h-4 w-4 shrink-0 rounded accent-[var(--accent)] cursor-pointer"
                          />
                        ) : null}
                        <DocumentThumbnail doc={doc} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {selectMode ? (
                              <span className="max-w-full truncate text-left text-[0.875rem] font-semibold text-[var(--ink-primary)]">
                                {doc.original_filename}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(doc)}
                                className="max-w-full truncate text-left text-[0.875rem] font-semibold text-[var(--ink-primary)] hover:text-[var(--accent-ink)] hover:underline cursor-pointer"
                              >
                                {doc.original_filename}
                              </button>
                            )}
                            <Tag>{typeLabel}</Tag>
                            {doc.item_id && doc.item_name ? (
                              selectMode ? (
                                <span className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--accent-ink)]">
                                  <span className="max-w-[160px] truncate">{doc.item_name}</span>
                                </span>
                              ) : (
                                <Link
                                  to={`/purchases/${doc.item_id}`}
                                  className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--accent-ink)] hover:underline"
                                >
                                  <span className="max-w-[160px] truncate">{doc.item_name}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </Link>
                              )
                            ) : !selectMode ? (
                              <button
                                type="button"
                                onClick={() => setLinkDoc(doc)}
                                className="inline-flex items-center gap-1 rounded-[2px] border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                              >
                                <Plus className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                                <span>Link purchase</span>
                              </button>
                            ) : null}
                          </div>
                          <p className="font-mono-data mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                            {formatFileSize(doc.file_size_bytes)} · {formatDate(doc.uploaded_at)}
                          </p>
                        </div>
                      </div>

                      {/* Right: Status badge + Preview + ... menu */}
                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                        {selectMode
                          ? renderStatusBadge(doc, () => toggleSelectOne(doc.id))
                          : renderStatusBadge(doc, () => setPreviewDoc(doc))}
                        {!selectMode ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              aria-label={`Preview ${doc.original_filename}`}
                              onClick={() => setPreviewDoc(doc)}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Preview</span>
                            </Button>
                            <DocumentActionsMenu
                              doc={doc}
                              retrying={retryingId === doc.id}
                              onEdit={() => setEditDoc(doc)}
                              onLinkPurchase={() => setLinkDoc(doc)}
                              onMarkReviewed={() => void handleMarkReviewed(doc)}
                              onDownload={() => void api.downloadDocument(doc)}
                              onRescan={() => void handleRescan(doc.id)}
                              onDelete={() => setDeleteTarget(doc)}
                            />
                          </>
                        ) : null}
                      </div>
                    </div>

                    {doc.processing_error && !selectMode ? (
                      <NoticeBanner tone="warn">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>{doc.processing_error}</span>
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={retryingId === doc.id}
                            onClick={() => void handleRescan(doc.id)}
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

      {/* Collapsible Slide-Over "Ask documents" Drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-40 flex justify-end">
          <button
            type="button"
            aria-label="Close Ask documents drawer"
            className="fixed inset-0 bg-black/35"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="ask-drawer-heading"
            className="cg-drawer-in relative z-10 flex h-full w-full flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] sm:max-w-[440px]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3.5 sm:px-5 sm:py-4">
              <div>
                <h2
                  id="ask-drawer-heading"
                  className="text-[1rem] font-semibold text-[var(--ink-primary)]"
                >
                  Ask documents
                </h2>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                  Answers cite your uploaded files directly.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close Ask documents"
                className="rounded-[2px] p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {!loading && !assistantEnabled ? (
                <div className="rounded-[2px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] p-5 text-center">
                  <MessageSquare
                    className="mx-auto h-7 w-7 text-[var(--ink-muted)]"
                    strokeWidth={1.4}
                    aria-hidden="true"
                  />
                  <h3 className="mt-2.5 text-[0.875rem] font-medium text-[var(--ink-primary)]">
                    Upload a document to start asking questions.
                  </h3>
                  {failedCount > 0 ? (
                    <p className="mt-1 text-[0.75rem] text-[var(--ink-secondary)]">
                      {failedCount} file(s) failed extraction: re-scan or upload a readable PDF.
                    </p>
                  ) : null}
                  <div className="mt-3.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={upload.isBusy}
                      loading={upload.isBusy}
                      onClick={() => fileRef.current?.click()}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Upload document</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="ask-scope-select"
                    className="text-[0.75rem] font-medium text-[var(--ink-secondary)]"
                  >
                    Search scope
                  </label>
                  <Select
                    id="ask-scope-select"
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                    className="h-9 text-[0.8125rem]"
                  >
                    <option value="">All searchable documents ({processedDocs.length})</option>
                    {processedDocs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.original_filename}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              {askError ? <NoticeBanner tone="danger">{askError}</NoticeBanner> : null}

              {askResult ? (
                <div className="space-y-3 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag tone={askResult.insufficient_evidence ? 'warn' : 'success'}>
                      {askResult.insufficient_evidence ? 'Insufficient evidence' : 'Grounded'}
                    </Tag>
                    <Tag mono>{askResult.retrieval_mode}</Tag>
                  </div>
                  <p className="whitespace-pre-line text-[0.8125rem] leading-relaxed text-[var(--ink-primary)]">
                    {askResult.answer}
                  </p>
                  {askResult.citations.length > 0 ? (
                    <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                      <p className="text-[0.75rem] font-medium text-[var(--ink-secondary)]">Sources</p>
                      {askResult.citations.map((c, idx) => (
                        <div
                          key={idx}
                          className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[0.75rem]"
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
                                className="text-[0.75rem] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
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
                    <p className="text-[0.75rem] text-[var(--ink-muted)]">{askResult.notice}</p>
                  ) : null}
                </div>
              ) : assistantEnabled ? (
                <div className="space-y-2 text-[0.75rem]">
                  <p className="font-medium text-[var(--ink-secondary)]">Try asking:</p>
                  <div className="flex flex-wrap gap-2">
                    {SUGGESTED_QUESTIONS.map((promptText) => (
                      <button
                        key={promptText}
                        type="button"
                        disabled={asking}
                        onClick={() => void submitQuestion(promptText)}
                        className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-left text-[0.75rem] text-[var(--ink-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] disabled:opacity-50 cursor-pointer"
                      >
                        {promptText}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <form
              onSubmit={handleAsk}
              className="flex items-center gap-2 border-t border-[var(--border-subtle)] px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
            >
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
                className="h-9 w-9 shrink-0 px-0"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>
          </aside>
        </div>
      ) : null}

      <DocumentPreviewModal
        doc={previewDoc}
        purchases={purchases}
        onClose={handleClosePreview}
        onUpdated={replaceDocInState}
        onAskAboutDoc={openDrawerForDoc}
      />

      <EditDocumentModal
        doc={editDoc}
        onSave={handleSaveEdit}
        onClose={handleCloseEdit}
      />

      <PurchasePickerModal
        open={linkDoc !== null}
        doc={linkDoc}
        purchases={purchases}
        onSelect={(itemId) => handleLinkPurchase(linkDoc!.id, itemId)}
        onClose={handleCloseLink}
      />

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

      <ConfirmDialog
        open={bulkConfirmOpen}
        title={`Delete ${selectedIds.size} ${selectedIds.size === 1 ? 'document' : 'documents'}?`}
        description="This cannot be undone. The selected files, extracted text, searchable chunks, and embeddings will be permanently removed."
        confirmLabel={`Delete ${selectedIds.size} ${selectedIds.size === 1 ? 'document' : 'documents'}`}
        danger
        loading={bulkDeleting}
        onConfirm={() => void handleBulkDelete()}
        onCancel={() => setBulkConfirmOpen(false)}
      />

      <UploadToast toast={upload.toast} onDismiss={upload.dismissToast} />
    </div>
  )
}
