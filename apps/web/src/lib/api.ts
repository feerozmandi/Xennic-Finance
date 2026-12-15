import createClient from 'openapi-fetch'
import type { paths } from '../api/schema.js'

export type ApiClient = ReturnType<typeof createClient<paths>>

export const API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1'

/** Reads the CSRF cookie; it is deliberately not HttpOnly so the SPA can echo it. */
export const readCsrfCookie = (): string | null => {
  const match = document.cookie.match(/(?:^|;\s*)xennic_csrf=([^;]+)/)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

const request: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers)
  const csrf = readCsrfCookie()
  if (csrf) headers.set('x-csrf-token', csrf)
  headers.set('x-correlation-id', crypto.randomUUID())
  if (init?.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
  return fetch(input, { ...init, headers })
}

export const createApiClient = (baseUrl = API_BASE): ApiClient =>
  createClient<paths>({ baseUrl, fetch: request })

export const api = createApiClient()

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
    readonly correlationId?: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Turns any failed response into a user-facing Persian message. */
export const describeApiError = async (response: Response): Promise<ApiError> => {
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    payload = undefined
  }
  const body = payload as { message?: string; details?: unknown; correlationId?: string } | undefined
  return new ApiError(
    body?.message ?? 'خطای غیرمنتظره‌ای رخ داد. لطفاً دوباره تلاش کنید.',
    response.status,
    body?.details,
    body?.correlationId,
  )
}
