declare module 'cookie-parser' {
  import type { RequestHandler } from 'express'
  const cookieParser: (options?: Record<string, unknown>) => RequestHandler
  export default cookieParser
}
