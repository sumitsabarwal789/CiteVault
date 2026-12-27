import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { testEnv } from "./helpers.js";

const production = (overrides: Record<string, string> = {}) =>
  testEnv({
    NODE_ENV: "production",
    AUTH_COOKIE_SECURE: "",
    STORAGE_DRIVER: "s3",
    LLM_PROVIDER: "cloud",
    CLOUD_LLM_API_KEY: "test-key",
    WEB_ORIGIN: "https://app.example.com",
    API_PUBLIC_URL: "https://api.example.com",
    ...overrides,
  });

describe("production settings", () => {
  it("accepts https addresses and turns on secure cookies", () => {
    expect(production().AUTH_COOKIE_SECURE).toBe(true);
  });

  it.each(["WEB_ORIGIN", "API_PUBLIC_URL"])("refuses to start when %s isn't https", (name) => {
    expect(() => production({ [name]: "http://localhost:3000" })).toThrow(name);
  });
});

describe("client IP behind a proxy", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp(production({ TRUST_PROXY_HOPS: "1" }));
    app.get("/test-ip", { config: { public: true } }, async (request) => ({ ip: request.ip }));
  });
  afterAll(() => app.close());

  it("ignores addresses the caller put in X-Forwarded-For", async () => {
    // The proxy adds the real address last; everything before it came from the caller.
    const res = await app.inject({ url: "/test-ip", headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.9" } });
    expect(res.json()).toEqual({ ip: "203.0.113.9" });
  });
});
