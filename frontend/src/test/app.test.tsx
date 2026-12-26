import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../app/App'
import { clearApiCache } from '../api/client'
import { addCalendarMonthsIso, formatPaise, formatRelativeTime, normalizeExtractedDate, rupeesInputToPaise } from '../lib/format'
import {
  friendlyUploadError,
  humanizeExtractionWarning,
  summarizeExtractionWarnings,
} from '../components/UploadFeedback'

describe('currency and date helpers', () => {
  it('formats paise in Indian numbering format without floating-point errors', () => {
    expect(formatPaise(7849000)).toBe('₹78,490')
    expect(formatPaise(12345678)).toBe('₹1,23,456.78')
    expect(rupeesInputToPaise('1,299.50')).toBe(129950)
    expect(rupeesInputToPaise('INR 15999.00')).toBe(1599900)
    expect(rupeesInputToPaise('Rs. 4,500')).toBe(450000)
    expect(rupeesInputToPaise('invalid')).toBeNull()
    expect(normalizeExtractedDate('31/01/2026')).toBe('2026-01-31')
    expect(addCalendarMonthsIso('2026-01-31', 1)).toBe('2026-02-28')
    expect(addCalendarMonthsIso('2024-01-31', 1)).toBe('2024-02-29')
    expect(addCalendarMonthsIso('2026-12-25', 12)).toBe('2027-12-25')
    const base = Date.UTC(2026, 11, 26, 12, 0, 0)
    expect(formatRelativeTime(new Date(base - 30_000).toISOString(), base)).toBe('Just now')
    expect(formatRelativeTime(new Date(base - 5 * 60_000).toISOString(), base)).toBe('5m ago')
    expect(formatRelativeTime(new Date(base - 3 * 3600_000).toISOString(), base)).toBe('3h ago')
    expect(formatRelativeTime(new Date(base - 26 * 3600_000).toISOString(), base)).toBe('Yesterday')
  })

  it('turns raw technical extraction warnings into human-friendly copy', () => {
    expect(
      humanizeExtractionWarning('Document does not contain invoice information; all extracted fields are null.'),
    ).toBe("We couldn't detect invoice details in this file. Please fill in the fields below manually.")

    const manyMissing = summarizeExtractionWarnings([
      "Dropped 'invoice_number' because its source evidence could not be verified in the document.",
      "Dropped 'purchase_date' because its source evidence could not be verified in the document.",
      "Dropped 'product_name' because its source evidence could not be verified in the document.",
      "Dropped 'total_amount' because the extracted value does not appear in the document.",
      "Dropped 'return_policy_text' because its source evidence could not be verified in the document.",
    ])
    expect(manyMissing?.kind).toBe('empty')
    expect(manyMissing?.message).toBe(
      "We couldn't detect invoice details in this file. Please fill in the fields below manually.",
    )

    const partial = summarizeExtractionWarnings([
      "Dropped 'invoice_number' because its source evidence could not be verified in the document.",
      "Dropped 'return_policy_text' because its source evidence could not be verified in the document.",
    ])
    expect(partial?.kind).toBe('partial')
    expect(partial?.fields).toEqual(['Invoice number', 'Return policy'])
  })
})

