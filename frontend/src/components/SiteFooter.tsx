import { Link } from 'react-router-dom'
import { useCookieConsent } from './CookieConsent'

const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || 'support@myclaimguard.vercel.app'
const SUPPORT_PHONE = (import.meta.env.VITE_SUPPORT_PHONE || '').trim()

export function SiteFooter({ compact = false }: { compact?: boolean }) {
  const { openPreferences } = useCookieConsent()
  const year = new Date().getFullYear()

  return (
    <footer
      className={`border-t border-[var(--border-subtle)] bg-[var(--bg-page)] ${
        compact ? 'mt-8 pt-4 pb-20 lg:pb-6' : 'mt-12 py-8'
      }`}
    >
      <div className="mx-auto flex w-full max-w-[92%] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between lg:max-w-[75rem]">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Copyright {year} ClaimGuard. Released under the MIT License.
        </p>
        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.8125rem]">
          <Link to="/privacy" className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline">
            Privacy Policy
          </Link>
          <Link to="/terms" className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline">
            Terms and Conditions
          </Link>
          <button
            type="button"
            onClick={openPreferences}
            className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline cursor-pointer"
          >
            Cookie preferences
          </button>
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline"
          >
            {SUPPORT_EMAIL}
          </a>
          {SUPPORT_PHONE ? (
            <a
              href={`tel:${SUPPORT_PHONE.replace(/[^\d+]/g, '')}`}
              className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline"
            >
              {SUPPORT_PHONE}
            </a>
          ) : null}
          <a
            href="https://github.com/asutoshsahu-dev/ClaimGuard"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline"
          >
            Source on GitHub
          </a>
        </nav>
      </div>
    </footer>
  )
}
