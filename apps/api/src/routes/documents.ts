import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/pool.js";
import { HttpError, notFound } from "../lib/errors.js";
import type { TenantScope } from "../lib/tenant.js";
import { requireTenant } from "../plugins/auth.js";
import {
  createDocument,
  deleteDocument,
  getDocument,
  getDocumentForIngest,
  listDocuments,
  setDocumentStorageKey,
} from "../repositories/documents.js";
import { assertTokensLeft, estimateTokens, reserveTokens } from "../repositories/tokenBudgets.js";
import { logUsage } from "../repositories/usage.js";
import { answerQuestion, estimateChatTokens } from "../services/chat/answer.js";
import { detectMime } from "../services/ingest/extract.js";
import type { IngestQueue } from "../services/ingest/queue.js";
import type { LlmAccessor } from "../services/llm/index.js";
import { hybridSearch } from "../services/retrieval/hybridSearch.js";
import { documentSourceKey, type ObjectStorage } from "../services/storage/index.js";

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

const chatBody = z.object({
  question: z.string().trim().min(1).max(2_000),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8_000) }))
    .max(10)
    .default([]),
});

const titleField = z.string().trim().min(1).max(200);

export interface DocumentRouteDeps {
  db: Db;
  storage: ObjectStorage;
  queue: IngestQueue;
  llm: LlmAccessor;
  isAdmin: (scope: TenantScope) => Promise<boolean>;
  config: {
    embeddingDim: number;
    uploadMaxBytes: number;
    chatTopK: number;
    chatMaxTokens: number;
    rateLimitChat: number;
    rateLimitUpload: number;
    chunkChars: number;
    dailyEmbeddingTokens: number;
    dailyGenerationTokens: number;
  };
}

function requireLlm(llm: LlmAccessor) {
  if (!llm.configured) throw new HttpError(503, "LLM_UNCONFIGURED", "The model provider is not configured");
  return llm.get();
}

