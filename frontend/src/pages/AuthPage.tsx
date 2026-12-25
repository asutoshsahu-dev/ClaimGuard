import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, EyeOff, FileCheck2, ShieldCheck } from 'lucide-react'
import { ApiError } from '../api/client'
import { useAuth } from '../app/AuthContext'
import { BrandMark, Button, Card, ErrorSummary, Field, Input, UrgencyBadge } from '../components/ui'

export function AuthPage() {
  const { login, register, demoLogin } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)
  const [errors, setErrors] = useState<Array<{ fieldId?: string; message: string }>>([])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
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
        await login(email.trim(), password)
      } else {
        await register(name.trim(), email.trim(), password)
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

  const handleDemo = async () => {
    setErrors([])
    setDemoLoading(true)
    try {
      await demoLogin()
      navigate('/')
    } catch (err) {
      setErrors([
        {
          message:
            err instanceof ApiError
              ? err.message
              : 'Demo account is unavailable right now.',
        },
      ])
    } finally {
      setDemoLoading(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center bg-[var(--bg-page)]">
      <div className="mx-auto w-full max-w-[1120px] px-4 py-10 sm:px-6">
        <div className="mb-6 flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          <BrandMark className="h-5 w-5 text-[var(--accent)]" />
          <span>ClaimGuard</span>
        </div>

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Left editorial overview */}
          <div className="lg:col-span-6">
            <h1 className="max-w-lg text-[32px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--ink-primary)] sm:text-[38px]">
              Track warranties, returns, and renewals.
            </h1>
            <p className="mt-3.5 max-w-[50ch] text-[15px] leading-relaxed text-[var(--ink-secondary)]">
              Stay ahead of return windows, part-level warranties, and trial renewals—all editable
              before you save.
            </p>

            {/* Sample upcoming deadlines preview */}
            <Card className="mt-6 overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2.5">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                  Upcoming deadlines
                </span>
                <span className="font-mono-data text-[12px] text-[var(--ink-muted)]">IST</span>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      Running shoes — Return window
                    </p>
                    <p className="font-mono-data text-[12px] text-[var(--ink-muted)]">
                      SK-2026-3109 · Tomorrow
                    </p>
                  </div>
                  <UrgencyBadge urgency="CRITICAL" />
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      Laptop — Battery
                    </p>
                    <p className="font-mono-data text-[12px] text-[var(--ink-muted)]">
                      NS-2026-8841 · In 10d
                    </p>
                  </div>
                  <UrgencyBadge urgency="SOON" />
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      Laptop — Main warranty
                    </p>
                    <p className="font-mono-data text-[12px] text-[var(--ink-muted)]">
                      NS-2026-8841 · 24 mo
                    </p>
                  </div>
                  <UrgencyBadge urgency="SAFE" />
                </div>
              </div>
            </Card>

            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Private storage
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FileCheck2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Review before saving
              </span>
            </div>
          </div>

          {/* Right sign-in / register card */}
          <div className="lg:col-span-5 lg:col-start-8">
            <Card className="p-6">
              <div className="flex rounded-lg bg-[var(--bg-subtle)] p-1" role="tablist" aria-label="Authentication mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => {
                    setMode('login')
                    setErrors([])
                  }}
                  className={`flex-1 rounded-md py-1.5 text-[13px] font-medium cursor-pointer transition-colors duration-150 ${
                    mode === 'login'
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-subtle)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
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
                  className={`flex-1 rounded-md py-1.5 text-[13px] font-medium cursor-pointer transition-colors duration-150 ${
                    mode === 'register'
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-subtle)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  Create account
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                <ErrorSummary items={errors} />

                {mode === 'register' ? (
                  <Field id="auth-name" label="Full name">
                    <Input
                      id="auth-name"
                      type="text"
                      autoComplete="name"
                      aria-required="true"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Priya Nair"
                    />
                  </Field>
                ) : null}

                <Field id="auth-email" label="Email">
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
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                      ) : (
                        <Eye className="h-4 w-4" strokeWidth={1.5} />
                      )}
                    </button>
                  </div>
                </Field>

                <Button type="submit" loading={loading} className="w-full">
                  {mode === 'login' ? 'Sign in' : 'Create account'}
                </Button>
              </form>

              <div className="my-4 flex items-center gap-3 text-[12px] text-[var(--ink-muted)]">
                <div className="h-px flex-1 bg-[var(--border-subtle)]" />
                <span>or</span>
                <div className="h-px flex-1 bg-[var(--border-subtle)]" />
              </div>

              <Button
                variant="ghost"
                loading={demoLoading}
                onClick={handleDemo}
                className="w-full border border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
              >
                Try demo account
              </Button>

              <p className="mt-4 text-center text-[12px] text-[var(--ink-muted)]">
                No bank or inbox access required. Your files stay private.
              </p>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