describe('ClaimGuard UI', () => {
  beforeEach(() => {
    localStorage.clear()
    clearApiCache()
    vi.restoreAllMocks()
  })

  it('redirects unauthenticated visitors to sign in and supports email sign in', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/login')) {
          return new Response(
            JSON.stringify({
              access_token: 'tok-user',
              token_type: 'bearer',
              expires_in: 1800,
              user: {
                id: 'u-1',
                name: 'Aarav Mehta',
                email: 'aarav@example.com',
                timezone: 'Asia/Kolkata',
                email_notifications_enabled: false,
                created_at: '2026-12-25T00:00:00Z',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/protection-overview')) {
          return new Response(
            JSON.stringify({
              kpis: {
                purchases_tracked: 3,
                total_purchase_paise: 11847900,
                active_warranties: 3,
                expiring_warranties_30d: 1,
                returns_closing_soon: 1,
                nearest_return_days: 1,
                active_subscriptions_count: 2,
                upcoming_subscription_30d_paise: 89800,
                upcoming_sub_count_30d: 2,
                trials_charging_72h: 1,
              },
              alerts: [
                {
                  kind: 'return',
                  severity: 'critical',
                  message: 'Gel-Kayano 31 return window closes in 1 day.',
                  action_url: '/purchases/item-1',
                },
              ],
              alert_count: 1,
              protection_score: {
                status: 'scored',
                total_score: 72,
                breakdown: [
                  { key: 'warranty_coverage', label: 'Warranty Coverage', weight: 28, score: 67, detail: '2 of 3 purchases have active coverage' },
                ],
                calculation_note: 'Weighted average of active components.',
                factual_summary: '3 purchases tracked, 2 with active warranties.',
                recommendations: 'Attach an invoice to your running shoes purchase.',
                narrative_source: 'rules',
                llm_used: false,
              },
              weekly_report: {
                has_records: true,
                range_label: '18 Dec – 25 Dec',
                due_7d_count: 2,
                at_risk_7d_paise: 1369800,
                missing_docs_count: 1,
                expiring_warranties_30d: 1,
                upcoming_sub_7d_paise: 69900,
                upcoming_sub_30d_paise: 89800,
                upcoming_sub_count_30d: 2,
                top_priority_title: 'Gel-Kayano 31 — Return window',
                factual_summary: '2 deadlines due within 7 days.',
                suggestion: 'Review your return window and trial renewal this week.',
                narrative_source: 'rules',
                llm_used: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/bootstrap')) {
          return new Response(
            JSON.stringify({
              summary: {
                returns_closing_soon: 1,
                warranties_active: 3,
                trials_charging_soon: 1,
                trial_amount_at_risk_paise: 69900,
                unread_notifications: 2,
                total_purchases: 3,
                total_documents: 2,
                onboarding: {
                  has_purchase: true,
                  has_document: true,
                  has_warranty: true,
                  has_subscription: true,
                },
                ai_status: {
                  llm_enabled: false,
                  llm_provider: 'heuristic_fallback',
                  embeddings_enabled: false,
                  ocr_available: false,
                  email_enabled: false,
                },
              },
              timeline: [
                {
                  event_type: 'return',
                  target_id: 'item-1',
                  item_id: 'item-1',
                  title: 'Gel-Kayano 31 — Return window',
                  subtitle: 'StrideKart',
                  deadline_date: '2026-12-26',
                  days_remaining: 1,
                  urgency: 'CRITICAL',
                  status: 'active',
                  source_label: 'Policy note',
                  amount_paise: 1299900,
                  action_url: '/purchases/item-1',
                },
              ],
              recent_items: [],
              subscriptions: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 1,
              warranties_active: 3,
              trials_charging_soon: 1,
              trial_amount_at_risk_paise: 69900,
              unread_notifications: 2,
              total_purchases: 3,
              total_documents: 2,
              onboarding: {
                has_purchase: true,
                has_document: true,
                has_warranty: true,
                has_subscription: true,
              },
              ai_status: {
                llm_enabled: false,
                llm_provider: 'heuristic_fallback',
                embeddings_enabled: false,
                ocr_available: false,
                email_enabled: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/timeline')) {
          return new Response(
            JSON.stringify([
              {
                event_type: 'return',
                target_id: 'item-1',
                item_id: 'item-1',
                title: 'Gel-Kayano 31 — Return window',
                subtitle: 'StrideKart',
                deadline_date: '2026-12-26',
                days_remaining: 1,
                urgency: 'CRITICAL',
                status: 'active',
                source_label: 'Policy note',
                amount_paise: 1299900,
                action_url: '/purchases/item-1',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/items')) {
          return new Response(
            JSON.stringify({ data: [], page: 1, page_size: 5, total: 0, total_pages: 1 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/subscriptions')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({}), { status: 404 })
      }),
    )

    render(<App />)

    expect(
      await screen.findByRole('heading', { name: /track warranties, returns, and renewals\./i }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try demo account/i })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/^email$/i), 'aarav@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'StrongPass123!')
    await user.click(screen.getByRole('button', { name: /^sign in$/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    })
    expect(screen.queryByText(/demo mode/i)).not.toBeInTheDocument()
    expect(screen.getByText('Returns Closing Soon')).toBeInTheDocument()
    expect(screen.getByText('Active Warranties')).toBeInTheDocument()
    expect(screen.getByText('Trials Charging Soon')).toBeInTheDocument()
    expect(screen.getByText('Trial Amount at Risk')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Deadline Timeline' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recent Purchases' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Charging within 72 hours' })).toBeInTheDocument()
    expect(screen.queryByText('Purchase Protection Score')).not.toBeInTheDocument()
    expect(screen.queryByText('Weekly Protection Report')).not.toBeInTheDocument()
    expect(screen.queryByText('AI Copilot')).not.toBeInTheDocument()
    expect(screen.getAllByText('Gel-Kayano 31 — Return window').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Critical')).toBeInTheDocument()
  })

  it('validates sign-in form with accessible error summary', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: /^sign in$/i }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/enter a valid email address/i)
  })

  it('requires confirmation before marking a subscription cancelled', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-user')
    let cancelledCalled = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-1',
              name: 'Aarav Mehta',
              email: 'aarav@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/protection-overview')) {
          return new Response(
            JSON.stringify({
              kpis: {
                purchases_tracked: 3,
                total_purchase_paise: 11847900,
                active_warranties: 3,
                expiring_warranties_30d: 1,
                returns_closing_soon: 1,
                nearest_return_days: 1,
                active_subscriptions_count: 2,
                upcoming_subscription_30d_paise: 89800,
                upcoming_sub_count_30d: 2,
                trials_charging_72h: 1,
              },
              alerts: [
                {
                  kind: 'return',
                  severity: 'critical',
                  message: 'Gel-Kayano 31 return window closes in 1 day.',
                  action_url: '/purchases/item-1',
                },
              ],
              alert_count: 1,
              protection_score: {
                status: 'scored',
                total_score: 72,
                breakdown: [
                  { key: 'warranty_coverage', label: 'Warranty Coverage', weight: 28, score: 67, detail: '2 of 3 purchases have active coverage' },
                ],
                calculation_note: 'Weighted average of active components.',
                factual_summary: '3 purchases tracked, 2 with active warranties.',
                recommendations: 'Attach an invoice to your running shoes purchase.',
                narrative_source: 'rules',
                llm_used: false,
              },
              weekly_report: {
                has_records: true,
                range_label: '18 Dec – 25 Dec',
                due_7d_count: 2,
                at_risk_7d_paise: 1369800,
                missing_docs_count: 1,
                expiring_warranties_30d: 1,
                upcoming_sub_7d_paise: 69900,
                upcoming_sub_30d_paise: 89800,
                upcoming_sub_count_30d: 2,
                top_priority_title: 'Gel-Kayano 31 — Return window',
                factual_summary: '2 deadlines due within 7 days.',
                suggestion: 'Review your return window and trial renewal this week.',
                narrative_source: 'rules',
                llm_used: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/bootstrap')) {
          return new Response(
            JSON.stringify({
              summary: {
                returns_closing_soon: 1,
                warranties_active: 3,
                trials_charging_soon: 1,
                trial_amount_at_risk_paise: 69900,
                unread_notifications: 2,
                total_purchases: 3,
                total_documents: 2,
                onboarding: {
                  has_purchase: true,
                  has_document: true,
                  has_warranty: true,
                  has_subscription: true,
                },
                ai_status: {
                  llm_enabled: false,
                  llm_provider: 'heuristic_fallback',
                  embeddings_enabled: false,
                  ocr_available: false,
                  email_enabled: false,
                },
              },
              timeline: [
                {
                  event_type: 'return',
                  target_id: 'item-1',
                  item_id: 'item-1',
                  title: 'Gel-Kayano 31 — Return window',
                  subtitle: 'StrideKart',
                  deadline_date: '2026-12-26',
                  days_remaining: 1,
                  urgency: 'CRITICAL',
                  status: 'active',
                  source_label: 'Policy note',
                  amount_paise: 1299900,
                  action_url: '/purchases/item-1',
                },
              ],
              recent_items: [],
              subscriptions: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 1,
              trial_amount_at_risk_paise: 69900,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: true, has_document: true, has_warranty: true, has_subscription: true },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic_fallback', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/subscriptions/sub-1/cancel') && init?.method === 'POST') {
          cancelledCalled = true
          return new Response(
            JSON.stringify({
              id: 'sub-1',
              service_name: 'CineStream Plus',
              payment_method: 'UPI Autopay',
              billing_cycle: 'trial',
              start_date: null,
              trial_ends_at: null,
              next_charge_at: '2026-12-26T12:00:00Z',
              renewal_amount_paise: 69900,
              currency: 'INR',
              cancel_url: null,
              status: 'cancelled',
              notes: null,
              hours_until_charge: 24,
              high_risk_trial: false,
              urgency: 'SAFE',
              created_at: '2026-12-25T00:00:00Z',
              updated_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/subscriptions')) {
          return new Response(
            JSON.stringify([
              {
                id: 'sub-1',
                service_name: 'CineStream Plus',
                payment_method: 'UPI Autopay',
                billing_cycle: 'trial',
                start_date: null,
                trial_ends_at: null,
                next_charge_at: '2026-12-26T12:00:00Z',
                renewal_amount_paise: 69900,
                currency: 'INR',
                cancel_url: null,
                status: cancelledCalled ? 'cancelled' : 'trial_active',
                notes: null,
                hours_until_charge: 24,
                high_risk_trial: !cancelledCalled,
                urgency: cancelledCalled ? 'SAFE' : 'CRITICAL',
                created_at: '2026-12-25T00:00:00Z',
                updated_at: '2026-12-25T00:00:00Z',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/subscriptions')
    render(<App />)

    expect(await screen.findByText('Monthly Spend')).toBeInTheDocument()
    expect(screen.getByText('Annualized Spend')).toBeInTheDocument()
    expect(screen.getByText('Active & Trials')).toBeInTheDocument()

    // Default tab is Active; trial plans live under Trials
    expect(screen.getByText('No active subscriptions yet')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /trials/i }))
    expect(await screen.findByText('CineStream Plus')).toBeInTheDocument()

    // Cancelled / Expired tab shows its own clean empty state
    await user.click(screen.getByRole('tab', { name: /cancelled \/ expired/i }))
    expect(screen.getByText('No cancelled subscriptions yet')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /trials/i }))

    await user.click(screen.getByRole('button', { name: /more actions for cinestream plus/i }))
    await user.click(await screen.findByRole('menuitem', { name: /mark as cancelled/i }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/mark subscription as cancelled/i)
    await user.click(screen.getByRole('button', { name: /^mark cancelled$/i }))

    await waitFor(() => {
      expect(cancelledCalled).toBe(true)
    })
    window.history.pushState({}, '', '/')
  })

  it('shows setup states and no bare ₹0 on an empty account dashboard', async () => {
    localStorage.setItem('claimguard_access_token', 'tok-empty')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-empty',
              name: 'New User',
              email: 'new@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/protection-overview')) {
          return new Response(
            JSON.stringify({
              kpis: {
                purchases_tracked: 0,
                total_purchase_paise: 0,
                active_warranties: 0,
                expiring_warranties_30d: 0,
                returns_closing_soon: 0,
                nearest_return_days: null,
                active_subscriptions_count: 0,
                upcoming_subscription_30d_paise: 0,
                upcoming_sub_count_30d: 0,
                trials_charging_72h: 0,
              },
              alerts: [],
              alert_count: 0,
              protection_score: {
                status: 'setup',
                total_score: null,
                breakdown: [
                  { key: 'warranty_coverage', label: 'Warranty Coverage', weight: 28, score: null, detail: 'Insufficient data — add a purchase' },
                  { key: 'deadline_readiness', label: 'Deadline Readiness', weight: 20, score: null, detail: 'No deadlines recorded yet' },
                ],
                calculation_note: 'Calculated only after at least one purchase is recorded.',
                factual_summary: 'No purchases or subscriptions recorded yet.',
                recommendations: 'Add your first purchase.',
                narrative_source: 'rules',
                llm_used: false,
              },
              weekly_report: {
                has_records: false,
                range_label: '18 Dec – 25 Dec',
                due_7d_count: 0,
                at_risk_7d_paise: 0,
                missing_docs_count: 0,
                expiring_warranties_30d: 0,
                upcoming_sub_7d_paise: 0,
                upcoming_sub_30d_paise: 0,
                upcoming_sub_count_30d: 0,
                top_priority_title: null,
                factual_summary: 'No purchases or active subscriptions tracked.',
                suggestion: 'Upload an invoice to start.',
                narrative_source: 'rules',
                llm_used: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/bootstrap')) {
          return new Response(
            JSON.stringify({
              summary: {
                returns_closing_soon: 0,
                warranties_active: 0,
                trials_charging_soon: 0,
                trial_amount_at_risk_paise: 0,
                unread_notifications: 0,
                total_purchases: 0,
                total_documents: 0,
                onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
                ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
              },
              timeline: [],
              recent_items: [],
              subscriptions: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/items')) {
          return new Response(
            JSON.stringify({ data: [], page: 1, page_size: 5, total: 0, total_pages: 1 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/')
    render(<App />)

    expect(await screen.findByText(/no upcoming deadlines yet\./i)).toBeInTheDocument()
    expect(screen.getByText('0 of 4 completed')).toBeInTheDocument()
    expect(screen.getByText(/no charges due in the next 72 hours\./i)).toBeInTheDocument()
    expect(screen.getByText('₹0')).toBeInTheDocument()
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(3)
    expect(screen.queryByText('Purchase Protection Score')).not.toBeInTheDocument()
    expect(screen.queryByText('Weekly Protection Report')).not.toBeInTheDocument()
    expect(screen.queryByText('AI Copilot')).not.toBeInTheDocument()
  })

  it('shows Purchase Protection Score and Weekly Protection Report setup states on Insights', async () => {
    localStorage.setItem('claimguard_access_token', 'tok-insights')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-ins',
              name: 'New User',
              email: 'new@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/insights/overview')) {
          return new Response(
            JSON.stringify({
              total_purchases: 0,
              total_purchase_paise: 0,
              monthly_purchase_paise: 0,
              annual_purchase_paise: 0,
              active_warranties: 0,
              expiring_warranties_30d: 0,
              returns_closing_soon: 0,
              active_subscriptions: 0,
              upcoming_subscription_30d_paise: 0,
              annual_subscription_paise: 0,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/insights/spending')) {
          return new Response(
            JSON.stringify({ monthly_spending: [], by_category: [], subscriptions: [] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/insights/warranties')) {
          return new Response(
            JSON.stringify({ status_counts: {}, by_type: {} }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/protection-overview')) {
          return new Response(
            JSON.stringify({
              kpis: {
                purchases_tracked: 0,
                total_purchase_paise: 0,
                active_warranties: 0,
                expiring_warranties_30d: 0,
                returns_closing_soon: 0,
                nearest_return_days: null,
                active_subscriptions_count: 0,
                upcoming_subscription_30d_paise: 0,
                upcoming_sub_count_30d: 0,
                trials_charging_72h: 0,
              },
              alerts: [],
              alert_count: 0,
              protection_score: {
                status: 'setup',
                total_score: null,
                breakdown: [
                  { key: 'warranty_coverage', label: 'Warranty Coverage', weight: 28, score: null, detail: 'Insufficient data — add a purchase' },
                  { key: 'deadline_readiness', label: 'Deadline Readiness', weight: 20, score: null, detail: 'No deadlines recorded yet' },
                ],
                calculation_note: 'Calculated only after at least one purchase is recorded.',
                factual_summary: 'No purchases or subscriptions recorded yet.',
                recommendations: 'Add your first purchase.',
                narrative_source: 'rules',
                llm_used: false,
              },
              weekly_report: {
                has_records: false,
                range_label: '18 Dec – 25 Dec',
                due_7d_count: 0,
                at_risk_7d_paise: 0,
                missing_docs_count: 0,
                expiring_warranties_30d: 0,
                upcoming_sub_7d_paise: 0,
                upcoming_sub_30d_paise: 0,
                upcoming_sub_count_30d: 0,
                top_priority_title: null,
                factual_summary: 'No purchases or active subscriptions tracked.',
                suggestion: 'Upload an invoice to start.',
                narrative_source: 'rules',
                llm_used: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            returns_closing_soon: 0,
            warranties_active: 0,
            trials_charging_soon: 0,
            trial_amount_at_risk_paise: 0,
            unread_notifications: 0,
            total_purchases: 0,
            total_documents: 0,
            onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
            ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )

    window.history.pushState({}, '', '/insights')
    render(<App />)

    expect(await screen.findByText(/set up your protection score/i)).toBeInTheDocument()
    expect(screen.getByText('Coverage health, weekly alerts, and spending trends.')).toBeInTheDocument()
    expect(screen.getByText(/no activity this week/i)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /upload invoice/i })).toHaveLength(1)
    expect(screen.getByRole('link', { name: /add subscription/i })).toBeInTheDocument()
    expect(screen.getAllByText('N/A').length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByText('100')).not.toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('disables Document Q&A and hides battery suggestions when no processed documents exist', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-nodocs')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-nd',
              name: 'No Docs User',
              email: 'nodocs@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/documents')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/documents')
    render(<App />)

    expect(await screen.findByText(/your document vault is empty/i)).toBeInTheDocument()
    // Drawer opens from header "Ask documents" button
    await user.click(screen.getByRole('button', { name: /ask documents/i }))
    const input = await screen.findByLabelText(/ask a question about your documents/i)
    expect(input).toBeDisabled()
    expect(screen.getByRole('button', { name: /submit question/i })).toBeDisabled()
    expect(screen.queryByText(/battery pack warranty/i)).not.toBeInTheDocument()
    expect(screen.getByText(/upload a document to start asking questions\./i)).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('opens preview modal with extracted fields and shows Retry on failed documents', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-docs')
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:mock-preview')
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn()
    }
    const patchedDoc: { body: Record<string, unknown> | null } = { body: null }
    let docsList = [
      {
        id: 'd-1',
        item_id: 'item-1',
        item_name: 'ThinkPad X1',
        original_filename: 'thinkpad_invoice.txt',
        mime_type: 'text/plain',
        file_size_bytes: 2048,
        document_type: 'invoice',
        classification_confidence: 0.95,
        classification_source: 'heuristic',
        sha256: 'abcdef1234567890',
        processing_status: 'needs_review',
        processing_error: null,
        notes: null as string | null,
        uploaded_at: '2026-12-25T00:00:00Z',
        processed_at: '2026-12-25T00:00:00Z',
        duplicate_of_existing: false,
        has_text: true,
        has_extraction: true,
        extraction_provider: 'groq',
        extraction_model: 'openai/gpt-oss-120b',
      },
      {
        id: 'd-2',
        item_id: null as string | null,
        item_name: null as string | null,
        original_filename: 'scan_blurry.pdf',
        mime_type: 'application/pdf',
        file_size_bytes: 4096,
        document_type: 'receipt',
        classification_confidence: 0.5,
        classification_source: 'heuristic',
        sha256: '9999991234567890',
        processing_status: 'failed',
        processing_error: 'Scanned PDF has no selectable text layer.',
        notes: null as string | null,
        uploaded_at: '2026-12-24T00:00:00Z',
        processed_at: null,
        duplicate_of_existing: false,
        has_text: false,
        has_extraction: false,
        extraction_provider: null,
        extraction_model: null,
      },
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-d',
              name: 'Docs User',
              email: 'docs@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/items')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'item-1',
                  name: 'ThinkPad X1',
                  brand: 'Lenovo',
                  merchant: 'TechMart',
                  category: 'Laptop',
                  purchase_date: '2026-12-01',
                  date_basis: 'purchase_date',
                  return_deadline_date: null,
                  return_policy_type: null,
                  return_policy_source: null,
                  price_paise: 7849000,
                  currency: 'INR',
                  serial_number: null,
                  invoice_number: 'INV-42',
                  notes: null,
                  document_id: 'd-1',
                  archived_at: null,
                  coverages: [],
                  created_at: '2026-12-01T00:00:00Z',
                  updated_at: '2026-12-01T00:00:00Z',
                },
              ],
              page: 1,
              page_size: 100,
              total: 1,
              total_pages: 1,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 1,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 1,
              total_documents: 2,
              onboarding: { has_purchase: true, has_document: true, has_warranty: true, has_subscription: false },
              ai_status: { llm_enabled: true, llm_provider: 'groq', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/documents/d-1') && init?.method === 'PATCH') {
          patchedDoc.body = JSON.parse(String(init.body || '{}'))
          docsList = docsList.map((d) =>
            d.id === 'd-1' ? { ...d, ...patchedDoc.body } : d,
          )
          return new Response(JSON.stringify(docsList[0]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.endsWith('/api/v1/documents/d-1/preview')) {
          return new Response('Invoice text preview body', {
            status: 200,
            headers: { 'Content-Type': 'text/plain' },
          })
        }
        if (url.endsWith('/api/v1/documents/d-1/extraction')) {
          return new Response(
            JSON.stringify({
              document_id: 'd-1',
              schema_version: '1.0',
              model_provider: 'groq',
              model_name: 'openai/gpt-oss-120b',
              created_at: '2026-12-25T00:00:00Z',
              extraction: {
                merchant: { value: 'TechMart', confidence: 0.95, evidence: 'Sold by TechMart', page_number: 1 },
                invoice_number: { value: 'INV-42', confidence: 0.9, evidence: 'INV-42', page_number: 1 },
                purchase_date: { value: '2026-12-01', confidence: 0.9, evidence: '2026-12-01', page_number: 1 },
                product_name: { value: 'ThinkPad X1', confidence: 0.92, evidence: 'ThinkPad X1', page_number: 1 },
                brand: { value: 'Lenovo', confidence: 0.9, evidence: 'Lenovo', page_number: 1 },
                category: { value: 'Laptop', confidence: 0.85, evidence: null, page_number: 1 },
                total_amount: { value: '78490', confidence: 0.9, evidence: '78,490', page_number: 1 },
                currency: { value: 'INR', confidence: 0.99, evidence: 'INR', page_number: 1 },
                serial_number: { value: null, confidence: null, evidence: null, page_number: null },
                warranty_text: { value: '12 months', confidence: 0.88, evidence: '12 months warranty', page_number: 2 },
                return_policy_text: { value: null, confidence: null, evidence: null, page_number: null },
                warnings: [],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/assistant/ask')) {
          return new Response(
            JSON.stringify({
              answer: '12 months manufacturer warranty is stated.',
              citations: [
                {
                  document_id: 'd-1',
                  document_name: 'thinkpad_invoice.txt',
                  page_number: 2,
                  excerpt: '12 months warranty',
                },
              ],
              insufficient_evidence: false,
              retrieval_mode: 'keyword',
              notice: null,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/documents')) {
          return new Response(JSON.stringify(docsList), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/documents')
    render(<App />)

    expect(await screen.findByText('thinkpad_invoice.txt')).toBeInTheDocument()
    expect(screen.getByText('ThinkPad X1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /\+?\s*link purchase/i })).toBeInTheDocument()
    expect(screen.queryByText(/#abcdef12/i)).not.toBeInTheDocument()
    expect(screen.queryByText('AI extracted')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry processing/i })).toBeInTheDocument()

    // Interactive stat cards filter the library
    await user.click(screen.getByRole('button', { name: /failed/i }))
    expect(screen.queryByText('thinkpad_invoice.txt')).not.toBeInTheDocument()
    expect(screen.getByText('scan_blurry.pdf')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /failed/i }))
    expect(screen.getByText('thinkpad_invoice.txt')).toBeInTheDocument()

    // Upgraded overflow menu exposes exact ordered actions without Change type submenu
    await user.click(screen.getByRole('button', { name: /more actions for thinkpad_invoice\.txt/i }))
    const menuItems = screen.getAllByRole('menuitem').map((el) => el.textContent?.trim())
    expect(menuItems).toEqual([
      'Edit details / Rename',
      'Link to purchase',
      'Mark as reviewed',
      'Download',
      'Re-scan document',
      'Delete',
    ])
    await user.click(screen.getByRole('menuitem', { name: 'Edit details / Rename' }))
    const editDialog = await screen.findByRole('dialog', { name: /edit document details/i })
    await user.type(within(editDialog).getByLabelText(/notes/i), 'Laptop invoice')
    await user.click(within(editDialog).getByRole('button', { name: /save changes/i }))
    await waitFor(() => {
      expect(patchedDoc.body?.notes).toBe('Laptop invoice')
    })

    // Slide-over Ask documents drawer opens on click and suggestion pill submits
    await user.click(screen.getByRole('button', { name: /ask documents/i }))
    expect(await screen.findByLabelText(/ask a question about your documents/i)).not.toBeDisabled()
    await user.click(
      screen.getByRole('button', { name: /what warranty terms are stated in my uploaded documents\?/i }),
    )
    expect(await screen.findByText('12 months manufacturer warranty is stated.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /close ask documents$/i }))

    // Split preview modal supports zoom, editable metadata, and Extracted details tab
    await user.click(screen.getByRole('button', { name: /preview thinkpad_invoice\.txt/i }))
    const previewDialog = await screen.findByRole('dialog')
    expect(await within(previewDialog).findByText('Invoice text preview body')).toBeInTheDocument()
    await user.click(within(previewDialog).getByRole('button', { name: /zoom in/i }))
    expect(within(previewDialog).getByRole('button', { name: /reset zoom/i })).toHaveTextContent('125%')

    await user.click(within(previewDialog).getByRole('tab', { name: /extracted details/i }))
    expect(await within(previewDialog).findByText('TechMart')).toBeInTheDocument()
    expect(within(previewDialog).getByText('INV-42')).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('shows upload progress, success toast, and error retry state on Documents page', async () => {
    const user = userEvent.setup({ applyAccept: false })
    localStorage.setItem('claimguard_access_token', 'tok-upload')
    let uploadCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-up',
              name: 'Priya Nair',
              email: 'priya@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/documents') && init?.method === 'POST') {
          uploadCalls += 1
          await new Promise((r) => setTimeout(r, 80))
          return new Response(
            JSON.stringify({
              id: 'd-new',
              item_id: null,
              item_name: null,
              original_filename: 'invoice.pdf',
              mime_type: 'application/pdf',
              file_size_bytes: 1200,
              document_type: 'invoice',
              classification_confidence: 0.9,
              classification_source: 'heuristic',
              sha256: '1111222233334444',
              processing_status: 'needs_review',
              processing_error: null,
              uploaded_at: '2026-12-25T00:00:00Z',
              processed_at: '2026-12-25T00:00:00Z',
              duplicate_of_existing: false,
              has_text: true,
              has_extraction: true,
              extraction_provider: 'heuristic',
              extraction_model: 'regex-v1',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/documents')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/documents')
    render(<App />)

    expect(await screen.findByText(/your document vault is empty/i)).toBeInTheDocument()
    expect(screen.getByText('PN')).toBeInTheDocument()
    const footerEmail = screen.getByText('priya@example.com')
    expect(footerEmail).toHaveAttribute('title', 'priya@example.com')
    expect(footerEmail).toHaveClass('truncate', 'text-[11px]')
    expect(footerEmail.parentElement).toHaveClass('min-w-0', 'flex-1')
    expect(screen.getByRole('button', { name: /switch to dark mode/i })).toHaveClass('h-7', 'w-7')
    expect(screen.getByRole('button', { name: /sign out/i })).toHaveClass('h-7', 'w-7')

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement

    // Unsupported file triggers inline error + Retry button (single message, no duplicate toast)
    await user.upload(fileInput, new File(['hello'], 'notes.exe', { type: 'application/x-msdownload' }))
    expect(await screen.findByText(/unsupported file type/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^retry$/i })).toBeInTheDocument()
    expect(uploadCalls).toBe(0)

    // Friendly message sanitization for legacy OCR errors
    expect(friendlyUploadError(new Error('Install Tesseract OCR or paste text.'))).not.toMatch(/tesseract/i)

    // Valid PDF shows Uploading... with clean percentage progressbar (no looping animation) then settles to a single toast
    await user.upload(fileInput, new File(['%PDF-1.4\n'], 'invoice.pdf', { type: 'application/pdf' }))
    expect(await screen.findByText(/uploading\.\.\./i)).toBeInTheDocument()
    const bar = screen.getByRole('progressbar')
    expect(bar).toHaveAttribute('aria-valuenow', '5')
    expect(screen.getByText('5%')).toBeInTheDocument()
    expect(await screen.findByText(/document uploaded — ready for review\./i)).toBeInTheDocument()
    expect(screen.queryByText(/invoice\.pdf — ready for review\./i)).not.toBeInTheDocument()
    expect(uploadCalls).toBe(1)
    window.history.pushState({}, '', '/')
  })

  it('renders the 4-section Settings page without System status and handles password update & preferences', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-settings')
    let patchBody: Record<string, unknown> | null = null
    let pwCalled = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me') && (!init?.method || init.method === 'GET')) {
          return new Response(
            JSON.stringify({
              id: 'u-set',
              name: 'Meera Kapoor',
              email: 'meera@example.com',
              timezone: 'Asia/Kolkata',
              default_currency: 'INR',
              in_app_notifications_enabled: true,
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/auth/me') && init?.method === 'PATCH') {
          patchBody = JSON.parse(String(init.body || '{}'))
          return new Response(
            JSON.stringify({
              id: 'u-set',
              name: String(patchBody?.name || 'Meera Kapoor'),
              email: 'meera@example.com',
              timezone: String(patchBody?.timezone || 'Asia/Kolkata'),
              default_currency: String(patchBody?.default_currency || 'INR'),
              in_app_notifications_enabled: Boolean(patchBody?.in_app_notifications_enabled ?? true),
              email_notifications_enabled: Boolean(patchBody?.email_notifications_enabled ?? false),
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/auth/change-password') && init?.method === 'POST') {
          pwCalled = true
          return new Response(null, { status: 204 })
        }
        if (url.endsWith('/api/v1/notification-preferences')) {
          return new Response(
            JSON.stringify({
              email_notifications_enabled: false,
              timezone: 'Asia/Kolkata',
              email_provider_configured: false,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/settings')
    render(<App />)

    expect(await screen.findByRole('heading', { name: /profile & preferences/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /reminders & notifications/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /security/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /data & account/i })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /system status/i })).not.toBeInTheDocument()
    expect(screen.getByText('In-app only')).toBeInTheDocument()
    const emailSwitch = await screen.findByRole('switch', { name: /email reminders/i })
    expect(emailSwitch).toBeDisabled()
    expect(emailSwitch).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('button', { name: /show confirm password/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/email address/i)).toHaveAttribute('readonly')
    expect(screen.getByText(/used for remaining-day calculations and reminder timing\./i)).toBeInTheDocument()

    // Save preferences sends default_currency
    await user.selectOptions(screen.getByLabelText(/default currency/i), 'USD')
    await user.click(screen.getByRole('button', { name: /save preferences/i }))
    await waitFor(() => {
      expect(patchBody?.default_currency).toBe('USD')
    })
    expect(await screen.findByText(/preferences saved\./i)).toBeInTheDocument()

    // Mismatched password shows inline validation
    await user.type(screen.getByLabelText(/^current password$/i), 'OldPass123!')
    await user.type(screen.getByLabelText(/^new password$/i), 'NewPass456!')
    await user.type(screen.getByLabelText(/confirm new password/i), 'Different1!')
    await user.click(screen.getByRole('button', { name: /update password/i }))
    expect(await screen.findByText(/new passwords do not match\./i)).toBeInTheDocument()
    expect(pwCalled).toBe(false)

    // Matching password updates, clears inputs, and shows toast
    const confirmInput = screen.getByLabelText(/confirm new password/i) as HTMLInputElement
    await user.clear(confirmInput)
    await user.type(confirmInput, 'NewPass456!')
    await user.click(screen.getByRole('button', { name: /update password/i }))
    expect(await screen.findByText(/password updated\./i)).toBeInTheDocument()
    expect(pwCalled).toBe(true)
    expect(confirmInput.value).toBe('')

    // Export and danger zone buttons present
    expect(screen.getByRole('button', { name: /export csv/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /export json/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /clear all data/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /delete account/i })).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('uses progressive disclosure on Add Purchase and auto-expands sections when populated by extraction', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-add')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-add',
              name: 'Add User',
              email: 'add@example.com',
              timezone: 'Asia/Kolkata',
              default_currency: 'INR',
              in_app_notifications_enabled: true,
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/parse-invoice-text')) {
          return new Response(
            JSON.stringify({
              document: {
                id: 'doc-paste',
                item_id: null,
                item_name: null,
                original_filename: 'pasted-order.txt',
                mime_type: 'text/plain',
                file_size_bytes: 120,
                document_type: 'invoice',
                classification_confidence: 0.9,
                classification_source: 'heuristic',
                sha256: 'abc123',
                processing_status: 'needs_review',
                processing_error: null,
                uploaded_at: '2026-12-25T00:00:00Z',
                processed_at: '2026-12-25T00:00:00Z',
                duplicate_of_existing: false,
                has_text: true,
                has_extraction: true,
                extraction_provider: 'heuristic',
                extraction_model: 'regex-v1',
              },
              extraction: {
                document_id: 'doc-paste',
                schema_version: '1.0',
                model_provider: 'heuristic',
                model_name: 'regex-v1',
                created_at: '2026-12-25T00:00:00Z',
                extraction: {
                  merchant: { value: 'Croma', confidence: 0.9, evidence: 'Croma', page_number: 1 },
                  invoice_number: { value: 'CR-77', confidence: 0.9, evidence: 'CR-77', page_number: 1 },
                  purchase_date: { value: '2026-12-01', confidence: 0.9, evidence: '2026-12-01', page_number: 1 },
                  product_name: { value: 'Studio Monitor', confidence: 0.9, evidence: 'Studio Monitor', page_number: 1 },
                  brand: { value: null, confidence: null, evidence: null, page_number: null },
                  category: { value: null, confidence: null, evidence: null, page_number: null },
                  total_amount: { value: '19999', confidence: 0.9, evidence: '19999', page_number: 1 },
                  currency: { value: 'INR', confidence: 0.9, evidence: 'INR', page_number: 1 },
                  serial_number: { value: null, confidence: null, evidence: null, page_number: null },
                  warranty_text: { value: '12 months', confidence: 0.85, evidence: '12 months', page_number: 1 },
                  return_policy_text: { value: '7-day replacement', confidence: 0.85, evidence: '7-day replacement', page_number: 1 },
                  warnings: [],
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/purchases/new')
    render(<App />)

    expect(await screen.findByLabelText(/product name/i)).toBeInTheDocument()
    expect(screen.queryByText(/stored precisely as integer paise/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/date basis/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/policy source/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/return deadline date/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/invoice \/ order number/i)).not.toBeInTheDocument()
    expect(screen.getByText(/expires /i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^save purchase$/i })).toBeInTheDocument()

    // Manual toggle opens return deadline (without policy source excerpt)
    await user.click(screen.getByRole('button', { name: /add return deadline/i }))
    expect(screen.getByLabelText(/return deadline date/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/policy excerpt/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /add return deadline/i }))

    // Pasting order text auto-expands sections with populated extracted fields
    await user.click(screen.getByRole('tab', { name: /paste text/i }))
    await user.type(screen.getByLabelText(/order confirmation/i), 'Croma CR-77 Studio Monitor INR 19999')
    await user.click(screen.getByRole('button', { name: /extract fields/i }))

    expect(await screen.findByDisplayValue('CR-77')).toBeInTheDocument()
    expect(screen.getByDisplayValue('7-day replacement')).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('shows smart empty states and custom status filtering on Returns & Warranties', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-cov')
    let returnRecords = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-cov',
              name: 'Cov User',
              email: 'cov@example.com',
              timezone: 'Asia/Kolkata',
              default_currency: 'INR',
              in_app_notifications_enabled: true,
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/warranties')) {
          return new Response(
            JSON.stringify(
              returnRecords
                ? [
                    {
                      id: 'w-1',
                      item_id: 'i-1',
                      item_name: 'ThinkPad E14',
                      part_name: 'Battery',
                      coverage_type: 'component',
                      provider: 'Lenovo',
                      coverage_start_date: '2026-01-01',
                      expires_on: '2027-01-01',
                      days_remaining: 7,
                      status: 'expiring_soon',
                      source_type: 'document',
                    },
                  ]
                : [],
            ),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/returns')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/coverage')
    const { unmount } = render(<App />)

    expect(await screen.findByText('Track component warranties and return deadlines.')).toBeInTheDocument()
    expect(screen.getByText('No warranties tracked yet')).toBeInTheDocument()
    expect(screen.getByText('Add a purchase to track component warranties and expiry dates.')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /return windows \(0\)/i }))
    expect(screen.getByText('No return deadlines yet')).toBeInTheDocument()
    expect(screen.getByText('Add a return deadline on any purchase to track it here.')).toBeInTheDocument()
    unmount()

    // With records present, active filter shows "No warranties match" + "Clear filters"
    returnRecords = true
    window.history.pushState({}, '', '/coverage')
    render(<App />)
    expect(await screen.findByText(/ThinkPad E14 — Battery/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /filter warranties by status/i }))
    await user.click(screen.getByRole('option', { name: 'Expired' }))
    expect(await screen.findByText('No warranties match')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(await screen.findByText(/ThinkPad E14 — Battery/)).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('hides Analyze plans and empty state when creating a subscription, and derives status from billing cycle', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-sub-create')
    let subsState: Array<Record<string, unknown>> = []
    const patched: { body: Record<string, unknown> | null } = { body: null }
    const captured: { body: Record<string, unknown> | null } = { body: null }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-sc',
              name: 'Sub User',
              email: 'sub@example.com',
              timezone: 'Asia/Kolkata',
              default_currency: 'INR',
              in_app_notifications_enabled: true,
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/subscriptions/s-new') && init?.method === 'PATCH') {
          patched.body = JSON.parse(String(init.body || '{}'))
          subsState = [{ ...subsState[0], ...patched.body }]
          return new Response(JSON.stringify(subsState[0]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.endsWith('/api/v1/subscriptions') && init?.method === 'POST') {
          captured.body = JSON.parse(String(init.body || '{}'))
          const created = {
            id: 's-new',
            service_name: 'Music Pro',
            payment_method: 'UPI Autopay',
            billing_cycle: 'monthly',
            start_date: null,
            trial_ends_at: null,
            next_charge_at: '2027-01-10T10:00:00Z',
            renewal_amount_paise: 19900,
            currency: 'INR',
            cancel_url: null,
            status: 'paid_active',
            notes: null,
            hours_until_charge: 300,
            high_risk_trial: false,
            urgency: 'SAFE',
            created_at: '2026-12-25T00:00:00Z',
            updated_at: '2026-12-25T00:00:00Z',
          }
          subsState = [created]
          return new Response(JSON.stringify(created), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.endsWith('/api/v1/subscriptions')) {
          return new Response(JSON.stringify(subsState), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/subscriptions')
    render(<App />)

    expect(await screen.findByText('Track free trials, UPI Autopay, and recurring renewals.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /analyze plans/i })).not.toBeInTheDocument()
    expect(screen.getByText('No subscriptions tracked')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: /add trial or plan/i })[0])
    expect(screen.getByRole('button', { name: /close form/i })).toBeInTheDocument()
    expect(screen.queryByText('No subscriptions tracked')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^status$/i)).not.toBeInTheDocument()
    expect(screen.getByText("Opens in a new tab when you're ready to cancel.")).toBeInTheDocument()

    await user.type(screen.getByLabelText(/service name/i), 'Music Pro')
    await user.type(screen.getByLabelText(/estimated renewal/i), '199')

    // Custom Date & Time Picker popover: pick Today, adjust Hour/Minute/AM, confirm with OK
    const dateTrigger = screen.getByLabelText(/next charge date & time/i)
    await user.click(dateTrigger)
    expect(screen.getByRole('dialog', { name: /choose date and time/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^today$/i }))
    await user.click(screen.getByRole('listbox', { name: /^hour$/i }).querySelectorAll('button')[9]) // 10
    await user.click(screen.getByRole('listbox', { name: /^minute$/i }).querySelectorAll('button')[30]) // 30
    await user.click(screen.getByRole('listbox', { name: /am or pm/i }).querySelectorAll('button')[0]) // AM
    await user.click(screen.getByRole('button', { name: /^ok$/i }))
    expect(dateTrigger.textContent).toMatch(/\d{2}-\d{2}-\d{4} 10:30 AM/)

    // Escape closes without breaking committed date
    await user.click(dateTrigger)
    await user.click(screen.getByRole('button', { name: /^clear$/i }).parentElement!.nextElementSibling!.querySelector('button')!) // Cancel
    expect(dateTrigger.textContent).toMatch(/\d{2}-\d{2}-\d{4} 10:30 AM/)

    await user.selectOptions(screen.getByLabelText(/billing cycle/i), 'monthly')
    await user.click(screen.getByRole('button', { name: /save subscription/i }))

    await waitFor(() => {
      expect(captured.body?.status).toBe('paid_active')
    })
    expect(captured.body?.payment_method).toBe('UPI Autopay')

    // Verify Edit subscription modal opens and persists PATCH updates
    await user.click(await screen.findByRole('button', { name: /edit music pro/i }))
    const editDialog = await screen.findByRole('dialog', { name: /edit subscription/i })
    const nameInput = within(editDialog).getByLabelText(/service name/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'Music Family')
    await user.selectOptions(within(editDialog).getByLabelText(/billing cycle/i), 'quarterly')
    await user.click(within(editDialog).getByRole('button', { name: /save changes/i }))
    await waitFor(() => {
      expect(patched.body?.service_name).toBe('Music Family')
      expect(patched.body?.billing_cycle).toBe('quarterly')
    })
    window.history.pushState({}, '', '/')
  })

  it('renders clean Notifications inbox without duplicate email card and filters unread items', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-notif')
    const nowIso = new Date().toISOString()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-n',
              name: 'Notif User',
              email: 'notif@example.com',
              timezone: 'Asia/Kolkata',
              default_currency: 'INR',
              in_app_notifications_enabled: true,
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/notifications/n-1/read') && init?.method === 'PATCH') {
          return new Response(
            JSON.stringify({
              id: 'n-1',
              target_type: 'return',
              target_id: 'i-1',
              window_key: 'return_1d',
              title: 'Shoes return deadline tomorrow',
              message: 'Closes 27 Dec 2026.',
              is_read: true,
              created_at: nowIso,
              action_url: '/purchases/i-1',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/notifications')) {
          return new Response(
            JSON.stringify([
              {
                id: 'n-1',
                target_type: 'return',
                target_id: 'i-1',
                window_key: 'return_1d',
                title: 'Shoes return deadline tomorrow',
                message: 'Closes 27 Dec 2026.',
                is_read: false,
                created_at: nowIso,
                action_url: '/purchases/i-1',
              },
              {
                id: 'n-2',
                target_type: 'warranty',
                target_id: 'c-1',
                window_key: 'warranty_15d',
                title: 'Laptop battery warranty ending',
                message: 'Expires 10 Jan 2027.',
                is_read: true,
                created_at: nowIso,
                action_url: '/purchases/i-2',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 1,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/notifications')
    render(<App />)

    expect(
      await screen.findByText('Upcoming return deadlines, warranty expirations, and trial renewals.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/generated idempotently/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/email provider is not configured/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /preferences/i })).toHaveAttribute('href', '/settings')
    expect(screen.getByRole('button', { name: /mark all as read/i })).not.toBeDisabled()

    await user.click(screen.getByRole('tab', { name: /unread \(1\)/i }))
    expect(screen.getByText('Shoes return deadline tomorrow')).toBeInTheDocument()
    expect(screen.queryByText('Laptop battery warranty ending')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^mark read$/i }))
    expect(await screen.findByText('No unread notifications')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /mark all as read/i })).toBeDisabled()
    window.history.pushState({}, '', '/')
  })

  it('renders full-height AI Assistant with New chat in History panel and Enter-to-send composer', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-ai')
    let sentMessage = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-ai',
              name: 'AI User',
              email: 'ai@example.com',
              timezone: 'Asia/Kolkata',
              default_currency: 'INR',
              in_app_notifications_enabled: true,
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/ai/conversations')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.endsWith('/api/v1/ai/assistant/chat') && init?.method === 'POST') {
          const parsed = JSON.parse(String(init.body || '{}'))
          sentMessage = String(parsed.message || '')
          return new Response(
            JSON.stringify({
              conversation_id: 'conv-1',
              message: {
                id: 'm-2',
                conversation_id: 'conv-1',
                role: 'assistant',
                content: 'No urgent renewals this week.',
                citations: [],
                insufficient_evidence: false,
                llm_used: false,
                created_at: '2026-12-26T00:00:00Z',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/assistant')
    render(<App />)

    expect(await screen.findByText('Ask ClaimGuard')).toBeInTheDocument()
    const historyAside = screen.getByRole('complementary', { name: /conversation history/i })
    expect(historyAside).toHaveTextContent('No saved chats yet.')
    expect(historyAside.querySelector('button')?.textContent).toMatch(/new chat/i)
    expect(screen.getAllByRole('button', { name: /new chat/i })).toHaveLength(1)

    // Enter sends message; Shift+Enter inserts newline without sending
    const composer = screen.getByLabelText(/message claimguard ai assistant/i) as HTMLTextAreaElement
    await user.type(composer, 'Line one{Shift>}{Enter}{/Shift}Line two')
    expect(sentMessage).toBe('')
    expect(composer.value).toBe('Line one\nLine two')

    await user.keyboard('{Enter}')
    expect(await screen.findByText('No urgent renewals this week.')).toBeInTheDocument()
    expect(sentMessage).toBe('Line one\nLine two')
    window.history.pushState({}, '', '/')
  })

  it('supports Edit modal, overflow menu, copy buttons, warranty Edit modal, and document dropzone on Purchase Details', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-pd')
    let itemPatched: Record<string, unknown> | null = null
    let covPatched: Record<string, unknown> | null = null
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-pd',
              name: 'PD User',
              email: 'pd@example.com',
              timezone: 'Asia/Kolkata',
              default_currency: 'INR',
              in_app_notifications_enabled: true,
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/items/item-pd') && init?.method === 'PATCH') {
          itemPatched = JSON.parse(String(init.body || '{}'))
          return new Response(
            JSON.stringify({
              id: 'item-pd',
              name: String(itemPatched?.name || 'ThinkPad E14'),
              brand: 'Lenovo',
              merchant: 'Croma',
              category: 'Laptop',
              purchase_date: '2026-01-10',
              date_basis: 'purchase_date',
              return_deadline_date: null,
              return_policy_type: null,
              return_policy_source: null,
              price_paise: 7849000,
              currency: 'INR',
              serial_number: 'SN-9988',
              invoice_number: 'INV-4455',
              notes: 'Purchased with extended care',
              document_id: null,
              archived_at: null,
              coverages: [
                {
                  id: 'cov-1',
                  item_id: 'item-pd',
                  part_name: 'Battery',
                  coverage_start_date: '2026-01-10',
                  duration_months: 12,
                  expires_on: '2027-01-10',
                  source_type: 'document',
                  source_excerpt: '12 months battery coverage',
                  coverage_notes: null,
                  status: 'active',
                  days_remaining: 14,
                  computed_status: 'expiring_soon',
                  created_at: '2026-01-10T00:00:00Z',
                  updated_at: '2026-01-10T00:00:00Z',
                },
              ],
              created_at: '2026-01-10T00:00:00Z',
              updated_at: '2026-01-10T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/items/item-pd')) {
          return new Response(
            JSON.stringify({
              id: 'item-pd',
              name: String((itemPatched as Record<string, unknown> | null)?.name || 'ThinkPad E14'),
              brand: 'Lenovo',
              merchant: 'Croma',
              category: 'Laptop',
              purchase_date: '2026-01-10',
              date_basis: 'purchase_date',
              return_deadline_date: null,
              return_policy_type: null,
              return_policy_source: null,
              price_paise: 7849000,
              currency: 'INR',
              serial_number: 'SN-9988',
              invoice_number: 'INV-4455',
              notes: 'Purchased with extended care',
              document_id: null,
              archived_at: null,
              coverages: [
                {
                  id: 'cov-1',
                  item_id: 'item-pd',
                  part_name: String((covPatched as Record<string, unknown> | null)?.part_name || 'Battery'),
                  coverage_start_date: '2026-01-10',
                  duration_months: 12,
                  expires_on: '2027-01-10',
                  source_type: 'document',
                  source_excerpt: '12 months battery coverage',
                  coverage_notes: null,
                  status: 'active',
                  days_remaining: 14,
                  computed_status: 'expiring_soon',
                  created_at: '2026-01-10T00:00:00Z',
                  updated_at: '2026-01-10T00:00:00Z',
                },
              ],
              created_at: '2026-01-10T00:00:00Z',
              updated_at: '2026-01-10T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/coverages/cov-1') && init?.method === 'PATCH') {
          covPatched = JSON.parse(String(init.body || '{}'))
          return new Response(
            JSON.stringify({
              id: 'cov-1',
              item_id: 'item-pd',
              part_name: String(covPatched?.part_name || 'Battery'),
              coverage_start_date: '2026-01-10',
              duration_months: 12,
              expires_on: '2027-01-10',
              source_type: 'document',
              source_excerpt: null,
              coverage_notes: null,
              status: 'active',
              days_remaining: 14,
              computed_status: 'expiring_soon',
              created_at: '2026-01-10T00:00:00Z',
              updated_at: '2026-01-10T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/documents')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 1,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 1,
              total_documents: 0,
              onboarding: { has_purchase: true, has_document: false, has_warranty: true, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/purchases/item-pd')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'ThinkPad E14' })).toBeInTheDocument()
    expect(screen.getByText('Notes')).toBeInTheDocument()
    expect(screen.getByText('Purchased with extended care')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /copy invoice number/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /copy serial number/i })).toBeInTheDocument()
    expect(screen.getByText(/remaining/i)).toBeInTheDocument()
    expect(screen.getByText('Upload receipts, invoices, or warranty PDFs')).toBeInTheDocument()

    // Overflow menu exposes Archive & Delete (not top-level clutter buttons)
    expect(screen.queryByRole('button', { name: /^archive$/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /more purchase actions/i }))
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    // Edit Purchase modal
    await user.click(screen.getByRole('button', { name: /^edit$/i }))
    const nameInput = screen.getByLabelText(/product name/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'ThinkPad E14 Gen 6')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(await screen.findByRole('heading', { name: 'ThinkPad E14 Gen 6' })).toBeInTheDocument()

    // Edit Warranty modal
    await user.click(screen.getByRole('button', { name: /edit battery coverage/i }))
    const covInput = screen.getByLabelText(/coverage name/i)
    await user.clear(covInput)
    await user.type(covInput, 'Battery Pack')
    await user.click(screen.getByRole('button', { name: /save warranty/i }))
    expect(await screen.findByText('Battery Pack')).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('supports multi-select mode and bulk-delete confirmation with toast feedback on Documents page', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-bulk')
    const deletedIds: string[] = []
    let docsState = [
      {
        id: 'doc-a',
        item_id: null,
        item_name: null,
        original_filename: 'alpha_invoice.pdf',
        mime_type: 'application/pdf',
        file_size_bytes: 1024,
        document_type: 'invoice',
        classification_confidence: 0.9,
        classification_source: 'heuristic',
        sha256: 'aaaa1111bbbb2222',
        processing_status: 'completed',
        processing_error: null,
        notes: null,
        uploaded_at: '2026-12-25T00:00:00Z',
        processed_at: '2026-12-25T00:00:00Z',
        duplicate_of_existing: false,
        has_text: true,
        has_extraction: true,
        extraction_provider: 'heuristic',
        extraction_model: 'regex-v1',
      },
      {
        id: 'doc-b',
        item_id: null,
        item_name: null,
        original_filename: 'beta_receipt.pdf',
        mime_type: 'application/pdf',
        file_size_bytes: 2048,
        document_type: 'receipt',
        classification_confidence: 0.85,
        classification_source: 'heuristic',
        sha256: 'cccc3333dddd4444',
        processing_status: 'needs_review',
        processing_error: null,
        notes: null,
        uploaded_at: '2026-12-24T00:00:00Z',
        processed_at: '2026-12-24T00:00:00Z',
        duplicate_of_existing: false,
        has_text: true,
        has_extraction: true,
        extraction_provider: 'heuristic',
        extraction_model: 'regex-v1',
      },
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-bulk',
              name: 'Bulk User',
              email: 'bulk@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-25T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/items')) {
          return new Response(
            JSON.stringify({ data: [], page: 1, page_size: 100, total: 0, total_pages: 0 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: docsState.length,
              onboarding: { has_purchase: false, has_document: docsState.length > 0, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        const deleteMatch = url.match(/\/api\/v1\/documents\/(doc-[ab])$/)
        if (deleteMatch && init?.method === 'DELETE') {
          deletedIds.push(deleteMatch[1])
          docsState = docsState.filter((d) => d.id !== deleteMatch[1])
          return new Response(null, { status: 204 })
        }
        if (url.endsWith('/api/v1/documents')) {
          return new Response(JSON.stringify(docsState), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/documents')
    render(<App />)

    expect(await screen.findByText('alpha_invoice.pdf')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^select$/i }))

    const bar = await screen.findByRole('region', { name: /bulk actions/i })
    expect(within(bar).getByText('0 selected')).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: /delete selected/i })).toBeDisabled()

    // Clicking anywhere on a row toggles selection without opening Preview
    await user.click(screen.getByText('alpha_invoice.pdf'))
    expect(within(bar).getByText('1 selected')).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: /delete selected/i })).toBeEnabled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Cancel clears selection and exits selection mode
    await user.click(within(bar).getByRole('button', { name: /^cancel$/i }))
    expect(screen.queryByRole('region', { name: /bulk actions/i })).not.toBeInTheDocument()

    // Re-enter select mode, select all, confirm bulk deletion
    await user.click(screen.getByRole('button', { name: /^select$/i }))
    const bar2 = await screen.findByRole('region', { name: /bulk actions/i })
    await user.click(within(bar2).getByLabelText(/select all documents/i))
    expect(within(bar2).getByText('2 selected')).toBeInTheDocument()

    await user.click(within(bar2).getByRole('button', { name: /delete selected/i }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Delete 2 documents?')
    expect(dialog).toHaveTextContent(/cannot be undone/i)
    await user.click(within(dialog).getByRole('button', { name: /delete 2 documents/i }))

    await waitFor(() => {
      expect(deletedIds.sort()).toEqual(['doc-a', 'doc-b'])
    })
    expect(await screen.findByText('Deleted 2 documents.')).toBeInTheDocument()
    expect(await screen.findByText(/your document vault is empty/i)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /bulk actions/i })).not.toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('opens mobile/tablet navigation drawer as a dialog and closes on Escape while restoring scroll', async () => {
    const user = userEvent.setup()
    localStorage.setItem('claimguard_access_token', 'tok-mob')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-mob',
              name: 'Mobile User',
              email: 'mobile@example.com',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              reminder_days_json: [30, 7, 3, 1, 0],
              created_at: '2026-12-26T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/bootstrap')) {
          return new Response(
            JSON.stringify({
              summary: {
                returns_closing_soon: 0,
                warranties_active: 0,
                trials_charging_soon: 0,
                trial_amount_at_risk_paise: 0,
                unread_notifications: 0,
                total_purchases: 0,
                total_documents: 0,
                onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
                ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
              },
              timeline: [],
              recent_items: [],
              subscriptions: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/api/v1/dashboard/summary')) {
          return new Response(
            JSON.stringify({
              returns_closing_soon: 0,
              warranties_active: 0,
              trials_charging_soon: 0,
              trial_amount_at_risk_paise: 0,
              unread_notifications: 0,
              total_purchases: 0,
              total_documents: 0,
              onboarding: { has_purchase: false, has_document: false, has_warranty: false, has_subscription: false },
              ai_status: { llm_enabled: false, llm_provider: 'heuristic', embeddings_enabled: false, ocr_available: false, email_enabled: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.includes('/api/v1/items')) {
          return new Response(
            JSON.stringify({ data: [], page: 1, page_size: 4, total: 0, total_pages: 0 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }),
    )

    window.history.pushState({}, '', '/')
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /open navigation menu/i }))
    expect(await screen.findByRole('dialog', { name: /navigation menu/i })).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('hidden')

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /navigation menu/i })).not.toBeInTheDocument()
    })
    expect(document.body.style.overflow).toBe('')
  })
})
