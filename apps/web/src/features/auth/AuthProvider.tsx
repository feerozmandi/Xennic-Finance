import {
  createContext,
  type Context,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useContext,
} from 'react'
import { ApiError, describeApiError } from '../../lib/api.js'

export type SessionUser = {
  id: string
  organizationId: string
  email: string
  displayName: string
  role: string
  isActive: boolean
}

export type SessionState = {
  user: SessionUser | null
  csrfToken: string | null
  loading: boolean
  error: string | null
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext: Context<SessionState | null> = createContext<SessionState | null>(null)

export const useSession = (): SessionState => {
  const context = useContextOrThrow()
  return context
}

function useContextOrThrow(): SessionState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useSession باید داخل AuthProvider استفاده شود')
  return value
}

/**
 * Holds the client-side session mirror. The authoritative state always lives in
 * PostgreSQL (Session table); this context only caches it for the render tree.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [csrfToken, setCsrfToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const bootstrap = async () => {
      try {
        const response = await fetch('api/v1/auth/session', {
          credentials: 'include',
          headers: { accept: 'application/json' },
        })
        if (response.ok) {
          const payload = (await response.json()) as SessionUser
          if (!cancelled) {
            setUser(payload)
            setCsrfToken(document.cookie.match(/(?:^|;\s*)xennic_csrf=([^;]+)/)?.[1] ?? null)
          }
        }
      } catch {
        // A network failure leaves the UI in signed-out state; the server is
        // authoritative and will report 401 on the next protected call.
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null)
    try {
      const response = await fetch('api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      })
      if (!response.ok) {
        throw await describeApiError(response)
      }
      const payload = (await response.json()) as { user: SessionUser; csrfToken: string }
      setUser(payload.user)
      setCsrfToken(payload.csrfToken)
    } catch (caught) {
      const message = caught instanceof ApiError ? caught.message : 'اتصال به سرور برقرار نشد'
      setError(message)
      throw new Error(message)
    }
  }, [])

  const signOut = useCallback(async () => {
    try {
      await fetch('api/v1/auth/logout', { method: 'POST', credentials: 'include' })
    } catch {
      // Even if the request fails, drop the local mirror; the cookie will be
      // cleared by the server on the next successful call.
    } finally {
      setUser(null)
      setCsrfToken(null)
    }
  }, [])

  const value = useMemo<SessionState>(
    () => ({ user, csrfToken, loading, error, signIn, signOut }),
    [user, csrfToken, loading, error, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
