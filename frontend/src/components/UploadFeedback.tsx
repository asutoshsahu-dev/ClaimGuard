import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, FileText, RefreshCw, X } from './icons'
import { ApiError } from '../api/client'
import type { InvoiceExtraction } from '../api/types'
import { Button } from './ui'

export type UploadPhase = 'idle' | 'uploading' | 'extracting' | 'success' | 'error'

export interface UploadToastState {
  tone: 'success' | 'error'
  message: string
}

export function AnimatedCheckmark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={`${className} shrink-0 text-[var(--success-icon)]`}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.75" opacity="0.3" />
      <path
        d="M7.5 12.4L10.6 15.5L16.8 9"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="butt"
        strokeLinejoin="miter"
        className="text-[var(--success-icon)]"
      />
    </svg>
  )
}

export const EXTRACTION_FIELD_LABELS: Record<string, string> = {
  merchant: 'Merchant',
  invoice_number: 'Invoice number',
  purchase_date: 'Purchase date',
  product_name: 'Product name',
  brand: 'Brand',
  category: 'Category',
  total_amount: 'Total amount',
  currency: 'Currency',
  serial_number: 'Serial number',
  warranty_text: 'Warranty',
  return_policy_text: 'Return policy',
}

function replaceRawFieldKeys(text: string): string {
  return text.replace(
    /\b(merchant|invoice_number|purchase_date|product_name|brand|category|total_amount|currency|serial_number|warranty_text|return_policy_text)\b/g,
    (key) => EXTRACTION_FIELD_LABELS[key] || key,
  )
}

export interface ExtractionNoticeSummary {
  kind: 'empty' | 'partial' | 'other'
  message: string
  fields: string[]
  otherWarnings: string[]
}

export function summarizeExtractionWarnings(
  warnings: string[],
  extraction?: InvoiceExtraction | null,
): ExtractionNoticeSummary | null {
  if (!warnings.length) return null

  const fieldSet = new Set<string>()
  const otherSet = new Set<string>()
  let explicitlyEmpty = false

  for (const raw of warnings) {
    if (
      /does not contain invoice|all (extracted )?fields are null|no invoice (data|info|details)/i.test(
        raw,
      )
    ) {
      explicitlyEmpty = true
      continue
    }

    const droppedMatch = raw.match(
      /^Dropped (?:unverified or unsafe value proposed for )?'([a-z_]+)'/i,
    )
    if (droppedMatch) {
      const key = droppedMatch[1]
      fieldSet.add(EXTRACTION_FIELD_LABELS[key] || key.replace(/_/g, ' '))
      continue
    }

    const cleaned = replaceRawFieldKeys(raw).trim()
    if (cleaned) otherSet.add(cleaned)
  }

  const coreFound = extraction
    ? [
        extraction.product_name.value,
        extraction.merchant.value,
        extraction.invoice_number.value,
        extraction.total_amount.value,
        extraction.purchase_date.value,
      ].some(Boolean)
    : true

  const fields = Array.from(fieldSet)
  const otherWarnings = Array.from(otherSet)

  if (explicitlyEmpty || fields.length >= 5 || (extraction && !coreFound)) {
    return {
      kind: 'empty',
      message: "We couldn't detect invoice details in this file. Please fill in the fields below manually.",
      fields: [],
      otherWarnings: [],
    }
  }

  if (fields.length > 0) {
    return {
      kind: 'partial',
      message: "A few details couldn't be detected: please fill in:",
      fields,
      otherWarnings,
    }
  }

  if (otherWarnings.length > 0) {
    return {
      kind: 'other',
      message: otherWarnings[0],
      fields: [],
      otherWarnings: otherWarnings.slice(1),
    }
  }

  return null
}

export function ExtractionWarningNotice({
  warnings,
  extraction,
}: {
  warnings: string[]
  extraction?: InvoiceExtraction | null
}) {
  const summary = summarizeExtractionWarnings(warnings, extraction)
  if (!summary) return null

  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-[2px] border border-[var(--alert-border)] bg-[var(--alert-bg)] px-3.5 py-2.5 text-[0.8125rem] text-[var(--alert-ink)]"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span>{summary.message}</span>
          {summary.fields.length > 0 ? (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {summary.fields.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center rounded-[2px] border border-[var(--alert-border)] bg-[var(--alert-icon-bg)]/50 px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--alert-ink)]"
                >
                  {label}
                </span>
              ))}
            </span>
          ) : null}
        </div>
        {summary.otherWarnings.length > 0 ? (
          <p className="text-[0.75rem] opacity-90">{summary.otherWarnings.join(' · ')}</p>
        ) : null}
      </div>
    </div>
  )
}

export function humanizeExtractionWarning(raw: string): string {
  if (/does not contain invoice|all (extracted )?fields are null|no invoice (data|info|details)/i.test(raw)) {
    return "We couldn't detect invoice details in this file. Please fill in the fields below manually."
  }
  return replaceRawFieldKeys(raw)
}

