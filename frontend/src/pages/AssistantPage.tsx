import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MessageSquare, Plus, Send, Trash2 } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { AIConversationSummary, AIMessageItem } from '../api/types'
import {
  Button,
  Card,
  ConfirmDialog,
  Input,
  NoticeBanner,
  PageHeader,
  Tag,
} from '../components/ui'

export function AssistantPage() {
  const [params, setParams] = useSearchParams()
  const [conversations, setConversations] = useState<AIConversationSummary[]>([])
  const [hasDocs, setHasDocs] = useState(false)
  const [hasPurchases, setHasPurchases] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<AIMessageItem[]>([])
  const [draft, setDraft] = useState(params.get('q') || '')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AIConversationSummary | null>(null)

  const loadConversations = useCallback(async () => {
    try {
      setConversations(await api.listConversations())
    } catch {
      // non-fatal
    }
  }, [])

  useEffect(() => {
    void loadConversations()
    api
      .summary()
      .then((s) => {
        setHasDocs(s.total_documents > 0)
        setHasPurchases(s.total_purchases > 0)
      })
      .catch(() => {})
  }, [loadConversations])

  const suggestedPrompts = hasDocs
    ? [
        'What should I take care of this week?',
        'Which warranties expire in the next 30 days?',
        'Find details from my uploaded invoices.',
        'Summarize my upcoming subscription renewals.',
      ]
    : hasPurchases
      ? [
          'What should I take care of this week?',
          'Which warranties expire in the next 30 days?',
          'Which purchases are missing documents?',
          'Summarize my upcoming subscription renewals.',
        ]
      : [
          'What should I take care of this week?',
          'Summarize my upcoming subscription renewals.',
        ]

  useEffect(() => {
    const prefill = params.get('q')
    if (prefill) {
      setDraft(prefill)
      setParams({}, { replace: true })
    }
  }, [params, setParams])

  const openConversation = async (id: string) => {
    setError(null)
    try {
      const detail = await api.getConversation(id)
      setActiveId(detail.id)
      setMessages(detail.messages)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load conversation.')
    }
  }

  const handleSend = async (e?: FormEvent, overrideText?: string) => {
    if (e) e.preventDefault()
    const text = (overrideText ?? draft).trim()
    if (text.length < 2 || sending) return
    setError(null)
    setSending(true)
    const tempUser: AIMessageItem = {
      id: `temp-${Date.now()}`,
      conversation_id: activeId || 'new',
      role: 'user',
      content: text,
      citations: [],
      insufficient_evidence: false,
      llm_used: false,
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, tempUser])
    setDraft('')
    try {
      const res = await api.copilotChat(text, activeId)
      setActiveId(res.conversation_id)
      setMessages((prev) => [...prev, res.message])
      await loadConversations()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Assistant request failed.')
      setMessages((prev) => prev.filter((m) => m.id !== tempUser.id))
      setDraft(text)
    } finally {
      setSending(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.deleteConversation(deleteTarget.id)
      if (activeId === deleteTarget.id) {
        setActiveId(null)
        setMessages([])
      }
      setDeleteTarget(null)
      await loadConversations()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete conversation.')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Assistant"
        subtitle="Ask grounded questions about your purchases, warranties, return windows, subscriptions, and uploaded documents."
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              setActiveId(null)
              setMessages([])
              setDraft('')
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New chat
          </Button>
        }
      />

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Conversation list */}
        <aside className="lg:col-span-3 space-y-2" aria-label="Conversation history">
          <h2 className="text-[13px] font-medium text-[var(--ink-secondary)]">History</h2>
          <Card className="overflow-hidden">
            {conversations.length === 0 ? (
              <p className="p-4 text-[12px] text-[var(--ink-muted)]">No saved chats yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]" role="list">
                {conversations.map((c) => (
                  <li
                    key={c.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                      activeId === c.id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void openConversation(c.id)}
                      className="min-w-0 flex-1 truncate text-left text-[13px] text-[var(--ink-primary)] cursor-pointer"
                    >
                      {c.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(c)}
                      aria-label={`Delete conversation ${c.title}`}
                      className="rounded p-1 text-[var(--ink-muted)] hover:text-[var(--crit-ink)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>

        {/* Active chat */}
        <Card className="flex min-h-[460px] flex-col lg:col-span-9 overflow-hidden">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-8 text-center">
                <MessageSquare className="h-8 w-8 text-[var(--ink-muted)]" strokeWidth={1.4} aria-hidden="true" />
                <h2 className="mt-3 text-[16px] font-medium text-[var(--ink-primary)]">
                  Ask ClaimGuard about your records
                </h2>
                <p className="mt-1 max-w-md text-[13px] text-[var(--ink-secondary)]">
                  Answers use only your authenticated data and uploaded documents. Off-topic tasks and prompt overrides are blocked.
                </p>
                <div className="mt-5 grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                  {suggestedPrompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => void handleSend(undefined, p)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-left text-[13px] text-[var(--ink-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-[13px] leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    }`}
                  >
                    <p className="whitespace-pre-line">{m.content}</p>
                    {m.role === 'assistant' ? (
                      <div className="mt-2.5 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          <Tag tone={m.insufficient_evidence ? 'warn' : 'accent'}>
                            {m.insufficient_evidence ? 'Insufficient evidence' : 'Grounded'}
                          </Tag>
                        </div>
                        {m.citations.length > 0 ? (
                          <div className="space-y-1.5">
                            {m.citations.map((c, idx) => (
                              <div
                                key={idx}
                                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-[12px]"
                              >
                                <span className="font-medium text-[var(--ink-primary)]">
                                  {c.document_name}
                                </span>
                                {c.page_number ? (
                                  <span className="font-mono-data ml-1.5 text-[var(--ink-muted)]">
                                    p.{c.page_number}
                                  </span>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleSend}
            className="flex gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <Input
              aria-label="Message ClaimGuard AI Assistant"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about warranties, return dates, invoices, or subscriptions"
            />
            <Button type="submit" loading={sending} aria-label="Send message">
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        </Card>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete conversation?"
        description={`Remove "${deleteTarget?.title ?? ''}" from your assistant history.`}
        confirmLabel="Delete"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
