import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { PageMeta } from '../components/PageMeta'
import { PublicHeader } from '../components/PublicHeader'
import { SiteFooter } from '../components/SiteFooter'
import { Button, Card, Field, Input, NoticeBanner } from '../components/ui'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [doneMessage, setDoneMessage] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (loading) return
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid email address.')
      return
    }
    setError(null)
    setLoading(true)
    try {
      const res = await api.forgotPassword({ email: email.trim(), website })
      setDoneMessage(res.message)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not request a reset link.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <PageMeta
        title="Reset password"
        description="Request a single-use password reset link for your ClaimGuard account."
        canonicalPath="/forgot-password"
        noIndex
      />
      <PublicHeader />
      <main id="main-content" className="mx-auto flex w-full max-w-[92%] flex-1 items-center justify-center py-12">
        <Card className="w-full max-w-[28rem] p-6 sm:p-8">
          <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Reset your password
          </h1>
          <p className="mt-2 text-[0.875rem] text-[var(--ink-secondary)]">
            Enter your account email and we will send a single-use reset link if an account exists.
          </p>

          {doneMessage ? (
            <div className="mt-5 space-y-4">
              <NoticeBanner tone="success">{doneMessage}</NoticeBanner>
              <Link
                to="/login"
                className="inline-flex h-10 w-full items-center justify-center rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] text-[0.875rem] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
              {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="fp-website">Website</label>
                <input
                  id="fp-website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              <Field id="fp-email" label="Email address" required>
                <Input
                  id="fp-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </Field>
              <Button type="submit" loading={loading} className="w-full">
                Send reset link
              </Button>
              <p className="text-center text-[0.8125rem] text-[var(--ink-muted)]">
                <Link to="/login" className="text-[var(--accent-ink)] hover:underline">
                  Return to sign in
                </Link>
              </p>
            </form>
          )}
        </Card>
      </main>
      <SiteFooter />
    </div>
  )
}
