import type { CorsOptions } from 'cors'
import { env } from '../config/env.js'

/**
 * The API never reflects arbitrary origins: only deployments listed in
 * CORS_ORIGINS may call it with credentials.
 */
export const CORS_OPTIONS: CorsOptions = {
  origin(origin, callback) {
    if (!origin) {
      // Requests without an Origin header (curl, server-to-server) are allowed.
      callback(null, true)
      return
    }
    if (env.CORS_ORIGINS.includes(origin)) {
      callback(null, true)
      return
    }
    callback(new Error(`Origin ${origin} is not allowed by CORS_ORIGINS`))
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['content-type', 'x-csrf-token', 'x-correlation-id'],
  exposedHeaders: ['x-correlation-id'],
}
