export type UrgencyLevel = 'CRITICAL' | 'SOON' | 'SAFE' | 'EXPIRED'
export type DateBasis = 'purchase_date' | 'delivery_date' | 'activation_date' | 'manual'
export type ReturnPolicyType = 'return' | 'replacement' | 'exchange' | 'unknown'
export type CoverageSourceType = 'document' | 'user_entered' | 'manufacturer_confirmed'
export type CoverageStatus = 'active' | 'expiring_soon' | 'expired' | 'claimed' | 'void'
export type BillingCycle = 'trial' | 'monthly' | 'quarterly' | 'yearly' | 'custom' | 'other'
export type SubscriptionStatus = 'trial_active' | 'paid_active' | 'cancelled' | 'inactive'

export interface User {
  id: string
  name: string
  email: string
  timezone: string
  default_currency?: string
  in_app_notifications_enabled?: boolean
  email_notifications_enabled: boolean
  reminder_days_json: number[]
  created_at: string
}

export interface AuthResponse {
  access_token: string
  refresh_token?: string | null
  token_type: string
  expires_in: number
  user: User
}

export interface WarrantyCoverage {
  id: string
  item_id: string
  part_name: string
  provider?: string | null
  coverage_type?: string
  exclusions?: string | null
  claim_contact?: string | null
  coverage_start_date: string
  duration_months: number | null
  expires_on: string
  source_type: CoverageSourceType
  source_excerpt: string | null
  coverage_notes: string | null
  status: CoverageStatus
  days_remaining: number
  computed_status: string
  created_at: string
  updated_at: string
}

export interface CoverageInput {
  part_name: string
  provider?: string | null
  coverage_type?: string
  exclusions?: string | null
  claim_contact?: string | null
  coverage_start_date: string
  duration_months?: number | null
  expires_on?: string | null
  source_type?: CoverageSourceType
  source_excerpt?: string | null
  coverage_notes?: string | null
  status?: CoverageStatus
}

export interface Item {
  id: string
  name: string
  brand: string | null
  merchant: string | null
  category: string | null
  purchase_date: string
  date_basis: DateBasis
  return_deadline_date: string | null
  return_policy_type: ReturnPolicyType | null
  return_policy_source: string | null
  price_paise: number | null
  currency: string
  serial_number: string | null
  invoice_number: string | null
  notes: string | null
  document_id: string | null
  archived_at: string | null
  coverages: WarrantyCoverage[]
  created_at: string
  updated_at: string
}

export interface ItemInput {
  name: string
  brand?: string | null
  merchant?: string | null
  category?: string | null
  purchase_date: string
  date_basis?: DateBasis
  return_deadline_date?: string | null
  return_window_days?: number | null
  return_policy_type?: ReturnPolicyType | null
  return_policy_source?: string | null
  price_paise?: number | null
  currency?: string
  serial_number?: string | null
  invoice_number?: string | null
  notes?: string | null
  document_id?: string | null
  coverages?: CoverageInput[]
}

export interface PaginatedItems {
  data: Item[]
  page: number
  page_size: number
  total: number
  total_pages: number
}

export interface Subscription {
  id: string
  service_name: string
  payment_method: string
  billing_cycle: BillingCycle
  start_date: string | null
  trial_ends_at: string | null
  next_charge_at: string
  renewal_amount_paise: number
  currency: string
  cancel_url: string | null
  status: SubscriptionStatus
  notes: string | null
  hours_until_charge: number
  high_risk_trial: boolean
  urgency: UrgencyLevel
  created_at: string
  updated_at: string
}

export interface SubscriptionInput {
  service_name: string
  payment_method: string
  billing_cycle: BillingCycle
  start_date?: string | null
  trial_ends_at?: string | null
  next_charge_at: string
  renewal_amount_paise: number
  currency?: string
  cancel_url?: string | null
  status: SubscriptionStatus
  notes?: string | null
}

export interface ExtractedField {
  value: string | null
  confidence: number | null
  evidence: string | null
  page_number: number | null
}

