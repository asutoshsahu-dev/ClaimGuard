import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './AuthContext'
import { Layout } from '../components/Layout'
import { AddPurchasePage } from '../pages/AddPurchasePage'
import { AssistantPage } from '../pages/AssistantPage'
import { AuthPage } from '../pages/AuthPage'
import { ClaimPackPage } from '../pages/ClaimPackPage'
import { DashboardPage } from '../pages/DashboardPage'
import { DocumentsPage } from '../pages/DocumentsPage'
import { InsightsPage } from '../pages/InsightsPage'
import { NotificationsPage } from '../pages/NotificationsPage'
import { PurchaseDetailPage } from '../pages/PurchaseDetailPage'
import { PurchasesPage } from '../pages/PurchasesPage'
import { ReturnsWarrantiesPage } from '../pages/ReturnsWarrantiesPage'
import { SettingsPage } from '../pages/SettingsPage'
import { SubscriptionsPage } from '../pages/SubscriptionsPage'

function ProtectedRoutes() {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-page)] text-[14px] text-[var(--ink-muted)]">
        Loading ClaimGuard...
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <Layout />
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
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/login" element={<PublicLoginRoute />} />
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
