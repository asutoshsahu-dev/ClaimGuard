import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, Eye, EyeOff } from 'lucide-react'
import { api, ApiError } from '../api/client'
import { useAuth } from '../app/AuthContext'
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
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
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
        checked
          ? 'border-[var(--accent)] bg-[var(--accent)]'
          : 'border-[var(--border-strong)] bg-[var(--ring-track)]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'translate-x-5' : 'translate-x-0.5'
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
    <div className="max-w-[720px] space-y-6 pb-6">
      <PageHeader
        title="Settings"
        subtitle="Manage your profile, reminders, security, and account data."
      />

      {/* 1. Profile & Preferences */}
      <Card className="p-4 sm:p-6">
        <form onSubmit={handleSavePrefs} className="space-y-4" noValidate>
          <div className="space-y-1">
            <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">
              Profile &amp; Preferences
            </h2>
            <p className="text-[13px] text-[var(--ink-muted)]">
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
            <p role="alert" className="text-[13px] text-[var(--crit-ink)]">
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
          <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">
            Reminders &amp; Notifications
          </h2>
          <p className="text-[13px] text-[var(--ink-muted)]">
            Choose how and when ClaimGuard alerts you about upcoming deadlines.
          </p>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          <div className="flex items-center justify-between gap-4 pb-4">
            <div className="min-w-0">
              <label
                htmlFor="toggle-in-app"
                className="block text-[14px] font-medium text-[var(--ink-primary)] cursor-pointer"
              >
                In-app alerts
              </label>
              <p className="text-[12px] text-[var(--ink-muted)]">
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
                  className="text-[14px] font-medium text-[var(--ink-primary)] cursor-pointer"
                >
                  Email reminders
                </label>
                {emailConfigured === false ? (
                  <Tag tone="neutral">In-app only</Tag>
                ) : null}
              </div>
              <p className="text-[12px] text-[var(--ink-muted)]">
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

        <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
          <p className="text-[13px] font-medium text-[var(--ink-primary)]">Reminder schedule</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2.5">
            {REMINDER_DAY_OPTIONS.map((opt) => (
              <label
                key={opt.day}
                className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-[var(--ink-secondary)]"
              >
                <input
                  type="checkbox"
                  checked={reminderDays.includes(opt.day)}
                  onChange={() => toggleDay(opt.day)}
                  className="h-4 w-4 rounded accent-[var(--accent)]"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>
      </Card>

      {/* 3. Security (Update Password) */}
      <Card className="p-4 sm:p-6">
        <form onSubmit={handlePasswordUpdate} className="space-y-4" noValidate>
          <div className="space-y-1">
            <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">Security</h2>
            <p className="text-[13px] text-[var(--ink-muted)]">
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
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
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
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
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
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((v) => !v)}
                  aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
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
            <p role="alert" className="text-[13px] text-[var(--crit-ink)]">
              {passwordError}
            </p>
          ) : null}

          <div className="pt-1">
            <Button type="submit" variant="secondary" loading={updatingPassword}>
              Update password
            </Button>
          </div>
        </form>
      </Card>

      {/* 4. Data & Account */}
      <Card className="space-y-5 p-4 sm:p-6">
        <div className="space-y-1">
          <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">Data &amp; Account</h2>
          <p className="text-[13px] text-[var(--ink-muted)]">
            Download a copy of your records or manage stored account data.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-[var(--ink-primary)]">Export data</p>
            <p className="text-[12px] text-[var(--ink-muted)]">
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

        <div className="space-y-3 rounded-lg border border-[var(--crit-border)] bg-[var(--crit-bg)]/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-[var(--ink-primary)]">Clear all data</p>
              <p className="text-[12px] text-[var(--ink-secondary)]">
                Remove all saved purchases, documents, subscriptions, and alerts while keeping your account.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0 border-[var(--crit-border)] text-[var(--crit-ink)] hover:bg-[var(--crit-bg)]"
              onClick={() => setConfirmClear(true)}
            >
              Clear all data
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--crit-border)]/60 pt-3">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-[var(--crit-ink)]">Delete account</p>
              <p className="text-[12px] text-[var(--ink-secondary)]">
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
