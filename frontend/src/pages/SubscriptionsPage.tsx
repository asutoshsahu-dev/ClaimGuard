import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  Trash2,
  X,
} from '../components/icons'
import { useToast } from '../components/ToastContext'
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
  Textarea,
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

const CYCLE_LABEL: Record<string, string> = {
  trial: 'Free trial',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
  custom: 'Custom',
  other: 'Other',
}

const CYCLE_SUFFIX: Record<string, string> = {
  monthly: '/mo',
  quarterly: '/qtr',
  yearly: '/yr',
}

type SubTab = 'active' | 'trials' | 'cancelled' | 'all'

function toLocalPickerValue(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function advanceChargeIso(sub: Subscription): string {
  const base = new Date(sub.next_charge_at)
  const d = Number.isNaN(base.getTime()) ? new Date() : new Date(base.getTime())
  const now = new Date()
  if (d < now) {
    d.setFullYear(now.getFullYear(), now.getMonth(), Math.min(d.getDate(), 28))
  }
  const addMonths = (count: number) => {
    const day = d.getDate()
    d.setDate(1)
    d.setMonth(d.getMonth() + count)
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    d.setDate(Math.min(day, lastDay))
  }
  if (sub.billing_cycle === 'yearly') addMonths(12)
  else if (sub.billing_cycle === 'quarterly') addMonths(3)
  else addMonths(1)
  return d.toISOString()
}

function monthlyNormalizedPaise(sub: Subscription): number {
  if (sub.billing_cycle === 'yearly') return Math.round(sub.renewal_amount_paise / 12)
  if (sub.billing_cycle === 'quarterly') return Math.round(sub.renewal_amount_paise / 3)
  return sub.renewal_amount_paise
}

function deriveStatusPill(sub: Subscription): {
  label: string
  tone: 'neutral' | 'success' | 'warn' | 'danger'
  isPastDue: boolean
} {
  if (sub.status === 'cancelled' || sub.status === 'inactive') {
    return { label: 'Cancelled', tone: 'neutral', isPastDue: false }
  }
  const hrs = sub.hours_until_charge
  if (hrs != null && hrs < 0) {
    return { label: 'Check renewal', tone: 'warn', isPastDue: true }
  }
  if (hrs != null && hrs <= 72) {
    return { label: 'Due soon', tone: 'danger', isPastDue: false }
  }
  if (sub.status === 'trial_active') {
    return { label: 'Trial', tone: 'warn', isPastDue: false }
  }
  return { label: 'Active', tone: 'success', isPastDue: false }
}

function SubscriptionActionsMenu({
  sub,
  onRenew,
  onCancel,
  onDelete,
}: {
  sub: Subscription
  onRenew: () => void
  onCancel: () => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const isActive = sub.status === 'trial_active' || sub.status === 'paid_active'

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative ml-auto sm:ml-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${sub.service_name}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={`Actions for ${sub.service_name}`}
          className="cg-fade-up absolute right-0 z-30 mt-1.5 w-[204px] overflow-hidden rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1"
        >
          {sub.cancel_url ? (
            <a
              href={sub.cancel_url}
              target="_blank"
              rel="noreferrer"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors duration-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>Open cancel link</span>
            </a>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onRenew()
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors duration-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Mark as renewed</span>
          </button>
          {isActive ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onCancel()
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--ink-secondary)] transition-colors duration-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <span>Mark as cancelled</span>
            </button>
          ) : null}
          <div className="my-1 border-t border-[var(--border-subtle)]" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onDelete()
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[0.8125rem] text-[var(--crit-ink)] transition-colors duration-100 hover:bg-[var(--crit-bg)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>Delete subscription</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function SubscriptionsPage() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const currency = (user?.default_currency || 'INR').toUpperCase()
  const currencySymbol = CURRENCY_SYMBOLS[currency] || '₹'

  const [subs, setSubs] = useState<Subscription[]>([])
  const [tab, setTab] = useState<SubTab>('active')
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

  // Edit subscription modal
  const [editTarget, setEditTarget] = useState<Subscription | null>(null)
  const [editName, setEditName] = useState('')
  const [editAmount, setEditAmount] = useState('')
  const [editCycle, setEditCycle] = useState<BillingCycle>('monthly')
  const [editMethod, setEditMethod] = useState('UPI Autopay')
  const [editNextCharge, setEditNextCharge] = useState('')
  const [editIsTrial, setEditIsTrial] = useState(false)
  const [editCancelUrl, setEditCancelUrl] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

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

  useEffect(() => {
    if (!editTarget) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditTarget(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [editTarget])

  const paidActiveSubs = useMemo(() => subs.filter((s) => s.status === 'paid_active'), [subs])
  const trialSubs = useMemo(() => subs.filter((s) => s.status === 'trial_active'), [subs])
  const cancelledSubs = useMemo(
    () => subs.filter((s) => s.status === 'cancelled' || s.status === 'inactive'),
    [subs],
  )
  const activeOrTrialSubs = useMemo(
    () => subs.filter((s) => s.status === 'paid_active' || s.status === 'trial_active'),
    [subs],
  )

  const monthlySpendPaise = useMemo(
    () => paidActiveSubs.reduce((sum, s) => sum + monthlyNormalizedPaise(s), 0),
    [paidActiveSubs],
  )
  const annualizedSpendPaise = monthlySpendPaise * 12
  const renewing7dCount = useMemo(
    () =>
      activeOrTrialSubs.filter(
        (s) => s.hours_until_charge != null && s.hours_until_charge >= 0 && s.hours_until_charge <= 168,
      ).length,
    [activeOrTrialSubs],
  )

  const visibleSubs = useMemo(() => {
    if (tab === 'active') return paidActiveSubs
    if (tab === 'trials') return trialSubs
    if (tab === 'cancelled') return cancelledSubs
    return subs
  }, [tab, paidActiveSubs, trialSubs, cancelledSubs, subs])

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    const errs: Array<{ fieldId?: string; message: string }> = []
    if (!serviceName.trim()) errs.push({ fieldId: 'sub-name', message: 'Enter a service name' })
    if (!nextChargeLocal) errs.push({ fieldId: 'sub-date', message: 'Select the next charge date and time' })
    const paise = rupeesInputToPaise(amountRupees)
    if (paise === null) errs.push({ fieldId: 'sub-amount', message: 'Enter a valid renewal amount' })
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
      const nextStatus = billingCycle === 'trial' ? 'trial_active' : 'paid_active'
      await api.createSubscription({
        service_name: serviceName.trim(),
        payment_method: paymentMethod || 'UPI Autopay',
        billing_cycle: billingCycle,
        next_charge_at: new Date(nextChargeLocal).toISOString(),
        renewal_amount_paise: paise!,
        cancel_url: cancelUrl.trim() || null,
        status: nextStatus,
      })
      setServiceName('')
      setPaymentMethod('UPI Autopay')
      setBillingCycle('trial')
      setAmountRupees('')
      setCancelUrl('')
      setNextChargeLocal('')
      setShowForm(false)
      setTab(nextStatus === 'trial_active' ? 'trials' : 'active')
      await load()
    } catch (err) {
      setFormErrors([{ message: err instanceof ApiError ? err.message : 'Could not save subscription.' }])
    } finally {
      setSaving(false)
    }
  }

  const openEditModal = (sub: Subscription) => {
    setEditTarget(sub)
    setEditName(sub.service_name)
    setEditAmount(
      (sub.renewal_amount_paise / 100).toFixed(sub.renewal_amount_paise % 100 === 0 ? 0 : 2),
    )
    setEditCycle(sub.billing_cycle)
    setEditMethod(sub.payment_method || 'UPI Autopay')
    setEditNextCharge(toLocalPickerValue(sub.next_charge_at))
    setEditIsTrial(sub.status === 'trial_active')
    setEditCancelUrl(sub.cancel_url || '')
    setEditNotes(sub.notes || '')
    setEditError(null)
  }

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault()
    if (!editTarget) return
    if (!editName.trim()) {
      setEditError('Enter a service name.')
      return
    }
    const paise = rupeesInputToPaise(editAmount)
    if (paise === null) {
      setEditError('Enter a valid amount.')
      return
    }
    if (!editNextCharge) {
      setEditError('Select a next charge date and time.')
      return
    }
    if (editCancelUrl.trim() && !/^https?:\/\//i.test(editCancelUrl.trim())) {
      setEditError('Cancellation URL must start with http:// or https://')
      return
    }
    setEditError(null)
    setEditSaving(true)
    try {
      const nextStatus =
        editTarget.status === 'cancelled' || editTarget.status === 'inactive'
          ? editTarget.status
          : editIsTrial
            ? 'trial_active'
            : 'paid_active'
      await api.updateSubscription(editTarget.id, {
        service_name: editName.trim(),
        renewal_amount_paise: paise,
        billing_cycle: editCycle,
        payment_method: editMethod || 'UPI Autopay',
        next_charge_at: new Date(editNextCharge).toISOString(),
        status: nextStatus,
        cancel_url: editCancelUrl.trim() || null,
        notes: editNotes.trim() || null,
      })
      setEditTarget(null)
      await load()
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Could not update subscription.')
    } finally {
      setEditSaving(false)
    }
  }

  const handleMarkRenewed = async (sub: Subscription) => {
    setError(null)
    try {
      await api.updateSubscription(sub.id, {
        next_charge_at: advanceChargeIso(sub),
        status: 'paid_active',
        billing_cycle: sub.billing_cycle === 'trial' ? 'monthly' : sub.billing_cycle,
      })
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark subscription renewed.')
    }
  }

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return
    const prevId = cancelTarget.id
    const prevStatus = cancelTarget.status
    const prevName = cancelTarget.service_name
    setBusy(true)
    try {
      await api.cancelSubscription(prevId)
      setCancelTarget(null)
      await load()
      showToast(`${prevName} marked cancelled.`, {
        tone: 'success',
        actionLabel: 'Undo',
        onAction: () => {
          void api.updateSubscription(prevId, { status: prevStatus }).then(() => load())
        },
      })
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

  const emptyMeta: Record<SubTab, { title: string; description: string }> = {
    active: {
      title: 'No active subscriptions yet',
      description: 'Add a recurring plan to track renewals and monthly spending.',
    },
    trials: {
      title: 'No active free trials',
      description: 'Add a free trial to get reminded before it converts to paid.',
    },
    cancelled: {
      title: 'No cancelled subscriptions yet',
      description: 'Plans you mark as cancelled will stay here for reference.',
    },
    all: {
      title: 'No subscriptions tracked',
      description: 'Record free trials or UPI Autopay mandates to get reminded before renewal.',
    },
  }

  return (
    <div className="space-y-5">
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

      {/* 1. Compact 3-card summary strip */}
      <section aria-label="Subscription spend summary" className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Monthly Spend</p>
          <p className="font-mono-data mt-1.5 text-[1.375rem] font-semibold leading-none text-[var(--ink-primary)] sm:text-[1.5rem]">
            {formatPaise(monthlySpendPaise, currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Annualized Spend</p>
          <p className="font-mono-data mt-1.5 text-[1.375rem] font-semibold leading-none text-[var(--ink-primary)] sm:text-[1.5rem]">
            {formatPaise(annualizedSpendPaise, currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Active &amp; Trials</p>
          <p className="font-mono-data mt-1.5 text-[1.375rem] font-semibold leading-none text-[var(--ink-primary)] sm:text-[1.5rem]">
            {activeOrTrialSubs.length}
          </p>
          <p className="mt-1.5 text-[0.75rem] text-[var(--ink-muted)]">
            {renewing7dCount > 0 ? `${renewing7dCount} renewing in 7d` : 'None due in 7d'}
          </p>
        </Card>
      </section>

      {analysis ? (
        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[0.9375rem] font-medium text-[var(--ink-primary)]">Subscription analysis</h2>
            <Tag mono>{analysis.llm_used ? 'Groq summary' : 'Deterministic summary'}</Tag>
          </div>
          <p className="text-[0.875rem] text-[var(--ink-primary)]">{analysis.summary}</p>
          {analysis.duplicate_candidates.length > 0 ? (
            <NoticeBanner tone="warn">
              Possible duplicate active entries: {analysis.duplicate_candidates.map((d) => d.services.join(' / ')).join('; ')}.
            </NoticeBanner>
          ) : null}
          <p className="text-[0.75rem] text-[var(--ink-muted)]">{analysis.notice}</p>
        </Card>
      ) : null}

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {showForm ? (
        <Card className="cg-fade-up max-w-[760px] p-5 sm:p-6">
          <form onSubmit={handleCreate} noValidate className="space-y-4">
            <h2 className="text-[1rem] font-medium text-[var(--ink-primary)]">
              Track a trial or subscription
            </h2>
            <ErrorSummary items={formErrors} />
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
              <Field id="sub-name" label="Service name" required>
                <Input
                  id="sub-name"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="Netflix, CineStream Plus"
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
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[0.875rem] text-[var(--ink-muted)]"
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
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                  <option value="custom">Custom</option>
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

      {/* 2. Filter Tabs */}
      {!loading && subs.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Filter subscriptions"
        >
          <div className="flex max-w-full flex-nowrap overflow-x-auto rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:inline-flex">
            {(
              [
                { id: 'active', label: 'Active', count: paidActiveSubs.length },
                { id: 'trials', label: 'Trials', count: trialSubs.length },
                { id: 'cancelled', label: 'Cancelled / Expired', count: cancelledSubs.length },
                { id: 'all', label: 'All', count: subs.length },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-[2px] px-3 py-1.5 text-[0.8125rem] font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ${
                  tab === t.id
                    ? 'border border-[var(--border-tab-active)] bg-[var(--bg-tab-active)] text-[var(--ink-tab-active)]'
                    : 'border border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <span>{t.label}</span>
                <span className="font-mono-data text-[0.6875rem] text-[var(--ink-muted)]">{t.count}</span>
              </button>
            ))}
          </div>
        </div>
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
      ) : visibleSubs.length === 0 ? (
        <Card className="flex flex-col items-center justify-center px-6 py-8 text-center">
          <Repeat className="h-7 w-7 text-[var(--ink-muted)]" strokeWidth={1.3} aria-hidden="true" />
          <p className="mt-2.5 text-[0.875rem] font-medium text-[var(--ink-primary)]">
            {emptyMeta[tab].title}
          </p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink-muted)]">{emptyMeta[tab].description}</p>
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-[var(--border-subtle)]" role="list">
            {visibleSubs.map((s) => {
              const pill = deriveStatusPill(s)
              const suffix = CYCLE_SUFFIX[s.billing_cycle] || ''
              const initial = (s.service_name.trim()[0] || '?').toUpperCase()
              const isInactive = s.status === 'cancelled' || s.status === 'inactive'

              return (
                <li
                  key={s.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-[var(--bg-subtle)]/50 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  {/* Left: Monogram avatar + service name + cycle pill + metadata */}
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[0.8125rem] font-semibold uppercase ${
                        isInactive ? 'text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]'
                      }`}
                    >
                      {initial}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`truncate text-[0.875rem] font-medium ${
                            isInactive ? 'text-[var(--ink-secondary)]' : 'text-[var(--ink-primary)]'
                          }`}
                        >
                          {s.service_name}
                        </span>
                        <Tag>{CYCLE_LABEL[s.billing_cycle] || s.billing_cycle}</Tag>
                      </div>
                      <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">
                        {s.payment_method}
                        {' · '}
                        {isInactive
                          ? 'Reminders paused'
                          : `${pill.isPastDue ? 'Due ' : ''}${formatDateTime(s.next_charge_at)}`}
                      </p>
                    </div>
                  </div>

                  {/* Right: Bold price + single status pill + quick renew if past due + Edit + ... menu */}
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                    <span className="font-mono-data text-[0.875rem] font-semibold text-[var(--ink-primary)]">
                      {formatPaise(s.renewal_amount_paise, s.currency)}
                      {suffix ? (
                        <span className="text-[0.75rem] font-normal text-[var(--ink-muted)]">
                          {suffix}
                        </span>
                      ) : null}
                    </span>
                    <Tag tone={pill.tone}>{pill.label}</Tag>
                    {pill.isPastDue ? (
                      <Button size="sm" variant="secondary" onClick={() => void handleMarkRenewed(s)}>
                        Mark renewed
                      </Button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => openEditModal(s)}
                      aria-label={`Edit ${s.service_name}`}
                      title="Edit subscription"
                      className="flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                    <SubscriptionActionsMenu
                      sub={s}
                      onRenew={() => void handleMarkRenewed(s)}
                      onCancel={() => setCancelTarget(s)}
                      onDelete={() => setDeleteTarget(s)}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      {/* 4. Edit Subscription Modal */}
      {editTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close edit modal overlay"
            className="fixed inset-0 bg-black/45"
            onClick={() => setEditTarget(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit subscription"
            className="cg-fade-up relative z-10 w-full max-w-[540px] max-h-[92dvh] overflow-y-auto rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-[1rem] font-semibold text-[var(--ink-primary)]">
                Edit subscription
              </h2>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="Close Edit subscription"
                className="rounded-[2px] p-1.5 text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} noValidate className="space-y-4">
              {editError ? <NoticeBanner tone="danger">{editError}</NoticeBanner> : null}

              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                <Field id="edit-sub-name" label="Service name" required>
                  <Input
                    id="edit-sub-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </Field>
                <Field id="edit-sub-amount" label="Amount" required>
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[0.875rem] text-[var(--ink-muted)]"
                    >
                      {CURRENCY_SYMBOLS[editTarget.currency.toUpperCase()] || currencySymbol}
                    </span>
                    <Input
                      id="edit-sub-amount"
                      inputMode="decimal"
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                      className="font-mono-data pl-7"
                    />
                  </div>
                </Field>
                <Field id="edit-sub-cycle" label="Billing cycle">
                  <Select
                    id="edit-sub-cycle"
                    value={editCycle}
                    onChange={(e) => {
                      const next = e.target.value as BillingCycle
                      setEditCycle(next)
                      if (next === 'trial') setEditIsTrial(true)
                    }}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                    <option value="custom">Custom</option>
                    <option value="trial">Free trial</option>
                  </Select>
                </Field>
                <Field id="edit-sub-method" label="Payment method">
                  <Select
                    id="edit-sub-method"
                    value={editMethod}
                    onChange={(e) => setEditMethod(e.target.value)}
                  >
                    {!PAYMENT_METHODS.includes(editMethod as (typeof PAYMENT_METHODS)[number]) && editMethod ? (
                      <option value={editMethod}>{editMethod}</option>
                    ) : null}
                    {PAYMENT_METHODS.map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <Field id="edit-sub-date" label="Next charge date & time" required>
                <DateTimePicker
                  id="edit-sub-date"
                  value={editNextCharge}
                  onChange={setEditNextCharge}
                />
              </Field>

              {editTarget.status !== 'cancelled' && editTarget.status !== 'inactive' ? (
                <div className="flex items-center justify-between gap-4 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5">
                  <label
                    htmlFor="edit-sub-trial"
                    className="text-[0.8125rem] font-medium text-[var(--ink-primary)] cursor-pointer"
                  >
                    Free trial
                  </label>
                  <button
                    id="edit-sub-trial"
                    type="button"
                    role="switch"
                    aria-checked={editIsTrial}
                    onClick={() =>
                      setEditIsTrial((v) => {
                        const next = !v
                        if (next) setEditCycle('trial')
                        else if (editCycle === 'trial') setEditCycle('monthly')
                        return next
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[2px] border transition-colors duration-200 cursor-pointer ${
                      editIsTrial
                        ? 'border-[var(--accent)] bg-[var(--accent)]'
                        : 'border-[var(--border-strong)] bg-[var(--ring-track)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-4 w-4 rounded-[2px] bg-[var(--bg-surface)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        editIsTrial ? 'translate-x-5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              ) : null}

              <Field id="edit-sub-url" label="Cancel URL">
                <Input
                  id="edit-sub-url"
                  type="url"
                  value={editCancelUrl}
                  onChange={(e) => setEditCancelUrl(e.target.value)}
                  placeholder="https://provider.example.com/cancel"
                />
              </Field>

              <Field id="edit-sub-notes" label="Notes">
                <Textarea
                  id="edit-sub-notes"
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                />
              </Field>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setEditTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={editSaving}>
                  Save changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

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
