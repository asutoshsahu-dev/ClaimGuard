from datetime import date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import available_timezones

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

DateBasis = Literal["purchase_date", "delivery_date", "activation_date", "manual"]
ReturnPolicyType = Literal["return", "replacement", "exchange", "unknown"]
CoverageSourceType = Literal["document", "user_entered", "manufacturer_confirmed"]
CoverageStatus = Literal["active", "expiring_soon", "expired", "claimed", "void"]
BillingCycle = Literal["trial", "monthly", "quarterly", "yearly", "custom", "other"]
SubscriptionStatus = Literal["trial_active", "paid_active", "cancelled", "inactive"]
UrgencyLevel = Literal["CRITICAL", "SOON", "SAFE", "EXPIRED"]

_VALID_TIMEZONES = available_timezones()


def _validate_tz(value: str) -> str:
    if value not in _VALID_TIMEZONES:
        raise ValueError(f"Unsupported timezone: {value}")
    return value


def _validate_http_url(value: str | None) -> str | None:
    if value is None or value == "":
        return None
    stripped = value.strip()
    if not (stripped.startswith("https://") or stripped.startswith("http://")):
        raise ValueError("URL must start with http:// or https://")
    return stripped


# --- Auth ---


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    timezone: str = "Asia/Kolkata"
    website: str = Field(default="", max_length=200)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Name is required")
        return s

    @field_validator("timezone")
    @classmethod
    def check_tz(cls, v: str) -> str:
        return _validate_tz(v)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    website: str = Field(default="", max_length=200)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    email: str
    timezone: str
    default_currency: str = "INR"
    in_app_notifications_enabled: bool = True
    email_notifications_enabled: bool
    reminder_days_json: list[int] = Field(default_factory=lambda: [30, 7, 3, 1, 0])
    role: str = "user"
    email_verified: bool = False
    totp_enabled: bool = False
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"
    expires_in: int
    user: UserOut | None = None
    mfa_required: bool = False
    mfa_token: str | None = None


class RefreshRequest(BaseModel):
    refresh_token: str | None = Field(default=None, min_length=16, max_length=256)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr
    website: str = Field(default="", max_length=200)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class VerifyEmailRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)


class TwoFactorSetupOut(BaseModel):
    secret: str
    otpauth_uri: str


class TwoFactorCodeRequest(BaseModel):
    code: str = Field(min_length=6, max_length=16)


class TwoFactorEnableOut(BaseModel):
    enabled: bool
    recovery_codes: list[str]


class TwoFactorLoginVerifyRequest(BaseModel):
    mfa_token: str = Field(min_length=16, max_length=1024)
    code: str = Field(min_length=6, max_length=16)


class MessageOut(BaseModel):
    message: str


class UpdateProfileRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    timezone: str | None = None
    default_currency: str | None = None
    in_app_notifications_enabled: bool | None = None
    email_notifications_enabled: bool | None = None
    reminder_days_json: list[int] | None = None

    @field_validator("timezone")
    @classmethod
    def check_tz(cls, v: str | None) -> str | None:
        return _validate_tz(v) if v is not None else None

    @field_validator("default_currency")
    @classmethod
    def check_currency(cls, v: str | None) -> str | None:
        if v is None:
            return None
        code = v.strip().upper()
        if code not in {"INR", "USD", "EUR", "GBP"}:
            raise ValueError("Currency must be one of INR, USD, EUR, or GBP.")
        return code

    @field_validator("reminder_days_json")
    @classmethod
    def check_days(cls, v: list[int] | None) -> list[int] | None:
        if v is None:
            return None
        cleaned = sorted({int(d) for d in v if 0 <= int(d) <= 90}, reverse=True)
        return cleaned or [7, 1, 0]


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class NotificationPreferencesOut(BaseModel):
    email_notifications_enabled: bool
    timezone: str
    email_provider_configured: bool


class UpdateNotificationPreferencesRequest(BaseModel):
    email_notifications_enabled: bool | None = None
    timezone: str | None = None

    @field_validator("timezone")
    @classmethod
    def check_tz(cls, v: str | None) -> str | None:
        return _validate_tz(v) if v is not None else None