export function friendlyUploadError(err: unknown, fallback = 'Upload failed. Please try again.'): string {
  const raw =
    err instanceof ApiError
      ? err.message
      : err instanceof Error
        ? err.message
        : ''
  if (/install tesseract|no selectable text layer/i.test(raw)) {
    return "We couldn't read text from this scanned PDF. Paste the invoice text or enter the details manually."
  }
  if (/tesseract.*not installed|ocr engine.*not installed/i.test(raw)) {
    return "We couldn't read text from this image. Upload a text-based PDF, paste the text, or enter details manually."
  }
  if (err instanceof ApiError) {
    if (err.code === 'UNSUPPORTED_FILE_TYPE' || err.status === 415) {
      return 'Unsupported file type. Upload a PDF, JPG, PNG, or WebP file.'
    }
    if (err.status === 413 || /size limit|too large/i.test(err.message)) {
      return 'File exceeds size limit.'
    }
    return raw || fallback
  }
  if (raw) {
    return raw
  }
  return fallback
}

function humanizeUploadErrorText(message: string | null): string {
  if (!message) return 'Upload failed. Please try again.'
  if (/install tesseract|no selectable text layer/i.test(message)) {
    return "We couldn't read text from this scanned PDF. Paste the invoice text or enter the details manually."
  }
  if (/tesseract.*not installed|ocr engine.*not installed/i.test(message)) {
    return "We couldn't read text from this image. Upload a text-based PDF, paste the text, or enter details manually."
  }
  return message
}

const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
])
const ALLOWED_EXT = /\.(pdf|jpe?g|png|webp)$/i

export function validateUploadFile(file: File, maxBytes = 10 * 1024 * 1024): string | null {
  if (file.size > maxBytes) {
    return 'File exceeds size limit.'
  }
  if (file.type && !ALLOWED_TYPES.has(file.type) && !ALLOWED_EXT.test(file.name)) {
    return 'Unsupported file type. Upload a PDF, JPG, PNG, or WebP file.'
  }
  if (!file.type && !ALLOWED_EXT.test(file.name)) {
    return 'Unsupported file type. Upload a PDF, JPG, PNG, or WebP file.'
  }
  return null
}

export function useUploadFeedback() {
  const [phase, setPhase] = useState<UploadPhase>('idle')
  const [fileName, setFileName] = useState<string>('')
  const [fileSize, setFileSize] = useState<number>(0)
  const [progress, setProgress] = useState<number>(0)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [toast, setToast] = useState<UploadToastState | null>(null)
  const extractTimerRef = useRef<number | null>(null)
  const tickTimerRef = useRef<number | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const clearTimers = useCallback(() => {
    if (extractTimerRef.current !== null) {
      window.clearTimeout(extractTimerRef.current)
      extractTimerRef.current = null
    }
    if (tickTimerRef.current !== null) {
      window.clearInterval(tickTimerRef.current)
      tickTimerRef.current = null
    }
  }, [])

  const beginExtractionTicks = useCallback(() => {
    if (tickTimerRef.current !== null) return
    setPhase((prev) => (prev === 'uploading' ? 'extracting' : prev))
    setProgress((prev) => Math.max(prev, 45))
    tickTimerRef.current = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 92) return prev
        const step = prev < 70 ? 5 : prev < 84 ? 3 : 1
        return Math.min(92, prev + step)
      })
    }, 350)
  }, [])

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = null
    }
    setToast(null)
  }, [])

  useEffect(() => {
    return () => {
      clearTimers()
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    }
  }, [clearTimers])

  const start = useCallback(
    (name: string, size = 0) => {
      clearTimers()
      dismissToast()
      setFileName(name)
      setFileSize(size)
      setProgress(5)
      setErrorMessage(null)
      setPhase('uploading')
      extractTimerRef.current = window.setTimeout(() => {
        beginExtractionTicks()
      }, 650)
    },
    [beginExtractionTicks, clearTimers, dismissToast],
  )

  const reportUploadProgress = useCallback(
    (ratio: number) => {
      const pct = Math.round(5 + Math.max(0, Math.min(1, ratio)) * 40)
      setProgress((prev) => Math.max(prev, pct))
      if (ratio >= 1) {
        if (extractTimerRef.current !== null) {
          window.clearTimeout(extractTimerRef.current)
          extractTimerRef.current = null
        }
        beginExtractionTicks()
      }
    },
    [beginExtractionTicks],
  )

  /**
   * Call with `mode: 'inline'` to settle inside the upload card (no toast),
   * or `mode: 'toast'` to reset the inline bar and show only the bottom-right toast.
   */
  const succeed = useCallback(
    (
      message = 'Document uploaded: ready for review.',
      mode: 'inline' | 'toast' = 'inline',
    ) => {
      clearTimers()
      setProgress(100)
      setErrorMessage(null)
      if (mode === 'toast') {
        setPhase('idle')
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
        setToast({ tone: 'success', message })
        toastTimerRef.current = window.setTimeout(() => {
          setToast(null)
          toastTimerRef.current = null
        }, 4000)
      } else {
        setPhase('success')
      }
    },
    [clearTimers],
  )

  const fail = useCallback(
    (message: string, name?: string, mode: 'inline' | 'toast' = 'inline') => {
      clearTimers()
      setProgress(0)
      if (name) setFileName(name)
      setErrorMessage(message)
      if (mode === 'toast') {
        setPhase('idle')
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
        setToast({ tone: 'error', message })
        toastTimerRef.current = window.setTimeout(() => {
          setToast(null)
          toastTimerRef.current = null
        }, 5000)
      } else {
        setPhase('error')
      }
    },
    [clearTimers],
  )

  const reset = useCallback(() => {
    clearTimers()
    setPhase('idle')
    setFileName('')
    setFileSize(0)
    setProgress(0)
    setErrorMessage(null)
  }, [clearTimers])

  const isBusy = phase === 'uploading' || phase === 'extracting'

  return {
    phase,
    fileName,
    fileSize,
    progress,
    errorMessage,
    toast,
    isBusy,
    start,
    reportUploadProgress,
    succeed,
    fail,
    reset,
    dismissToast,
  }
}

