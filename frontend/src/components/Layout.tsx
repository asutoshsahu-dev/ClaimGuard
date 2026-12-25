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
  Package,
  Plus,
  Repeat,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { useAuth } from '../app/AuthContext'
import { BrandMark } from './ui'

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/purchases', label: 'Purchases', icon: Package, end: false },
  { to: '/coverage', label: 'Returns & Warranties', icon: ShieldCheck, end: false },
  { to: '/subscriptions', label: 'Subscriptions', icon: Repeat, end: false },
  { to: '/documents', label: 'Documents', icon: FileText, end: false },
  { to: '/notifications', label: 'Notifications', icon: Bell, end: false },
  { to: '/assistant', label: 'AI Assistant', icon: MessageSquare, end: false },
  { to: '/insights', label: 'Insights', icon: BarChart3, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
]

export function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  useEffect(() => {
    let active = true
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
    <div className="flex h-full flex-col p-4">
      <div className="flex items-center justify-between px-2 pb-5">
        <NavLink to="/" className="flex items-center gap-2.5 text-[16px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          <BrandMark className="h-5 w-5 text-[var(--accent)]" />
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

      <NavLink
        to="/purchases/new"
        className="mb-5 inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 text-[13px] font-medium text-white transition-colors duration-150 hover:bg-[var(--accent-hover)]"
      >
        <Plus className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
        <span>Add purchase</span>
      </NavLink>

      <nav aria-label="Main navigation" className="flex-1 space-y-1">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors duration-150 ${
                isActive
                  ? 'bg-[var(--bg-surface)] font-medium text-[var(--ink-primary)] border border-[var(--border-subtle)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] border border-transparent'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.5} aria-hidden="true" />
            <span className="flex-1 truncate">{label}</span>
            {label === 'Notifications' && unreadCount > 0 ? (
              <span
                className="font-mono-data rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-ink)]"
                aria-label={`${unreadCount} unread notifications`}
              >
                {unreadCount}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
        <div className="px-2 pb-2">
          <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">{user?.name}</p>
          <p className="truncate text-[12px] text-[var(--ink-muted)]">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.5} aria-hidden="true" />
          <span>Sign out</span>
        </button>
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
      <aside className="hidden w-[248px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] lg:sticky lg:top-0 lg:block lg:h-dvh">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            className="fixed inset-0 bg-black/30"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-[264px] max-w-[85vw] border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="rounded-lg p-2 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Menu className="h-5 w-5" strokeWidth={1.6} />
          </button>
          <NavLink to="/" className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
            <BrandMark className="h-4.5 w-4.5 text-[var(--accent)]" />
            <span>ClaimGuard</span>
          </NavLink>
          <NavLink
            to="/notifications"
            aria-label={`Notifications (${unreadCount} unread)`}
            className="relative rounded-lg p-2 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <Bell className="h-5 w-5" strokeWidth={1.6} />
            {unreadCount > 0 ? (
              <span className="font-mono-data absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded bg-[var(--accent)] px-1 text-[10px] font-medium text-white ring-2 ring-[var(--bg-surface)]">
                {unreadCount}
              </span>
            ) : null}
          </NavLink>
        </header>

        {user?.is_demo ? (
          <div
            role="status"
            className="border-b border-[var(--soon-border)] bg-[var(--soon-bg)] px-4 py-2 text-[13px] text-[var(--soon-ink)] sm:px-6 lg:px-8"
          >
            Demo mode — viewing isolated, fictional sample data. Changes here do not affect any real account.
          </div>
        ) : null}

        <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
