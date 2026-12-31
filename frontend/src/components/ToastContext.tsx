import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, X } from './icons'

export interface ToastItem {
  id: number
  tone: 'success' | 'error' | 'info'
  message: string
  actionLabel?: string
  onAction?: () => void
}

interface ToastContextValue {
  showToast: (
    message: string,
    opts?: { tone?: 'success' | 'error' | 'info'; actionLabel?: string; onAction?: () => void; durationMs?: number },
  ) => void
  dismissToast: (id: number) => void
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
  dismissToast: () => {},
})

export function useToast(): ToastContextValue {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const seqRef = useRef(0)
  const timersRef = useRef<Map<number, number>>(new Map())

  const dismissToast = useCallback((id: number) => {
    const t = timersRef.current.get(id)
    if (t !== undefined) {
      window.clearTimeout(t)
      timersRef.current.delete(id)
    }
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const showToast = useCallback<ToastContextValue['showToast']>(
    (message, opts) => {
      const id = ++seqRef.current
      const item: ToastItem = {
        id,
        tone: opts?.tone ?? 'info',
        message,
        actionLabel: opts?.actionLabel,
        onAction: opts?.onAction,
      }
      setToasts((prev) => [...prev.slice(-2), item])
      const duration = opts?.durationMs ?? (opts?.onAction ? 6000 : 4000)
      const timer = window.setTimeout(() => dismissToast(id), duration)
      timersRef.current.set(id, timer)
    },
    [dismissToast],
  )

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      timers.forEach((t) => window.clearTimeout(t))
      timers.clear()
    }
  }, [])

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          className="fixed inset-x-3 bottom-[max(4.5rem,env(safe-area-inset-bottom))] z-50 flex flex-col gap-2 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[24rem]"
        >
          {toasts.map((toast) => {
            const toneCls =
              toast.tone === 'success'
                ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-ink)]'
                : toast.tone === 'error'
                  ? 'border-[var(--crit-border)] bg-[var(--crit-bg)] text-[var(--crit-ink)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
            return (
              <div
                key={toast.id}
                role={toast.tone === 'error' ? 'alert' : 'status'}
                className={`cg-toast-in flex items-center gap-2.5 rounded-[2px] border px-3.5 py-2.5 text-[0.8125rem] font-medium ${toneCls}`}
              >
                {toast.tone === 'error' ? (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                )}
                <span className="min-w-0 flex-1">{toast.message}</span>
                {toast.actionLabel && toast.onAction ? (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.()
                      dismissToast(toast.id)
                    }}
                    className="shrink-0 underline font-semibold cursor-pointer"
                  >
                    {toast.actionLabel}
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => dismissToast(toast.id)}
                  className="shrink-0 p-1 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          })}
        </div>
      ) : null}
    </ToastContext.Provider>
  )
}
