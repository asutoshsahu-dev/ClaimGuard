import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './AuthContext'
import { CookieConsentProvider } from '../components/CookieConsent'
import { Layout } from '../components/Layout'
import { PageMeta } from '../components/PageMeta'
import { ToastProvider } from '../components/ToastContext'
import { AuthPage } from '../pages/AuthPage'
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { PrivacyPolicyPage } from '../pages/PrivacyPolicyPage'
import { ResetPasswordPage } from '../pages/ResetPasswordPage'
import { TermsPage } from '../pages/TermsPage'
import { VerifyEmailPage } from '../pages/VerifyEmailPage'

const DashboardPage = lazy(() =>
  import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const PurchasesPage = lazy(() =>
  import('../pages/PurchasesPage').then((m) => ({ default: m.PurchasesPage })),
)
const AddPurchasePage = lazy(() =>
  import('../pages/AddPurchasePage').then((m) => ({ default: m.AddPurchasePage })),
)
const PurchaseDetailPage = lazy(() =>
  import('../pages/PurchaseDetailPage').then((m) => ({ default: m.PurchaseDetailPage })),
)
const ClaimPackPage = lazy(() =>
  import('../pages/ClaimPackPage').then((m) => ({ default: m.ClaimPackPage })),
)
const ReturnsWarrantiesPage = lazy(() =>
  import('../pages/ReturnsWarrantiesPage').then((m) => ({ default: m.ReturnsWarrantiesPage })),
)
const SubscriptionsPage = lazy(() =>
  import('../pages/SubscriptionsPage').then((m) => ({ default: m.SubscriptionsPage })),
)
const DocumentsPage = lazy(() =>
  import('../pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })),
)
const NotificationsPage = lazy(() =>
  import('../pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
)
const AssistantPage = lazy(() =>
  import('../pages/AssistantPage').then((m) => ({ default: m.AssistantPage })),
)
const InsightsPage = lazy(() =>
  import('../pages/InsightsPage').then((m) => ({ default: m.InsightsPage })),
)
const SettingsPage = lazy(() =>
  import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)

function RouteFallback() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="py-12 text-center text-[0.875rem] text-[var(--ink-muted)]"
    >
      Loading view...
    </div>
  )
}

function ScrollToTopOnRouteChange() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function ProtectedRoutes() {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-page)] text-[0.875rem] text-[var(--ink-muted)]">
        Loading ClaimGuard...
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return (
    <>
      <PageMeta
        title="ClaimGuard Workspace"
        description="Manage purchases, return deadlines, component warranties, documents, and subscription renewals."
        noIndex
      />
      <Layout />
    </>
  )
}

function PublicLoginRoute() {
  const { user, loading } = useAuth()
  if (loading) return null
  if (user) return <Navigate to="/" replace />
  return <AuthPage />
}

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <CookieConsentProvider>
            <ScrollToTopOnRouteChange />
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/login" element={<PublicLoginRoute />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/verify-email" element={<VerifyEmailPage />} />
                <Route path="/privacy" element={<PrivacyPolicyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route element={<ProtectedRoutes />}>
                  <Route path="/" element={<DashboardPage />} />
                  <Route path="/purchases" element={<PurchasesPage />} />
                  <Route path="/purchases/new" element={<AddPurchasePage />} />
                  <Route path="/purchases/:itemId" element={<PurchaseDetailPage />} />
                  <Route path="/purchases/:itemId/claim-pack" element={<ClaimPackPage />} />
                  <Route path="/coverage" element={<ReturnsWarrantiesPage />} />
                  <Route path="/subscriptions" element={<SubscriptionsPage />} />
                  <Route path="/documents" element={<DocumentsPage />} />
                  <Route path="/notifications" element={<NotificationsPage />} />
                  <Route path="/assistant" element={<AssistantPage />} />
                  <Route path="/insights" element={<InsightsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                </Route>
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </CookieConsentProvider>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  )
}
