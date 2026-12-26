import type { TimelineEvent } from '../api/types'

export const CURRENCY_OPTIONS = [
  { code: 'INR', label: 'INR (₹)' },
  { code: 'USD', label: 'USD ($)' },
  { code: 'EUR', label: 'EUR (€)' },
  { code: 'GBP', label: 'GBP (£)' },
] as const

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

const inrDecimalFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const currencyFormatters = new Map<string, Intl.NumberFormat>()

function getFormatter(currency: string, showDecimals: boolean): Intl.NumberFormat {
  const code = currency.toUpperCase()
  const key = `${code}:${showDecimals ? '2' : '0'}`
  let fmt = currencyFormatters.get(key)
  if (!fmt) {
    try {
      fmt = new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency',
        currency: code,
        minimumFractionDigits: showDecimals ? 2 : 0,
        maximumFractionDigits: showDecimals ? 2 : 0,
      })
      currencyFormatters.set(key, fmt)
    } catch {
      return showDecimals ? inrDecimalFormatter : inrFormatter
    }
  }
  return fmt
}

export function formatPaise(paise: number | null | undefined, currency = 'INR'): string {
  if (paise == null) return 'Not recorded'
  const major = paise / 100
  const code = (currency || 'INR').toUpperCase()
  if (code === 'INR') {
    return paise % 100 === 0 ? inrFormatter.format(major) : inrDecimalFormatter.format(major)
  }
  return getFormatter(code, paise % 100 !== 0).format(major)
}

export function rupeesInputToPaise(input: string): number | null {
  const cleaned = input
    .replace(/^(?:INR|USD|EUR|GBP|Rs\.?)\s*/i, '')
    .replace(/[,\s₹$€£]/g, '')
    .trim()
  if (!cleaned) return null
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null
  const [whole, frac = ''] = cleaned.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const datePart = isoDate.length > 10 ? new Date(isoDate) : new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(datePart.getTime())) return isoDate
  return datePart.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatRelativeTime(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const diffSec = Math.round((nowMs - d.getTime()) / 1000)
  if (diffSec < 60) return 'Just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay === 1) return 'Yesterday'
  if (diffDay < 14) return `${diffDay}d ago`
  return formatDate(iso)
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatRemainingLabel(event: TimelineEvent): string {
  if (event.event_type === 'subscription' && event.hours_remaining != null) {
    if (event.hours_remaining < 0) return 'Past due'
    if (event.hours_remaining < 48) {
      const h = Math.max(1, Math.round(event.hours_remaining))
      return `In ${h}h`
    }
    return `In ${Math.round(event.hours_remaining / 24)}d`
  }
  const d = event.days_remaining
  if (d == null) return '—'
  if (d < 0) return `${Math.abs(d)}d ago`
  if (d === 0) return 'Today'
  if (d === 1) return 'Tomorrow'
  return `In ${d}d`
}

export function normalizeExtractedDate(raw: string | null | undefined): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  const m = /^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/.exec(trimmed)
  if (m) {
    const [, dd, mm, yyyy] = m
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`
  }
  return ''
}

export function addCalendarMonthsIso(startIso: string, months: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startIso.trim())
  if (!m || !Number.isInteger(months) || months <= 0 || months > 240) return null
  const year = Number(m[1])
  const monthIdx = Number(m[2]) - 1
  const day = Number(m[3])
  const totalMonths = monthIdx + months
  const outYear = year + Math.floor(totalMonths / 12)
  const outMonthIdx = totalMonths % 12
  const lastDay = new Date(Date.UTC(outYear, outMonthIdx + 1, 0)).getUTCDate()
  const outDay = Math.min(day, lastDay)
  return `${outYear}-${String(outMonthIdx + 1).padStart(2, '0')}-${String(outDay).padStart(2, '0')}`
}
