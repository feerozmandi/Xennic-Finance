import { Role } from '../../db/prisma.js'

export type RoleValue = (typeof Role)[keyof typeof Role]

export const ROLES_KEY = 'xennic:roles'

/**
 * Declares which roles may call a route. Enforcement lives in `RolesGuard`;
 * the decorator only carries metadata on the handler.
 */
export const Roles = (...roles: RoleValue[]): MethodDecorator => {
  return (target, propertyKey, descriptor) => {
    const handler = descriptor?.value ?? target
    const existing = Reflect.getMetadata(ROLES_KEY, handler) ?? []
    Reflect.defineMetadata(ROLES_KEY, [...existing, ...roles], handler)
  }
}
