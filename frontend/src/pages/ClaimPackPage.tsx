import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Copy } from 'lucide-react'
import { api, ApiError } from '../api/client'
import type { ClaimPack } from '../api/types'
import {
  Button,
  Card,
  Field,
  NoticeBanner,
  PageHeader,
  Select,
  SkeletonRows,
  Tag,
  Textarea,
} from '../components/ui'
import { formatDate, formatPaise } from '../lib/format'

export function ClaimPackPage() {
  const { itemId } = useParams<{ itemId: string }>()
  const [pack, setPack] = useState<ClaimPack | null>(null)
  const [coverageId, setCoverageId] = useState<string>('')
  const [draft, setDraft] = useState('')
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (covId?: string) => {
      if (!itemId) return
      setLoading(true)
      setError(null)
      try {
        const res = await api.claimPack(itemId, covId || undefined)
        setPack(res)
        setDraft(res.email_draft)
        setCoverageId(res.selected_coverage_id || '')
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not generate claim pack.')
      } finally {
        setLoading(false)
      }
    },
    [itemId],
  )

  useEffect(() => {
    void load()
  }, [load])

  const handleCopy = async () => {
    if (!pack) return
    try {
      await navigator.clipboard.writeText(`Subject: ${pack.subject_line}\n\n${draft}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('Could not access clipboard. Select the text manually to copy.')
    }
  }

  if (loading) return <SkeletonRows count={4} />
  if (error || !pack) {
    return (
      <div className="space-y-4">
        <NoticeBanner tone="danger">{error || 'Claim pack unavailable.'}</NoticeBanner>
        <Link to="/purchases" className="text-[14px] font-medium text-[var(--accent-ink)] hover:underline">
          Back to purchases
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Link
        to={`/purchases/${pack.item_id}`}
        className="inline-flex items-center gap-1.5 text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {pack.product_name}
      </Link>

      <PageHeader
        title="Claim ready pack"
        subtitle="Factual purchase details and an editable support email draft. Review placeholders before sending."
        actions={
          <Button onClick={handleCopy}>
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Copy email draft</span>
              </>
            )}
          </Button>
        }
      />

      <div className="sr-only" aria-live="polite">
        {copied ? 'Claim email draft copied to clipboard.' : ''}
      </div>

      <NoticeBanner tone="neutral">{pack.disclaimer}</NoticeBanner>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-4">
          <Card className="p-5 space-y-3 text-[13px]">
            <h2 className="text-[15px] font-medium text-[var(--ink-primary)]">Confirmed record</h2>
            <dl className="space-y-2.5">
              <div>
                <dt className="text-[var(--ink-muted)]">Product</dt>
                <dd className="font-medium text-[var(--ink-primary)]">{pack.product_name}</dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Merchant</dt>
                <dd className="text-[var(--ink-primary)]">{pack.merchant || 'Missing'}</dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Purchase date</dt>
                <dd className="font-mono-data text-[var(--ink-primary)]">{formatDate(pack.purchase_date)}</dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Invoice number</dt>
                <dd className="font-mono-data text-[var(--ink-primary)]">{pack.invoice_number || 'Missing'}</dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Serial number</dt>
                <dd className="font-mono-data text-[var(--ink-primary)]">{pack.serial_number || 'Missing'}</dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Amount</dt>
                <dd className="font-mono-data text-[var(--ink-primary)]">{formatPaise(pack.price_paise, pack.currency)}</dd>
              </div>
              {pack.source_document_name ? (
                <div>
                  <dt className="text-[var(--ink-muted)]">Attachment to include</dt>
                  <dd className="font-mono-data text-[12px] text-[var(--ink-primary)] break-all">
                    {pack.source_document_name}
                  </dd>
                </div>
              ) : null}
            </dl>
          </Card>

          <Card className="p-5 space-y-2">
            <h2 className="text-[15px] font-medium text-[var(--ink-primary)]">Fill before sending</h2>
            <div className="flex flex-wrap gap-1.5">
              {pack.missing_fields.map((m) => (
                <Tag key={m} tone="warn">
                  {m}
                </Tag>
              ))}
            </div>
          </Card>
        </div>

        <Card className="p-5 space-y-4 lg:col-span-8">
          {pack.coverages.length > 0 ? (
            <Field id="claim-cov-select" label="Referenced component coverage">
              <Select
                id="claim-cov-select"
                value={coverageId}
                onChange={(e) => {
                  const next = e.target.value
                  setCoverageId(next)
                  void load(next)
                }}
              >
                {pack.coverages.map((c) => (
                  <option key={c.coverage_id} value={c.coverage_id}>
                    {c.part_name} — expires {formatDate(c.expires_on)} ({c.days_remaining >= 0 ? `${c.days_remaining}d left` : 'expired'})
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[13px]">
            <span className="text-[var(--ink-muted)]">Subject: </span>
            <span className="font-medium text-[var(--ink-primary)]">{pack.subject_line}</span>
          </div>

          <Field id="claim-email-draft" label="Editable email draft">
            <Textarea
              id="claim-email-draft"
              rows={18}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="font-mono-data text-[13px] leading-relaxed"
            />
          </Field>
        </Card>
      </div>
    </div>
  )
}
