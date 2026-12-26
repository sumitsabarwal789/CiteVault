import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Env } from "../config/env.js";
import type { Db } from "../db/pool.js";
import { HttpError } from "../lib/errors.js";
import type { TenantScope } from "../lib/tenant.js";
import { requireTenant } from "../plugins/auth.js";
import { getAdminDaily, getAdminModelUsage, getAdminTotals, listAdminUsers, listProblemDocuments } from "../repositories/admin.js";
import { getUserProfile } from "../repositories/users.js";

const overviewQuery = z.object({ days: z.enum(["7", "30", "90"]).default("30").transform(Number) });

/** False for everyone when ADMIN_EMAIL isn't set. */
export function isAdminEmail(env: Env, email: string): boolean {
  return env.ADMIN_EMAIL !== undefined && email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase();
}

/** Looks the email up each time, so changing ADMIN_EMAIL takes effect without signing out. */
export async function isAdminUser(env: Env, db: Db, scope: TenantScope): Promise<boolean> {
  const profile = await getUserProfile(db, scope);
  return profile !== null && isAdminEmail(env, profile.email);
}

export type ModelStatus = "ok" | "missing" | "unreachable";

/** Whether Ollama answers, and has the models this app is set to use. */
async function checkOllama(env: Env): Promise<{ status: ModelStatus; missing: string[] }> {
  try {
    const res = await fetch(`${env.OLLAMA_BASE_URL.replace(/\/+$/, "")}/api/tags`, { signal: AbortSignal.timeout(2_000) });
    if (!res.ok) return { status: "unreachable", missing: [] };
    const { models } = (await res.json()) as { models: { name: string }[] };
    const names = new Set(models.map((m) => m.name));
    const missing = [env.OLLAMA_EMBED_MODEL, env.OLLAMA_CHAT_MODEL].filter((m) => !names.has(m) && !names.has(`${m}:latest`));
    return { status: missing.length ? "missing" : "ok", missing };
  } catch {
    return { status: "unreachable", missing: [] };
  }
}

export function adminRoutes({ env, db }: { env: Env; db: Db }) {
  const requireAdmin = async (request: FastifyRequest) => {
    if (!(await isAdminUser(env, db, requireTenant(request)))) throw new HttpError(403, "FORBIDDEN", "Only the admin can see this page");
  };

  return async function (app: FastifyInstance) {
    app.addHook("preHandler", requireAdmin);

    app.get("/admin/overview", async (request) => {
      const { days } = overviewQuery.parse(request.query);
      const [totals, daily, models, users, problems, ollama] = await Promise.all([
        getAdminTotals(db, days),
        getAdminDaily(db, days),
        getAdminModelUsage(db, days),
        listAdminUsers(db, days),
        listProblemDocuments(db),
        env.LLM_PROVIDER === "cloud" ? null : checkOllama(env),
      ]);
      return {
        days,
        totals,
        daily,
        models,
        users,
        problems,
        limits: { embedding: env.DAILY_EMBEDDING_TOKEN_CAP, generation: env.DAILY_GENERATION_TOKEN_CAP },
        llm: {
          mode: env.LLM_PROVIDER,
          cloud: env.LLM_PROVIDER === "ollama" ? null : { model: env.CLOUD_LLM_CHAT_MODEL, keySet: Boolean(env.CLOUD_LLM_API_KEY) },
          ollama,
        },
      };
    });
  };
}
