import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Package,
  Repeat,
  Settings,
  ShieldCheck,
  Sun,
  User as UserIcon,
  X,
} from './icons'
import { api, ApiError, isApiCacheFresh, peekApiCache } from '../api/client'
import type { DashboardSummary } from '../api/types'
import { useAuth } from '../app/AuthContext'
import { SiteFooter } from './SiteFooter'
import { useToast } from './ToastContext'
import { BrandMark } from './ui'

const THEME_KEY = 'claimguard_theme'

const PRIMARY_NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/purchases', label: 'Purchases', icon: Package, end: false },
  { to: '/coverage', label: 'Returns & Warranties', icon: ShieldCheck, end: false },
  { to: '/subscriptions', label: 'Subscriptions', icon: Repeat, end: false },
  { to: '/documents', label: 'Documents', icon: FileText, end: false },
  { to: '/notifications', label: 'Notifications', icon: Bell, end: false },
  { to: '/assistant', label: 'AI Assistant', icon: MessageSquare, end: false },
  { to: '/insights', label: 'Insights', icon: BarChart3, end: false },
]

// Maximum 5 items: Home leftmost, Profile rightmost.
const MOBILE_BOTTOM_NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/purchases', label: 'Purchases', icon: Package, end: false },
  { to: '/documents', label: 'Docs', icon: FileText, end: false },
  { to: '/notifications', label: 'Alerts', icon: Bell, end: false },
  { to: '/settings', label: 'Profile', icon: UserIcon, end: false },
]

