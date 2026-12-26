import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ExternalLink, Plus, Repeat, Trash2, X } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { BillingCycle, Subscription, SubscriptionAnalysis } from '../api/types'
import { useAuth } from '../app/AuthContext'
import { DateTimePicker } from '../components/DateTimePicker'
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorSummary,
  Field,
  Input,
  NoticeBanner,
  PageHeader,
  Select,
  SkeletonRows,
  Tag,
  UrgencyBadge,
} from '../components/ui'
import { formatDateTime, formatPaise, rupeesInputToPaise } from '../lib/format'

const PAYMENT_METHODS = [
  'UPI Autopay',
  'Credit Card',
  'Debit Card',
  'App Store / Play Store',
  'Other',
] as const

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
}

export function SubscriptionsPage() {
  const { user } = useAuth()
  const currency = (user?.default_currency || 'INR').toUpperCase()
  const currencySymbol = CURRENCY_SYMBOLS[currency] || '₹'
  const [subs, setSubs] = useState<Subscription[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<Subscription | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Subscription | null>(null)
  const [analysis, setAnalysis] = useState<SubscriptionAnalysis | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [busy, setBusy] = useState(false)

  // Add subscription form
  const [serviceName, setServiceName] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI Autopay')
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('trial')
  const [nextChargeLocal, setNextChargeLocal] = useState('')
  const [amountRupees, setAmountRupees] = useState('')
  const [cancelUrl, setCancelUrl] = useState('')
  const [formErrors, setFormErrors] = useState<Array<{ fieldId?: string; message: string }>>([])
  const [saving, setSaving] = useState(false)

  const closeForm = () => {
    setShowForm(false)
    setFormErrors([])
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setSubs(await api.listSubscriptions())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load subscriptions.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    const errs: Array<{ fieldId?: string; message: string }> = []
    if (!serviceName.trim()) errs.push({ fieldId: 'sub-name', message: 'Enter a service name' })
    if (!nextChargeLocal) errs.push({ fieldId: 'sub-date', message: 'Select the next charge date and time' })
    const paise = rupeesInputToPaise(amountRupees)
    if (paise === null) errs.push({ fieldId: 'sub-amount', message: 'Enter a valid renewal amount in INR' })
    if (cancelUrl.trim() && !/^https?:\/\//i.test(cancelUrl.trim())) {
      errs.push({ fieldId: 'sub-url', message: 'Cancellation URL must start with http:// or https://' })
    }
    if (errs.length > 0) {
      setFormErrors(errs)
      return
    }
    setFormErrors([])
    setSaving(true)
    try {
      await api.createSubscription({
        service_name: serviceName.trim(),
        payment_method: paymentMethod || 'UPI Autopay',
        billing_cycle: billingCycle,
        next_charge_at: new Date(nextChargeLocal).toISOString(),
        renewal_amount_paise: paise!,
        cancel_url: cancelUrl.trim() || null,
        status: billingCycle === 'trial' ? 'trial_active' : 'paid_active',
      })
      setServiceName('')
      setPaymentMethod('UPI Autopay')
      setBillingCycle('trial')
      setAmountRupees('')
      setCancelUrl('')
      setNextChargeLocal('')
      setShowForm(false)
      await load()
    } catch (err) {
      setFormErrors([{ message: err instanceof ApiError ? err.message : 'Could not save subscription.' }])
    } finally {
      setSaving(false)
    }
  }

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return
    setBusy(true)
    try {
      await api.cancelSubscription(cancelTarget.id)
      setCancelTarget(null)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark subscription cancelled.')
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setBusy(true)
    try {
      await api.deleteSubscription(deleteTarget.id)
      setDeleteTarget(null)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete subscription.')
    } finally {
      setBusy(false)
    }
  }

  const handleAnalyze = async () => {
    setAnalyzing(true)
    setError(null)
    try {
      setAnalysis(await api.analyzeSubscriptions())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not analyze subscriptions.')
    } finally {
      setAnalyzing(false)
    }
  }

  const activeSubs = subs.filter((s) => s.status === 'trial_active' || s.status === 'paid_active')
  const inactiveSubs = subs.filter((s) => s.status === 'cancelled' || s.status === 'inactive')

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subscriptions"
        subtitle="Track free trials, UPI Autopay, and recurring renewals."
        actions={
          <div className="flex flex-wrap gap-2">
            {subs.length > 0 ? (
              <Button variant="secondary" loading={analyzing} onClick={handleAnalyze}>
                Analyze plans
              </Button>
            ) : null}
            <Button
              variant={showForm ? 'secondary' : 'primary'}
              onClick={() => (showForm ? closeForm() : setShowForm(true))}
            >
              {showForm ? (
                <X className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              )}
              <span>{showForm ? 'Close form' : 'Add trial or plan'}</span>
            </Button>
          </div>
        }
      />

      {analysis ? (
        <Card className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-medium text-[var(--ink-primary)]">Subscription analysis</h2>
            <Tag mono>{analysis.llm_used ? 'Groq summary' : 'Deterministic summary'}</Tag>
          </div>
          <p className="text-[14px] text-[var(--ink-primary)]">{analysis.summary}</p>
          <div className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-3">
            <div className="rounded-lg bg-[var(--bg-subtle)] p-3">
              <p className="text-[12px] text-[var(--ink-muted)]">Est. monthly recurring</p>
              <p className="font-mono-data mt-1 text-[16px] font-medium text-[var(--ink-primary)]">
                {formatPaise(analysis.monthly_recurring_paise, currency)}
              </p>
            </div>
            <div className="rounded-lg bg-[var(--bg-subtle)] p-3">
              <p className="text-[12px] text-[var(--ink-muted)]">Est. annual recurring</p>
              <p className="font-mono-data mt-1 text-[16px] font-medium text-[var(--ink-primary)]">
                {formatPaise(analysis.annual_recurring_paise, currency)}
              </p>
            </div>
            <div className="rounded-lg bg-[var(--bg-subtle)] p-3">
              <p className="text-[12px] text-[var(--ink-muted)]">Next 30d incl. trials</p>
              <p className="font-mono-data mt-1 text-[16px] font-medium text-[var(--ink-primary)]">
                {formatPaise(analysis.upcoming_30d_paise, currency)}
              </p>
            </div>
          </div>
          {analysis.duplicate_candidates.length > 0 ? (
            <NoticeBanner tone="warn">
              Possible duplicate active entries: {analysis.duplicate_candidates.map((d) => d.services.join(' / ')).join('; ')}.
            </NoticeBanner>
          ) : null}
          <p className="text-[12px] text-[var(--ink-muted)]">{analysis.notice}</p>
        </Card>
      ) : null}

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {showForm ? (
        <Card className="cg-fade-up max-w-[760px] p-5 sm:p-6">
          <form onSubmit={handleCreate} noValidate className="space-y-4">
            <h2 className="text-[16px] font-medium text-[var(--ink-primary)]">
              Track a trial or subscription
            </h2>
            <ErrorSummary items={formErrors} />
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
              <Field id="sub-name" label="Service name" required>
                <Input
                  id="sub-name"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="CineStream Plus"
                />
              </Field>
              <Field id="sub-method" label="Payment method" required>
                <Select
                  id="sub-method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {method}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="sub-amount" label="Estimated renewal" required>
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] text-[var(--ink-muted)]"
                  >
                    {currencySymbol}
                  </span>
                  <Input
                    id="sub-amount"
                    inputMode="decimal"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    placeholder="699"
                    className="font-mono-data pl-7"
                  />
                </div>
              </Field>
              <Field id="sub-date" label="Next charge date & time" required>
                <DateTimePicker
                  id="sub-date"
                  value={nextChargeLocal}
                  onChange={setNextChargeLocal}
                />
              </Field>
              <Field id="sub-cycle" label="Billing cycle">
                <Select
                  id="sub-cycle"
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                >
                  <option value="trial">Free trial</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <Field
                id="sub-url"
                label="Cancellation link (optional)"
                hint="Opens in a new tab when you're ready to cancel."
              >
                <Input
                  id="sub-url"
                  type="url"
                  value={cancelUrl}
                  onChange={(e) => setCancelUrl(e.target.value)}
                  placeholder="https://provider.example.com/cancel"
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="submit" loading={saving}>
                Save subscription
              </Button>
              <Button variant="secondary" onClick={closeForm}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {loading ? (
        <SkeletonRows count={4} />
      ) : subs.length === 0 ? (
        !showForm ? (
          <EmptyState
            icon={<Repeat className="h-8 w-8" strokeWidth={1.3} />}
            title="No subscriptions tracked"
            description="Record free trials or UPI Autopay mandates to get reminded before renewal."
            action={
              <Button variant="secondary" onClick={() => setShowForm(true)}>
                <Plus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                <span>Add trial or plan</span>
              </Button>
            }
          />
        ) : null
      ) : (
        <div className="space-y-6">
          <section aria-labelledby="active-subs-heading" className="space-y-3">
            <h2 id="active-subs-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
              Active &amp; upcoming ({activeSubs.length})
            </h2>
            {activeSubs.length === 0 ? (
              <Card className="p-4 text-[13px] text-[var(--ink-muted)]">No active trials or recurring charges.</Card>
            ) : (
              <Card className="overflow-hidden">
                <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                  {activeSubs.map((s) => (
                    <li
                      key={s.id}
                      className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-medium text-[var(--ink-primary)]">
                            {s.service_name}
                          </span>
                          <Tag tone={s.status === 'trial_active' ? 'warn' : 'neutral'}>
                            {s.status === 'trial_active' ? 'Free trial' : s.billing_cycle}
                          </Tag>
                          {s.high_risk_trial ? <Tag tone="danger">Within 72h</Tag> : null}
                        </div>
                        <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
                          {s.payment_method} · Next estimated charge {formatDateTime(s.next_charge_at)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <span className="font-mono-data text-[14px] font-medium text-[var(--ink-primary)]">
                          {formatPaise(s.renewal_amount_paise, s.currency)}
                        </span>
                        <UrgencyBadge urgency={s.urgency} />
                        {s.cancel_url ? (
                          <a
                            href={s.cancel_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            Cancel link
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        ) : null}
                        <Button size="sm" variant="secondary" onClick={() => setCancelTarget(s)}>
                          Mark cancelled
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </section>

          {inactiveSubs.length > 0 ? (
            <section aria-labelledby="inactive-subs-heading" className="space-y-3">
              <h2 id="inactive-subs-heading" className="text-[16px] font-medium text-[var(--ink-primary)]">
                Cancelled &amp; inactive ({inactiveSubs.length})
              </h2>
              <Card className="overflow-hidden">
                <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                  {inactiveSubs.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] text-[var(--ink-secondary)]">{s.service_name}</span>
                          <Tag>{s.status}</Tag>
                        </div>
                        <p className="text-[12px] text-[var(--ink-muted)]">
                          {s.payment_method} · Reminders suppressed
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(s)}
                        aria-label={`Delete ${s.service_name}`}
                        className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--crit-ink)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Mark subscription as cancelled?"
        description={`Future charge reminders for ${cancelTarget?.service_name ?? 'this plan'} will stop. Remember to cancel directly with the service provider too.`}
        confirmLabel="Mark cancelled"
        loading={busy}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete subscription record?"
        description={`Permanently remove ${deleteTarget?.service_name ?? 'this subscription'} from ClaimGuard.`}
        confirmLabel="Delete"
        danger
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
