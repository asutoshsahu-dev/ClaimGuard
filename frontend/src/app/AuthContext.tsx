import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, getStoredToken, setStoredToken } from '../api/client'
import type { User } from '../api/types'

interface LoginOutcome {
  mfaRequired: boolean
  mfaToken?: string
}

interface AuthContextValue {
  user: User | null
  loading: boolean
  login: (email: string, password: string, website?: string) => Promise<LoginOutcome>
  verifyTwoFactor: (mfaToken: string, code: string) => Promise<void>
  register: (name: string, email: string, password: string, website?: string) => Promise<void>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
  clearSession: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const refreshUser = useCallback(async () => {
    const token = getStoredToken()
    if (!token) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const me = await api.me()
      setUser(me)
    } catch {
      setStoredToken(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshUser()
  }, [refreshUser])

  const login = useCallback(async (email: string, password: string, website = ''): Promise<LoginOutcome> => {
    const res = await api.login({ email, password, website })
    if (res.mfa_required && res.mfa_token) {
      return { mfaRequired: true, mfaToken: res.mfa_token }
    }
    setStoredToken(res.access_token)
    setUser(res.user)
    return { mfaRequired: false }
  }, [])

  const verifyTwoFactor = useCallback(async (mfaToken: string, code: string) => {
    const res = await api.verifyTwoFactorLogin({ mfa_token: mfaToken, code })
    setStoredToken(res.access_token)
    setUser(res.user)
  }, [])

  const register = useCallback(async (name: string, email: string, password: string, website = '') => {
    const res = await api.register({ name, email, password, website })
    setStoredToken(res.access_token)
    setUser(res.user)
  }, [])

  const clearSession = useCallback(() => {
    setStoredToken(null)
    setUser(null)
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // discard local token regardless
    }
    clearSession()
  }, [clearSession])

  return (
    <AuthContext.Provider
      value={{ user, loading, login, verifyTwoFactor, register, logout, refreshUser, clearSession }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
