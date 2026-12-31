import { PageMeta } from '../components/PageMeta'
import { PublicHeader } from '../components/PublicHeader'
import { SiteFooter } from '../components/SiteFooter'

const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || 'support@myclaimguard.vercel.app'

export function TermsPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <PageMeta
        title="Terms and Conditions"
        description="Terms governing personal use of ClaimGuard, uploaded records, deadline reminders, and account responsibilities."
        canonicalPath="/terms"
      />
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-[92%] flex-1 py-10 sm:py-14 lg:max-w-[52rem]">
        <article className="space-y-8 border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-10">
          <header className="space-y-2 border-b border-[var(--border-subtle)] pb-6">
            <h1 className="text-[2rem] font-semibold leading-tight tracking-[-0.025em] text-[var(--ink-primary)]">
              Terms and Conditions
            </h1>
            <p className="text-[0.875rem] text-[var(--ink-muted)]">
              Effective date: December 31, 2026
            </p>
          </header>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              1. Scope of service
            </h2>
            <p>
              ClaimGuard helps you organize purchase records, component warranties, return deadlines,
              receipts, and recurring subscription dates. ClaimGuard does not purchase products, file
              warranty claims, cancel subscriptions, or act as legal counsel on your behalf.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              2. Accuracy of records and automated extraction
            </h2>
            <p>
              Dates and fields parsed from uploaded invoices or pasted text are suggestions only. You
              are responsible for reviewing and confirming every date, amount, serial number, return
              policy, and warranty duration against your original merchant or manufacturer documentation.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              3. Account security and acceptable use
            </h2>
            <p>
              You are responsible for keeping your password and optional two-factor recovery codes secure.
              Do not upload unlawful content, malware, or files you lack permission to store. Accounts
              used for automated abuse or security attacks may be suspended.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              4. Availability and reminders
            </h2>
            <p>
              Reminder notifications depend on configured scheduling and delivery services. Because email
              delivery and third-party infrastructure can experience delays, verify critical cancellation
              or claim deadlines directly with the seller or service provider.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              5. License and limitation of liability
            </h2>
            <p>
              The ClaimGuard source code is distributed under the MIT License. The hosted service is
              provided &quot;as is&quot; without warranty of uninterrupted availability. To the extent
              permitted by law, ClaimGuard is not liable for missed return windows, expired warranties,
              or subscription renewals.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              6. Contact
            </h2>
            <p>
              Questions about these terms can be sent to{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="font-medium text-[var(--accent-ink)] underline"
              >
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          </section>
        </article>
      </main>
      <SiteFooter />
    </div>
  )
}
