import type {
  AIConversationDetail,
  AIConversationSummary,
  AIMessageItem,
  AskResponse,
  AuthResponse,
  ClaimPack,
  CoverageInput,
  DashboardBootstrap,
  DashboardSummary,
  DocumentExtractionResponse,
  DocumentRecord,
  InsightsOverview,
  InsightsSpending,
  InsightsWarranties,
  Item,
  ItemInput,
  NotificationItem,
  NotificationPreferences,
  PaginatedItems,
  ParseInvoiceResult,
  ProtectionOverview,
  ReturnEntry,
  SavedWarrantyClaim,
  SearchResponse,
  Subscription,
  SubscriptionAnalysis,
  SubscriptionInput,
  TimelineEvent,
  User,
  WarrantyCoverage,
  WarrantyListEntry,
} from './types'

const TOKEN_KEY = 'claimguard_access_token'
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
const JSON_TIMEOUT_MS = 30_000
const UPLOAD_TIMEOUT_MS = 60_000

const _getCache = new Map<string, { data: unknown; fetchedAt: number }>()
const _inflightGets = new Map<string, Promise<unknown>>()
let _inflightRefresh: Promise<boolean> | null = null

export function clearApiCache(): void {
  _getCache.clear()
  _inflightGets.clear()
}

export function peekApiCache<T>(path: string): T | null {
  const token = getStoredToken()
  if (!token) return null
  const entry = _getCache.get(`${token}::${path}`)
  return entry ? (entry.data as T) : null
}

export function seedApiCache(path: string, data: unknown): void {
  const token = getStoredToken()
  if (!token) return
  _getCache.set(`${token}::${path}`, { data, fetchedAt: Date.now() })
}

export function isApiCacheFresh(path: string, maxAgeMs: number): boolean {
  const token = getStoredToken()
  if (!token) return false
  const entry = _getCache.get(`${token}::${path}`)
  return Boolean(entry && Date.now() - entry.fetchedAt < maxAgeMs)
}

export class ApiError extends Error {
  status: number
  code: string
  details?: Array<{ field?: string; message?: string }>

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Array<{ field?: string; message?: string }>,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string | null): void {
  clearApiCache()
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore storage errors
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, {
      ...options,
      credentials: options.credentials ?? 'same-origin',
      signal: options.signal ?? controller.signal,
    })
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new ApiError(408, 'TIMEOUT', 'The request timed out. Please try again.')
    }
    throw err
  } finally {
    globalThis.clearTimeout(timer)
  }
}

