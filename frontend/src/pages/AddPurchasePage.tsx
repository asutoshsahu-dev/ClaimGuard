import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronUp, FileUp, Plus, Trash2 } from '../components/icons'
import { api, ApiError } from '../api/client'
import type {
  CoverageSourceType,
  ExtractedField,
  InvoiceExtraction,
  ReturnPolicyType,
} from '../api/types'
import { useAuth } from '../app/AuthContext'
import {
  Button,
  Card,
  ErrorSummary,
  Field,
  Input,
  NoticeBanner,
  PageHeader,
  Select,
  Tag,
  Textarea,
} from '../components/ui'
import {
  AnimatedCheckmark,
  ExtractionWarningNotice,
  friendlyUploadError,
  UploadProgressBar,
  UploadProgressCard,
  useUploadFeedback,
  validateUploadFile,
} from '../components/UploadFeedback'
import {
  addCalendarMonthsIso,
  formatDate,
  formatFileSize,
  normalizeExtractedDate,
  rupeesInputToPaise,
} from '../lib/format'

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
}

interface CoverageDraft {
  part_name: string
  coverage_start_date: string
  duration_months: string
  expires_on: string
  source_type: CoverageSourceType
  source_excerpt: string
}

const todayIso = () => new Date().toISOString().slice(0, 10)

function EvidenceNote({ label, field }: { label: string; field: ExtractedField }) {
  if (!field.value && !field.evidence) return null
  return (
    <div className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-[0.75rem]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-[var(--ink-primary)]">{label}</span>
        <div className="flex items-center gap-1.5">
          {field.page_number ? <Tag mono>p.{field.page_number}</Tag> : null}
          {field.confidence != null ? (
            <span className="font-mono-data text-[var(--ink-muted)]">
              ~{Math.round(field.confidence * 100)}%
            </span>
          ) : null}
        </div>
      </div>
      {field.evidence ? (
        <p className="mt-1.5 text-[var(--ink-secondary)]">“{field.evidence}”</p>
      ) : null}
    </div>
  )
}

