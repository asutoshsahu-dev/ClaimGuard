export type UrgencyLevel = 'CRITICAL' | 'SOON' | 'SAFE' | 'EXPIRED'
export type DateBasis = 'purchase_date' | 'delivery_date' | 'activation_date' | 'manual'
export type ReturnPolicyType = 'return' | 'replacement' | 'exchange' | 'unknown'
export type CoverageSourceType = 'document' | 'user_entered' | 'manufacturer_confirmed'
export type CoverageStatus = 'active' | 'expiring_soon' | 'expired' | 'claimed' | 'void'
export type BillingCycle = 'trial' | 'monthly' | 'yearly' | 'other'
export type SubscriptionStatus = 'trial_active' | 'paid_active' | 'cancelled' | 'inactive'

export interface User {
  id: string
  name: string
  email: string
  timezone: string
  email_notifications_enabled: boolean
  is_demo: boolean
  created_at: string
}

export interface AuthResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: User
}

export interface WarrantyCoverage {
  id: string
  item_id: string
  part_name: string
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
  original_filename: string
  mime_type: string
  file_size_bytes: number
  sha256: string
  processing_status: string
  processing_error: string | null
  uploaded_at: string
  processed_at: string | null
  duplicate_of_existing: boolean
  has_text: boolean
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
