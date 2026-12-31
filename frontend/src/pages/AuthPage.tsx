import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useAuth } from '../app/AuthContext'
import { Eye, EyeOff, FileCheck2, Lock, ShieldCheck } from '../components/icons'
import { PageMeta } from '../components/PageMeta'
import { PublicHeader } from '../components/PublicHeader'
import { SiteFooter } from '../components/SiteFooter'
import { Button, Card, ErrorSummary, Field, Input } from '../components/ui'

export function AuthPage() {
  const { login, verifyTwoFactor, register } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [website, setWebsite] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [mfaToken, setMfaToken] = useState<string | null>(null)
  const [mfaCode, setMfaCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Array<{ fieldId?: string; message: string }>>([])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (loading) return

    if (mfaToken) {
      if (mfaCode.trim().length < 6) {
        setErrors([{ fieldId: 'auth-mfa-code', message: 'Enter your 6-digit authenticator code or recovery code.' }])
        return
      }
      setErrors([])
      setLoading(true)
      try {
        await verifyTwoFactor(mfaToken, mfaCode.trim())
        navigate('/')
      } catch (err) {
        setErrors([
          { message: err instanceof ApiError ? err.message : 'Invalid verification code.' },
        ])
      } finally {
        setLoading(false)
      }
      return
    }

    const localErrors: Array<{ fieldId?: string; message: string }> = []
    if (mode === 'register' && !name.trim()) {
      localErrors.push({ fieldId: 'auth-name', message: 'Enter your name' })
    }
    if (!email.trim() || !email.includes('@')) {
      localErrors.push({ fieldId: 'auth-email', message: 'Enter a valid email address' })
    }
    if (mode === 'register' && password.length < 8) {
      localErrors.push({ fieldId: 'auth-password', message: 'Use at least 8 characters for your password' })
    } else if (!password) {
      localErrors.push({ fieldId: 'auth-password', message: 'Enter your password' })
    }
    if (localErrors.length > 0) {
      setErrors(localErrors)
      return
    }

    setErrors([])
    setLoading(true)
    try {
      if (mode === 'login') {
        const outcome = await login(email.trim(), password, website)
        if (outcome.mfaRequired && outcome.mfaToken) {
          setMfaToken(outcome.mfaToken)
          setMfaCode('')
          return
        }
      } else {
        await register(name.trim(), email.trim(), password, website)
      }
      navigate('/')
    } catch (err) {
      setErrors([
        { message: err instanceof ApiError ? err.message : 'Could not sign in. Please try again.' },
      ])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <PageMeta
        title="ClaimGuard: Warranties, Returns, and Renewals Ledger"
        description="Track receipts, part-level warranties, return deadlines, and subscription renewals with private storage and exact date arithmetic."
        canonicalPath="/login"
      />
      <PublicHeader />

      <main id="main-content" className="cg-hero-shell mx-auto w-full max-w-[92%] flex-1 lg:max-w-[75rem]">
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left editorial overview */}
          <div className="lg:col-span-6">
            <h1 className="cg-hero-title max-w-[16ch] font-semibold text-[var(--ink-primary)]">
              Track warranties, returns, and renewals.
            </h1>
            <p className="mt-5 max-w-[50ch] text-[1rem] leading-relaxed text-[var(--ink-secondary)]">
              Record purchase receipts, part-level warranty dates, return windows, and recurring
              trial charges in one private workspace. Every extracted field stays editable before
              you save it.
            </p>

            {/* Factual capabilities specification list (no fabricated demo data or fake metrics) */}
            <dl className="mt-8 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-[0.875rem]">
              <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <dt className="font-medium text-[var(--ink-primary)]">Return windows</dt>
                <dd className="text-[var(--ink-secondary)] sm:text-right">
                  Deadline dates, policy notes, and refund status tracking
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <dt className="font-medium text-[var(--ink-primary)]">Component warranties</dt>
                <dd className="text-[var(--ink-secondary)] sm:text-right">
                  Separate durations per part using exact calendar-month math
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <dt className="font-medium text-[var(--ink-primary)]">Subscription alerts</dt>
                <dd className="text-[var(--ink-secondary)] sm:text-right">
                  72-hour trial warnings, billing cycles, and renewal links
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <dt className="font-medium text-[var(--ink-primary)]">Private receipt vault</dt>
                <dd className="text-[var(--ink-secondary)] sm:text-right">
                  Magic-byte file checks, metadata stripping, and scoped search
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[0.8125rem] text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                Argon2id passwords
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                Optional TOTP 2FA
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FileCheck2 className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                Review before saving
              </span>
            </div>
          </div>

          {/* Right sign-in / register card */}
          <div className="lg:col-span-5 lg:col-start-8">
            <Card className="p-5 sm:p-6">
              {mfaToken ? (
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <div className="space-y-1">
                    <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
                      Two-factor verification
                    </h2>
                    <p className="text-[0.8125rem] text-[var(--ink-secondary)]">
                      Enter the 6-digit code from your authenticator app or a single-use recovery code.
                    </p>
                  </div>
                  <ErrorSummary items={errors} />
                  <Field id="auth-mfa-code" label="Verification code" required>
                    <Input
                      id="auth-mfa-code"
                      type="text"
                      inputMode="text"
                      autoComplete="one-time-code"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                      className="font-mono-data"
                    />
                  </Field>
                  <Button type="submit" loading={loading} className="w-full">
                    Verify and sign in
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setMfaToken(null)
                      setMfaCode('')
                      setErrors([])
                    }}
                    className="w-full text-center text-[0.8125rem] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline cursor-pointer"
                  >
                    Use a different account
                  </button>
                </form>
              ) : (
                <>
                  <div
                    className="flex rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
                    role="tablist"
                    aria-label="Authentication mode"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'login'}
                      onClick={() => {
                        setMode('login')
                        setErrors([])
                      }}
                      className={`h-9 flex-1 rounded-[2px] text-[0.8125rem] font-medium cursor-pointer ${
                        mode === 'login'
                          ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                          : 'border border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      Sign in
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'register'}
                      onClick={() => {
                        setMode('register')
                        setErrors([])
                      }}
                      className={`h-9 flex-1 rounded-[2px] text-[0.8125rem] font-medium cursor-pointer ${
                        mode === 'register'
                          ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                          : 'border border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      Create account
                    </button>
                  </div>

                  <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                    <ErrorSummary items={errors} />

                    {/* Honeypot spam protection field */}
                    <div className="sr-only" aria-hidden="true">
                      <label htmlFor="auth-website">Website</label>
                      <input
                        id="auth-website"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                      />
                    </div>

                    {mode === 'register' ? (
                      <Field id="auth-name" label="Full name" required>
                        <Input
                          id="auth-name"
                          type="text"
                          autoComplete="name"
                          aria-required="true"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Your full name"
                        />
                      </Field>
                    ) : null}

                    <Field id="auth-email" label="Email" required>
                      <Input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        aria-required="true"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                      />
                    </Field>

                    <Field
                      id="auth-password"
                      label="Password"
                      required
                      hint={mode === 'register' ? 'Minimum 8 characters.' : undefined}
                    >
                      <div className="relative">
                        <Input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          aria-required="true"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="pr-11"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[2px] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                          ) : (
                            <Eye className="h-4 w-4" strokeWidth={1.6} />
                          )}
                        </button>
                      </div>
                    </Field>

                    {mode === 'login' ? (
                      <div className="flex justify-end">
                        <Link
                          to="/forgot-password"
                          className="text-[0.8125rem] text-[var(--accent-ink)] hover:underline"
                        >
                          Forgot password?
                        </Link>
                      </div>
                    ) : null}

                    <Button type="submit" loading={loading} className="w-full">
                      {mode === 'login' ? 'Sign in' : 'Create account'}
                    </Button>
                  </form>

                  <p className="mt-4 text-center text-[0.75rem] text-[var(--ink-muted)]">
                    No bank or inbox access required. By continuing you agree to the{' '}
                    <Link to="/terms" className="underline hover:text-[var(--ink-primary)]">
                      Terms
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" className="underline hover:text-[var(--ink-primary)]">
                      Privacy Policy
                    </Link>
                    .
                  </p>
                </>
              )}
            </Card>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
