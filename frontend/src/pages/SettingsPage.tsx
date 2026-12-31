import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, Eye, EyeOff } from '../components/icons'
import { api, ApiError } from '../api/client'
import { useAuth } from '../app/AuthContext'
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  NoticeBanner,
  PageHeader,
  Select,
  Tag,
} from '../components/ui'
import { UploadToast, type UploadToastState } from '../components/UploadFeedback'
import { CURRENCY_OPTIONS } from '../lib/format'

const TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Singapore',
  'Asia/Dubai',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
]

const REMINDER_DAY_OPTIONS = [
  { day: 30, label: '30 days before' },
  { day: 7, label: '7 days before' },
  { day: 3, label: '3 days before' },
  { day: 1, label: '1 day before' },
  { day: 0, label: 'On the deadline' },
]

function ToggleSwitch({
  id,
  checked,
  disabled,
  onChange,
  label,
}: {
  id: string
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[2px] border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
        checked
          ? 'border-[var(--accent)] bg-[var(--accent)]'
          : 'border-[var(--border-strong)] bg-[var(--ring-track)]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-4 w-4 rounded-[1px] bg-[#faf8f3] ${
          checked ? 'translate-x-5' : 'translate-x-1'
        }`}
      />
    </button>
  )
}

export function SettingsPage() {
  const { user, refreshUser, clearSession } = useAuth()
  const navigate = useNavigate()

  const [name, setName] = useState(user?.name || '')
  const [defaultCurrency, setDefaultCurrency] = useState(user?.default_currency || 'INR')
  const [timezone, setTimezone] = useState(user?.timezone || 'Asia/Kolkata')
  const [inAppEnabled, setInAppEnabled] = useState(user?.in_app_notifications_enabled ?? true)
  const [emailEnabled, setEmailEnabled] = useState(Boolean(user?.email_notifications_enabled))
  const [reminderDays, setReminderDays] = useState<number[]>(
    user?.reminder_days_json?.length ? user.reminder_days_json : [30, 7, 3, 1, 0],
  )
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null)

  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefsError, setPrefsError] = useState<string | null>(null)

  // Security / Update password
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrentPw, setShowCurrentPw] = useState(false)
  const [showNewPw, setShowNewPw] = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)
  const [updatingPassword, setUpdatingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  // Two-Factor Authentication (TOTP)
  const [mfaSetupSecret, setMfaSetupSecret] = useState<string | null>(null)
  const [mfaOtpUri, setMfaOtpUri] = useState<string | null>(null)
  const [mfaVerifyCode, setMfaVerifyCode] = useState('')
  const [mfaDisableCode, setMfaDisableCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [mfaBusy, setMfaBusy] = useState(false)
  const [mfaError, setMfaError] = useState<string | null>(null)

  // Data & Account
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Toast feedback
  const [toast, setToast] = useState<UploadToastState | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const showToast = (message: string, tone: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    setToast({ tone, message })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 4000)
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  useEffect(() => {
    api
      .getPreferences()
      .then((prefs) => setEmailConfigured(prefs.email_provider_configured))
      .catch(() => {})
  }, [])

  const handleSavePrefs = async (e: FormEvent) => {
    e.preventDefault()
    if (savingPrefs) return
    if (!name.trim()) {
      setPrefsError('Enter a display name.')
      return
    }
    setSavingPrefs(true)
    setPrefsError(null)
    try {
      await api.updateMe({
        name: name.trim(),
        default_currency: defaultCurrency,
        timezone,
        in_app_notifications_enabled: inAppEnabled,
        email_notifications_enabled: emailEnabled,
        reminder_days_json: reminderDays.length > 0 ? reminderDays : [7, 1, 0],
      })
      await refreshUser()
      showToast('Preferences saved.')
    } catch (err) {
      setPrefsError(err instanceof ApiError ? err.message : 'Could not save preferences.')
    } finally {
      setSavingPrefs(false)
    }
  }

  const updateNotificationPref = async (patch: {
    in_app_notifications_enabled?: boolean
    email_notifications_enabled?: boolean
    reminder_days_json?: number[]
  }) => {
    try {
      await api.updateMe(patch)
      await refreshUser()
      showToast('Preferences saved.')
    } catch (err) {
      if (patch.in_app_notifications_enabled !== undefined) {
        setInAppEnabled(!patch.in_app_notifications_enabled)
      }
      if (patch.email_notifications_enabled !== undefined) {
        setEmailEnabled(!patch.email_notifications_enabled)
      }
      showToast(err instanceof ApiError ? err.message : 'Could not update reminder settings.', 'error')
    }
  }

  const toggleDay = (day: number) => {
    const next = reminderDays.includes(day)
      ? reminderDays.filter((d) => d !== day)
      : [...reminderDays, day].sort((a, b) => b - a)
    const normalized = next.length > 0 ? next : [day]
    setReminderDays(normalized)
    void updateNotificationPref({ reminder_days_json: normalized })
  }

  const handlePasswordUpdate = async (e: FormEvent) => {
    e.preventDefault()
    if (updatingPassword) return
    setPasswordError(null)
    if (!currentPassword) {
      setPasswordError('Enter your current password.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.')
      return
    }
    setUpdatingPassword(true)
    try {
      await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setShowCurrentPw(false)
      setShowNewPw(false)
      setShowConfirmPw(false)
      showToast('Password updated.')
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : 'Could not update password.')
    } finally {
      setUpdatingPassword(false)
    }
  }

  const handleStart2FA = async () => {
    setMfaBusy(true)
    setMfaError(null)
    setRecoveryCodes([])
    try {
      const res = await api.setupTwoFactor()
      setMfaSetupSecret(res.secret)
      setMfaOtpUri(res.otpauth_uri)
    } catch (err) {
      setMfaError(err instanceof ApiError ? err.message : 'Could not initialize two-factor authentication.')
    } finally {
      setMfaBusy(false)
    }
  }

  const handleEnable2FA = async () => {
    if (mfaVerifyCode.trim().length < 6) {
      setMfaError('Enter the 6-digit code from your authenticator app.')
      return
    }
    setMfaBusy(true)
    setMfaError(null)
    try {
      const res = await api.enableTwoFactor({ code: mfaVerifyCode.trim() })
      setRecoveryCodes(res.recovery_codes)
      setMfaSetupSecret(null)
      setMfaOtpUri(null)
      setMfaVerifyCode('')
      await refreshUser()
      showToast('Two-factor authentication enabled.')
    } catch (err) {
      setMfaError(err instanceof ApiError ? err.message : 'Could not verify code.')
    } finally {
      setMfaBusy(false)
    }
  }

  const handleDisable2FA = async () => {
    if (mfaDisableCode.trim().length < 6) {
      setMfaError('Enter an authenticator or recovery code to disable 2FA.')
      return
    }
    setMfaBusy(true)
    setMfaError(null)
    try {
      await api.disableTwoFactor({ code: mfaDisableCode.trim() })
      setMfaDisableCode('')
      setRecoveryCodes([])
      await refreshUser()
      showToast('Two-factor authentication disabled.')
    } catch (err) {
      setMfaError(err instanceof ApiError ? err.message : 'Could not disable two-factor authentication.')
    } finally {
      setMfaBusy(false)
    }
  }

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format)
    try {
      await api.exportMyData(format)
      showToast(`${format.toUpperCase()} export downloaded.`)
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not export data.', 'error')
    } finally {
      setExporting(null)
    }
  }

  const handleClearData = async () => {
    setClearing(true)
    try {
      await api.clearMyData()
      setConfirmClear(false)
      showToast('All data cleared.')
    } catch (err) {
      setConfirmClear(false)
      showToast(err instanceof ApiError ? err.message : 'Could not clear account data.', 'error')
    } finally {
      setClearing(false)
    }
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    try {
      await api.deleteMe()
      clearSession()
      navigate('/login')
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not delete account.', 'error')
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <div className="max-w-[45rem] space-y-6 pb-6">
      <PageHeader
        title="Settings"
        subtitle="Manage your profile, reminders, security, and account data."
      />

      {/* 1. Profile & Preferences */}
      <Card className="p-4 sm:p-6">
        <form onSubmit={handleSavePrefs} className="space-y-4" noValidate>
          <div className="space-y-1">
            <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">
              Profile &amp; Preferences
            </h2>
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              Personalize how totals and deadlines are displayed across ClaimGuard.
            </p>
          </div>

          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            <Field id="settings-name" label="Display name">
              <Input
                id="settings-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
            </Field>
            <Field id="settings-email" label="Email address">
              <Input
                id="settings-email"
                type="email"
                value={user?.email || ''}
                readOnly
                disabled
                className="text-[var(--ink-muted)]"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            <Field id="settings-currency" label="Default currency">
              <Select
                id="settings-currency"
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value)}
              >
                {CURRENCY_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="settings-tz"
              label="Timezone"
              hint="Used for remaining-day calculations and reminder timing."
            >
              <Select
                id="settings-tz"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {prefsError ? (
            <p role="alert" className="text-[0.8125rem] text-[var(--crit-ink)]">
              {prefsError}
            </p>
          ) : null}

          <div className="pt-1">
            <Button type="submit" loading={savingPrefs}>
              Save preferences
            </Button>
          </div>
        </form>
      </Card>

      {/* 2. Reminders & Notifications */}
      <Card className="space-y-5 p-4 sm:p-6">
        <div className="space-y-1">
          <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">
            Reminders &amp; Notifications
          </h2>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            Choose how and when ClaimGuard alerts you about upcoming deadlines.
          </p>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          <div className="flex items-center justify-between gap-4 pb-4">
            <div className="min-w-0">
              <label
                htmlFor="toggle-in-app"
                className="block text-[0.875rem] font-medium text-[var(--ink-primary)] cursor-pointer"
              >
                In-app alerts
              </label>
              <p className="text-[0.75rem] text-[var(--ink-muted)]">
                Show deadline alerts inside your Notifications inbox.
              </p>
            </div>
            <ToggleSwitch
              id="toggle-in-app"
              label="In-app alerts"
              checked={inAppEnabled}
              onChange={(next) => {
                setInAppEnabled(next)
                void updateNotificationPref({ in_app_notifications_enabled: next })
              }}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="toggle-email"
                  className="text-[0.875rem] font-medium text-[var(--ink-primary)] cursor-pointer"
                >
                  Email reminders
                </label>
                {emailConfigured === false ? <Tag tone="neutral">In-app only</Tag> : null}
              </div>
              <p className="text-[0.75rem] text-[var(--ink-muted)]">
                Send scheduled reminders to your account email address.
              </p>
            </div>
            <ToggleSwitch
              id="toggle-email"
              label="Email reminders"
              checked={emailConfigured === false ? false : emailEnabled}
              disabled={emailConfigured === false}
              onChange={(next) => {
                if (emailConfigured === false) return
                setEmailEnabled(next)
                void updateNotificationPref({ email_notifications_enabled: next })
              }}
            />
          </div>
        </div>

        <details className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5" open>
          <summary className="cursor-pointer text-[0.8125rem] font-medium text-[var(--ink-primary)]">
            Reminder schedule
          </summary>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2.5">
            {REMINDER_DAY_OPTIONS.map((opt) => (
              <label
                key={opt.day}
                className="inline-flex cursor-pointer items-center gap-2 text-[0.8125rem] text-[var(--ink-secondary)]"
              >
                <input
                  type="checkbox"
                  checked={reminderDays.includes(opt.day)}
                  onChange={() => toggleDay(opt.day)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </details>
      </Card>

      {/* 3. Security (Update Password + expandable 2FA) */}
      <Card className="space-y-5 p-4 sm:p-6">
        <form onSubmit={handlePasswordUpdate} className="space-y-4" noValidate>
          <div className="space-y-1">
            <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">Security</h2>
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              Update your account password. Changing it signs out other active sessions.
            </p>
          </div>

          <Field id="pw-current" label="Current password">
            <div className="relative">
              <Input
                id="pw-current"
                type={showCurrentPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[2px] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                {showCurrentPw ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.6} />
                )}
              </button>
            </div>
          </Field>

          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            <Field id="pw-new" label="New password" hint="Minimum 8 characters">
              <div className="relative">
                <Input
                  id="pw-new"
                  type={showNewPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[2px] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  {showNewPw ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.6} />
                  )}
                </button>
              </div>
            </Field>
            <Field id="pw-confirm" label="Confirm new password">
              <div className="relative">
                <Input
                  id="pw-confirm"
                  type={showConfirmPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((v) => !v)}
                  aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[2px] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  {showConfirmPw ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.6} />
                  )}
                </button>
              </div>
            </Field>
          </div>

          {passwordError ? (
            <p role="alert" className="text-[0.8125rem] text-[var(--crit-ink)]">
              {passwordError}
            </p>
          ) : null}

          <div className="pt-1">
            <Button type="submit" variant="secondary" loading={updatingPassword}>
              Update password
            </Button>
          </div>
        </form>

        <details className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
          <summary className="cursor-pointer text-[0.875rem] font-medium text-[var(--ink-primary)]">
            Advanced: Two-factor authentication (TOTP)
          </summary>
          <div className="mt-3 space-y-3 text-[0.8125rem] text-[var(--ink-secondary)]">
            {mfaError ? <NoticeBanner tone="danger">{mfaError}</NoticeBanner> : null}
            {recoveryCodes.length > 0 ? (
              <div className="space-y-2 rounded-[2px] border border-[var(--alert-border)] bg-[var(--alert-bg)] p-3 text-[var(--alert-ink)]">
                <p className="font-semibold">Save these single-use recovery codes now:</p>
                <div className="grid grid-cols-2 gap-1 font-mono-data text-[0.75rem]">
                  {recoveryCodes.map((code) => (
                    <span key={code}>{code}</span>
                  ))}
                </div>
              </div>
            ) : null}

            {user?.totp_enabled ? (
              <div className="space-y-3">
                <p>Two-factor authentication is currently enabled on your account.</p>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[12rem]">
                    <Field id="mfa-disable-code" label="Authenticator or recovery code">
                      <Input
                        id="mfa-disable-code"
                        value={mfaDisableCode}
                        onChange={(e) => setMfaDisableCode(e.target.value)}
                        placeholder="123456"
                        className="font-mono-data"
                      />
                    </Field>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={mfaBusy}
                    onClick={() => void handleDisable2FA()}
                  >
                    Disable 2FA
                  </Button>
                </div>
              </div>
            ) : mfaSetupSecret ? (
              <div className="space-y-3">
                <p>
                  Add this secret key to your authenticator app (such as Google Authenticator, 1Password, or Bitwarden):
                </p>
                <p className="font-mono-data break-all rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[0.8125rem] text-[var(--ink-primary)]">
                  {mfaSetupSecret}
                </p>
                {mfaOtpUri ? (
                  <p className="break-all text-[0.75rem] text-[var(--ink-muted)]">URI: {mfaOtpUri}</p>
                ) : null}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[12rem]">
                    <Field id="mfa-verify-code" label="6-digit code from app">
                      <Input
                        id="mfa-verify-code"
                        value={mfaVerifyCode}
                        onChange={(e) => setMfaVerifyCode(e.target.value)}
                        placeholder="123456"
                        className="font-mono-data"
                      />
                    </Field>
                  </div>
                  <Button size="sm" loading={mfaBusy} onClick={() => void handleEnable2FA()}>
                    Enable 2FA
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p>Protect sign-in with time-based one-time passwords and recovery codes.</p>
                <Button variant="secondary" size="sm" loading={mfaBusy} onClick={() => void handleStart2FA()}>
                  Set up 2FA
                </Button>
              </div>
            )}
          </div>
        </details>
      </Card>

      {/* 4. Data & Account */}
      <Card className="space-y-5 p-4 sm:p-6">
        <div className="space-y-1">
          <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">Data &amp; Account</h2>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            Download a copy of your records or manage stored account data.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[0.875rem] font-medium text-[var(--ink-primary)]">Export data</p>
            <p className="text-[0.75rem] text-[var(--ink-muted)]">
              Download your purchases, warranties, and subscriptions.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={exporting === 'csv'}
              disabled={exporting !== null}
              onClick={() => void handleExport('csv')}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={exporting === 'json'}
              disabled={exporting !== null}
              onClick={() => void handleExport('json')}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export JSON</span>
            </Button>
          </div>
        </div>

        <div className="space-y-3 rounded-[2px] border border-[var(--crit-border)] bg-[var(--crit-bg)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[0.875rem] font-medium text-[var(--ink-primary)]">Clear all data</p>
              <p className="text-[0.75rem] text-[var(--ink-secondary)]">
                Remove all saved purchases, documents, subscriptions, and alerts while keeping your account.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0 border-[var(--crit-border)] text-[var(--crit-ink)] hover:bg-[var(--bg-surface)]"
              onClick={() => setConfirmClear(true)}
            >
              Clear all data
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--crit-border)] pt-3">
            <div className="min-w-0">
              <p className="text-[0.875rem] font-medium text-[var(--crit-ink)]">Delete account</p>
              <p className="text-[0.75rem] text-[var(--ink-secondary)]">
                Permanently erase your account, profile, and all private uploaded files.
              </p>
            </div>
            <Button
              variant="danger"
              size="sm"
              className="shrink-0"
              onClick={() => setConfirmDelete(true)}
            >
              Delete account
            </Button>
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmClear}
        title="Clear all saved data?"
        description="This permanently removes your purchases, warranties, subscriptions, uploaded documents, notifications, and chat history. Your login and preferences stay intact."
        confirmLabel="Clear all data"
        danger
        loading={clearing}
        onConfirm={handleClearData}
        onCancel={() => setConfirmClear(false)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete your account permanently?"
        description="All purchases, warranties, subscriptions, and private uploaded documents will be permanently erased."
        confirmLabel="Delete permanently"
        danger
        loading={deleting}
        onConfirm={handleDeleteAccount}
        onCancel={() => setConfirmDelete(false)}
      />

      <UploadToast
        toast={toast}
        onDismiss={() => {
          if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
          setToast(null)
        }}
      />
    </div>
  )
}
