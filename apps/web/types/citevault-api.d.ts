/** Matches apps/api/src/vercel.ts. Written out so type checking doesn't need the API built first. */
declare module "@citevault/api/vercel" {
  import type { IncomingMessage, ServerResponse } from "node:http";
  import type { attachDatabasePool, waitUntil } from "@vercel/functions";

  export function handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    platform: { waitUntil: typeof waitUntil; attachDatabasePool: typeof attachDatabasePool },
  ): Promise<void>;
}
