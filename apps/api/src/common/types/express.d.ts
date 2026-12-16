import type { AuthenticatedUser } from '../guards/roles.guard.js'

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser
      sessionId?: string
    }
  }
}

export {}
