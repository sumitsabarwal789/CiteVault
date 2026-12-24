import type { LoggerOptions } from "pino";
import type { Env } from "../config/env.js";

/** Pino options shared by Fastify and standalone scripts. */
export function buildLoggerOptions(env: Pick<Env, "LOG_LEVEL" | "NODE_ENV">): LoggerOptions {
  // Pretty output only for a developer's terminal; containers and CI get JSON.
  const pretty = env.NODE_ENV === "development" && process.stdout.isTTY;
  return {
    level: env.LOG_LEVEL,
    redact: {
      paths: ["req.headers.authorization", "req.headers.cookie", "headers.authorization", "*.apiKey", "*.password", "*.token"],
      censor: "[redacted]",
    },
    ...(pretty
      ? { transport: { target: "pino-pretty", options: { translateTime: "SYS:HH:MM:ss.l", ignore: "pid,hostname" } } }
      : {}),
  };
}