async function tryRefreshAccessToken(): Promise<boolean> {
  if (import.meta.env.MODE === 'test') return false
  if (_inflightRefresh) return _inflightRefresh
  _inflightRefresh = (async () => {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE}/api/v1/auth/refresh`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify({}),
        },
        10_000,
      )
      if (!res.ok) return false
      const payload = (await res.json()) as AuthResponse
      if (!payload.access_token) return false
      setStoredToken(payload.access_token)
      return true
    } catch {
      return false
    } finally {
      _inflightRefresh = null
    }
  })()
  return _inflightRefresh
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  allowRefresh = true,
): Promise<T> {
  const token = getStoredToken()
  const method = (options.method || 'GET').toUpperCase()
  const isGet = method === 'GET'
  const cacheKey = isGet && token ? `${token}::${path}` : null

  if (!isGet) {
    clearApiCache()
  } else if (cacheKey) {
    const inflight = _inflightGets.get(cacheKey)
    if (inflight) {
      return inflight as Promise<T>
    }
  }

  const run = async (): Promise<T> => {
    const maxAttempts = isGet ? 3 : 1
    let lastError: unknown = null

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const activeToken = getStoredToken()
      const headers = new Headers(options.headers)
      if (activeToken) headers.set('Authorization', `Bearer ${activeToken}`)
      if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json')
      }

      try {
        const res = await fetchWithTimeout(
          `${API_BASE}/api/v1${path}`,
          { ...options, headers },
          JSON_TIMEOUT_MS,
        )

        if (
          res.status === 401 &&
          allowRefresh &&
          !path.startsWith('/auth/login') &&
          !path.startsWith('/auth/refresh') &&
          !path.startsWith('/auth/register')
        ) {
          const refreshed = await tryRefreshAccessToken()
          if (refreshed) {
            return request<T>(path, options, false)
          }
        }

        if (isGet && [502, 503, 504].includes(res.status) && attempt < maxAttempts - 1) {
          await delay(250 * 2 ** attempt)
          continue
        }

        if (res.status === 204) return undefined as T

        const contentType = res.headers.get('content-type') || ''
        const isJson = contentType.includes('application/json')
        const payload = isJson ? await res.json() : null

        if (!res.ok) {
          const err = payload?.error
          throw new ApiError(
            res.status,
            err?.code || 'REQUEST_FAILED',
            err?.message || `Request failed with status ${res.status}`,
            err?.details,
          )
        }
        if (cacheKey) {
          _getCache.set(cacheKey, { data: payload, fetchedAt: Date.now() })
        }
        return payload as T
      } catch (err) {
        lastError = err
        if (err instanceof ApiError) throw err
        if (isGet && attempt < maxAttempts - 1) {
          await delay(250 * 2 ** attempt)
          continue
        }
        throw new ApiError(
          0,
          'NETWORK_ERROR',
          'Could not reach the server. Check your connection and try again.',
        )
      }
    }
    throw lastError
  }

  if (cacheKey) {
    const promise = run().finally(() => {
      _inflightGets.delete(cacheKey)
    })
    _inflightGets.set(cacheKey, promise)
    return promise
  }

  return run()
}

async function uploadWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress?: (ratio: number) => void,
): Promise<T> {
  if (!onProgress || import.meta.env.MODE === 'test' || typeof XMLHttpRequest === 'undefined') {
    return request<T>(path, { method: 'POST', body: formData })
  }

  clearApiCache()
  const token = getStoredToken()
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}/api/v1${path}`)
    xhr.timeout = UPLOAD_TIMEOUT_MS
    xhr.withCredentials = true
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.max(0, Math.min(1, ev.loaded / ev.total)))
      }
    }
    xhr.upload.onload = () => {
      onProgress(1)
    }

    xhr.onerror = () => {
      reject(new ApiError(0, 'NETWORK_ERROR', 'Upload failed. Please check your connection and try again.'))
    }
    xhr.ontimeout = () => {
      reject(new ApiError(408, 'TIMEOUT', 'Upload timed out. Please try again.'))
    }
    xhr.onload = () => {
      const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase()
      const isJson = contentType.includes('application/json')
      let payload: unknown = null
      if (isJson && xhr.responseText) {
        try {
          payload = JSON.parse(xhr.responseText)
        } catch {
          payload = null
        }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T)
        return
      }
      const err = (payload as { error?: { code?: string; message?: string; details?: Array<{ field?: string; message?: string }> } } | null)?.error
      reject(
        new ApiError(
          xhr.status,
          err?.code || 'REQUEST_FAILED',
          err?.message || `Request failed with status ${xhr.status}`,
          err?.details,
        ),
      )
    }
    xhr.send(formData)
  })
}

