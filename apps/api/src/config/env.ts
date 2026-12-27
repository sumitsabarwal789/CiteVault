import { z } from "zod";

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const bool = (fallback: boolean) =>
  z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional()).transform((v) => (v === undefined ? fallback : v === "true"));
const origin = z.url().transform((u) => new URL(u).origin);

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().min(1).default("0.0.0.0"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

    /** Public origin of this API (OAuth redirect URIs are built from it). */
    API_PUBLIC_URL: origin.default("http://localhost:4000"),
    /** Origin of the web app: CORS allow-list, CSRF check, post-login redirect. */
    WEB_ORIGIN: origin.default("http://localhost:3000"),

    /**
     * Production only: how many proxies sit between the internet and this API. The client IP used for
     * rate limits is read that many steps back in X-Forwarded-For. Too high lets callers fake their IP;
     * too low makes everyone share one. Use 0 if the API can be reached without going through a proxy.
     */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(1),

    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /** Needed by the worker and OAuth. Without it, rate limits are counted per process. */
    REDIS_URL: z.preprocess(emptyToUndefined, z.url({ protocol: /^rediss?$/ }).optional()),

    // ---- Auth / sessions ----
    AUTH_JWT_SECRET: z.string().min(32, "AUTH_JWT_SECRET must be at least 32 characters"),
    AUTH_JWT_ISSUER: z.string().min(1).default("citevault"),
    AUTH_JWT_AUDIENCE: z.string().min(1).default("citevault-api"),
    AUTH_SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(2_592_000).default(604_800),
    AUTH_COOKIE_NAME: z.string().regex(/^[A-Za-z0-9_-]+$/).default("cv_session"),
    /** Defaults to true in production. Browsers accept non-Secure cookies on http://localhost only. */
    AUTH_COOKIE_SECURE: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional()),
    /** Optional cookie Domain, e.g. ".example.com" when web and API are on sibling subdomains. */
    AUTH_COOKIE_DOMAIN: optionalString,

    /** The account with this email can open /admin. Leave empty for no admin. */
    ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.string().trim().pipe(z.email()).optional()),

    /** "admin": only ADMIN_EMAIL can create an account. */
    SIGNUPS: z.enum(["open", "admin"]).default("open"),

    GITHUB_CLIENT_ID: optionalString,
    GITHUB_CLIENT_SECRET: optionalString,
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,

    // ---- Rate limiting (Redis-backed, per user or per IP) ----
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    RATE_LIMIT_CHAT_MAX: z.coerce.number().int().positive().default(30),
    RATE_LIMIT_UPLOAD_MAX: z.coerce.number().int().positive().default(20),
    /** Register/login attempts per IP per minute (brute-force guard). */
    RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(10),

    // ---- Daily token caps (per user, reset at midnight UTC) ----
    /** Embedding tokens: ingesting documents, search queries and chat questions. */
    DAILY_EMBEDDING_TOKEN_CAP: z.coerce.number().int().positive().default(1_000_000),
    /** Chat prompt plus completion tokens. One question reserves about 5,000 at the default settings. */
    DAILY_GENERATION_TOKEN_CAP: z.coerce.number().int().positive().default(200_000),

    // ---- Object storage ----
    STORAGE_DRIVER: z.enum(["s3", "postgres", "local"]).default("s3"),
    /** Leave empty for AWS S3; set for S3-compatible servers (SeaweedFS, R2, ...). */
    S3_ENDPOINT: z.preprocess(emptyToUndefined, z.url().optional()),
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, "invalid S3 bucket name").default("citevault-documents"),
    /** Omit both to use the AWS default credential chain (IAM role, profile, ...). */
    S3_ACCESS_KEY_ID: optionalString,
    S3_SECRET_ACCESS_KEY: optionalString,
    S3_FORCE_PATH_STYLE: bool(false),
    /** Create the bucket at startup if missing. Intended for local dev and CI. */
    STORAGE_AUTO_CREATE_BUCKET: bool(false),
    LOCAL_STORAGE_DIR: z.string().min(1).default("./.data/storage"),

    UPLOAD_MAX_BYTES: z.coerce.number().int().positive().max(200 * 1024 * 1024).default(25 * 1024 * 1024),

    // ---- Ingestion ----
    INGEST_CHUNK_CHARS: z.coerce.number().int().min(200).max(8_000).default(2_000),
    INGEST_CHUNK_OVERLAP: z.coerce.number().int().min(0).max(2_000).default(200),
    INGEST_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),
    INGEST_EMBED_BATCH: z.coerce.number().int().min(1).max(256).default(64),

    // ---- Retrieval / chat ----
    /** Must equal the vector(N) width of document_chunks.embedding; verified against the DB at startup. */
    EMBEDDING_DIM: z.coerce.number().int().min(1).max(16_000).default(1536),
    CHAT_TOP_K: z.coerce.number().int().min(1).max(20).default(6),
    CHAT_MAX_TOKENS: z.coerce.number().int().min(64).max(8_192).default(1_024),

    // ---- LLM provider ----
    /** auto: cloud answers with Ollama as the fallback, and Ollama for all embeddings. */
    LLM_PROVIDER: z.enum(["cloud", "ollama", "auto"]).default("cloud"),
    /** auto only: how long the cloud model has to start answering before Ollama takes over. */
    AUTO_CLOUD_START_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
    LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),

    CLOUD_LLM_BASE_URL: z.url().default("https://api.openai.com/v1"),
    CLOUD_LLM_API_KEY: optionalString,
    CLOUD_LLM_CHAT_MODEL: z.string().min(1).default("gpt-4o-mini"),
    CLOUD_LLM_EMBED_MODEL: z.string().min(1).default("text-embedding-3-small"),
    /** Send `dimensions` with embedding requests. Disable for providers that reject it. */
    CLOUD_LLM_EMBED_SEND_DIMENSIONS: bool(true),
    /** For models that think before answering, e.g. "low". Leave empty for models that don't. */
    CLOUD_LLM_REASONING_EFFORT: optionalString,

    OLLAMA_BASE_URL: z.url().default("http://localhost:11434"),
    OLLAMA_CHAT_MODEL: z.string().min(1).default("llama3.1"),
    /** Must support output of EMBEDDING_DIM dimensions (qwen3-embedding:4b is 2560-native, truncatable). */
    OLLAMA_EMBED_MODEL: z.string().min(1).default("qwen3-embedding:4b"),
    OLLAMA_EMBED_SEND_DIMENSIONS: bool(true),
    OLLAMA_CONTEXT_TOKENS: z.coerce.number().int().min(2_048).default(8_192),
  })
  .superRefine((env, ctx) => {
    const prod = env.NODE_ENV === "production";
    if (prod && env.LLM_PROVIDER === "cloud" && !env.CLOUD_LLM_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["CLOUD_LLM_API_KEY"], message: "required when LLM_PROVIDER=cloud in production" });
    }
    for (const name of ["API_PUBLIC_URL", "WEB_ORIGIN"] as const) {
      // Also catches the localhost defaults. The Secure cookie needs https anyway.
      if (prod && !env[name].startsWith("https://")) {
        ctx.addIssue({ code: "custom", path: [name], message: "must be the public https:// address in production" });
      }
    }
    if (prod && env.STORAGE_DRIVER === "local") {
      ctx.addIssue({ code: "custom", path: ["STORAGE_DRIVER"], message: "local storage is not allowed in production" });
    }
    if (Boolean(env.S3_ACCESS_KEY_ID) !== Boolean(env.S3_SECRET_ACCESS_KEY)) {
      ctx.addIssue({ code: "custom", path: ["S3_SECRET_ACCESS_KEY"], message: "set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither" });
    }
    if (env.SIGNUPS === "admin" && !env.ADMIN_EMAIL) {
      ctx.addIssue({ code: "custom", path: ["ADMIN_EMAIL"], message: "required when SIGNUPS=admin, or nobody could sign up" });
    }
    for (const p of ["GITHUB", "GOOGLE"] as const) {
      if (env[`${p}_CLIENT_ID`] && !env.REDIS_URL) {
        ctx.addIssue({ code: "custom", path: ["REDIS_URL"], message: `required for ${p} sign-in` });
      }
      if (Boolean(env[`${p}_CLIENT_ID`]) !== Boolean(env[`${p}_CLIENT_SECRET`])) {
        ctx.addIssue({ code: "custom", path: [`${p}_CLIENT_SECRET`], message: `set both ${p}_CLIENT_ID and ${p}_CLIENT_SECRET, or neither` });
      }
    }
    if (env.INGEST_CHUNK_OVERLAP >= env.INGEST_CHUNK_CHARS / 2) {
      ctx.addIssue({ code: "custom", path: ["INGEST_CHUNK_OVERLAP"], message: "must be less than half of INGEST_CHUNK_CHARS" });
    }
    if (prod && env.AUTH_COOKIE_SECURE === "false") {
      ctx.addIssue({ code: "custom", path: ["AUTH_COOKIE_SECURE"], message: "cannot be false in production" });
    }
  })
  .transform((env) => ({
    ...env,
    AUTH_COOKIE_SECURE: env.AUTH_COOKIE_SECURE === undefined ? env.NODE_ENV === "production" : env.AUTH_COOKIE_SECURE === "true",
  }));

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    // Never echo values: only variable names and reasons.
    const details = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}
