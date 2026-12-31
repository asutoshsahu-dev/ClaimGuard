import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { Eye, EyeOff } from '../components/icons'
import { PageMeta } from '../components/PageMeta'
import { PublicHeader } from '../components/PublicHeader'
import { SiteFooter } from '../components/SiteFooter'
import { Button, Card, Field, Input, NoticeBanner } from '../components/ui'

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [completed, setCompleted] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (loading) return
    if (!token) {
      setError('This reset link is missing a valid token.')
      return
    }
    if (password.length < 8) {
      setError('Use at least 8 characters for your new password.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setError(null)
    setLoading(true)
    try {
      await api.resetPassword({ token, new_password: password })
      setCompleted(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reset link is invalid or expired.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <PageMeta
        title="Choose a new password"
        description="Complete your single-use ClaimGuard password reset."
        canonicalPath="/reset-password"
        noIndex
      />
      <PublicHeader />
      <main id="main-content" className="mx-auto flex w-full max-w-[92%] flex-1 items-center justify-center py-12">
        <Card className="w-full max-w-[28rem] p-6 sm:p-8">
          <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Choose a new password
          </h1>
          {completed ? (
            <div className="mt-5 space-y-4">
              <NoticeBanner tone="success">
                Your password has been updated and previous sessions were signed out.
              </NoticeBanner>
              <Link
                to="/login"
                className="inline-flex h-10 w-full items-center justify-center rounded-[2px] bg-[var(--btn-primary-bg)] text-[0.875rem] font-medium text-[var(--btn-primary-ink)] hover:bg-[var(--btn-primary-hover)]"
              >
                Sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
              {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}
              {!token ? (
                <NoticeBanner tone="warn">
                  No reset token found in this URL. Request a new link from the forgot password page.
                </NoticeBanner>
              ) : null}
              <Field id="rp-password" label="New password" hint="Minimum 8 characters" required>
                <div className="relative">
                  <Input
                    id="rp-password"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
              <Field id="rp-confirm" label="Confirm new password" required>
                <Input
                  id="rp-confirm"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </Field>
              <Button type="submit" loading={loading} disabled={!token} className="w-full">
                Update password
              </Button>
            </form>
          )}
        </Card>
      </main>
      <SiteFooter />
    </div>
  )
}
