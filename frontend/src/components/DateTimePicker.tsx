import { useEffect, useMemo, useRef, useState } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from './icons'
import { Button } from './ui'

interface ParsedDateTime {
  year: number
  month: number // 0-11
  day: number // 1-31
  hour24: number // 0-23
  minute: number // 0-59
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1)
const MINUTES = Array.from({ length: 60 }, (_, i) => i)

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function to24Hour(hour12: number, period: 'AM' | 'PM'): number {
  if (period === 'AM') return hour12 === 12 ? 0 : hour12
  return hour12 === 12 ? 12 : hour12 + 12
}

function from24Hour(hour24: number): { hour12: number; period: 'AM' | 'PM' } {
  const period: 'AM' | 'PM' = hour24 >= 12 ? 'PM' : 'AM'
  const mod = hour24 % 12
  return { hour12: mod === 0 ? 12 : mod, period }
}

function parseLocalValue(value: string): ParsedDateTime | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2]) - 1
  const day = Number(m[3])
  const hour24 = Number(m[4])
  const minute = Number(m[5])
  if (
    month < 0 ||
    month > 11 ||
    day < 1 ||
    day > 31 ||
    hour24 < 0 ||
    hour24 > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null
  }
  return { year, month, day, hour24, minute }
}

function toLocalValue(dt: ParsedDateTime): string {
  return `${dt.year}-${pad2(dt.month + 1)}-${pad2(dt.day)}T${pad2(dt.hour24)}:${pad2(dt.minute)}`
}

function formatDisplay(dt: ParsedDateTime): string {
  const { hour12, period } = from24Hour(dt.hour24)
  return `${pad2(dt.day)}-${pad2(dt.month + 1)}-${dt.year} ${pad2(hour12)}:${pad2(dt.minute)} ${period}`
}

function nowParsed(): ParsedDateTime {
  const d = new Date()
  return {
    year: d.getFullYear(),
    month: d.getMonth(),
    day: d.getDate(),
    hour24: d.getHours(),
    minute: d.getMinutes(),
  }
}

function buildCalendarCells(viewYear: number, viewMonth: number) {
  const firstDow = new Date(viewYear, viewMonth, 1).getDay()
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const daysInPrev = new Date(viewYear, viewMonth, 0).getDate()

  const cells: Array<{ year: number; month: number; day: number; outside: boolean }> = []

  for (let i = firstDow - 1; i >= 0; i -= 1) {
    const prevDate = new Date(viewYear, viewMonth - 1, daysInPrev - i)
    cells.push({
      year: prevDate.getFullYear(),
      month: prevDate.getMonth(),
      day: prevDate.getDate(),
      outside: true,
    })
  }

  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({ year: viewYear, month: viewMonth, day: d, outside: false })
  }

  let nextDay = 1
  while (cells.length < 42) {
    const nextDate = new Date(viewYear, viewMonth + 1, nextDay)
    cells.push({
      year: nextDate.getFullYear(),
      month: nextDate.getMonth(),
      day: nextDate.getDate(),
      outside: true,
    })
    nextDay += 1
  }

  return cells
}

