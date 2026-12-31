import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../app/App'
import { clearApiCache } from '../api/client'

describe('Compliance, legal, SEO, and strict design rules', () => {
  beforeEach(() => {
    localStorage.clear()
    clearApiCache()
    vi.restoreAllMocks()
    window.history.pushState({}, '', '/login')
  })

  it('renders custom 404 page on unknown routes', async () => {
    window.history.pushState({}, '', '/does-not-exist-route')
    render(<App />)
    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument()
    expect(screen.getByText('404')).toBeInTheDocument()
  })

  it('renders Privacy Policy and Terms pages with mailto contact and current copyright year', async () => {
    window.history.pushState({}, '', '/privacy')
    const { unmount } = render(<App />)
    expect(await screen.findByRole('heading', { name: /^privacy policy$/i })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /support@myclaimguard\.vercel\.app/i })[0]).toHaveAttribute(
      'href',
      'mailto:support@myclaimguard.vercel.app',
    )
    expect(screen.getByText(new RegExp(`Copyright ${new Date().getFullYear()}`))).toBeInTheDocument()
    unmount()

    window.history.pushState({}, '', '/terms')
    render(<App />)
    expect(await screen.findByRole('heading', { name: /terms and conditions/i })).toBeInTheDocument()
  })

  it('persists cookie consent choices and lets users reopen preferences from footer', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByText(/cookie and storage preferences/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /essential only/i }))
    expect(localStorage.getItem('claimguard_cookie_consent_v1')).toBe('essential_only')
    expect(screen.queryByRole('button', { name: /accept optional/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /cookie preferences/i }))
    expect(await screen.findByRole('button', { name: /accept optional/i })).toBeInTheDocument()
  })

  it('shows no fabricated demo invoice IDs on the sign-in landing page and links to forgot password', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: /track warranties, returns, and renewals/i })).toBeInTheDocument()
    expect(screen.queryByText(/SK-2026-3109/)).not.toBeInTheDocument()
    expect(screen.queryByText(/NS-2026-8841/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /forgot password\?/i })).toHaveAttribute('href', '/forgot-password')
  })

  it('submits forgot password request with generic non-enumerating confirmation', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            message: 'If an account matches that email address, a single-use password reset link has been sent.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    window.history.pushState({}, '', '/forgot-password')
    render(<App />)
    await user.type(await screen.findByLabelText(/email address/i), 'test@example.com')
    await user.click(screen.getByRole('button', { name: /send reset link/i }))
    expect(await screen.findByText(/single-use password reset link/i)).toBeInTheDocument()
  })
})
