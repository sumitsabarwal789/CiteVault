import { attachDatabasePool, waitUntil } from "@vercel/functions";
import type { NextApiRequest, NextApiResponse } from "next";

/*
 * On Vercel the API runs here, so the site and the API share one address and one login cookie.
 * Everywhere else it runs as its own server and this answers 404.
 * In pages/ because Fastify needs Node's own request and response, which app/ routes don't give.
 */
export const config = {
  // Long enough to process an upload after answering.
  maxDuration: 300,
  api: { bodyParser: false, externalResolver: true },
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!process.env.VERCEL) {
    res.status(404).end();
    return;
  }
  const { handleRequest } = await import("@citevault/api/vercel");
  req.url = req.url?.replace(/^\/api\/backend/, "") || "/";
  await handleRequest(req, res, { waitUntil, attachDatabasePool });
}
