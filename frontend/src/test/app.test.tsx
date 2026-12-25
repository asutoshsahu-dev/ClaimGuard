import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../app/App'
import { formatPaise, normalizeExtractedDate, rupeesInputToPaise } from '../lib/format'

describe('currency and date helpers', () => {
  it('formats paise in Indian numbering format without floating-point errors', () => {
    expect(formatPaise(7849000)).toBe('₹78,490')
    expect(formatPaise(12345678)).toBe('₹1,23,456.78')
    expect(rupeesInputToPaise('1,299.50')).toBe(129950)
    expect(rupeesInputToPaise('invalid')).toBeNull()
    expect(normalizeExtractedDate('31/01/2026')).toBe('2026-01-31')
  })
})

describe('ClaimGuard UI', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('redirects unauthenticated visitors to sign in and supports demo login', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/demo')) {
          return new Response(
            JSON.stringify({
              access_token: 'tok-demo',
              token_type: 'bearer',
              expires_in: 1800,
              user: {
                id: 'u-1',
                name: 'Aarav Mehta (Demo)',
                email: 'demo@claimguard.local',
                timezone: 'Asia/Kolkata',
                email_notifications_enabled: false,
                is_demo: true,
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
                upcoming_subscription_30d_paise: 89800,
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
                total_score: 72,
                breakdown: [
                  { key: 'warranty_coverage', label: 'Warranty Coverage', score: 67, detail: '2 of 3 purchases have active coverage' },
                ],
                recommendations: 'Attach an invoice to your running shoes purchase.',
                llm_used: false,
              },
              weekly_report: {
                range_label: '18 Dec – 25 Dec',
                due_7d_count: 2,
                at_risk_7d_paise: 1369800,
                missing_docs_count: 1,
                top_priority_title: 'Gel-Kayano 31 — Return window',
                suggestion: 'Review your return window and trial renewal this week.',
                llm_used: false,
              },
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
      await screen.findByRole('heading', { name: /keep invoices, warranties, and renewals/i }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /try demo account/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    })
    expect(screen.getByText(/demo mode — viewing isolated/i)).toBeInTheDocument()
    expect(screen.getByText('Purchase Protection Score')).toBeInTheDocument()
    expect(screen.getByText('Weekly Protection Report')).toBeInTheDocument()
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
    localStorage.setItem('claimguard_access_token', 'tok-demo')
    let cancelledCalled = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'u-1',
              name: 'Aarav Mehta (Demo)',
              email: 'demo@claimguard.local',
              timezone: 'Asia/Kolkata',
              email_notifications_enabled: false,
              is_demo: true,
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
                upcoming_subscription_30d_paise: 89800,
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
                total_score: 72,
                breakdown: [
                  { key: 'warranty_coverage', label: 'Warranty Coverage', score: 67, detail: '2 of 3 purchases have active coverage' },
                ],
                recommendations: 'Attach an invoice to your running shoes purchase.',
                llm_used: false,
              },
              weekly_report: {
                range_label: '18 Dec – 25 Dec',
                due_7d_count: 2,
                at_risk_7d_paise: 1369800,
                missing_docs_count: 1,
                top_priority_title: 'Gel-Kayano 31 — Return window',
                suggestion: 'Review your return window and trial renewal this week.',
                llm_used: false,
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

    expect(await screen.findByText('CineStream Plus')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /mark cancelled/i }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/mark subscription as cancelled/i)
    await user.click(screen.getAllByRole('button', { name: /mark cancelled/i })[1])

    await waitFor(() => {
      expect(cancelledCalled).toBe(true)
    })
    window.history.pushState({}, '', '/')
  })
})
