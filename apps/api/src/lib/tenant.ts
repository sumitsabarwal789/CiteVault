import { z } from "zod";

const uuid = z.uuid();

declare const tenantBrand: unique symbol;

/**
 * Proof that a request was authenticated as `userId`. Only the auth plugin
 * constructs it (via `createTenantScope`), and every data-access helper
 * requires it, so no query can run without an authenticated owner.
 */
export interface TenantScope {
  readonly userId: string;
  readonly [tenantBrand]: true;
}

export function createTenantScope(userId: string): TenantScope {
  return Object.freeze({ userId: assertUuid(userId, "userId") }) as TenantScope;
}

/** Throws on anything that is not a UUID, so malformed ids never reach SQL. */
export function assertUuid(value: unknown, field: string): string {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new TypeError(`${field} must be a UUID`);
  return parsed.data;
}

/** Re-validates a scope at the data-access boundary. */
export function requireScope(scope: TenantScope | undefined | null): string {
  if (!scope) throw new TypeError("A TenantScope is required for data access");
  return assertUuid(scope.userId, "scope.userId");
}