export function DateTimePicker({
  id,
  value,
  onChange,
  placeholder = 'dd-mm-yyyy hh:mm AM/PM',
}: {
  id: string
  value: string
  onChange: (nextLocalIso: string) => void
  placeholder?: string
}) {
  const committed = useMemo(() => parseLocalValue(value), [value])
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<ParsedDateTime>(() => committed || nowParsed())
  const [viewYear, setViewYear] = useState(() => (committed || nowParsed()).year)
  const [viewMonth, setViewMonth] = useState(() => (committed || nowParsed()).month)

  const rootRef = useRef<HTMLDivElement>(null)
  const hourListRef = useRef<HTMLDivElement>(null)
  const minListRef = useRef<HTMLDivElement>(null)

  const openPopover = () => {
    const base = parseLocalValue(value) || nowParsed()
    setDraft(base)
    setViewYear(base.year)
    setViewMonth(base.month)
    setOpen(true)
  }

  const cancelAndClose = () => {
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const activeHour = hourListRef.current?.querySelector('[data-selected="true"]')
    const activeMin = minListRef.current?.querySelector('[data-selected="true"]')
    activeHour?.scrollIntoView?.({ block: 'center' })
    activeMin?.scrollIntoView?.({ block: 'center' })
  }, [open])

  const today = useMemo(() => {
    const d = new Date()
    return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() }
  }, [])

  const cells = useMemo(() => buildCalendarCells(viewYear, viewMonth), [viewYear, viewMonth])
  const { hour12, period } = from24Hour(draft.hour24)

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1)
    setViewYear(next.getFullYear())
    setViewMonth(next.getMonth())
  }

  const handleSelectDay = (year: number, month: number, day: number) => {
    setDraft((prev) => ({ ...prev, year, month, day }))
    setViewYear(year)
    setViewMonth(month)
  }

  const handleClear = () => {
    onChange('')
    setOpen(false)
  }

  const handleToday = () => {
    const t = nowParsed()
    setDraft(t)
    setViewYear(t.year)
    setViewMonth(t.month)
  }

  const handleConfirm = () => {
    onChange(toLocalValue(draft))
    setOpen(false)
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? cancelAndClose() : openPopover())}
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-[2px] border bg-[var(--bg-input)] px-3 text-left text-[0.875rem] font-mono-data transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] cursor-pointer ${
          open
            ? 'border-[var(--accent)]'
            : 'border-[var(--border-strong)] hover:border-[var(--ink-muted)]'
        }`}
      >
        <span
          className={`truncate ${
            committed ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
          }`}
        >
          {committed ? formatDisplay(committed) : placeholder}
        </span>
        <Calendar
          className="h-4 w-4 shrink-0 text-[var(--ink-muted)]"
          strokeWidth={1.6}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <>
          <div
            aria-hidden="true"
            onClick={cancelAndClose}
            className="fixed inset-0 z-40 bg-black/40 sm:hidden"
          />
          <div
            role="dialog"
            aria-label="Choose date and time"
            className="cg-fade-up fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 max-h-[88dvh] overflow-y-auto rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-auto sm:right-0 sm:z-40 sm:mt-1.5 sm:max-h-none sm:w-[min(430px,calc(100vw-2rem))] sm:overflow-hidden"
          >
            <div className="flex flex-col sm:flex-row">
            {/* Left: Month calendar */}
            <div className="w-full p-3.5 sm:w-[252px] sm:shrink-0">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[0.8125rem] font-semibold text-[var(--ink-primary)]">
                  {MONTHS[viewMonth]} {viewYear}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() => shiftMonth(-1)}
                    className="flex h-7 w-7 items-center justify-center rounded-[2px] text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.7} />
                  </button>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() => shiftMonth(1)}
                    className="flex h-7 w-7 items-center justify-center rounded-[2px] text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
                  </button>
                </div>
              </div>

              <div className="mb-1 grid grid-cols-7 text-center">
                {WEEKDAYS.map((dayName) => (
                  <span
                    key={dayName}
                    className="py-1 text-[0.6875rem] font-medium text-[var(--ink-muted)]"
                  >
                    {dayName}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-y-0.5">
                {cells.map((cell) => {
                  const selected =
                    cell.year === draft.year &&
                    cell.month === draft.month &&
                    cell.day === draft.day
                  const isToday =
                    cell.year === today.year &&
                    cell.month === today.month &&
                    cell.day === today.day
                  return (
                    <button
                      key={`${cell.year}-${cell.month}-${cell.day}`}
                      type="button"
                      aria-label={`${cell.day} ${MONTHS[cell.month]} ${cell.year}`}
                      aria-pressed={selected}
                      onClick={() => handleSelectDay(cell.year, cell.month, cell.day)}
                      className={`mx-auto flex h-9 w-9 items-center justify-center rounded-[2px] font-mono-data text-[0.75rem] transition-colors duration-100 cursor-pointer sm:h-8 sm:w-8 ${
                        selected
                          ? 'bg-[var(--accent)] font-semibold text-[var(--brand-mark-ink)]'
                          : isToday
                            ? 'border border-[var(--accent-border)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                            : cell.outside
                              ? 'text-[var(--ink-muted)] opacity-55 hover:bg-[var(--bg-subtle)] hover:opacity-100'
                              : 'text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {cell.day}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Right: Scrollable Hour, Minute, AM/PM columns */}
            <div className="border-t border-[var(--border-subtle)] p-2.5 sm:flex-1 sm:border-l sm:border-t-0">
              <div className="mb-1.5 grid grid-cols-3 text-center text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                <span>Hr</span>
                <span>Min</span>
                <span>AM/PM</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <div
                  ref={hourListRef}
                  role="listbox"
                  aria-label="Hour"
                  className="h-[168px] space-y-0.5 overflow-y-auto pr-0.5 sm:h-[208px]"
                >
                  {HOURS_12.map((h) => {
                    const active = h === hour12
                    return (
                      <button
                        key={h}
                        type="button"
                        role="option"
                        aria-selected={active}
                        data-selected={active ? 'true' : undefined}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            hour24: to24Hour(h, period),
                          }))
                        }
                        className={`flex h-7 w-full items-center justify-center rounded-[2px] font-mono-data text-[0.75rem] transition-colors duration-100 cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]'
                            : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {pad2(h)}
                      </button>
                    )
                  })}
                </div>

                <div
                  ref={minListRef}
                  role="listbox"
                  aria-label="Minute"
                  className="h-[168px] space-y-0.5 overflow-y-auto pr-0.5 sm:h-[208px]"
                >
                  {MINUTES.map((m) => {
                    const active = m === draft.minute
                    return (
                      <button
                        key={m}
                        type="button"
                        role="option"
                        aria-selected={active}
                        data-selected={active ? 'true' : undefined}
                        onClick={() => setDraft((prev) => ({ ...prev, minute: m }))}
                        className={`flex h-7 w-full items-center justify-center rounded-[2px] font-mono-data text-[0.75rem] transition-colors duration-100 cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]'
                            : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {pad2(m)}
                      </button>
                    )
                  })}
                </div>

                <div role="listbox" aria-label="AM or PM" className="space-y-0.5">
                  {(['AM', 'PM'] as const).map((p) => {
                    const active = p === period
                    return (
                      <button
                        key={p}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            hour24: to24Hour(hour12, p),
                          }))
                        }
                        className={`flex h-7 w-full items-center justify-center rounded-[2px] font-mono-data text-[0.75rem] transition-colors duration-100 cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]'
                            : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {p}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Footer action bar */}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleClear}
                className="rounded-[2px] px-2 py-1 text-[0.75rem] font-medium text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={handleToday}
                className="rounded-[2px] px-2 py-1 text-[0.75rem] font-medium text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                Today
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={cancelAndClose}
                className="rounded-[2px] px-2.5 py-1 text-[0.75rem] font-medium text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <Button size="sm" onClick={handleConfirm} className="h-8 px-3.5 text-[0.75rem] sm:h-7 sm:px-3">
                OK
              </Button>
            </div>
          </div>
        </div>
        </>
      ) : null}
    </div>
  )
}