# --- Warranties & Items ---


class CoverageCreate(BaseModel):
    part_name: str = Field(min_length=1, max_length=120)
    coverage_start_date: date
    duration_months: int | None = Field(default=None, gt=0, le=240)
    expires_on: date | None = None
    source_type: CoverageSourceType = "user_entered"
    source_excerpt: str | None = Field(default=None, max_length=2000)
    coverage_notes: str | None = Field(default=None, max_length=2000)
    status: CoverageStatus = "active"

    @model_validator(mode="after")
    def require_duration_or_expiry(self) -> "CoverageCreate":
        if self.expires_on is None and self.duration_months is None:
            raise ValueError("Provide either duration_months or expires_on")
        if self.expires_on is not None and self.expires_on < self.coverage_start_date:
            raise ValueError("expires_on cannot be before coverage_start_date")
        return self


class CoverageUpdate(BaseModel):
    part_name: str | None = Field(default=None, min_length=1, max_length=120)
    coverage_start_date: date | None = None
    duration_months: int | None = Field(default=None, gt=0, le=240)
    expires_on: date | None = None
    source_type: CoverageSourceType | None = None
    source_excerpt: str | None = Field(default=None, max_length=2000)
    coverage_notes: str | None = Field(default=None, max_length=2000)
    status: CoverageStatus | None = None


class CoverageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    item_id: UUID
    part_name: str
    provider: str | None = None
    coverage_type: str = "component"
    exclusions: str | None = None
    claim_contact: str | None = None
    coverage_start_date: date
    duration_months: int | None
    expires_on: date
    source_type: str
    source_excerpt: str | None
    coverage_notes: str | None
    status: str
    days_remaining: int = 0
    computed_status: str = "active"
    created_at: datetime
    updated_at: datetime


class ItemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    brand: str | None = Field(default=None, max_length=100)
    merchant: str | None = Field(default=None, max_length=150)
    category: str | None = Field(default=None, max_length=60)
    purchase_date: date
    date_basis: DateBasis = "purchase_date"
    return_deadline_date: date | None = None
    return_window_days: int | None = Field(default=None, ge=0, le=365)
    return_policy_type: ReturnPolicyType | None = None
    return_policy_source: str | None = Field(default=None, max_length=2000)
    price_paise: int | None = Field(default=None, ge=0, le=100_000_000_000)
    currency: str = Field(default="INR", min_length=3, max_length=3)
    serial_number: str | None = Field(default=None, max_length=150)
    invoice_number: str | None = Field(default=None, max_length=150)
    notes: str | None = Field(default=None, max_length=4000)
    document_id: UUID | None = None
    coverages: list[CoverageCreate] = Field(default_factory=list, max_length=25)

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, v: str) -> str:
        return v.upper()

    @model_validator(mode="after")
    def validate_return_deadline(self) -> "ItemCreate":
        if self.return_deadline_date and self.return_deadline_date < self.purchase_date:
            raise ValueError("return_deadline_date cannot be before purchase_date")
        return self


class ItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=180)
    brand: str | None = Field(default=None, max_length=100)
    merchant: str | None = Field(default=None, max_length=150)
    category: str | None = Field(default=None, max_length=60)
    purchase_date: date | None = None
    date_basis: DateBasis | None = None
    return_deadline_date: date | None = None
    return_policy_type: ReturnPolicyType | None = None
    return_policy_source: str | None = Field(default=None, max_length=2000)
    price_paise: int | None = Field(default=None, ge=0, le=100_000_000_000)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    serial_number: str | None = Field(default=None, max_length=150)
    invoice_number: str | None = Field(default=None, max_length=150)
    notes: str | None = Field(default=None, max_length=4000)
    archived: bool | None = None


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    brand: str | None
    merchant: str | None
    category: str | None
    purchase_date: date
    date_basis: str
    return_deadline_date: date | None
    return_policy_type: str | None
    return_policy_source: str | None
    price_paise: int | None
    currency: str
    serial_number: str | None
    invoice_number: str | None
    notes: str | None
    document_id: UUID | None
    order_id: str | None = None
    archived_at: datetime | None
    return_status: str = "not_started"
    return_instructions: str | None = None
    coverages: list[CoverageOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class PaginatedItems(BaseModel):
    data: list[ItemOut]
    page: int
    page_size: int
    total: int
    total_pages: int


# --- Subscriptions ---


class SubscriptionCreate(BaseModel):
    service_name: str = Field(min_length=1, max_length=150)
    payment_method: str = Field(min_length=1, max_length=50)
    billing_cycle: BillingCycle = "trial"
    start_date: date | None = None
    trial_ends_at: datetime | None = None
    next_charge_at: datetime
    renewal_amount_paise: int = Field(ge=0, le=100_000_000_000)
    currency: str = Field(default="INR", min_length=3, max_length=3)
    cancel_url: str | None = Field(default=None, max_length=1000)
    status: SubscriptionStatus = "trial_active"
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("cancel_url")
    @classmethod
    def check_url(cls, v: str | None) -> str | None:
        return _validate_http_url(v)

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, v: str) -> str:
        return v.upper()


class SubscriptionUpdate(BaseModel):
    service_name: str | None = Field(default=None, min_length=1, max_length=150)
    payment_method: str | None = Field(default=None, min_length=1, max_length=50)
    billing_cycle: BillingCycle | None = None
    start_date: date | None = None
    trial_ends_at: datetime | None = None
    next_charge_at: datetime | None = None
    renewal_amount_paise: int | None = Field(default=None, ge=0, le=100_000_000_000)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    cancel_url: str | None = Field(default=None, max_length=1000)
    status: SubscriptionStatus | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("cancel_url")
    @classmethod
    def check_url(cls, v: str | None) -> str | None:
        return _validate_http_url(v)


class SubscriptionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    service_name: str
    payment_method: str
    billing_cycle: str
    start_date: date | None
    trial_ends_at: datetime | None
    next_charge_at: datetime
    renewal_amount_paise: int
    currency: str
    cancel_url: str | None
    status: str
    notes: str | None
    hours_until_charge: float = 0
    high_risk_trial: bool = False
    urgency: UrgencyLevel = "SAFE"
    created_at: datetime
    updated_at: datetime


# --- Invoice Extraction & Documents ---


class ExtractedField(BaseModel):
    value: str | None = None
    confidence: float | None = Field(default=None, ge=0, le=1)
    evidence: str | None = None
    page_number: int | None = None


class InvoiceExtraction(BaseModel):
    merchant: ExtractedField = Field(default_factory=ExtractedField)
    invoice_number: ExtractedField = Field(default_factory=ExtractedField)
    purchase_date: ExtractedField = Field(default_factory=ExtractedField)
    product_name: ExtractedField = Field(default_factory=ExtractedField)
    brand: ExtractedField = Field(default_factory=ExtractedField)
    category: ExtractedField = Field(default_factory=ExtractedField)
    total_amount: ExtractedField = Field(default_factory=ExtractedField)
    currency: ExtractedField = Field(default_factory=ExtractedField)
    serial_number: ExtractedField = Field(default_factory=ExtractedField)
    warranty_text: ExtractedField = Field(default_factory=ExtractedField)
    return_policy_text: ExtractedField = Field(default_factory=ExtractedField)
    warnings: list[str] = Field(default_factory=list)


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    item_id: UUID | None
    item_name: str | None = None
    original_filename: str
    mime_type: str
    file_size_bytes: int
    document_type: str = "invoice"
    classification_confidence: float | None = None
    classification_source: str = "heuristic"
    sha256: str
    processing_status: str
    processing_error: str | None
    notes: str | None = None
    uploaded_at: datetime
    processed_at: datetime | None
    duplicate_of_existing: bool = False
    has_text: bool = False
    has_extraction: bool = False
    extraction_provider: str | None = None
    extraction_model: str | None = None


