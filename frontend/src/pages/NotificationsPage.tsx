import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, CheckCheck } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { NotificationItem, NotificationPreferences } from '../api/types'
import {
  Button,
  Card,
  EmptyState,
  NoticeBanner,
  PageHeader,
  SkeletonRows,
  Tag,
} from '../components/ui'
import { formatDateTime } from '../lib/format'

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([])
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [list, p] = await Promise.all([api.listNotifications(), api.getPreferences()])
      setItems(list)
      setPrefs(p)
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
    try {
      await api.markAllNotificationsRead()
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark notifications read.')
    }
  }

  const handleToggleEmail = async () => {
    if (!prefs) return
    try {
      setPrefs(
        await api.updatePreferences({
          email_notifications_enabled: !prefs.email_notifications_enabled,
        }),
      )
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save preference.')
    }
  }

  const unread = items.filter((n) => !n.is_read).length

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        subtitle="Deadline reminders generated idempotently for your active purchases, warranties, and plans."
        actions={
          unread > 0 ? (
            <Button variant="secondary" onClick={handleReadAll}>
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              <span>Mark all read</span>
            </Button>
          ) : undefined
        }
      />

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      {prefs ? (
        <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[14px] font-medium text-[var(--ink-primary)]">Email reminders</p>
            <p className="text-[12px] text-[var(--ink-muted)]">
              {prefs.email_provider_configured
                ? `Timezone: ${prefs.timezone}`
                : 'Email provider is not configured on this server. In-app reminders remain active.'}
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[var(--ink-primary)]">
            <input
              type="checkbox"
              checked={prefs.email_notifications_enabled}
              onChange={handleToggleEmail}
              className="h-4 w-4 rounded accent-[var(--accent)]"
            />
            <span>Enabled</span>
          </label>
        </Card>
      ) : null}

      {loading ? (
        <SkeletonRows count={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-8 w-8" strokeWidth={1.3} />}
          title="No notifications yet"
          description="Upcoming return windows, warranties within 15 days, and trials within 72 hours will appear here."
        />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-[var(--border-subtle)]" role="list">
            {items.map((n) => (
              <li
                key={n.id}
                className={`flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between ${
                  n.is_read ? 'bg-[var(--bg-surface)]' : 'bg-[var(--accent-soft)]/45'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-medium text-[var(--ink-primary)]">
                      {n.title}
                    </span>
                    {!n.is_read ? <Tag tone="accent">Unread</Tag> : null}
                    <Tag>{n.target_type}</Tag>
                  </div>
                  <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">{n.message}</p>
                  <p className="font-mono-data mt-1 text-[12px] text-[var(--ink-muted)]">
                    {formatDateTime(n.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    to={n.action_url}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    Open
                  </Link>
                  {!n.is_read ? (
                    <Button size="sm" variant="ghost" onClick={() => void handleRead(n.id)}>
                      Mark read
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
