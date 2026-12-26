import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  FileText,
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
  X,
} from 'lucide-react'
import { api, isApiCacheFresh, peekApiCache } from '../api/client'
import type { DashboardSummary } from '../api/types'
import { useAuth } from '../app/AuthContext'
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

export function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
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

  const sidebarContent = (
    <div className="flex h-full flex-col px-3.5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      {/* Brand row matching Moniqo reference */}
      <div className="flex items-center justify-between px-2 pb-5">
        <NavLink
          to="/"
          className="flex items-center gap-2.5 text-[16px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--brand-mark-ink)]">
            <BrandMark className="h-4 w-4" />
          </span>
          <span>ClaimGuard</span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] lg:hidden cursor-pointer"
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
              `flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors duration-150 lg:h-9 ${
                isActive
                  ? 'bg-[var(--bg-nav-active)] font-medium text-[var(--ink-nav-active)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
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
                    className="font-mono-data rounded-md bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--btn-primary-ink)]"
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
            `flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors duration-150 lg:h-9 ${
              isActive
                ? 'bg-[var(--bg-nav-active)] font-medium text-[var(--ink-nav-active)]'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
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

      {/* Compact bottom user row with theme toggle and sign out */}
      <div className="mt-3 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[10px] font-semibold uppercase text-[var(--ink-primary)]"
        >
          {(user?.name || user?.email || '?')
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0] || '')
            .join('')}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-medium leading-tight text-[var(--ink-primary)]">
            {user?.name}
          </p>
          <p
            title={user?.email || undefined}
            className="truncate text-[11px] leading-tight text-[var(--ink-muted)]"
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
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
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
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-dvh bg-[var(--bg-page)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[var(--accent)] focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden w-[240px] shrink-0 border-r border-[var(--border-sidebar)] bg-[var(--bg-sidebar)] transition-colors duration-150 lg:sticky lg:top-0 lg:block lg:h-dvh">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            className="fixed inset-0 bg-black/35"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="cg-drawer-left relative z-10 h-full w-[264px] max-w-[85vw] border-r border-[var(--border-sidebar)] bg-[var(--bg-sidebar)] pl-[env(safe-area-inset-left)] shadow-2xl"
          >
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile & tablet top bar */}
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 pt-[env(safe-area-inset-top)] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] backdrop-blur-sm lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Menu className="h-5 w-5" strokeWidth={1.6} />
          </button>
          <NavLink to="/" className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--brand-mark-ink)]">
              <BrandMark className="h-3.5 w-3.5" />
            </span>
            <span>ClaimGuard</span>
          </NavLink>
          <NavLink
            to="/notifications"
            aria-label={`Notifications (${unreadCount} unread)`}
            className="relative flex h-10 w-10 items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <Bell className="h-5 w-5" strokeWidth={1.6} />
            {unreadCount > 0 ? (
              <span className="font-mono-data absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded bg-[var(--btn-primary-bg)] px-1 text-[10px] font-medium text-[var(--btn-primary-ink)] ring-2 ring-[var(--bg-surface)]">
                {unreadCount}
              </span>
            ) : null}
          </NavLink>
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 lg:px-8"
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
