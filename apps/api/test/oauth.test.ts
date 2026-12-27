import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { buildApp } from "../src/app.js";
import type { Env } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { safeReturnTo } from "../src/services/auth/oauth.js";
import { FakeQueue, tempStorage, testEnv } from "./helpers.js";

let env: Env;
let db: Db;
let redis: Redis;
let app: FastifyInstance;
const githubId = Math.floor(Math.random() * 1e9);
const email = `oauth-${githubId}@test.local`;

beforeAll(async () => {
  env = testEnv({ GITHUB_CLIENT_ID: "gh-client", GITHUB_CLIENT_SECRET: "gh-secret" });
  await runMigrations(env.DATABASE_URL);
  db = createPool(env.DATABASE_URL);
  redis = new Redis(env.REDIS_URL!);
  app = await buildApp(env, { db, redis, storage: tempStorage(), queue: new FakeQueue() });
  await app.ready();
});

afterEach(() => vi.unstubAllGlobals());

afterAll(async () => {
  await db?.query("DELETE FROM users WHERE lower(email) = lower($1)", [email]);
  await app?.close();
  await redis?.quit();
  await db?.end();
});

/** Calls /start and returns the state it put in the provider redirect. */
async function start(returnTo = "/chat/abc") {
  const res = await app.inject({ method: "GET", url: `/auth/github/start?returnTo=${encodeURIComponent(returnTo)}` });
  expect(res.statusCode).toBe(302);
  const location = new URL(res.headers.location as string);
  return { res, location, state: location.searchParams.get("state") ?? "" };
}

function stubGithub() {
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://github.com/login/oauth/access_token") {
      const body = JSON.parse(String(init?.body));
      if (body.code !== "good-code" || !body.code_verifier) return Response.json({ error: "bad_verification_code" });
      return Response.json({ access_token: "gh-token", token_type: "bearer" });
    }
    if (url === "https://api.github.com/user") return Response.json({ id: githubId, login: "octo", name: "Octo Cat", avatar_url: "https://x/a.png" });
    if (url === "https://api.github.com/user/emails") return Response.json([{ email, primary: true, verified: true }]);
    return new Response("unexpected", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("OAuth", () => {
  it("lists only configured providers", async () => {
    const res = await app.inject({ method: "GET", url: "/auth/providers" });
    expect(res.json()).toEqual({ providers: ["github"], password: true });
    expect((await app.inject({ method: "GET", url: "/auth/google/start" })).statusCode).toBe(404);
  });

  it("start redirects to GitHub with state, PKCE and the registered redirect URI", async () => {
    const { location, state } = await start();
    expect(location.origin + location.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("client_id")).toBe("gh-client");
    expect(location.searchParams.get("redirect_uri")).toBe("http://api.test/auth/github/callback");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(state.length).toBeGreaterThanOrEqual(43);
    expect(await redis.ttl(`oauth:state:${state}`)).toBeGreaterThan(0);
  });

  it("callback signs the user in, sets an httpOnly cookie and redirects to returnTo", async () => {
    const fetchMock = stubGithub();
    const { state } = await start("/chat/abc");
    const res = await app.inject({ method: "GET", url: `/auth/github/callback?code=good-code&state=${state}` });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("http://web.test/chat/abc");
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toContain(`${env.AUTH_COOKIE_NAME}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const token = /cv_session=([^;]+)/.exec(setCookie)?.[1] ?? "";
    const me = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: `${env.AUTH_COOKIE_NAME}=${token}` } });
    expect(me.json()).toMatchObject({ email, displayName: "Octo Cat" });

    const { rows } = await db.query("SELECT provider, provider_user_id FROM user_identities WHERE provider_user_id = $1", [String(githubId)]);
    expect(rows).toEqual([{ provider: "github", provider_user_id: String(githubId) }]);
  });

  it("a second sign-in reuses the same user", async () => {
    stubGithub();
    const { state } = await start();
    await app.inject({ method: "GET", url: `/auth/github/callback?code=good-code&state=${state}` });
    const { rows } = await db.query("SELECT count(*)::int AS n FROM users WHERE lower(email) = lower($1)", [email]);
    expect(rows[0].n).toBe(1);
  });

  it("state is single-use", async () => {
    stubGithub();
    const { state } = await start();
    await app.inject({ method: "GET", url: `/auth/github/callback?code=good-code&state=${state}` });
    const replay = await app.inject({ method: "GET", url: `/auth/github/callback?code=good-code&state=${state}` });
    expect(replay.headers.location).toBe("http://web.test/login?error=invalid_state");
    expect(replay.headers["set-cookie"]).toBeUndefined();
  });

  it("rejects an unknown state and a provider mismatch", async () => {
    const bogus = await app.inject({ method: "GET", url: "/auth/github/callback?code=good-code&state=forged" });
    expect(bogus.headers.location).toBe("http://web.test/login?error=invalid_state");
    const { state } = await start();
    const mismatch = await app.inject({ method: "GET", url: `/auth/google/callback?code=good-code&state=${state}` });
    expect(mismatch.headers.location).toBe("http://web.test/login?error=invalid_state");
  });

  it("maps a rejected code exchange and a user denial to login errors", async () => {
    stubGithub();
    const a = await start();
    const bad = await app.inject({ method: "GET", url: `/auth/github/callback?code=bad-code&state=${a.state}` });
    expect(bad.headers.location).toBe("http://web.test/login?error=oauth_failed");
    const b = await start();
    const denied = await app.inject({ method: "GET", url: `/auth/github/callback?error=access_denied&state=${b.state}` });
    expect(denied.headers.location).toBe("http://web.test/login?error=access_denied");
  });

  it("refuses accounts without a verified email", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("access_token")) return Response.json({ access_token: "t" });
        if (url.endsWith("/user")) return Response.json({ id: 1, login: "x" });
        return Response.json([{ email: "x@y.z", primary: true, verified: false }]);
      }),
    );
    const { state } = await start();
    const res = await app.inject({ method: "GET", url: `/auth/github/callback?code=c&state=${state}` });
    expect(res.headers.location).toBe("http://web.test/login?error=email_unverified");
  });

  it("only allows relative returnTo paths", () => {
    expect(safeReturnTo("/documents?x=1")).toBe("/documents?x=1");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil", "javascript:alert(1)", undefined]) {
      expect(safeReturnTo(bad)).toBe("/documents");
    }
  });
});
