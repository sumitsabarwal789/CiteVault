import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/pool.js";
import { HttpError, notFound } from "../lib/errors.js";
import { requireTenant } from "../plugins/auth.js";
import { getDocument, listDocuments } from "../repositories/documents.js";
import { hybridSearch } from "../services/retrieval/hybridSearch.js";
import type { LlmProvider } from "../services/llm/index.js";

const docParams = z.object({ docId: z.uuid() });

const listQuery = z.object({
  status: z.enum(["pending", "processing", "ready", "failed"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.coerce.date().optional(),
});

const searchBody = z.object({
  query: z.string().trim().min(1).max(2_000),
  limit: z.number().int().min(1).max(50).optional(),
});

export function documentRoutes(deps: {
  db: Db;
  embeddingDim: number;
  llm: () => LlmProvider;
  llmConfigured: boolean;
}) {
  return async function (app: FastifyInstance) {
    app.get("/documents", async (request) => {
      const scope = requireTenant(request);
      const q = listQuery.parse(request.query);
      const items = await listDocuments(deps.db, scope, q);
      return { items };
    });

    app.get("/documents/:docId", async (request) => {
      const scope = requireTenant(request);
      const { docId } = docParams.parse(request.params);
      const doc = await getDocument(deps.db, scope, docId);
      // Same 404 for "missing" and "someone else's", so ids can't be probed.
      if (!doc) throw notFound("Document not found");
      return doc;
    });

    app.post("/documents/:docId/search", async (request) => {
      const scope = requireTenant(request);
      const { docId } = docParams.parse(request.params);
      const body = searchBody.parse(request.body);

      const doc = await getDocument(deps.db, scope, docId);
      if (!doc) throw notFound("Document not found");
      if (!deps.llmConfigured) throw new HttpError(503, "LLM_UNCONFIGURED", "Embedding provider is not configured");

      const { embeddings } = await deps.llm().embed([body.query]);
      const queryEmbedding = embeddings[0];
      if (!queryEmbedding) throw new HttpError(502, "LLM_ERROR", "Embedding provider returned no vector");

      const hits = await hybridSearch(
        deps.db,
        scope,
        { docId, queryText: body.query, queryEmbedding, limit: body.limit },
        deps.embeddingDim,
      );
      return { hits };
    });
  };
}