class DocumentUpdate(BaseModel):
    original_filename: str | None = Field(default=None, min_length=1, max_length=255)
    document_type: str | None = Field(default=None, max_length=40)
    item_id: UUID | None = None
    notes: str | None = Field(default=None, max_length=4000)
    processing_status: Literal["completed", "needs_review"] | None = None


class DocumentExtractionOut(BaseModel):
    document_id: UUID
    schema_version: str
    model_provider: str | None
    model_name: str | None
    extraction: InvoiceExtraction
    created_at: datetime


class ParseTextRequest(BaseModel):
    text: str = Field(min_length=5, max_length=100_000)
    filename: str = Field(default="pasted-order.txt", max_length=200)


class ConfirmExtractionRequest(ItemCreate):
    pass


# --- Timeline & Dashboard ---


class TimelineEvent(BaseModel):
    event_type: Literal["return", "warranty", "subscription"]
    target_id: UUID
    item_id: UUID | None = None
    title: str
    subtitle: str
    deadline_date: date | None = None
    deadline_at: datetime | None = None
    days_remaining: int | None = None
    hours_remaining: float | None = None
    urgency: UrgencyLevel
    status: str
    source_label: str
    amount_paise: int | None = None
    action_url: str


class OnboardingChecklist(BaseModel):
    has_purchase: bool
    has_document: bool
    has_warranty: bool
    has_subscription: bool


class DashboardSummary(BaseModel):
    returns_closing_soon: int
    warranties_active: int
    trials_charging_soon: int
    trial_amount_at_risk_paise: int
    unread_notifications: int
    total_purchases: int
    total_documents: int
    onboarding: OnboardingChecklist
    ai_status: dict[str, bool | str]


class DashboardBootstrapOut(BaseModel):
    summary: DashboardSummary
    timeline: list[TimelineEvent]
    recent_items: list[ItemOut]
    subscriptions: list[SubscriptionOut]


# --- Notifications ---


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    target_type: str
    target_id: UUID
    window_key: str
    title: str
    message: str
    is_read: bool
    created_at: datetime
    action_url: str = ""


class JobRunResult(BaseModel):
    scanned_deadlines: int
    notifications_created: int
    outbox_events_queued: int
    emails_sent: int
    dispatch_failures: int
    email_provider_configured: bool


# --- Claim Pack ---


class ClaimPackCoverage(BaseModel):
    coverage_id: UUID
    part_name: str
    provider: str | None = None
    coverage_type: str = "component"
    exclusions: str | None = None
    claim_contact: str | None = None
    coverage_start_date: date
    expires_on: date
    days_remaining: int
    status: str
    source_type: str
    source_excerpt: str | None


class ClaimPackOut(BaseModel):
    item_id: UUID
    product_name: str
    brand: str | None
    merchant: str | None
    purchase_date: date
    date_basis: str
    invoice_number: str | None
    serial_number: str | None
    price_paise: int | None
    currency: str
    source_document_name: str | None
    coverages: list[ClaimPackCoverage]
    selected_coverage_id: UUID | None
    subject_line: str
    email_draft: str
    missing_fields: list[str]
    disclaimer: str


# --- Search & RAG ---


class SearchHit(BaseModel):
    hit_type: Literal["item", "document", "chunk"]
    id: UUID
    title: str
    snippet: str
    page_number: int | None = None
    document_id: UUID | None = None
    action_url: str
    score: float


class SearchResponse(BaseModel):
    query: str
    retrieval_mode: Literal["hybrid", "keyword"]
    retrieval_engine: str | None = None
    hits: list[SearchHit]


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1000)
    document_id: UUID | None = None


class Citation(BaseModel):
    document_id: UUID
    document_name: str
    page_number: int | None
    excerpt: str


class AskResponse(BaseModel):
    answer: str
    citations: list[Citation]
    insufficient_evidence: bool
    retrieval_mode: Literal["hybrid", "keyword"]
    retrieval_engine: str | None = None
    llm_used: bool
    notice: str | None = None
