import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

const CONSENT_STORAGE_KEY = 'claimguard_cookie_consent_v1'

export type ConsentChoice = 'essential_only' | 'all' | null

interface ConsentState {
  choice: ConsentChoice
  analyticsAllowed: boolean
  openPreferences: () => void
}

const CookieConsentContext = createContext<ConsentState>({
  choice: null,
  analyticsAllowed: false,
  openPreferences: () => {},
})

function readStoredConsent(): ConsentChoice {
  try {
    const val = localStorage.getItem(CONSENT_STORAGE_KEY)
    if (val === 'essential_only' || val === 'all') return val
    return null
  } catch {
    return null
  }
}

export function useCookieConsent(): ConsentState {
  return useContext(CookieConsentContext)
}

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<ConsentChoice>(() => readStoredConsent())
  const [bannerOpen, setBannerOpen] = useState<boolean>(() => readStoredConsent() === null)

  const saveChoice = useCallback((next: 'essential_only' | 'all') => {
    setChoice(next)
    setBannerOpen(false)
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, next)
    } catch {
      // ignore storage restrictions
    }
  }, [])

  const openPreferences = useCallback(() => {
    setBannerOpen(true)
  }, [])

  return (
    <CookieConsentContext.Provider
      value={{ choice, analyticsAllowed: choice === 'all', openPreferences }}
    >
      {children}
      {bannerOpen ? (
        <aside
          aria-label="Cookie and storage preferences"
          className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6"
        >
          <div className="mx-auto flex w-full max-w-[92%] flex-col gap-3 lg:max-w-[75rem] lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 max-w-[65ch] space-y-1">
              <p className="text-[0.875rem] font-semibold text-[var(--ink-primary)]">
                Cookie and storage preferences
              </p>
              <p className="text-[0.8125rem] leading-relaxed text-[var(--ink-secondary)]">
                ClaimGuard uses strictly necessary cookies and browser storage for sign-in sessions and theme settings.
                Optional diagnostics remain off unless you accept them. Read our{' '}
                <Link to="/privacy" className="underline text-[var(--accent-ink)]">
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => saveChoice('essential_only')}
                className="inline-flex h-10 items-center justify-center rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-4 text-[0.8125rem] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Essential only
              </button>
              <button
                type="button"
                onClick={() => saveChoice('all')}
                className="inline-flex h-10 items-center justify-center rounded-[2px] bg-[var(--btn-primary-bg)] px-4 text-[0.8125rem] font-medium text-[var(--btn-primary-ink)] hover:bg-[var(--btn-primary-hover)] cursor-pointer"
              >
                Accept optional
              </button>
            </div>
          </div>
        </aside>
      ) : null}
    </CookieConsentContext.Provider>
  )
}