export interface InvoiceExtraction {
  merchant: ExtractedField
  invoice_number: ExtractedField
  purchase_date: ExtractedField
  product_name: ExtractedField
  brand: ExtractedField
  category: ExtractedField
  total_amount: ExtractedField
  currency: ExtractedField
  serial_number: ExtractedField
  warranty_text: ExtractedField
  return_policy_text: ExtractedField
  warnings: string[]
}

export interface DocumentRecord {
  id: string
  item_id: string | null
  item_name: string | null
  original_filename: string
  mime_type: string
  file_size_bytes: number
  document_type: string
  classification_confidence: number | null
  classification_source: string
  sha256: string
  processing_status: string
  processing_error: string | null
  notes?: string | null
  uploaded_at: string
  processed_at: string | null
  duplicate_of_existing: boolean
  has_text: boolean
  has_extraction: boolean
  extraction_provider: string | null
  extraction_model: string | null
}

export interface DocumentExtractionResponse {
  document_id: string
  schema_version: string
  model_provider: string | null
  model_name: string | null
  extraction: InvoiceExtraction
  created_at: string
}

export interface ParseInvoiceResult {
  document: DocumentRecord
  extraction: DocumentExtractionResponse | null
}

export interface TimelineEvent {
  event_type: 'return' | 'warranty' | 'subscription'
  target_id: string
  item_id: string | null
  title: string
  subtitle: string
  deadline_date: string | null
  deadline_at: string | null
  days_remaining: number | null
  hours_remaining: number | null
  urgency: UrgencyLevel
  status: string
  source_label: string
  amount_paise: number | null
  action_url: string
}

export interface DashboardSummary {
  returns_closing_soon: number
  warranties_active: number
  trials_charging_soon: number
  trial_amount_at_risk_paise: number
  unread_notifications: number
  total_purchases: number
  total_documents: number
  onboarding: {
    has_purchase: boolean
    has_document: boolean
    has_warranty: boolean
    has_subscription: boolean
  }
  ai_status: {
    llm_enabled: boolean
    llm_provider: string
    embeddings_enabled: boolean
    ocr_available: boolean
    email_enabled: boolean
  }
}

export interface NotificationItem {
  id: string
  target_type: string
  target_id: string
  window_key: string
  title: string
  message: string
  is_read: boolean
  created_at: string
  action_url: string
}

export interface NotificationPreferences {
  email_notifications_enabled: boolean
  timezone: string
  email_provider_configured: boolean
}

export interface ClaimPack {
  item_id: string
  product_name: string
  brand: string | null
  merchant: string | null
  purchase_date: string
  date_basis: string
  invoice_number: string | null
  serial_number: string | null
  price_paise: number | null
  currency: string
  source_document_name: string | null
  coverages: Array<{
    coverage_id: string
    part_name: string
    coverage_start_date: string
    expires_on: string
    days_remaining: number
    status: string
    source_type: string
    source_excerpt: string | null
  }>
  selected_coverage_id: string | null
  subject_line: string
  email_draft: string
  missing_fields: string[]
  disclaimer: string
}

export interface SearchHit {
  hit_type: 'item' | 'document' | 'chunk'
  id: string
  title: string
  snippet: string
  page_number: number | null
  document_id: string | null
  action_url: string
  score: number
}

export interface SearchResponse {
  query: string
  retrieval_mode: 'hybrid' | 'keyword'
  hits: SearchHit[]
}

export interface ReturnEntry {
  item_id: string
  item_name: string
  merchant: string | null
  purchase_date: string
  return_deadline_date: string
  return_policy_type: string
  return_policy_source: string | null
  return_status: string
  return_instructions: string | null
  days_remaining: number
  price_paise: number | null
  currency: string
}

export interface WarrantyListEntry extends WarrantyCoverage {
  item_name: string
  item_brand: string | null
  merchant: string | null
}

export interface AIConversationSummary {
  id: string
  title: string
  created_at: string
  updated_at: string
}

export interface AIMessageItem {
  id: string
  conversation_id: string
  role: 'user' | 'assistant'
  content: string
  citations: Array<{
    document_id: string
    document_name: string
    page_number: number | null
    excerpt: string
  }>
  insufficient_evidence: boolean
  llm_used: boolean
  created_at: string
}