export function documentRoutes(deps: DocumentRouteDeps) {
  const { db, storage, queue, config } = deps;

  return async function (app: FastifyInstance) {
    app.get("/documents", async (request) => {
      const scope = requireTenant(request);
      const q = listQuery.parse(request.query);
      return { items: await listDocuments(db, scope, q) };
    });

    app.get("/documents/:docId", async (request) => {
      const scope = requireTenant(request);
      const { docId } = docParams.parse(request.params);
      const doc = await getDocument(db, scope, docId);
      // Same 404 for "missing" and "someone else's", so ids can't be probed.
      if (!doc) throw notFound("Document not found");
      return doc;
    });

    /** The original upload, shown by the web app's PDF viewer. */
    app.get("/documents/:docId/file", async (request, reply) => {
      const scope = requireTenant(request);
      const { docId } = docParams.parse(request.params);
      const doc = await getDocumentForIngest(db, scope, docId);
      if (!doc?.storageKey) throw notFound("Document not found");
      const bytes = await storage.get(doc.storageKey);
      return reply
        .type(doc.mimeType)
        .header("content-disposition", "inline")
        .header("x-content-type-options", "nosniff")
        .header("cache-control", "private, no-store")
        .send(bytes);
    });

    app.post(
      "/documents",
      { config: { rateLimit: { max: config.rateLimitUpload, timeWindow: "1 minute" } } },
      async (request, reply) => {
        const scope = requireTenant(request);
        if (!request.isMultipart()) throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Expected multipart/form-data");

        const file = await request.file({ limits: { fileSize: config.uploadMaxBytes, files: 1, fields: 5 } });
        if (!file) throw new HttpError(400, "FILE_REQUIRED", "Attach a file in the `file` field");
        if (file.fieldname !== "file") throw new HttpError(400, "FILE_REQUIRED", "Attach the file in the `file` field");

        // toBuffer() throws a 413 error once the limit is exceeded.
        const bytes = await file.toBuffer();
        const mime = detectMime(file.filename, bytes);
        if (!mime) throw new HttpError(415, "UNSUPPORTED_FILE", "Supported files: PDF, plain text (.txt), Markdown (.md)");

        // The worker reserves the real amount; this just avoids accepting a file that can't be processed today.
        await assertTokensLeft(db, scope, "embedding", config.dailyEmbeddingTokens);

        const rawTitle = (file.fields.title as { value?: unknown } | undefined)?.value;
        const title = titleField.safeParse(rawTitle ?? file.filename.replace(/\.[^.]+$/, "")).data ?? "Untitled document";

        const doc = await createDocument(db, scope, {
          title,
          mimeType: mime,
          byteSize: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
        const key = documentSourceKey(scope, doc.id);
        try {
          await storage.put(key, bytes, mime);
          await setDocumentStorageKey(db, scope, doc.id, key);
          await queue.enqueue({ userId: scope.userId, docId: doc.id });
        } catch (err) {
          // Don't leave a pending document that will never be processed.
          await deleteDocument(db, scope, doc.id).catch(() => undefined);
          await storage.delete(key).catch(() => undefined);
          throw err;
        }
        return reply.code(202).send(doc);
      },
    );

    app.delete("/documents/:docId", async (request, reply) => {
      const scope = requireTenant(request);
      const { docId } = docParams.parse(request.params);
      const deleted = await deleteDocument(db, scope, docId);
      if (!deleted) throw notFound("Document not found");
      if (deleted.storageKey) {
        await storage.delete(deleted.storageKey).catch((err: unknown) => {
          request.log.warn({ err, docId }, "stored file not deleted; remove it manually");
        });
      }
      return reply.code(204).send();
    });

    // Each search embeds the query, so it gets the chat limit rather than the general one.
    const searchLimit = { rateLimit: { max: config.rateLimitChat, timeWindow: "1 minute" } };
    app.post("/documents/:docId/search", { config: searchLimit }, async (request) => {
      const scope = requireTenant(request);
      const { docId } = docParams.parse(request.params);
      const body = searchBody.parse(request.body);

      const doc = await getDocument(db, scope, docId);
      if (!doc) throw notFound("Document not found");
      const llm = requireLlm(deps.llm);

      const estimate = estimateTokens(body.query.length);
      const reservation = await reserveTokens(db, scope, "embedding", estimate, config.dailyEmbeddingTokens);
      const started = performance.now();
      let spent = 0;
      let queryEmbedding: number[] | undefined;
      try {
        const res = await llm.embed([body.query]);
        spent = res.usage?.promptTokens || estimate;
        queryEmbedding = res.embeddings[0];
        await logUsage(db, scope, {
          docId,
          operation: "search",
          provider: res.provider ?? llm.name,
          model: res.model,
          promptTokens: spent,
          latencyMs: performance.now() - started,
        });
      } finally {
        await reservation.settle(spent).catch((err: unknown) => request.log.warn({ err }, "token reservation not settled"));
      }
      if (!queryEmbedding) throw new HttpError(502, "LLM_ERROR", "Embedding provider returned no vector");

      const hits = await hybridSearch(db, scope, { docId, queryText: body.query, queryEmbedding, limit: body.limit }, config.embeddingDim);
      return { hits };
    });

    /**
     * Streams an answer as server-sent events:
     *   event: sources  {sources: [...]}
     *   event: delta    {text}
     *   event: done     {citations, refused, usage, model}, with model null unless the admin asked
     *   event: error    {error, message}
     */
    app.post(
      "/documents/:docId/chat",
      { config: { rateLimit: { max: config.rateLimitChat, timeWindow: "1 minute" } } },
      async (request, reply) => {
        const scope = requireTenant(request);
        const { docId } = docParams.parse(request.params);
        const body = chatBody.parse(request.body);

        const doc = await getDocument(db, scope, docId);
        if (!doc) throw notFound("Document not found");
        if (doc.status !== "ready") throw new HttpError(409, "DOCUMENT_NOT_READY", `Document is ${doc.status}`);
        const llm = requireLlm(deps.llm);
        const showModel = await deps.isAdmin(scope);

        const generation = await reserveTokens(
          db,
          scope,
          "generation",
          estimateChatTokens({
            docTitle: doc.title,
            question: body.question,
            history: body.history,
            topK: config.chatTopK,
            chunkChars: config.chunkChars,
            maxTokens: config.chatMaxTokens,
          }),
          config.dailyGenerationTokens,
        );
        const embedding = await reserveTokens(
          db,
          scope,
          "embedding",
          estimateTokens(body.question.length),
          config.dailyEmbeddingTokens,
        ).catch(async (err: unknown) => {
          await generation.settle(0).catch(() => undefined);
          throw err;
        });

        // Errors above are normal JSON responses; from here on the response is a stream.
        const abort = new AbortController();
        reply.raw.on("close", () => {
          if (!reply.raw.writableFinished) abort.abort();
        });
        reply.hijack();
        reply.raw.writeHead(200, {
          ...(reply.getHeaders() as Record<string, string>),
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        });
        const send = (event: string, data: unknown) => {
          if (!reply.raw.destroyed) reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        try {
          for await (const evt of answerQuestion(db, scope, llm, {
            docId,
            docTitle: doc.title,
            question: body.question,
            history: body.history,
            topK: config.chatTopK,
            maxTokens: config.chatMaxTokens,
            embeddingDim: config.embeddingDim,
            budget: { embedding, generation },
            signal: abort.signal,
          })) {
            if (abort.signal.aborted) break;
            if (evt.type === "sources") send("sources", { sources: evt.sources });
            else if (evt.type === "delta") send("delta", { text: evt.text });
            else send("done", { citations: evt.citations, refused: evt.refused, usage: evt.usage, model: showModel ? evt.model : null });
          }
        } catch (err) {
          if (!abort.signal.aborted) {
            request.log.error({ err, docId }, "chat stream failed");
            send("error", { error: "CHAT_FAILED", message: "The answer could not be completed" });
          }
        } finally {
          reply.raw.end();
        }
      },
    );
  };
}
