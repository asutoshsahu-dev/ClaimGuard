import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react'
import { ApiError } from '../api/client'
import { Button } from './ui'

export type UploadPhase = 'idle' | 'uploading' | 'extracting' | 'success' | 'error'

export interface UploadToastState {
  tone: 'success' | 'error'
  message: string
}

export function friendlyUploadError(err: unknown, fallback = 'Upload failed. Please try again.'): string {
  if (err instanceof ApiError) {
    if (err.code === 'UNSUPPORTED_FILE_TYPE' || err.status === 415) {
      return 'Unsupported file type. Upload a PDF, JPG, PNG, or WebP file.'
    }
    if (err.status === 413 || /size limit|too large/i.test(err.message)) {
      return 'File exceeds size limit.'
    }
    return err.message || fallback
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return fallback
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [toast, setToast] = useState<UploadToastState | null>(null)
  const extractTimerRef = useRef<number | null>(null)
  const resetTimerRef = useRef<number | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const clearTimers = useCallback(() => {
    if (extractTimerRef.current !== null) {
      window.clearTimeout(extractTimerRef.current)
      extractTimerRef.current = null
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current)
      resetTimerRef.current = null
    }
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
    (name: string) => {
      clearTimers()
      setFileName(name)
      setErrorMessage(null)
      setPhase('uploading')
      extractTimerRef.current = window.setTimeout(() => {
        setPhase((prev) => (prev === 'uploading' ? 'extracting' : prev))
      }, 650)
    },
    [clearTimers],
  )

  const succeed = useCallback(
    (message = 'Document uploaded — ready for review.') => {
      clearTimers()
      setPhase('success')
      setErrorMessage(null)
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
      setToast({ tone: 'success', message })
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null)
        toastTimerRef.current = null
      }, 4000)
      resetTimerRef.current = window.setTimeout(() => {
        setPhase((prev) => (prev === 'success' ? 'idle' : prev))
      }, 3200)
    },
    [clearTimers],
  )

  const fail = useCallback(
    (message: string, name?: string) => {
      clearTimers()
      if (name) setFileName(name)
      setPhase('error')
      setErrorMessage(message)
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
      setToast({ tone: 'error', message })
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null)
        toastTimerRef.current = null
      }, 5000)
    },
    [clearTimers],
  )

  const reset = useCallback(() => {
    clearTimers()
    setPhase('idle')
    setErrorMessage(null)
  }, [clearTimers])

  const isBusy = phase === 'uploading' || phase === 'extracting'

  return {
    phase,
    fileName,
    errorMessage,
    toast,
    isBusy,
    start,
    succeed,
    fail,
    reset,
    dismissToast,
  }
}

export function UploadProgressCard({
  phase,
  fileName,
  errorMessage,
  onRetry,
  onDismiss,
}: {
  phase: UploadPhase
  fileName: string
  errorMessage: string | null
  onRetry?: () => void
  onDismiss?: () => void
}) {
  if (phase === 'idle') return null

  if (phase === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--crit-border)] bg-[var(--crit-bg)] px-4 py-3 text-[13px] text-[var(--crit-ink)]"
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium truncate">{fileName ? `${fileName}` : 'Upload failed'}</p>
            <p className="text-[12px] opacity-90">{errorMessage || 'Upload failed. Please try again.'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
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
              className="rounded-md p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.6} />
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  if (phase === 'success') {
    return (
      <div
        role="status"
        className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <CheckCircle2
            className="cg-check-pop h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="truncate font-medium">
            {fileName ? `${fileName} — ready for review.` : 'Document uploaded — ready for review.'}
          </span>
        </div>
      </div>
    )
  }

  const statusText = phase === 'extracting' ? 'Extracting details...' : 'Uploading...'

  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 py-3"
    >
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <div className="flex min-w-0 items-center gap-2.5 text-[var(--ink-primary)]">
          <Loader2
            className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <span className="truncate font-medium">{fileName || 'Document'}</span>
        </div>
        <span className="shrink-0 text-[12px] font-medium text-[var(--accent-ink)]">
          {statusText}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
        <div className="cg-progress-bar h-full w-2/5 rounded-full bg-[var(--accent)]" />
      </div>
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
      className="cg-toast-in fixed bottom-5 right-5 z-50 max-w-sm"
      role={isSuccess ? 'status' : 'alert'}
      aria-live={isSuccess ? 'polite' : 'assertive'}
    >
      <div
        className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-[13px] font-medium ${
          isSuccess
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950 dark:text-emerald-100'
            : 'border-[var(--crit-border)] bg-[var(--crit-bg)] text-[var(--crit-ink)]'
        }`}
      >
        {isSuccess ? (
          <CheckCircle2
            className="cg-check-pop h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            strokeWidth={2}
            aria-hidden="true"
          />
        ) : (
          <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1">{toast.message}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="rounded-md p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.7} />
        </button>
      </div>
    </div>
  )
}