export function Layout() {
  const { user, logout } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [resendingVerify, setResendingVerify] = useState(false)
  const [verifyDismissed, setVerifyDismissed] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // ignore storage errors
    }
  }, [theme])

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!mobileOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [mobileOpen])

  useEffect(() => {
    let active = true
    const cached = peekApiCache<DashboardSummary>('/dashboard/summary')
    if (cached) {
      setUnreadCount(cached.unread_notifications)
      if (isApiCacheFresh('/dashboard/summary', 15_000)) return
    }
    api
      .summary()
      .then((s) => {
        if (active) setUnreadCount(s.unread_notifications)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [location.pathname])

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  const handleResendVerification = async () => {
    if (resendingVerify) return
    setResendingVerify(true)
    try {
      const res = await api.resendVerification()
      showToast(res.message, { tone: 'success' })
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not send verification email.', {
        tone: 'error',
      })
    } finally {
      setResendingVerify(false)
    }
  }

  const showVerifyBanner =
    user !== null && user.email_verified === false && !verifyDismissed

  const sidebarContent = (
    <div className="flex h-full flex-col px-3.5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-between px-2 pb-5">
        <NavLink
          to="/"
          className="flex items-center gap-2.5 text-[1rem] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-[2px] bg-[var(--accent)] text-[var(--brand-mark-ink)]">
            <BrandMark className="h-4 w-4" />
          </span>
          <span>ClaimGuard</span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-[2px] p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={1.6} />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto space-y-1">
        {PRIMARY_NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex h-10 items-center gap-2.5 rounded-[2px] border px-2.5 text-[0.875rem] transition-colors duration-100 lg:h-9 ${
                isActive
                  ? 'border-[var(--border-subtle)] bg-[var(--bg-nav-active)] font-medium text-[var(--ink-nav-active)]'
                  : 'border-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-[var(--icon-nav-active)]' : 'text-[var(--ink-muted)]'}`}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span className="flex-1 truncate">{label}</span>
                {label === 'Notifications' && unreadCount > 0 ? (
                  <span
                    className="font-mono-data rounded-[2px] bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[0.6875rem] font-medium text-[var(--btn-primary-ink)]"
                    aria-label={`${unreadCount} unread notifications`}
                  >
                    {unreadCount}
                  </span>
                ) : null}
              </>
            )}
          </NavLink>
        ))}

        <NavLink
          to="/settings"
          className={({ isActive }) =>
            `flex h-10 items-center gap-2.5 rounded-[2px] border px-2.5 text-[0.875rem] transition-colors duration-100 lg:h-9 ${
              isActive
                ? 'border-[var(--border-subtle)] bg-[var(--bg-nav-active)] font-medium text-[var(--ink-nav-active)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <Settings
                className={`h-4 w-4 shrink-0 ${isActive ? 'text-[var(--icon-nav-active)]' : 'text-[var(--ink-muted)]'}`}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>Settings</span>
            </>
          )}
        </NavLink>
      </nav>

      <div className="mt-3 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[0.6875rem] font-semibold uppercase text-[var(--ink-primary)]"
        >
          {(user?.name || user?.email || '?')
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0] || '')
            .join('')}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.75rem] font-medium leading-tight text-[var(--ink-primary)]">
            {user?.name}
          </p>
          <p
            title={user?.email || undefined}
            className="truncate text-[0.6875rem] leading-tight text-[var(--ink-muted)]"
          >
            {user?.email}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <Moon className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-dvh w-full bg-[var(--bg-page)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[2px] focus:bg-[var(--accent)] focus:px-4 focus:py-2 focus:text-[#faf7f2]"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden w-[15rem] shrink-0 border-r border-[var(--border-sidebar)] bg-[var(--bg-sidebar)] lg:sticky lg:top-0 lg:block lg:h-dvh">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="cg-drawer-left relative z-10 h-full w-[82%] max-w-[17rem] border-r border-[var(--border-sidebar)] bg-[var(--bg-sidebar)] pl-[env(safe-area-inset-left)]"
          >
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile & tablet solid top bar (no liquid glass blur) */}
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] pt-[env(safe-area-inset-top)] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="flex h-11 w-11 items-center justify-center rounded-[2px] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Menu className="h-5 w-5" strokeWidth={1.6} />
          </button>
          <NavLink to="/" className="flex items-center gap-2 text-[0.9375rem] font-semibold text-[var(--ink-primary)]">
            <span className="flex h-6 w-6 items-center justify-center rounded-[2px] bg-[var(--accent)] text-[var(--brand-mark-ink)]">
              <BrandMark className="h-3.5 w-3.5" />
            </span>
            <span>ClaimGuard</span>
          </NavLink>
          <NavLink
            to="/notifications"
            aria-label={`Notifications (${unreadCount} unread)`}
            className="relative flex h-11 w-11 items-center justify-center rounded-[2px] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <Bell className="h-5 w-5" strokeWidth={1.6} />
            {unreadCount > 0 ? (
              <span className="font-mono-data absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-[2px] bg-[var(--btn-primary-bg)] px-1 text-[0.625rem] font-medium text-[var(--btn-primary-ink)]">
                {unreadCount}
              </span>
            ) : null}
          </NavLink>
        </header>

        <main
          id="main-content"
          className="mx-auto flex w-full max-w-[96%] flex-1 flex-col pt-4 pb-6 sm:px-4 sm:pt-6 lg:max-w-[90rem] lg:px-8"
        >
          {showVerifyBanner ? (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--soon-border)] bg-[var(--soon-bg)] px-3.5 py-2.5 text-[0.8125rem] text-[var(--soon-ink)]"
            >
              <span>Please verify your email address ({user.email}) to enable recovery and email alerts.</span>
              <div className="flex shrink-0 items-center gap-3">
                <button
                  type="button"
                  disabled={resendingVerify}
                  onClick={() => void handleResendVerification()}
                  className="font-semibold underline cursor-pointer disabled:opacity-60"
                >
                  {resendingVerify ? 'Sending...' : 'Resend link'}
                </button>
                <button
                  type="button"
                  aria-label="Dismiss email verification notice"
                  onClick={() => setVerifyDismissed(true)}
                  className="p-0.5 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : null}
          <div className="flex-1 cg-fade-up">
            <Outlet />
          </div>
          <SiteFooter compact />
        </main>

        {/* Mobile bottom navigation: 5 items max, Home leftmost, Profile rightmost */}
        <nav
          aria-label="Mobile quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <ul className="grid h-14 grid-cols-5">
            {MOBILE_BOTTOM_NAV.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `flex h-full min-h-[2.75rem] flex-col items-center justify-center gap-0.5 text-[0.6875rem] ${
                      isActive
                        ? 'font-semibold text-[var(--accent-ink)]'
                        : 'text-[var(--ink-secondary)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`h-4 w-4 ${isActive ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-muted)]'}`}
                        strokeWidth={isActive ? 1.9 : 1.6}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  )
}
