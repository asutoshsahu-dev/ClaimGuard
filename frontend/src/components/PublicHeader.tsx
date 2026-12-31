import { useEffect, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Menu, X } from './icons'
import { BrandMark } from './ui'

const PUBLIC_LINKS = [
  { to: '/login', label: 'Sign in' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/terms', label: 'Terms' },
]

export function PublicHeader() {
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="mx-auto flex h-16 w-full max-w-[92%] items-center justify-between lg:max-w-[75rem]">
        <Link
          to="/login"
          className="inline-flex items-center gap-2.5 text-[1rem] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-[2px] bg-[var(--accent)] text-[var(--brand-mark-ink)]">
            <BrandMark className="h-4 w-4" />
          </span>
          <span>ClaimGuard</span>
        </Link>

        <nav aria-label="Public navigation" className="hidden items-center gap-6 sm:flex">
          {PUBLIC_LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) =>
                `text-[0.875rem] ${
                  isActive
                    ? 'font-semibold text-[var(--ink-primary)] underline'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline'
                }`
              }
            >
              {link.label}
            </NavLink>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-controls="public-mobile-menu"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex h-11 w-11 items-center justify-center border border-[var(--border-subtle)] text-[var(--ink-primary)] sm:hidden cursor-pointer"
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {menuOpen ? (
        <nav
          id="public-mobile-menu"
          aria-label="Mobile navigation"
          className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:hidden"
        >
          <ul className="space-y-1">
            {PUBLIC_LINKS.map((link) => (
              <li key={link.to}>
                <NavLink
                  to={link.to}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex h-11 items-center px-3 text-[0.9375rem] ${
                      isActive
                        ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--ink-primary)]'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                    }`
                  }
                >
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </header>
  )
}
