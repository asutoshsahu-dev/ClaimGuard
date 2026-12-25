import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import type { SystemStatus } from '../api/types'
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

export function SettingsPage() {
  const { user, refreshUser, clearSession } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState(user?.name || '')
  const [timezone, setTimezone] = useState(user?.timezone || 'Asia/Kolkata')
  const [emailEnabled, setEmailEnabled] = useState(Boolean(user?.email_notifications_enabled))
  const [reminderDays, setReminderDays] = useState<number[]>(
    user?.reminder_days_json?.length ? user.reminder_days_json : [30, 7, 3, 1, 0],
  )
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    api
      .systemStatus()
      .then(setSysStatus)
      .catch(() => {})
  }, [])

  const toggleDay = (day: number) => {
    setReminderDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => b - a),
    )
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setMessage(null)
    setError(null)
    try {
      await api.updateMe({
        name: name.trim(),
        timezone,
        email_notifications_enabled: emailEnabled,
        reminder_days_json: reminderDays.length > 0 ? reminderDays : [7, 1, 0],
      })
      await refreshUser()
      setMessage('Preferences saved.')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save settings.')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    setError(null)
    try {
      await api.deleteMe()
      clearSession()
      navigate('/login')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete account.')
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Manage display timezone, reminder channels, and account privacy."
      />

      {message ? <NoticeBanner tone="success">{message}</NoticeBanner> : null}
      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      <Card className="p-5">
        <form onSubmit={handleSave} className="space-y-4">
          <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">Profile &amp; reminders</h2>
          <Field id="settings-name" label="Display name" required>
            <Input id="settings-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field id="settings-tz" label="Timezone" hint="Used for remaining-day calculations and reminder timing.">
            <Select id="settings-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
          </Field>
          <label className="inline-flex cursor-pointer items-center gap-2 text-[14px] text-[var(--ink-primary)]">
            <input
              type="checkbox"
              checked={emailEnabled}
              onChange={(e) => setEmailEnabled(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent)]"
            />
            <span>Receive email reminders when an email provider is configured</span>
          </label>
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
            <p className="text-[13px] font-medium text-[var(--ink-primary)]">Reminder schedule</p>
            <div className="flex flex-wrap gap-3">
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
          <div>
            <Button type="submit" loading={saving}>
              Save preferences
            </Button>
          </div>
        </form>
      </Card>

      {sysStatus ? (
        <Card className="p-5 space-y-3 text-[13px] text-[var(--ink-secondary)]">
          <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">System status</h2>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-[12px] text-[var(--ink-muted)]">Extraction &amp; AI</dt>
              <dd className="mt-1 flex items-center gap-2">
                <Tag tone={sysStatus.llm_enabled ? 'accent' : 'neutral'}>
                  {sysStatus.llm_enabled ? sysStatus.llm_provider : 'Regex fallback'}
                </Tag>
                <span className="font-mono-data text-[12px]">{sysStatus.llm_model}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ink-muted)]">Search mode</dt>
              <dd className="mt-1">{sysStatus.embeddings_enabled ? 'Hybrid semantic + keyword' : 'Keyword search'}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ink-muted)]">Image OCR</dt>
              <dd className="mt-1">{sysStatus.ocr_available ? 'Tesseract available' : 'Unavailable (text PDFs active)'}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ink-muted)]">Outbound email</dt>
              <dd className="mt-1">{sysStatus.email_enabled ? 'Configured' : 'Disabled (in-app only)'}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ink-muted)]">Database dialect</dt>
              <dd className="font-mono-data mt-1">{sysStatus.database_dialect}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ink-muted)]">File storage</dt>
              <dd className="font-mono-data mt-1">{sysStatus.storage_backend}</dd>
            </div>
          </dl>
        </Card>
      ) : null}

      <Card className="p-5 space-y-2 text-[13px] text-[var(--ink-secondary)]">
        <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">Privacy &amp; AI disclosures</h2>
        <p>
          Uploaded invoices and extracted text are stored privately per user and are never shared across accounts.
          When an external LLM or embedding provider is configured on the server, only extracted document text or
          relevant excerpts are sent to extract fields or answer questions with citations.
        </p>
        <p>
          ClaimGuard does not train models on your documents, does not connect to banks or UPI accounts, and does not
          determine legal claim eligibility.
        </p>
      </Card>

      <Card className="p-5 space-y-3 border-[var(--crit-border)]">
        <h2 className="text-[16px] font-medium text-[var(--crit-ink)]">Delete account</h2>
        <p className="text-[13px] text-[var(--ink-secondary)]">
          Permanently remove your account, purchases, warranties, subscriptions, documents, extracted text, chunks,
          and notifications.
        </p>
        <div>
          <Button
            variant="danger"
            disabled={user?.is_demo}
            onClick={() => setConfirmDelete(true)}
          >
            {user?.is_demo ? 'Demo account cannot be deleted' : 'Delete my account'}
          </Button>
        </div>
      </Card>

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
    </div>
  )
}
