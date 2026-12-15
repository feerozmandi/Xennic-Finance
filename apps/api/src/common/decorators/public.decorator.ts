export const PUBLIC_KEY = 'xennic:public'

/**
 * Marks a route as reachable without authentication (health probes). The
 * SessionGuard consults this metadata so public endpoints stay public even
 * though authentication is enforced globally.
 */
export function Public(): (
  target: object,
  propertyKey?: string | symbol,
  descriptor?: PropertyDescriptor,
) => void {
  return (target: object, propertyKey?: string | symbol, descriptor?: PropertyDescriptor) => {
    const handler = descriptor && 'value' in descriptor ? descriptor.value : target
    Reflect.defineMetadata(PUBLIC_KEY, true, handler)
  }
}