export function UploadProgressBar({
  phase,
  percent = 0,
}: {
  phase: UploadPhase
  percent?: number
}) {
  const isSuccess = phase === 'success'
  const safePct = isSuccess ? 100 : Math.max(0, Math.min(100, Math.round(percent)))
  const label = isSuccess
    ? 'Upload complete'
    : phase === 'extracting'
      ? 'Reading invoice'
      : 'Uploading document'

  return (
    <div
      className="cg-progress-track"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={safePct}
      aria-valuetext={`${label} ${safePct}%`}
    >
      <div
        className={`h-full rounded-[2px] ${isSuccess ? 'bg-[var(--success-icon)]' : 'bg-[var(--accent)]'}`}
        style={{ width: `${safePct}%` }}
      />
    </div>
  )
}

export function UploadProgressCard({
  phase,
  fileName,
  progress = 0,
  errorMessage,
  onRetry,
  onDismiss,
}: {
  phase: UploadPhase
  fileName: string
  progress?: number
  errorMessage: string | null
  onRetry?: () => void
  onDismiss?: () => void
}) {
  if (phase === 'idle' || phase === 'success') return null

  if (phase === 'error') {
    return (
      <div
        role="alert"
        className="cg-fade-up flex flex-col gap-3 rounded-[2px] border border-[var(--crit-border)] bg-[var(--crit-bg)] px-4 py-3 text-[0.8125rem] text-[var(--crit-ink)] sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{fileName || 'Upload failed'}</p>
            <p className="mt-0.5 text-[0.75rem] leading-relaxed opacity-90">
              {humanizeUploadErrorText(errorMessage)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2">
          {onRetry ? (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
          ) : null}
          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss upload error"
              className="rounded-[2px] p-1 opacity-75 transition-opacity hover:opacity-100 cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.6} />
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  const safePct = Math.max(0, Math.min(100, Math.round(progress)))
  const statusText = phase === 'extracting' ? 'Reading invoice...' : 'Uploading...'

  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-2.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-3"
    >
      <div className="flex items-center justify-between gap-3 text-[0.8125rem]">
        <div className="flex min-w-0 items-center gap-2.5 text-[var(--ink-primary)]">
          <FileText
            className="h-4 w-4 shrink-0 text-[var(--accent)]"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <span className="truncate font-medium">{fileName || 'Document'}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[0.75rem]">
          <span className="font-medium text-[var(--ink-secondary)]">{statusText}</span>
          <span className="font-mono-data min-w-[34px] text-right font-semibold text-[var(--ink-primary)]">
            {safePct}%
          </span>
        </div>
      </div>
      <UploadProgressBar phase={phase} percent={safePct} />
    </div>
  )
}

export function UploadToast({
  toast,
  onDismiss,
}: {
  toast: UploadToastState | null
  onDismiss: () => void
}) {
  if (!toast) return null

  const isSuccess = toast.tone === 'success'
  return (
    <div
      className="cg-toast-in fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-full sm:max-w-sm"
      role={isSuccess ? 'status' : 'alert'}
      aria-live={isSuccess ? 'polite' : 'assertive'}
    >
      <div
        className={`flex items-center gap-2.5 rounded-[2px] border px-4 py-3 text-[0.8125rem] font-medium ${
          isSuccess
            ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-ink)]'
            : 'border-[var(--crit-border)] bg-[var(--crit-bg)] text-[var(--crit-ink)]'
        }`}
      >
        {isSuccess ? (
          <AnimatedCheckmark className="h-4 w-4" />
        ) : (
          <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1">{toast.message}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="rounded-[2px] p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.7} />
        </button>
      </div>
    </div>
  )
}
