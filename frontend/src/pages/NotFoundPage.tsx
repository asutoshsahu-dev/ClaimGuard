import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthContext'
import { PageMeta } from '../components/PageMeta'
import { PublicHeader } from '../components/PublicHeader'
import { SiteFooter } from '../components/SiteFooter'

export function NotFoundPage() {
  const { user } = useAuth()

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <PageMeta
        title="Page not found"
        description="The page you requested does not exist on ClaimGuard."
        canonicalPath="/404"
        noIndex
      />
      <PublicHeader />
      <main
        id="main-content"
        className="mx-auto flex w-full max-w-[92%] flex-1 flex-col items-start justify-center py-16 lg:max-w-[42rem]"
      >
        <p className="font-mono-data text-[0.8125rem] font-medium text-[var(--accent-ink)]">
          404
        </p>
        <h1 className="mt-2 text-[2rem] font-semibold leading-tight tracking-[-0.025em] text-[var(--ink-primary)] sm:text-[2.5rem]">
          Page not found
        </h1>
        <p className="mt-3 max-w-[48ch] text-[0.9375rem] text-[var(--ink-secondary)]">
          That URL does not match any page in ClaimGuard. Check the address or go back to a valid section.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to={user ? '/' : '/login'}
            className="inline-flex h-11 items-center justify-center rounded-[2px] bg-[var(--btn-primary-bg)] px-5 text-[0.875rem] font-medium text-[var(--btn-primary-ink)] hover:bg-[var(--btn-primary-hover)]"
          >
            {user ? 'Go to dashboard' : 'Go to sign in'}
          </Link>
          <Link
            to="/privacy"
            className="inline-flex h-11 items-center justify-center rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-5 text-[0.875rem] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
          >
            Privacy Policy
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
