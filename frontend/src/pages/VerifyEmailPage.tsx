import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../app/AuthContext'
import { PageMeta } from '../components/PageMeta'
import { PublicHeader } from '../components/PublicHeader'
import { SiteFooter } from '../components/SiteFooter'
import { Card, NoticeBanner } from '../components/ui'

export function VerifyEmailPage() {
  const [params] = useSearchParams()
  const { refreshUser, user } = useAuth()
  const token = params.get('token') || ''
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(() =>
    token ? 'loading' : 'error',
  )
  const [message, setMessage] = useState<string>(() =>
    token ? '' : 'This verification link is missing a token.',
  )

  useEffect(() => {
    if (!token) return
    let active = true
    api
      .verifyEmail({ token })
      .then((res) => {
        if (!active) return
        setStatus('success')
        setMessage(res.message)
        if (user) void refreshUser()
      })
      .catch((err) => {
        if (!active) return
        setStatus('error')
        setMessage(err instanceof ApiError ? err.message : 'Verification link is invalid or expired.')
      })
    return () => {
      active = false
    }
  }, [token, refreshUser, user])

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <PageMeta
        title="Verify email"
        description="Confirm your email address for your ClaimGuard account."
        canonicalPath="/verify-email"
        noIndex
      />
      <PublicHeader />
      <main id="main-content" className="mx-auto flex w-full max-w-[92%] flex-1 items-center justify-center py-12">
        <Card className="w-full max-w-[28rem] space-y-4 p-6 sm:p-8">
          <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Email verification
          </h1>
          {status === 'loading' ? (
            <p className="text-[0.875rem] text-[var(--ink-secondary)]">Verifying your email address...</p>
          ) : (
            <NoticeBanner tone={status === 'success' ? 'success' : 'danger'}>{message}</NoticeBanner>
          )}
          <Link
            to={user ? '/' : '/login'}
            className="inline-flex h-10 w-full items-center justify-center rounded-[2px] bg-[var(--btn-primary-bg)] text-[0.875rem] font-medium text-[var(--btn-primary-ink)] hover:bg-[var(--btn-primary-hover)]"
          >
            {user ? 'Go to dashboard' : 'Continue to sign in'}
          </Link>
        </Card>
      </main>
      <SiteFooter />
    </div>
  )
}
