import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Download, FileText, RefreshCw, Search, Send, Trash2, Upload } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { AskResponse, DocumentRecord } from '../api/types'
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

export function DocumentsPage() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [docs, setDocs] = useState<DocumentRecord[]>([])
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
      setDocs(await api.listDocuments(q.trim() || undefined))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load documents.')
    } finally {
      setLoading(false)
    }
  }, [q])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150)
    return () => window.clearTimeout(t)
  }, [load])

  const handleUpload = async (file: File) => {
    setUploading(true)
    setError(null)
    try {
      await api.uploadDocument(file)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not upload document.')
    } finally {
      setUploading(false)
    }
  }

  const handleReprocess = async (docId: string) => {
    setError(null)
    try {
      await api.reprocessDocument(docId)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reprocess document.')
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.deleteDocument(deleteTarget.id)
      if (selectedDocId === deleteTarget.id) setSelectedDocId('')
      setDeleteTarget(null)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete document.')
    } finally {
      setDeleting(false)
    }
  }

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault()
    if (question.trim().length < 2) return
    setAsking(true)
    setAskError(null)
    try {
      setAskResult(await api.askAssistant(question.trim(), selectedDocId || undefined))
    } catch (err) {
      setAskError(err instanceof ApiError ? err.message : 'Could not search documents.')
    } finally {
      setAsking(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        subtitle="Private invoice vault with page-aware search and grounded question answering."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleUpload(file)
                e.target.value = ''
              }}
            />
            <Button loading={uploading} onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Upload document</span>
            </Button>
          </>
        }
      />

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Document list */}
        <section className="space-y-4 lg:col-span-7" aria-labelledby="vault-list-heading">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="vault-list-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
              Stored files
            </h2>
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Filter documents by filename"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter files"
                className="h-9 pl-9"
              />
            </div>
          </div>

          {loading ? (
            <SkeletonRows count={3} />
          ) : docs.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-8 w-8" strokeWidth={1.3} />}
              title="No documents stored"
              description="Upload a PDF invoice, receipt image, or order confirmation to make it searchable."
              action={
                <Button variant="secondary" onClick={() => fileRef.current?.click()}>
                  Upload document
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                {docs.map((doc) => (
                  <li key={doc.id} className="p-4 space-y-2">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[14px] font-medium text-[var(--ink-primary)]">
                            {doc.original_filename}
                          </span>
                          <Tag tone={STATUS_TONE[doc.processing_status] || 'neutral'}>
                            {doc.processing_status.replace('_', ' ')}
                          </Tag>
                          <Select
                            aria-label={`Document type for ${doc.original_filename}`}
                            value={doc.document_type}
                            onChange={(e) => {
                              void api
                                .updateDocumentType(doc.id, e.target.value)
                                .then(() => load())
                                .catch((err) =>
                                  setError(err instanceof ApiError ? err.message : 'Could not update document type.'),
                                )
                            }}
                            className="h-7 w-auto text-[12px] px-2"
                          >
                            <option value="invoice">Invoice</option>
                            <option value="receipt">Receipt</option>
                            <option value="warranty_card">Warranty card</option>
                            <option value="user_manual">User manual</option>
                            <option value="service_record">Service record</option>
                            <option value="return_policy">Return policy</option>
                            <option value="subscription_receipt">Subscription receipt</option>
                            <option value="other">Other</option>
                          </Select>
                        </div>
                        <p className="font-mono-data mt-1 text-[12px] text-[var(--ink-muted)]">
                          {formatFileSize(doc.file_size_bytes)} · {formatDate(doc.uploaded_at)} · #{doc.sha256.slice(0, 8)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedDocId(doc.id === selectedDocId ? '' : doc.id)}
                        >
                          {selectedDocId === doc.id ? 'Selected' : 'Ask'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Download ${doc.original_filename}`}
                          onClick={() => void api.downloadDocument(doc)}
                        >
                          <Download className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Reprocess ${doc.original_filename}`}
                          onClick={() => void handleReprocess(doc.id)}
                        >
                          <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${doc.original_filename}`}
                          onClick={() => setDeleteTarget(doc)}
                        >
                          <Trash2 className="h-4 w-4 text-[var(--crit-ink)]" strokeWidth={1.5} />
                        </Button>
                      </div>
                    </div>
                    {doc.processing_error ? (
                      <NoticeBanner tone="warn">{doc.processing_error}</NoticeBanner>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>

        {/* Grounded RAG Assistant */}
        <section className="space-y-3 lg:col-span-5" aria-labelledby="ask-heading">
          <h2 id="ask-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
            Ask my documents
          </h2>
          <Card className="p-5 space-y-4">
            <p className="text-[13px] text-[var(--ink-secondary)]">
              Answers draw only from your uploaded files with document and page citations.
            </p>
            {selectedDocId ? (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-[var(--accent-ink)]">
                <span className="truncate">
                  Scoped to: {docs.find((d) => d.id === selectedDocId)?.original_filename || 'document'}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDocId('')}
                  className="font-medium underline cursor-pointer shrink-0"
                >
                  All files
                </button>
              </div>
            ) : null}

            <form onSubmit={handleAsk} className="flex gap-2">
              <Input
                aria-label="Ask a question about your documents"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="When does my battery warranty expire?"
              />
              <Button type="submit" loading={asking} aria-label="Submit question">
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
                            <span className="font-medium text-[var(--ink-primary)]">
                              {c.document_name}
                            </span>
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
            ) : (
              <div className="space-y-1.5 text-[12px] text-[var(--ink-muted)]">
                <p className="font-medium text-[var(--ink-secondary)]">Try asking:</p>
                <button
                  type="button"
                  onClick={() => setQuestion('What is the battery pack warranty period?')}
                  className="block text-left hover:text-[var(--accent-ink)] hover:underline cursor-pointer"
                >
                  “What is the battery pack warranty period?”
                </button>
                <button
                  type="button"
                  onClick={() => setQuestion('What does my invoice say about replacement policy?')}
                  className="block text-left hover:text-[var(--accent-ink)] hover:underline cursor-pointer"
                >
                  “What does my invoice say about replacement policy?”
                </button>
              </div>
            )}
          </Card>
        </section>
      </div>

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
    </div>
  )
}