export const api = {
  // Platform
  features: () => request<Record<string, boolean>>('/features'),

  // Auth
  register: (body: { name: string; email: string; password: string; timezone?: string; website?: string }) =>
    request<AuthResponse>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body: { email: string; password: string; website?: string }) =>
    request<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  verifyTwoFactorLogin: (body: { mfa_token: string; code: string }) =>
    request<AuthResponse>('/auth/2fa/verify-login', { method: 'POST', body: JSON.stringify(body) }),
  forgotPassword: (body: { email: string; website?: string }) =>
    request<{ message: string }>('/auth/forgot-password', { method: 'POST', body: JSON.stringify(body) }),
  resetPassword: (body: { token: string; new_password: string }) =>
    request<{ message: string }>('/auth/reset-password', { method: 'POST', body: JSON.stringify(body) }),
  verifyEmail: (body: { token: string }) =>
    request<{ message: string }>('/auth/verify-email', { method: 'POST', body: JSON.stringify(body) }),
  resendVerification: () =>
    request<{ message: string }>('/auth/resend-verification', { method: 'POST' }),
  setupTwoFactor: () =>
    request<{ secret: string; otpauth_uri: string }>('/auth/2fa/setup', { method: 'POST' }),
  enableTwoFactor: (body: { code: string }) =>
    request<{ enabled: boolean; recovery_codes: string[] }>('/auth/2fa/enable', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  disableTwoFactor: (body: { code: string }) =>
    request<{ message: string }>('/auth/2fa/disable', { method: 'POST', body: JSON.stringify(body) }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  me: () => request<User>('/auth/me'),
  updateMe: (body: {
    name?: string
    timezone?: string
    default_currency?: string
    in_app_notifications_enabled?: boolean
    email_notifications_enabled?: boolean
    reminder_days_json?: number[]
  }) => request<User>('/auth/me', { method: 'PATCH', body: JSON.stringify(body) }),
  changePassword: (body: { current_password: string; new_password: string }) =>
    request<void>('/auth/change-password', { method: 'POST', body: JSON.stringify(body) }),
  exportMyData: async (format: 'json' | 'csv') => {
    const token = getStoredToken()
    const res = await fetchWithTimeout(
      `${API_BASE}/api/v1/auth/me/export?format=${format}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
      JSON_TIMEOUT_MS,
    )
    if (!res.ok) throw new ApiError(res.status, 'EXPORT_FAILED', 'Could not export account data.')
    const disposition = res.headers.get('content-disposition') || ''
    const match = /filename="([^"]+)"/i.exec(disposition)
    const filename = match ? match[1] : `claimguard-export.${format}`
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  },
  clearMyData: () => request<void>('/auth/me/clear-data', { method: 'POST' }),
  deleteMe: () => request<void>('/auth/me', { method: 'DELETE' }),

  // Dashboard & Timeline
  summary: () => request<DashboardSummary>('/dashboard/summary'),
  dashboardBootstrap: async () => {
    const data = await request<DashboardBootstrap>('/dashboard/bootstrap')
    seedApiCache('/dashboard/summary', data.summary)
    seedApiCache('/timeline', data.timeline)
    seedApiCache('/subscriptions', data.subscriptions)
    seedApiCache('/items?page_size=4', {
      data: data.recent_items,
      page: 1,
      page_size: 4,
      total: data.summary.total_purchases,
      total_pages: Math.max(1, Math.ceil(data.summary.total_purchases / 4)),
    })
    return data
  },
  protectionOverview: () => request<ProtectionOverview>('/dashboard/protection-overview'),
  timeline: (params?: { includeExpired?: boolean; eventType?: string }) => {
    const qs = new URLSearchParams()
    if (params?.includeExpired === false) qs.set('include_expired', 'false')
    if (params?.eventType) qs.set('event_type', params.eventType)
    const q = qs.toString()
    return request<TimelineEvent[]>(`/timeline${q ? `?${q}` : ''}`)
  },

  // Purchases
  listItems: (params?: { q?: string; category?: string; includeArchived?: boolean; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams()
    if (params?.q) qs.set('q', params.q)
    if (params?.category) qs.set('category', params.category)
    if (params?.includeArchived) qs.set('include_archived', 'true')
    if (params?.page) qs.set('page', String(params.page))
    if (params?.pageSize) qs.set('page_size', String(params.pageSize))
    const q = qs.toString()
    return request<PaginatedItems>(`/items${q ? `?${q}` : ''}`)
  },
  getItem: (id: string) => request<Item>(`/items/${id}`),
  createItem: (body: ItemInput, idempotencyKey?: string) =>
    request<Item>('/items', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(body),
    }),
  updateItem: (id: string, body: Partial<ItemInput> & { archived?: boolean }) =>
    request<Item>(`/items/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteItem: (id: string) => request<void>(`/items/${id}`, { method: 'DELETE' }),

  // Coverages
  addCoverage: (itemId: string, body: CoverageInput) =>
    request<WarrantyCoverage>(`/items/${itemId}/coverages`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCoverage: (coverageId: string, body: Partial<CoverageInput>) =>
    request<WarrantyCoverage>(`/coverages/${coverageId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteCoverage: (coverageId: string) =>
    request<void>(`/coverages/${coverageId}`, { method: 'DELETE' }),

  // Claim Pack
  claimPack: (itemId: string, coverageId?: string) => {
    const q = coverageId ? `?coverage_id=${encodeURIComponent(coverageId)}` : ''
    return request<ClaimPack>(`/items/${itemId}/claim-pack${q}`)
  },

  // Subscriptions
  listSubscriptions: () => request<Subscription[]>('/subscriptions'),
  createSubscription: (body: SubscriptionInput) =>
    request<Subscription>('/subscriptions', { method: 'POST', body: JSON.stringify(body) }),
  updateSubscription: (id: string, body: Partial<SubscriptionInput>) =>
    request<Subscription>(`/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  cancelSubscription: (id: string) =>
    request<Subscription>(`/subscriptions/${id}/cancel`, { method: 'POST' }),
  deleteSubscription: (id: string) => request<void>(`/subscriptions/${id}`, { method: 'DELETE' }),

  // Documents & Parsing
  listDocuments: (q?: string, status?: string, documentType?: string) => {
    const qs = new URLSearchParams()
    if (q) qs.set('q', q)
    if (status) qs.set('status', status)
    if (documentType) qs.set('document_type', documentType)
    const s = qs.toString()
    return request<DocumentRecord[]>(`/documents${s ? `?${s}` : ''}`)
  },
  uploadDocument: (file: File, itemId?: string, onProgress?: (ratio: number) => void) => {
    const fd = new FormData()
    fd.append('file', file)
    if (itemId) fd.append('item_id', itemId)
    return uploadWithProgress<DocumentRecord>('/documents', fd, onProgress)
  },
  parseInvoiceFile: (file: File, onProgress?: (ratio: number) => void) => {
    const fd = new FormData()
    fd.append('file', file)
    return uploadWithProgress<ParseInvoiceResult>('/parse-invoice', fd, onProgress)
  },
  parseInvoiceText: (text: string, filename = 'pasted-order.txt') =>
    request<ParseInvoiceResult>('/parse-invoice-text', {
      method: 'POST',
      body: JSON.stringify({ text, filename }),
    }),
  getExtraction: (docId: string) =>
    request<DocumentExtractionResponse>(`/documents/${docId}/extraction`),
  confirmExtraction: (docId: string, body: ItemInput) =>
    request<Item>(`/documents/${docId}/confirm-extraction`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  reprocessDocument: (docId: string) =>
    request<DocumentRecord>(`/documents/${docId}/process`, { method: 'POST' }),
  deleteDocument: (docId: string) =>
    request<void>(`/documents/${docId}`, { method: 'DELETE' }),
  fetchDocumentPreview: async (
    docId: string,
  ): Promise<{ blob: Blob | null; text: string | null; contentType: string }> => {
    const token = getStoredToken()
    const res = await fetchWithTimeout(
      `${API_BASE}/api/v1/documents/${docId}/preview`,
      { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
      JSON_TIMEOUT_MS,
    )
    if (!res.ok) throw new ApiError(res.status, 'PREVIEW_FAILED', 'Could not load document preview.')
    const contentType = (res.headers.get('content-type') || 'application/octet-stream').toLowerCase()
    if (contentType.startsWith('text/')) {
      return { blob: null, text: await res.text(), contentType }
    }
    const blob = await res.blob()
    return { blob, text: null, contentType: contentType || blob.type || 'application/octet-stream' }
  },
  downloadDocument: async (doc: DocumentRecord) => {
    const token = getStoredToken()
    const res = await fetchWithTimeout(
      `${API_BASE}/api/v1/documents/${doc.id}/download`,
      { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
      JSON_TIMEOUT_MS,
    )
    if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD_FAILED', 'Could not download file.')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = doc.original_filename
    a.click()
    URL.revokeObjectURL(url)
  },

  // Notifications
  listNotifications: (unreadOnly = false) =>
    request<NotificationItem[]>(`/notifications${unreadOnly ? '?unread_only=true' : ''}`),
  markNotificationRead: (id: string) =>
    request<NotificationItem>(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () =>
    request<{ updated: number }>('/notifications/read-all', { method: 'POST' }),
  getPreferences: () => request<NotificationPreferences>('/notification-preferences'),

  // Search & RAG
  search: (q: string) => request<SearchResponse>(`/search?q=${encodeURIComponent(q)}`),
  askAssistant: (question: string, documentId?: string) =>
    request<AskResponse>('/assistant/ask', {
      method: 'POST',
      body: JSON.stringify({ question, document_id: documentId || null }),
    }),

  // Returns & Warranties overview
  listWarranties: (status?: string) =>
    request<WarrantyListEntry[]>(`/warranties${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  listReturns: () => request<ReturnEntry[]>('/returns'),
  updateReturn: (
    itemId: string,
    body: { return_status?: string; return_instructions?: string | null; return_deadline_date?: string | null },
  ) =>
    request<{ item_id: string; return_status: string; return_instructions: string | null; days_remaining: number | null }>(
      `/returns/${itemId}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  // Document metadata
  updateDocument: (
    docId: string,
    body: {
      original_filename?: string
      document_type?: string
      item_id?: string | null
      notes?: string | null
      processing_status?: 'completed' | 'needs_review'
    },
  ) =>
    request<DocumentRecord>(`/documents/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // AI Copilot & intelligence
  listConversations: () => request<AIConversationSummary[]>('/ai/conversations'),
  getConversation: (id: string) => request<AIConversationDetail>(`/ai/conversations/${id}`),
  deleteConversation: (id: string) => request<void>(`/ai/conversations/${id}`, { method: 'DELETE' }),
  copilotChat: (message: string, conversationId?: string | null) =>
    request<{ conversation_id: string; conversation_title: string; message: AIMessageItem }>(
      '/ai/assistant/chat',
      { method: 'POST', body: JSON.stringify({ message, conversation_id: conversationId || null }) },
    ),
  generateWarrantyClaim: (body: {
    item_id: string
    coverage_id?: string | null
    issue_description: string
    requested_resolution: string
  }) =>
    request<SavedWarrantyClaim>('/ai/warranty/generate-claim', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  analyzeSubscriptions: () =>
    request<SubscriptionAnalysis>('/ai/subscription/analyze', { method: 'POST' }),

  // Insights
  insightsOverview: () => request<InsightsOverview>('/insights/overview'),
  insightsSpending: () => request<InsightsSpending>('/insights/spending'),
  insightsWarranties: () => request<InsightsWarranties>('/insights/warranties'),
}
