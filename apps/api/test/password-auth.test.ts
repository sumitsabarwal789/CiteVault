import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import type { Env } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { hashPassword, verifyPassword } from "../src/services/auth/password.js";
import { FakeQueue, tempStorage, testEnv } from "./helpers.js";

let env: Env;
let db: Db;
let app: FastifyInstance;
const email = `pw-${randomUUID()}@test.local`;
const password = "correct horse battery";

beforeAll(async () => {
  env = testEnv();
  await runMigrations(env.DATABASE_URL);
  db = createPool(env.DATABASE_URL);
  app = await buildApp(env, { db, storage: tempStorage(), queue: new FakeQueue() });
  await app.ready();
});

afterAll(async () => {
  await db?.query("DELETE FROM users WHERE email LIKE 'pw-%@test.local'");
  await app?.close();
  await db?.end();
});

const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: "POST", url, payload: payload as object, headers });
const cookieOf = (res: { headers: Record<string, unknown> }) =>
  /cv_session=([^;]+)/.exec(String(res.headers["set-cookie"]))?.[1] ?? "";

describe("password hashing", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashPassword("s3cret-pass");
    const b = await hashPassword("s3cret-pass");
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("s3cret-pass", a)).toBe(true);
    expect(await verifyPassword("s3cret-pasS", a)).toBe(false);
  });

  it("treats malformed or tampered hashes as a mismatch", async () => {
    const h = await hashPassword("x".repeat(10));
    expect(await verifyPassword("x".repeat(10), "plaintext")).toBe(false);
    expect(await verifyPassword("x".repeat(10), h.replace("$32768$", "$99999999$"))).toBe(false);
    expect(await verifyPassword("x".repeat(10), h.slice(0, -4))).toBe(false);
  });
});

describe("register", () => {
  it("creates the account, sets an httpOnly session cookie and returns the token", async () => {
    const res = await post("/auth/register", { email, password, displayName: "Pat" }, { origin: env.WEB_ORIGIN });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.user).toMatchObject({ email, displayName: "Pat" });
    expect(body.token).toBe(cookieOf(res));
    expect(String(res.headers["set-cookie"])).toMatch(/HttpOnly/i);

    const me = await app.inject({ method: "GET", url: "/auth/me", headers: { authorization: `Bearer ${body.token}` } });
    expect(me.json().email).toBe(email);
    const { rows } = await db.query("SELECT password_hash FROM users WHERE email = $1", [email]);
    expect(rows[0].password_hash).toMatch(/^scrypt\$/);
    expect(rows[0].password_hash).not.toContain(password);
  });

  it("refuses a taken email, case-insensitively", async () => {
    const res = await post("/auth/register", { email: email.toUpperCase(), password });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("EMAIL_TAKEN");
  });

  it("validates email and password length", async () => {
    expect((await post("/auth/register", { email: "nope", password })).statusCode).toBe(400);
    expect((await post("/auth/register", { email: `pw-${randomUUID()}@test.local`, password: "short" })).statusCode).toBe(400);
    expect((await post("/auth/register", { email: `pw-${randomUUID()}@test.local`, password: "x".repeat(129) })).statusCode).toBe(400);
  });

  it("rejects a cross-site origin", async () => {
    const res = await post("/auth/register", { email: `pw-${randomUUID()}@test.local`, password }, { origin: "https://evil.example" });
    expect(res.statusCode).toBe(403);
  });
});

describe("login", () => {
  it("signs in with the right password", async () => {
    const res = await post("/auth/login", { email: `  ${email.toUpperCase()} `, password }, { origin: env.WEB_ORIGIN });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.email).toBe(email);
    const me = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: `cv_session=${cookieOf(res)}` } });
    expect(me.statusCode).toBe(200);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await post("/auth/login", { email, password: "wrong password!" });
    const unknown = await post("/auth/login", { email: `pw-${randomUUID()}@test.local`, password });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
    expect(wrong.headers["set-cookie"]).toBeUndefined();
  });

  it("refuses OAuth-only accounts (no password set)", async () => {
    const oauthEmail = `pw-${randomUUID()}@test.local`;
    await db.query("INSERT INTO users (email) VALUES ($1)", [oauthEmail]);
    expect((await post("/auth/login", { email: oauthEmail, password })).statusCode).toBe(401);
    // ...and registering with that email does not attach a password to it.
    expect((await post("/auth/register", { email: oauthEmail, password })).statusCode).toBe(409);
  });

  it("is rate limited per IP", async () => {
    const limited = await buildApp(testEnv({ RATE_LIMIT_AUTH_MAX: "2" }), { db, storage: tempStorage(), queue: new FakeQueue() });
    // Fresh client IP per run: counters live in Redis and outlast a test run.
    const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) {
      codes.push((await limited.inject({ method: "POST", url: "/auth/login", remoteAddress: ip, payload: { email, password: "wrong!!!" } })).statusCode);
    }
    await limited.close();
    expect(codes).toEqual([401, 401, 429]);
  });
});