export function AddPurchasePage() {
  const { user } = useAuth()
  const currencyCode = (user?.default_currency || 'INR').toUpperCase()
  const currencySymbol = CURRENCY_SYMBOLS[currencyCode] || '₹'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const initialTab = params.get('tab') === 'upload' ? 'upload' : 'manual'
  const [tab, setTab] = useState<'upload' | 'paste' | 'manual'>(initialTab)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const lastFileRef = useRef<File | null>(null)
  const upload = useUploadFeedback()
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `item-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )

  const [dragActive, setDragActive] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const [pastedText, setPastedText] = useState('')
  const [documentId, setDocumentId] = useState<string | null>(null)
  const [extraction, setExtraction] = useState<InvoiceExtraction | null>(null)
  const [duplicateNotice, setDuplicateNotice] = useState(false)

  // Progressive disclosure toggles (collapsed by default)
  const [showReturnSection, setShowReturnSection] = useState(false)
  const [showMoreDetails, setShowMoreDetails] = useState(false)

  // Purchase form fields
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [merchant, setMerchant] = useState('')
  const [category, setCategory] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(todayIso())
  const [priceRupees, setPriceRupees] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [serialNumber, setSerialNumber] = useState('')
  const [returnDeadline, setReturnDeadline] = useState('')
  const [returnPolicyType, setReturnPolicyType] = useState<ReturnPolicyType>('unknown')
  const [returnPolicySource, setReturnPolicySource] = useState('')
  const [notes, setNotes] = useState('')
  const [coverages, setCoverages] = useState<CoverageDraft[]>([
    {
      part_name: 'Main device',
      coverage_start_date: todayIso(),
      duration_months: '12',
      expires_on: '',
      source_type: 'user_entered',
      source_excerpt: '',
    },
  ])

  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Array<{ fieldId?: string; message: string }>>([])

  const applyExtraction = (docId: string, ext: InvoiceExtraction | null, duplicate: boolean) => {
    setDocumentId(docId)
    setDuplicateNotice(duplicate)
    setExtraction(ext)
    if (ext) {
      if (ext.product_name.value) setName(ext.product_name.value)
      if (ext.brand.value) setBrand(ext.brand.value)
      if (ext.merchant.value) setMerchant(ext.merchant.value)
      if (ext.category.value) setCategory(ext.category.value)
      const normDate = normalizeExtractedDate(ext.purchase_date.value)
      if (normDate) {
        setPurchaseDate(normDate)
        setCoverages((prev) =>
          prev.map((c, idx) => (idx === 0 ? { ...c, coverage_start_date: normDate } : c)),
        )
      }
      if (ext.total_amount.value) {
        const numericAmount = ext.total_amount.value
          .replace(/^(?:INR|USD|EUR|GBP|Rs\.?)\s*/i, '')
          .replace(/[,\s₹$€£]/g, '')
          .trim()
        setPriceRupees(numericAmount || ext.total_amount.value)
      }
      if (ext.invoice_number.value) setInvoiceNumber(ext.invoice_number.value)
      if (ext.serial_number.value) setSerialNumber(ext.serial_number.value)
      if (ext.return_policy_text.value) {
        setReturnPolicySource(ext.return_policy_text.value)
        setShowReturnSection(true)
      }
      if (
        ext.invoice_number.value ||
        ext.serial_number.value ||
        ext.brand.value ||
        ext.category.value
      ) {
        setShowMoreDetails(true)
      }
      if (ext.warranty_text.value) {
        setCoverages((prev) =>
          prev.map((c, idx) =>
            idx === 0
              ? { ...c, source_type: 'document', source_excerpt: ext.warranty_text.evidence || '' }
              : c,
          ),
        )
      }
    }
  }

  const handleFile = async (file: File) => {
    if (upload.isBusy || parsing) return
    lastFileRef.current = file
    setParseError(null)
    const validationErr = validateUploadFile(file)
    if (validationErr) {
      upload.fail(validationErr, file.name, 'inline')
      setParseError(validationErr)
      return
    }
    setParsing(true)
    upload.start(file.name, file.size)
    try {
      const res = await api.parseInvoiceFile(file, upload.reportUploadProgress)
      applyExtraction(
        res.document.id,
        res.extraction?.extraction ?? null,
        res.document.duplicate_of_existing,
      )
      if (res.document.processing_status === 'failed' && res.document.processing_error) {
        setParseError(res.document.processing_error)
        upload.fail(res.document.processing_error, res.document.original_filename, 'inline')
      } else {
        upload.succeed('Invoice uploaded: ready for review.', 'inline')
      }
    } catch (err) {
      const msg = friendlyUploadError(err, 'Upload failed. Please try again.')
      setParseError(msg)
      upload.fail(msg, file.name, 'inline')
    } finally {
      setParsing(false)
    }
  }

  const handleRemoveUploaded = () => {
    upload.reset()
    lastFileRef.current = null
    setDocumentId(null)
    setExtraction(null)
    setDuplicateNotice(false)
    setParseError(null)
  }

  const handleDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragActive(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleFile(file)
  }

  const handleParseText = async () => {
    if (pastedText.trim().length < 5) {
      setParseError('Paste at least a few lines from an order confirmation or invoice.')
      return
    }
    setParseError(null)
    setParsing(true)
    try {
      const res = await api.parseInvoiceText(pastedText)
      applyExtraction(
        res.document.id,
        res.extraction?.extraction ?? null,
        res.document.duplicate_of_existing,
      )
    } catch (err) {
      setParseError(err instanceof ApiError ? err.message : 'Could not parse text.')
    } finally {
      setParsing(false)
    }
  }

  const addCoverageRow = () => {
    setCoverages((prev) => [
      ...prev,
      {
        part_name: '',
        coverage_start_date: purchaseDate || todayIso(),
        duration_months: '',
        expires_on: '',
        source_type: 'user_entered',
        source_excerpt: '',
      },
    ])
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const nextErrors: Array<{ fieldId?: string; message: string }> = []
    if (!name.trim()) nextErrors.push({ fieldId: 'item-name', message: 'Enter a product name' })
    if (!purchaseDate) nextErrors.push({ fieldId: 'item-date', message: 'Choose a purchase date' })

    const parsedPaise = priceRupees.trim() ? rupeesInputToPaise(priceRupees) : null
    if (priceRupees.trim() && parsedPaise === null) {
      nextErrors.push({ fieldId: 'item-price', message: 'Enter a valid amount (e.g. 12999 or 12999.50)' })
    }
    if (returnDeadline && returnDeadline < purchaseDate) {
      setShowReturnSection(true)
      nextErrors.push({
        fieldId: 'item-return-deadline',
        message: 'Return deadline cannot be earlier than the purchase date',
      })
    }

    const activeCoverages = coverages.filter((c) => c.part_name.trim())
    for (let i = 0; i < activeCoverages.length; i += 1) {
      const c = activeCoverages[i]
      if (!c.expires_on && (!c.duration_months || Number(c.duration_months) <= 0)) {
        nextErrors.push({
          fieldId: `cov-duration-${i}`,
          message: `Warranty row ${i + 1} (${c.part_name}): enter duration months or an explicit expiry date`,
        })
      }
    }

    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }

    setErrors([])
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        brand: brand.trim() || null,
        merchant: merchant.trim() || null,
        category: category.trim() || null,
        purchase_date: purchaseDate,
        date_basis: 'purchase_date' as const,
        price_paise: parsedPaise,
        currency: currencyCode,
        invoice_number: invoiceNumber.trim() || null,
        serial_number: serialNumber.trim() || null,
        return_deadline_date: returnDeadline || null,
        return_policy_type: returnDeadline ? returnPolicyType : null,
        return_policy_source: returnPolicySource.trim() || null,
        notes: notes.trim() || null,
        document_id: documentId,
        coverages: activeCoverages.map((c) => ({
          part_name: c.part_name.trim(),
          coverage_start_date: c.coverage_start_date || purchaseDate,
          duration_months: c.duration_months ? Number(c.duration_months) : null,
          expires_on: c.expires_on || null,
          source_type: c.source_type,
          source_excerpt: c.source_excerpt.trim() || null,
        })),
      }
      const created = documentId
        ? await api.confirmExtraction(documentId, payload)
        : await api.createItem(payload, idempotencyKeyRef.current)
      navigate(`/purchases/${created.id}`)
    } catch (err) {
      setErrors([
        { message: err instanceof ApiError ? err.message : 'Could not save purchase. Your entered values are preserved.' },
      ])
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`space-y-5 pb-6 ${extraction ? 'max-w-[1120px]' : 'max-w-[760px]'}`}>
      <PageHeader
        title="Add purchase"
        subtitle="Upload an invoice, paste text, or enter details manually."
      />

      <div
        className="flex w-full max-w-full overflow-x-auto rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:inline-flex sm:w-auto"
        role="tablist"
        aria-label="Input method"
      >
        {[
          { id: 'upload', label: 'Upload invoice' },
          { id: 'paste', label: 'Paste text' },
          { id: 'manual', label: 'Manual entry' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id as 'upload' | 'paste' | 'manual')}
            className={`flex-1 shrink-0 whitespace-nowrap rounded-[2px] px-3 py-1.5 text-[0.8125rem] font-medium cursor-pointer transition-colors duration-150 sm:flex-none sm:px-3.5 ${
              tab === t.id
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-subtle)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-transparent'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'upload' ? (
        <Card className="p-5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            disabled={upload.isBusy || parsing}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void handleFile(file)
              e.target.value = ''
            }}
          />

          <div
            className={`relative flex flex-col justify-center rounded-[2px] transition-[border-color,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              upload.phase === 'success'
                ? 'min-h-[68px] border border-solid border-[var(--border-strong)] bg-[var(--bg-uploaded-card)] px-4 py-[14px]'
                : dragActive
                  ? 'min-h-[188px] border border-dashed border-[var(--accent)] bg-[var(--bg-hover)] px-6 py-8'
                  : 'min-h-[188px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-6 py-8'
            }`}
            onDragOver={(e) => {
              e.preventDefault()
              if (!upload.isBusy && upload.phase !== 'success') setDragActive(true)
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
          >
            {upload.phase === 'uploading' || upload.phase === 'extracting' ? (
              <div
                role="status"
                aria-live="polite"
                className="mx-auto w-full max-w-md space-y-3 text-left"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[0.875rem] font-medium text-[var(--ink-primary)]">
                      {upload.fileName}
                    </p>
                    {upload.fileSize > 0 ? (
                      <p className="font-mono-data text-[0.75rem] text-[var(--ink-muted)]">
                        {formatFileSize(upload.fileSize)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[0.75rem]">
                    <span className="font-medium text-[var(--ink-secondary)]">
                      {upload.phase === 'extracting' ? 'Reading invoice...' : 'Uploading...'}
                    </span>
                    <span className="font-mono-data min-w-[34px] text-right font-semibold text-[var(--ink-primary)]">
                      {Math.round(upload.progress)}%
                    </span>
                  </div>
                </div>
                <UploadProgressBar phase={upload.phase} percent={upload.progress} />
              </div>
            ) : upload.phase === 'success' ? (
              <div className="cg-fade-up flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <AnimatedCheckmark className="h-5 w-5" />
                  <div className="min-w-0">
                    <p className="truncate text-[0.875rem] font-medium leading-tight text-[var(--ink-primary)]">
                      {upload.fileName || 'Invoice uploaded'}
                    </p>
                    <p className="font-mono-data mt-0.5 text-[0.75rem] leading-tight text-[var(--ink-muted)]">
                      {upload.fileSize > 0 ? `${formatFileSize(upload.fileSize)} · ` : ''}
                      Ready for review
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Replace
                  </Button>
                  <button
                    type="button"
                    onClick={handleRemoveUploaded}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[2px] px-2.5 text-[0.8125rem] font-medium text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--crit-bg)] hover:text-[var(--crit-ink)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="cg-fade-up flex flex-col items-center justify-center text-center">
                <FileUp
                  className={`h-7 w-7 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    dragActive ? '-translate-y-0.5 text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                  }`}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <p className="mt-3 text-[0.875rem] font-medium text-[var(--ink-primary)]">
                  Drop a PDF, JPG, PNG, or WEBP invoice here
                </p>
                <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">
                  Maximum file size 10 MB. Files remain private to your account.
                </p>
                <Button
                  variant="secondary"
                  disabled={upload.isBusy || parsing}
                  className="mt-4"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose file
                </Button>
              </div>
            )}
          </div>

          {upload.phase === 'error' ? (
            <div className="mt-4">
              <UploadProgressCard
                phase={upload.phase}
                fileName={upload.fileName}
                errorMessage={upload.errorMessage}
                onRetry={lastFileRef.current ? () => void handleFile(lastFileRef.current!) : undefined}
                onDismiss={upload.reset}
              />
            </div>
          ) : parseError && upload.phase === 'idle' ? (
            <div className="mt-4">
              <NoticeBanner tone="warn">{parseError}</NoticeBanner>
            </div>
          ) : null}
        </Card>
      ) : null}

      {tab === 'paste' ? (
        <Card className="p-5 space-y-3">
          <Field id="paste-order-text" label="Order confirmation or invoice text">
            <Textarea
              id="paste-order-text"
              rows={6}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Paste invoice text including merchant, invoice number, date, total amount, and warranty lines."
            />
          </Field>
          <div className="flex items-center gap-3">
            <Button loading={parsing} onClick={handleParseText}>
              Extract fields
            </Button>
            {parseError ? <span className="text-[0.8125rem] text-[var(--crit-ink)]">{parseError}</span> : null}
          </div>
        </Card>
      ) : null}

      {duplicateNotice ? (
        <NoticeBanner tone="warn">
          This exact file was already uploaded to your vault (matched by SHA-256 hash). Reviewing the existing extraction below.
        </NoticeBanner>
      ) : null}

      {extraction?.warnings?.length ? (
        <ExtractionWarningNotice warnings={extraction.warnings} extraction={extraction} />
      ) : null}

      <div className={`grid grid-cols-1 items-start gap-6 ${extraction ? 'lg:grid-cols-[minmax(0,760px)_minmax(0,1fr)]' : ''}`}>
        <form onSubmit={handleSubmit} noValidate className="min-w-0 space-y-4">
          <ErrorSummary items={errors} />

          {/* 1. Core Form + Default Warranty Section (Single Clean Card) */}
          <Card className="space-y-5 p-5 sm:p-6">
            <div className="space-y-4">
              <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">Purchase details</h2>
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field id="item-name" label="Product name" required>
                    <Input
                      id="item-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. ThinkPad E14 Gen 6"
                    />
                  </Field>
                </div>

                <Field id="item-date" label="Purchase date" required>
                  <Input
                    id="item-date"
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => {
                      const nextDate = e.target.value
                      setPurchaseDate(nextDate)
                      setCoverages((prev) =>
                        prev.map((c, idx) =>
                          idx === 0 ? { ...c, coverage_start_date: nextDate } : c,
                        ),
                      )
                    }}
                  />
                </Field>

                <Field id="item-price" label="Amount paid">
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[0.875rem] text-[var(--ink-muted)]"
                    >
                      {currencySymbol}
                    </span>
                    <Input
                      id="item-price"
                      inputMode="decimal"
                      value={priceRupees}
                      onChange={(e) => setPriceRupees(e.target.value)}
                      placeholder="78,490"
                      className="font-mono-data pl-7"
                    />
                  </div>
                </Field>

                <div className="sm:col-span-2">
                  <Field id="item-merchant" label="Merchant / seller">
                    <Input
                      id="item-merchant"
                      value={merchant}
                      onChange={(e) => setMerchant(e.target.value)}
                      placeholder="e.g. Amazon, Croma, Flipkart"
                    />
                  </Field>
                </div>
              </div>
            </div>

            {/* Warranty section right below core fields */}
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[0.9375rem] font-medium text-[var(--ink-primary)]">Warranty</h2>
                <Button size="sm" variant="secondary" onClick={addCoverageRow}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add part</span>
                </Button>
              </div>

              <div className="space-y-3">
                {coverages.map((cov, idx) => {
                  const baseDate = cov.coverage_start_date || purchaseDate
                  const monthsNum = cov.duration_months ? Number(cov.duration_months) : NaN
                  const previewExpiry = cov.expires_on
                    ? cov.expires_on
                    : Number.isInteger(monthsNum) && monthsNum > 0
                      ? addCalendarMonthsIso(baseDate, monthsNum)
                      : null

                  return (
                    <div
                      key={idx}
                      className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.75rem] font-medium text-[var(--ink-secondary)]">
                          {coverages.length === 1 ? 'Coverage' : `Coverage ${idx + 1}`}
                        </span>
                        <div className="flex items-center gap-2">
                          {previewExpiry ? (
                            <span className="font-mono-data text-[0.75rem] text-[var(--ink-muted)]">
                              Expires {formatDate(previewExpiry)}
                            </span>
                          ) : null}
                          {coverages.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => setCoverages((p) => p.filter((_, i) => i !== idx))}
                              aria-label={`Remove coverage ${idx + 1}`}
                              className="rounded-[2px] p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--crit-ink)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 items-start gap-3 min-[480px]:grid-cols-2 sm:grid-cols-4">
                        <div className="min-[480px]:col-span-2">
                          <Field id={`cov-part-${idx}`} label="Component">
                            <Input
                              id={`cov-part-${idx}`}
                              value={cov.part_name}
                              onChange={(e) =>
                                setCoverages((p) =>
                                  p.map((r, i) => (i === idx ? { ...r, part_name: e.target.value } : r)),
                                )
                              }
                              placeholder="Battery, Display, Charger"
                            />
                          </Field>
                        </div>
                        <Field id={`cov-duration-${idx}`} label="Months">
                          <Input
                            id={`cov-duration-${idx}`}
                            type="number"
                            min={1}
                            max={240}
                            value={cov.duration_months}
                            onChange={(e) =>
                              setCoverages((p) =>
                                p.map((r, i) =>
                                  i === idx ? { ...r, duration_months: e.target.value, expires_on: '' } : r,
                                ),
                              )
                            }
                            placeholder="12"
                            className="font-mono-data"
                          />
                        </Field>
                        <Field id={`cov-expiry-${idx}`} label="Or expiry date">
                          <Input
                            id={`cov-expiry-${idx}`}
                            type="date"
                            value={cov.expires_on}
                            onChange={(e) =>
                              setCoverages((p) =>
                                p.map((r, i) => (i === idx ? { ...r, expires_on: e.target.value } : r)),
                              )
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </Card>

          {/* 2. Optional expandable toggles */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={showReturnSection}
              onClick={() => setShowReturnSection((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-[0.8125rem] font-medium text-[var(--ink-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              {showReturnSection ? (
                <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              )}
              <span>Add return deadline</span>
            </button>

            <button
              type="button"
              aria-expanded={showMoreDetails}
              onClick={() => setShowMoreDetails((v) => !v)}
              className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-left text-[0.8125rem] font-medium text-[var(--ink-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              {showMoreDetails ? (
                <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              )}
              <span>More details (Invoice ID, Serial, Brand, Notes)</span>
            </button>
          </div>

          {showReturnSection ? (
            <Card className="cg-fade-up p-5 space-y-4">
              <h2 className="text-[0.9375rem] font-medium text-[var(--ink-primary)]">Return deadline</h2>
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                <Field id="item-return-deadline" label="Return deadline date">
                  <Input
                    id="item-return-deadline"
                    type="date"
                    value={returnDeadline}
                    onChange={(e) => setReturnDeadline(e.target.value)}
                  />
                </Field>
                <Field id="item-return-type" label="Policy type">
                  <Select
                    id="item-return-type"
                    value={returnPolicyType}
                    onChange={(e) => setReturnPolicyType(e.target.value as ReturnPolicyType)}
                  >
                    <option value="unknown">Select policy type</option>
                    <option value="return">Return</option>
                    <option value="replacement">Replacement</option>
                    <option value="exchange">Exchange</option>
                  </Select>
                </Field>
                {returnPolicySource.trim() || extraction?.return_policy_text.value ? (
                  <div className="sm:col-span-2">
                    <Field id="item-return-source" label="Extracted policy excerpt">
                      <Input
                        id="item-return-source"
                        value={returnPolicySource}
                        onChange={(e) => setReturnPolicySource(e.target.value)}
                      />
                    </Field>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          {showMoreDetails ? (
            <Card className="cg-fade-up p-5 space-y-4">
              <h2 className="text-[0.9375rem] font-medium text-[var(--ink-primary)]">More details</h2>
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                <Field id="item-invoice" label="Invoice / order number">
                  <Input
                    id="item-invoice"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="font-mono-data"
                  />
                </Field>
                <Field id="item-serial" label="Serial number / IMEI">
                  <Input
                    id="item-serial"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    className="font-mono-data"
                  />
                </Field>
                <Field id="item-brand" label="Brand">
                  <Input
                    id="item-brand"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                  />
                </Field>
                <Field id="item-category" label="Category">
                  <Input
                    id="item-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Electronics, Appliances, Footwear"
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field id="item-notes" label="Notes">
                    <Textarea
                      id="item-notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Any extra context, seller support URL, or purchase remarks."
                    />
                  </Field>
                </div>
              </div>
            </Card>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" loading={saving}>
              Save purchase
            </Button>
            <Button variant="secondary" onClick={() => navigate('/purchases')}>
              Cancel
            </Button>
          </div>
        </form>

        {extraction ? (
          <aside className="space-y-3">
            <Card className="p-4 space-y-3 lg:sticky lg:top-6">
              <div>
                <h2 className="text-[0.9375rem] font-medium text-[var(--ink-primary)]">Source evidence</h2>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                  Confidence estimates are not proof of correctness. Compare against your original document.
                </p>
              </div>
              <div className="space-y-2">
                <EvidenceNote label="Product" field={extraction.product_name} />
                <EvidenceNote label="Brand" field={extraction.brand} />
                <EvidenceNote label="Merchant" field={extraction.merchant} />
                <EvidenceNote label="Invoice number" field={extraction.invoice_number} />
                <EvidenceNote label="Purchase date" field={extraction.purchase_date} />
                <EvidenceNote label="Total amount" field={extraction.total_amount} />
                <EvidenceNote label="Serial number" field={extraction.serial_number} />
                <EvidenceNote label="Warranty clause" field={extraction.warranty_text} />
                <EvidenceNote label="Return policy" field={extraction.return_policy_text} />
              </div>
            </Card>
          </aside>
        ) : null}
      </div>
    </div>
  )
}
