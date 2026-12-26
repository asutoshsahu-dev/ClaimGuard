import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowUp, History, Loader2, MessageSquare, Plus, Trash2, X } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { AIConversationSummary, AIMessageItem } from '../api/types'
import {
  Button,
  Card,
  ConfirmDialog,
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
  const [historyOpen, setHistoryOpen] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' })
  }, [messages.length, sending])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [draft])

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
          'Which warranties expire in the next 30 days?',
          'Summarize my upcoming subscription renewals.',
          'How do I track a return deadline?',
        ]

  useEffect(() => {
    const prefill = params.get('q')
    if (prefill) {
      setDraft(prefill)
      setParams({}, { replace: true })
    }
  }, [params, setParams])

  useEffect(() => {
    if (!historyOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setHistoryOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [historyOpen])

  const startNewChat = () => {
    setActiveId(null)
    setMessages([])
    setDraft('')
    setError(null)
    setHistoryOpen(false)
    textareaRef.current?.focus()
  }

  const openConversation = async (id: string) => {
    setError(null)
    try {
      const detail = await api.getConversation(id)
      setActiveId(detail.id)
      setMessages(detail.messages)
      setHistoryOpen(false)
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

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSend()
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

  const historyPanelContent = (
    <div className="flex h-full flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:pt-0 lg:pb-0">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] p-3">
        <Button variant="secondary" size="sm" onClick={startNewChat} className="w-full">
          <Plus className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
          <span>New chat</span>
        </Button>
        <button
          type="button"
          onClick={() => setHistoryOpen(false)}
          aria-label="Close history drawer"
          className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={1.7} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2">
        {conversations.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-4 text-center">
            <p className="text-[12px] text-[var(--ink-muted)]">No saved chats yet.</p>
          </div>
        ) : (
          <ul className="space-y-1" role="list">
            {conversations.map((c) => (
              <li
                key={c.id}
                className={`group flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 transition-colors duration-150 ${
                  activeId === c.id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void openConversation(c.id)}
                  className={`min-w-0 flex-1 truncate text-left text-[13px] cursor-pointer ${
                    activeId === c.id
                      ? 'font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] group-hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {c.title}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(c)}
                  aria-label={`Delete conversation ${c.title}`}
                  className="rounded p-1 text-[var(--ink-muted)] opacity-100 transition-opacity duration-150 hover:text-[var(--crit-ink)] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex h-[calc(100dvh-88px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-h-[380px] flex-col gap-3 sm:gap-4 lg:h-[calc(100dvh-48px)] lg:min-h-[520px]">
      <PageHeader
        title="AI Assistant"
        subtitle="Ask about your purchases, warranties, renewals, and documents."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setHistoryOpen(true)}
            className="lg:hidden"
          >
            <History className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>History</span>
          </Button>
        }
      />

      {error ? <NoticeBanner tone="danger">{error}</NoticeBanner> : null}

      <div className="flex min-h-0 flex-1 gap-4">
        {/* Desktop full-height History panel */}
        <aside
          aria-label="Conversation history"
          className="hidden h-full w-[240px] shrink-0 lg:block"
        >
          <Card className="h-full overflow-hidden">{historyPanelContent}</Card>
        </aside>

        {/* Mobile collapsible History drawer */}
        {historyOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <button
              type="button"
              aria-label="Close history overlay"
              className="fixed inset-0 bg-black/35"
              onClick={() => setHistoryOpen(false)}
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Conversation history drawer"
              className="cg-drawer-left relative z-10 h-full w-[272px] max-w-[85vw] border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-[env(safe-area-inset-left)] shadow-2xl"
            >
              {historyPanelContent}
            </aside>
          </div>
        ) : null}

        {/* Full-height chat card */}
        <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex-1 min-h-0 space-y-4 overflow-y-auto scroll-smooth p-3.5 sm:p-5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-6 text-center">
                <MessageSquare
                  className="h-8 w-8 text-[var(--ink-muted)]"
                  strokeWidth={1.4}
                  aria-hidden="true"
                />
                <h2 className="mt-3 text-[16px] font-medium text-[var(--ink-primary)]">
                  Ask ClaimGuard
                </h2>
                <p className="mt-1 max-w-md text-[13px] text-[var(--ink-secondary)]">
                  Answers are based only on your saved records and uploaded documents.
                </p>
                <div className="mt-6 grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {suggestedPrompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSend(undefined, p)}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3 text-left text-[13px] text-[var(--ink-primary)] transition-[transform,border-color,background-color] duration-150 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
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
                    className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed sm:max-w-[85%] sm:px-4 sm:py-3 ${
                      m.role === 'user'
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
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
            <div ref={messagesEndRef} />
          </div>

          {/* Unified rounded input bar anchored at the bottom */}
          <form onSubmit={handleSend} className="shrink-0 bg-[var(--bg-surface)] p-3 pt-2 sm:p-4 sm:pt-2">
            <div className="flex items-end gap-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-input)] py-1.5 pl-3.5 pr-1.5 transition-colors duration-150 focus-within:border-[var(--accent)] sm:py-2 sm:pl-4 sm:pr-2">
              <textarea
                ref={textareaRef}
                rows={1}
                aria-label="Message ClaimGuard AI Assistant"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about warranties, return dates, invoices, or subscriptions"
                className="max-h-[140px] flex-1 resize-none bg-transparent py-1.5 text-[14px] leading-snug text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || draft.trim().length < 2}
                aria-label="Send message"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer sm:h-8 sm:w-8"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                )}
              </button>
            </div>
            <p className="mt-1.5 hidden px-1 text-center text-[11px] text-[var(--ink-muted)] sm:block">
              Press Enter to send · Shift+Enter for a new line
            </p>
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
