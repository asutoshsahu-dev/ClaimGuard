import { PageMeta } from '../components/PageMeta'
import { PublicHeader } from '../components/PublicHeader'
import { SiteFooter } from '../components/SiteFooter'

const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || 'support@myclaimguard.vercel.app'

export function PrivacyPolicyPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <PageMeta
        title="Privacy Policy"
        description="How ClaimGuard stores account records, uploaded invoices, cookies, and optional AI or email processing."
        canonicalPath="/privacy"
      />
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-[92%] flex-1 py-10 sm:py-14 lg:max-w-[52rem]">
        <article className="space-y-8 border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-10">
          <header className="space-y-2 border-b border-[var(--border-subtle)] pb-6">
            <h1 className="text-[2rem] font-semibold leading-tight tracking-[-0.025em] text-[var(--ink-primary)]">
              Privacy Policy
            </h1>
            <p className="text-[0.875rem] text-[var(--ink-muted)]">
              Effective date: December 31, 2026
            </p>
          </header>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              1. What data ClaimGuard collects
            </h2>
            <p>
              When you create an account, ClaimGuard stores your name, email address, timezone, preferred
              currency, and password hash (computed with Argon2id). Plain-text passwords are never stored.
            </p>
            <p>
              When you use the application, ClaimGuard stores the purchase records, warranty coverages,
              return deadlines, subscription renewals, notes, notifications, and invoice files you choose
              to upload. ClaimGuard does not request access to your bank account or email inbox.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              2. Private file handling and security
            </h2>
            <p>
              Uploaded invoices and receipt images are validated by file signature (magic bytes), stored
              under randomized identifiers outside public web directories or in private object storage,
              and served only after verifying your authenticated account owns the record. Image uploads
              are re-encoded with metadata stripped to remove embedded EXIF data such as GPS coordinates.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              3. Cookies and browser storage
            </h2>
            <p>
              ClaimGuard uses strictly necessary cookies (HttpOnly and SameSite protected refresh session
              cookies) and browser local storage for your active theme preference and cookie consent choice.
              Optional diagnostic or analytics features remain disabled unless you explicitly select
              &quot;Accept optional&quot; in the cookie banner. You can change your choice anytime using
              the Cookie preferences link in the footer.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              4. Optional third-party processors
            </h2>
            <p>
              Depending on deployment configuration, optional invoice extraction, OCR, document Q&amp;A,
              and outbound reminder emails may be routed through configured AI or email providers on the
              backend. API keys stay strictly on the server and are never exposed in frontend code.
              Document text sent to an AI provider is scoped strictly to your account.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              5. Data export, correction, and deletion
            </h2>
            <p>
              You may edit your profile, export your data in JSON or CSV format, clear all stored records,
              or permanently delete your account from Settings. Deleting your account removes your user
              record, purchases, warranties, subscriptions, notifications, chat history, and stored files.
            </p>
          </section>

          <section className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--ink-secondary)]">
            <h2 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
              6. Contact
            </h2>
            <p>
              For privacy inquiries or data requests, email{' '}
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
