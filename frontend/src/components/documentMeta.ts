export const DOC_TYPES: Array<{ value: string; label: string }> = [
  { value: 'invoice', label: 'Invoice' },
  { value: 'receipt', label: 'Receipt' },
  { value: 'warranty_card', label: 'Warranty card' },
  { value: 'user_manual', label: 'User manual' },
  { value: 'service_record', label: 'Service record' },
  { value: 'return_policy', label: 'Return policy' },
  { value: 'subscription_receipt', label: 'Subscription receipt' },
  { value: 'other', label: 'Other' },
]

export const DOC_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  DOC_TYPES.map((t) => [t.value, t.label]),
)
