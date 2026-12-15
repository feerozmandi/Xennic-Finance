/**
 * Single import point for the generated Prisma client.
 *
 * Prisma 7 generates the client into `src/generated/prisma` instead of patching
 * the `@prisma/client` package, so application code imports the generated
 * module (re-exported here) and keeps a clear boundary around the ORM.
 */
import { Role } from '../generated/prisma/enums.js'
export { PrismaClient } from '../generated/prisma/client.js'
export { Role }
export type RoleValue = (typeof Role)[keyof typeof Role]
export {
  PrismaClientKnownRequestError,
  PrismaClientValidationError,
} from '../generated/prisma/internal/prismaNamespace.js'
export type { InputJsonValue } from '../generated/prisma/internal/prismaNamespace.js'
