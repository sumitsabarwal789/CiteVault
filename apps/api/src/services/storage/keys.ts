import { assertUuid, requireScope, type TenantScope } from "../../lib/tenant.js";

/** Object key for a document's original upload, namespaced by owner. */
export function documentSourceKey(scope: TenantScope, docId: string): string {
  const userId = requireScope(scope);
  return `users/${userId}/documents/${assertUuid(docId, "docId")}/source`;
}