export interface AIConversationDetail extends AIConversationSummary {
  messages: AIMessageItem[]
}

export interface SavedWarrantyClaim {
  id: string
  item_id: string
  coverage_id: string | null
  subject: string
  issue_description: string
  requested_resolution: string
  email_draft: string
  checklist: string[]
  status: string
  created_at: string
}

export interface SubscriptionAnalysis {
  active_count: number
  trials_charging_within_7d: number
  monthly_recurring_paise: number
  annual_recurring_paise: number
  upcoming_30d_paise: number
  duplicate_candidates: Array<{ group_label: string; count: number; services: string[] }>
  trial_alerts: Array<{
    id: string
    service_name: string
    hours_remaining: number
    renewal_amount_paise: number
    payment_method: string
  }>
  summary: string
  llm_used: boolean
  notice: string
}

export interface PrioritizedDeadline {
  event_type: string
  target_id: string
  item_id: string | null
  title: string
  deadline_date: string | null
  deadline_at: string | null
  days_remaining: number | null
  hours_remaining: number | null
  amount_paise: number | null
  priority_score: number
  priority_level: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'COMPLETED'
  reasons: string[]
  action_url: string
}

export interface InsightsOverview {
  total_purchases: number
  total_purchase_paise: number
  monthly_purchase_paise: number
  annual_purchase_paise: number
  active_warranties: number
  expiring_warranties_30d: number
  expired_warranties: number
  returns_approaching: number
  active_subscriptions: number
  monthly_subscription_paise: number
  annual_subscription_paise: number
  upcoming_subscription_30d_paise: number
}

export interface InsightsSpending {
  monthly_spending: Array<{ month: string; amount_paise: number; amount_rupees: number }>
  by_category: Array<{ category: string; amount_paise: number; amount_rupees: number }>
  subscriptions: Array<{
    id: string
    service_name: string
    billing_cycle: string
    status: string
    renewal_amount_paise: number
    monthly_equivalent_paise: number
  }>
}

export interface InsightsWarranties {
  status_counts: Record<string, number>
  by_type: Array<{ coverage_type: string; count: number }>
}

export interface SystemStatus {
  llm_enabled: boolean
  llm_provider: string
  llm_model: string
  embeddings_enabled: boolean
  ocr_available: boolean
  email_enabled: boolean
  storage_backend: string
  database_dialect: string
}

export interface ProtectionOverview {
  kpis: {
    purchases_tracked: number
    total_purchase_paise: number
    active_warranties: number
    expiring_warranties_30d: number
    returns_closing_soon: number
    nearest_return_days: number | null
    active_subscriptions_count: number
    upcoming_subscription_30d_paise: number
    upcoming_sub_count_30d: number
    trials_charging_72h: number
  }
  alerts: Array<{
    kind: 'return' | 'warranty' | 'trial' | 'document'
    severity: 'critical' | 'soon' | 'info'
    message: string
    action_url: string
  }>
  alert_count: number
  protection_score: {
    status: 'setup' | 'scored'
    total_score: number | null
    breakdown: Array<{
      key: string
      label: string
      weight: number
      score: number | null
      detail: string
    }>
    calculation_note: string
    factual_summary: string
    recommendations: string
    narrative_source: 'ai' | 'rules'
    llm_used: boolean
  }
  weekly_report: {
    has_records: boolean
    range_label: string
    due_7d_count: number
    at_risk_7d_paise: number
    missing_docs_count: number
    expiring_warranties_30d: number
    upcoming_sub_7d_paise: number
    upcoming_sub_30d_paise: number
    upcoming_sub_count_30d: number
    top_priority_title: string | null
    factual_summary: string
    suggestion: string
    narrative_source: 'ai' | 'rules'
    llm_used: boolean
  }
}

export interface AskResponse {
  answer: string
  citations: Array<{
    document_id: string
    document_name: string
    page_number: number | null
    excerpt: string
  }>
  insufficient_evidence: boolean
  retrieval_mode: 'hybrid' | 'keyword'
  llm_used: boolean
  notice: string | null
}
