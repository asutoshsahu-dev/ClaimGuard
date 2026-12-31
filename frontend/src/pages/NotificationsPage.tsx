import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, CheckCheck, Settings } from '../components/icons'
import { api, ApiError } from '../api/client'
import type { NotificationItem } from '../api/types'
import {
  Button,
  Card,
  EmptyState,
  NoticeBanner,
  PageHeader,
  SkeletonRows,
} from '../components/ui'
import { formatDateTime, formatRelativeTime } from '../lib/format'

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([])
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const [loading, setLoading] = useState(true)
  const [markingAll, setMarkingAll] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setItems(await api.listNotifications())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load notifications.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleRead = async (id: string) => {
    try {
      const updated = await api.markNotificationRead(id)
      setItems((prev) => prev.map((n) => (n.id === id ? updated : n)))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update notification.')
    }
  }

  const handleReadAll = async () => {
    setMarkingAll(true)
    try {
      await api.markAllNotificationsRead()
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark notifications read.')
    } finally {
      setMarkingAll(false)
    }
  }

  const unreadCount = items.filter((n) => !n.is_read).length
  const visibleItems = filter === 'unread' ? items.filter((n) => !n.is_read) : items

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        subtitle="Upcoming return deadlines, warranty expirations, and trial renewals."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              loading={markingAll}
              disabled={unreadCount === 0}
              onClick={handleReadAll}
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mark all as read</span>
            </Button>
            <Link
              to="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] px-2.5 text-[0.8125rem] font-medium text-[var(--ink-secondary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <Settings className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span>Preferences</span>
            </Link>
          </>
        }
      />

      {/* Compact segmented filter */}
      <div
        className="inline-flex rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
        role="tablist"
        aria-label="Filter notifications"
      >
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          onClick={() => setFilter('all')}
          className={`rounded-[2px] px-3.5 py-1.5 text-[0.8125rem] font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ${
            filter === 'all'
              ? 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
              : 'border border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
          }`}
        >
          All
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          onClick={() => setFilter('unread')}
          className={`rounded-[2px] px-3.5 py-1.5 text-[0.8125rem] font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ${
            filter === 'unread'
              ? 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
              : 'border border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
          }`}
        >
          {unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread'}
        </button>
      </div>

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {loading ? (
        <SkeletonRows count={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-8 w-8" strokeWidth={1.3} />}
          title="No notifications yet"
          description="Upcoming return windows, warranties within 15 days, and trials within 72 hours will appear here."
        />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon={<CheckCheck className="h-8 w-8" strokeWidth={1.3} />}
          title="No unread notifications"
          description="You're all caught up."
        />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-[var(--border-subtle)]" role="list">
            {visibleItems.map((n) => (
              <li
                key={n.id}
                className={`group flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 sm:flex-row sm:items-start sm:justify-between ${
                  n.is_read
                    ? 'bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]/60'
                    : 'bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`mt-2 h-2 w-2 shrink-0 rounded-[2px] ${
                      n.is_read ? 'bg-transparent' : 'bg-[var(--accent)]'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 sm:justify-start">
                      <span
                        className={`text-[0.875rem] text-[var(--ink-primary)] ${
                          n.is_read ? 'font-normal' : 'font-medium'
                        }`}
                      >
                        {n.title}
                      </span>
                      <span
                        title={formatDateTime(n.created_at)}
                        className="font-mono-data shrink-0 text-[0.6875rem] text-[var(--ink-muted)]"
                      >
                        {formatRelativeTime(n.created_at)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-secondary)]">{n.message}</p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:pl-0">
                  {!n.is_read ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleRead(n.id)}
                      className="opacity-100 transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100"
                    >
                      Mark read
                    </Button>
                  ) : null}
                  <Link
                    to={n.action_url}
                    className="inline-flex h-8 items-center rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[0.75rem] font-medium text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)]"
                  >
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
