import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { configureAuthHandlers, setAccessToken } from '@/lib/api'
import { syncServerConnection } from '@/lib/connection'
import { clearRefreshToken, storeRefreshToken } from '@/lib/native-session'
import { queryClient } from '@/lib/query'
import { authApi } from '@/services'
import type { AuthResult, AuthUser } from '@/types'

type Status = 'loading' | 'authenticated' | 'anonymous'

interface AuthContextValue {
  status: Status
  user: AuthUser | null
  login: (email: string, password: string, rememberMe?: boolean) => Promise<AuthUser>
  logout: () => Promise<void>
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>
  /** Kullanıcı verilen yetkilerden en az birine sahip mi? */
  can: (...permissions: string[]) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

// Aynı sekmede eşzamanlı yenileme istekleri (ör. geliştirmede StrictMode, aynı anda 401 alan sorgular) tek isteğe indirgenir.
let refreshInFlight: Promise<AuthResult> | null = null
function refreshOnce(): Promise<AuthResult> {
  refreshInFlight ??= authApi.refresh().finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading')
  const [user, setUser] = useState<AuthUser | null>(null)
  const refreshTimer = useRef<number | undefined>(undefined)
  // Zamanlayıcı geri çağrısı her zaman güncel applySession'ı kullansın diye (kendine atıf yapan useCallback yerine).
  const applySessionRef = useRef<(result: AuthResult, rememberMe?: boolean) => void>(() => {})

  const clearSession = useCallback(() => {
    window.clearTimeout(refreshTimer.current)
    setAccessToken(null)
    void clearRefreshToken()
    setUser(null)
    setStatus('anonymous')
    queryClient.clear()
  }, [])

  const applySession = useCallback((result: AuthResult, rememberMe?: boolean) => {
    setAccessToken(result.accessToken)
    // Android: sunucu yenileme anahtarını gövdede verir (her yenilemede değişir).
    if (result.refreshToken) void storeRefreshToken(result.refreshToken, rememberMe)
    setUser(result.user)
    setStatus('authenticated')
    // Erişim anahtarı dolmadan 1 dakika önce sessizce yenile.
    window.clearTimeout(refreshTimer.current)
    const delay = Math.max(30_000, new Date(result.expiresAt).getTime() - Date.now() - 60_000)
    refreshTimer.current = window.setTimeout(() => {
      void refreshOnce().then(applySessionRef.current).catch(() => clearSession())
    }, delay)
  }, [clearSession])

  useEffect(() => {
    applySessionRef.current = applySession
  }, [applySession])

  const refresh = useCallback(async () => {
    try {
      applySessionRef.current(await refreshOnce())
      return true
    } catch {
      return false
    }
  }, [])

  useEffect(() => {
    configureAuthHandlers({ refresh, onUnauthorized: clearSession })
    // Sayfa yenilendiğinde httpOnly çerezdeki yenileme anahtarıyla oturumu geri yükle.
    void refresh().then((ok) => {
      if (!ok) setStatus('anonymous')
      else void syncServerConnection()
    })
    return () => window.clearTimeout(refreshTimer.current)
  }, [refresh, clearSession])

  const login = useCallback(async (email: string, password: string, rememberMe = true) => {
    const result = await authApi.login(email, password, rememberMe)
    applySession(result, rememberMe)
    void syncServerConnection()
    return result.user
  }, [applySession])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      clearSession()
    }
  }, [clearSession])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    applySession(await authApi.changePassword(currentPassword, newPassword))
  }, [applySession])

  const can = useCallback(
    (...permissions: string[]) => !!user && permissions.some((p) => user.permissions.includes(p)),
    [user],
  )

  const value = useMemo(() => ({ status, user, login, logout, changePassword, can }), [status, user, login, logout, changePassword, can])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth, AuthProvider içinde kullanılmalı.')
  return context
}

/** Yetkisi olmayan kullanıcıya içeriği göstermez. */
export function Can({ permission, children, fallback = null }: { permission: string | string[]; children: ReactNode; fallback?: ReactNode }) {
  const { can } = useAuth()
  const list = Array.isArray(permission) ? permission : [permission]
  return <>{can(...list) ? children : fallback}</>
}
