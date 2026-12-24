import { z } from "zod";

/** Embedding width baked into db/migrations/001_init.sql (`vector(1536)`). */
export const SCHEMA_EMBEDDING_DIM = 1536;

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),

  AUTH_JWT_SECRET: z.string().min(32, "AUTH_JWT_SECRET must be at least 32 characters"),
  AUTH_JWT_ISSUER: z.string().min(1).default("citevault"),
  AUTH_JWT_AUDIENCE: z.string().min(1).default("citevault-api"),

  EMBEDDING_DIM: z.coerce
    .number()
    .int()
    .refine((n) => n === SCHEMA_EMBEDDING_DIM, {
      message: `EMBEDDING_DIM must equal the schema's vector(${SCHEMA_EMBEDDING_DIM}); change both together via a migration`,
    })
    .default(SCHEMA_EMBEDDING_DIM),

  LLM_PROVIDER: z.enum(["cloud", "ollama"]).default("cloud"),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),

  CLOUD_LLM_BASE_URL: z.url().default("https://api.openai.com/v1"),
  CLOUD_LLM_API_KEY: optionalString,
  CLOUD_LLM_CHAT_MODEL: z.string().min(1).default("gpt-4o-mini"),
  CLOUD_LLM_EMBED_MODEL: z.string().min(1).default("text-embedding-3-small"),

  OLLAMA_BASE_URL: z.url().default("http://localhost:11434"),
  OLLAMA_CHAT_MODEL: z.string().min(1).default("llama3.1"),
  OLLAMA_EMBED_MODEL: z.string().min(1).default("nomic-embed-text"),
}).superRefine((env, ctx) => {
  // In production the selected provider must be usable at boot. Elsewhere the
  // LLM is resolved lazily so DB/API smoke tests run without provider creds.
  if (env.NODE_ENV === "production" && env.LLM_PROVIDER === "cloud" && !env.CLOUD_LLM_API_KEY) {
    ctx.addIssue({
      code: "custom",
      path: ["CLOUD_LLM_API_KEY"],
      message: "CLOUD_LLM_API_KEY is required when LLM_PROVIDER=cloud in production",
    });
  }
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    // Never echo values: only variable names and reasons.
    const details = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}
