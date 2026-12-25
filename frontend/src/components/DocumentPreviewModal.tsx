import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, ExternalLink, FileText, X } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { DocumentExtractionResponse, DocumentRecord, ExtractedField } from '../api/types'
import { Button, NoticeBanner, SkeletonRows, Tag } from './ui'
import { humanizeExtractionWarning } from './UploadFeedback'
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

export function DocumentPreviewModal({
  doc,
  onClose,
}: {
  doc: DocumentRecord | null
  onClose: () => void
}) {
  const [tab, setTab] = useState<'preview' | 'extracted'>('preview')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewMime, setPreviewMime] = useState<string>('')
  const [textContent, setTextContent] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)

  const [extraction, setExtraction] = useState<DocumentExtractionResponse | null>(null)
  const [extLoading, setExtLoading] = useState(false)
  const [extError, setExtError] = useState<string | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const loadedExtDocIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!doc) return
    setTab('preview')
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
  }, [doc?.id])

  useEffect(() => {
    if (!doc || tab !== 'extracted') return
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
  }, [doc?.id, tab])

  if (!doc) return null

  const isPdf = previewMime.includes('pdf') || doc.mime_type.includes('pdf')
  const isImage = previewMime.startsWith('image/') || doc.mime_type.startsWith('image/')

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {/* Header */}
        <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.7} aria-hidden="true" />
              <h2
                id="doc-preview-title"
                className="truncate text-[16px] font-semibold text-[var(--ink-primary)]"
              >
                {doc.original_filename}
              </h2>
            </div>
            <p className="font-mono-data mt-0.5 text-[12px] text-[var(--ink-muted)]">
              {formatFileSize(doc.file_size_bytes)} · Uploaded {formatDate(doc.uploaded_at)} · #{doc.sha256.slice(0, 8)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {doc.item_id && doc.item_name ? (
              <Link
                to={`/purchases/${doc.item_id}`}
                onClick={onClose}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
              >
                <span className="max-w-[160px] truncate">{doc.item_name}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => void api.downloadDocument(doc)}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download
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

        {/* Tabs */}
        <div
          className="flex gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 pt-2 sm:px-5"
          role="tablist"
          aria-label="Document details"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preview'}
            onClick={() => setTab('preview')}
            className={`rounded-t-lg border border-b-0 px-3.5 py-2 text-[13px] font-medium cursor-pointer transition-colors ${
              tab === 'preview'
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-ink)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Preview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'extracted'}
            onClick={() => setTab('extracted')}
            className={`rounded-t-lg border border-b-0 px-3.5 py-2 text-[13px] font-medium cursor-pointer transition-colors ${
              tab === 'extracted'
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-ink)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Extracted details
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {tab === 'preview' ? (
            previewLoading ? (
              <SkeletonRows count={4} />
            ) : previewError ? (
              <NoticeBanner tone="danger">{previewError}</NoticeBanner>
            ) : isPdf && previewUrl ? (
              <div className="space-y-2.5">
                <iframe
                  src={previewUrl}
                  title={`Preview of ${doc.original_filename}`}
                  className="h-[62vh] w-full rounded-lg border border-[var(--border-subtle)] bg-white"
                />
                <p className="text-[12px] text-[var(--ink-muted)]">
                  If the embedded PDF preview appears blank in your browser, use the Download button above to open it locally.
                </p>
              </div>
            ) : isImage && previewUrl ? (
              <div className="flex items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                <img
                  src={previewUrl}
                  alt={doc.original_filename}
                  className="max-h-[62vh] max-w-full rounded object-contain"
                />
              </div>
            ) : textContent !== null ? (
              <pre className="max-h-[62vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 font-mono-data text-[12px] leading-relaxed text-[var(--ink-primary)]">
                {textContent}
              </pre>
            ) : (
              <NoticeBanner tone="neutral">
                Inline preview is not available for this file format. Use Download to inspect it directly.
              </NoticeBanner>
            )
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
                <span className="text-[var(--ink-muted)]">Extracted {formatDate(extraction.created_at)}</span>
              </div>

              {extraction.extraction.warnings.length > 0 ? (
                <NoticeBanner tone="warn">
                  <ul className="list-disc space-y-0.5 pl-4">
                    {Array.from(new Set(extraction.extraction.warnings.map(humanizeExtractionWarning))).map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </NoticeBanner>
              ) : null}

              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full min-w-[460px] text-left text-[13px]">
                  <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[12px] text-[var(--ink-secondary)]">
                    <tr>
                      <th scope="col" className="px-3.5 py-2 font-medium">Field</th>
                      <th scope="col" className="px-3.5 py-2 font-medium">Value</th>
                      <th scope="col" className="px-3.5 py-2 font-medium">Confidence</th>
                      <th scope="col" className="px-3.5 py-2 font-medium">Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {EXTRACTION_LABELS.map(({ key, label }) => {
                      const field = extraction.extraction[key] as ExtractedField
                      return (
                        <tr key={key}>
                          <td className="whitespace-nowrap px-3.5 py-2.5 font-medium text-[var(--ink-secondary)]">
                            {label}
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--ink-primary)]">
                            {field.value ? (
                              field.value
                            ) : (
                              <span className="text-[var(--ink-muted)]">Not detected</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5">
                            {field.confidence != null ? (
                              <Tag mono tone={field.confidence >= 0.8 ? 'success' : field.confidence >= 0.5 ? 'warn' : 'neutral'}>
                                {Math.round(field.confidence * 100)}%
                              </Tag>
                            ) : (
                              <span className="text-[var(--ink-muted)]">—</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-[12px] text-[var(--ink-muted)]">
                            {field.evidence ? (
                              <>
                                <span>“{field.evidence}”</span>
                                {field.page_number ? (
                                  <span className="font-mono-data ml-1.5 text-[var(--ink-secondary)]">
                                    p.{field.page_number}
                                  </span>
                                ) : null}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {!doc.item_id ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12px] text-[var(--ink-secondary)]">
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
  )
}
