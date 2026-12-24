import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Env } from "../../config/env.js";
import type { ExternalIdentity } from "../../repositories/users.js";

export type OAuthProviderName = "github" | "google";

export class OAuthError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OAuthError";
  }
}

interface ProviderSpec {
  authorizeUrl: string;
  scope: string;
  exchange(code: string, verifier: string, redirectUri: string, creds: Creds): Promise<string>;
  profile(accessToken: string): Promise<ExternalIdentity>;
}

interface Creds {
  clientId: string;
  clientSecret: string;
}

const TIMEOUT_MS = 10_000;

async function fetchJson(url: string, init: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new OAuthError(`request to ${new URL(url).host} failed`, { cause: err });
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new OAuthError(`${new URL(url).host} returned HTTP ${res.status}`);
  return body;
}

const tokenResponse = z.object({ access_token: z.string().min(1) });

const github: ProviderSpec = {
  authorizeUrl: "https://github.com/login/oauth/authorize",
  scope: "read:user user:email",
  async exchange(code, verifier, redirectUri, creds) {
    const body = await fetchJson("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
    // GitHub reports exchange errors with HTTP 200 and an `error` field.
    const parsed = tokenResponse.safeParse(body);
    if (!parsed.success) throw new OAuthError("GitHub token exchange was rejected");
    return parsed.data.access_token;
  },
  async profile(token) {
    const headers = {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "citevault",
      "x-github-api-version": "2022-11-28",
    };
    const user = z
      .object({ id: z.number(), login: z.string(), name: z.string().nullish(), avatar_url: z.string().nullish() })
      .parse(await fetchJson("https://api.github.com/user", { headers }));
    const emails = z
      .array(z.object({ email: z.string(), primary: z.boolean(), verified: z.boolean() }))
      .parse(await fetchJson("https://api.github.com/user/emails", { headers }));
    const email = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified);
    if (!email) throw new OAuthError("GitHub account has no verified email");
    return {
      provider: "github",
      providerUserId: String(user.id),
      email: email.email,
      displayName: user.name ?? user.login,
      avatarUrl: user.avatar_url ?? null,
    };
  },
};

const google: ProviderSpec = {
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  scope: "openid email profile",
  async exchange(code, verifier, redirectUri, creds) {
    const body = await fetchJson("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
    const parsed = tokenResponse.safeParse(body);
    if (!parsed.success) throw new OAuthError("Google token exchange was rejected");
    return parsed.data.access_token;
  },
  async profile(token) {
    const info = z
      .object({
        sub: z.string().min(1),
        email: z.string().optional(),
        email_verified: z.boolean().optional(),
        name: z.string().nullish(),
        picture: z.string().nullish(),
      })
      .parse(
        await fetchJson("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        }),
      );
    if (!info.email || info.email_verified !== true) throw new OAuthError("Google account has no verified email");
    return {
      provider: "google",
      providerUserId: info.sub,
      email: info.email,
      displayName: info.name ?? null,
      avatarUrl: info.picture ?? null,
    };
  },
};

const SPECS: Record<OAuthProviderName, ProviderSpec> = { github, google };

export function enabledProviders(env: Env): OAuthProviderName[] {
  const out: OAuthProviderName[] = [];
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) out.push("github");
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) out.push("google");
  return out;
}

function credsFor(env: Env, provider: OAuthProviderName): Creds {
  const id = provider === "github" ? env.GITHUB_CLIENT_ID : env.GOOGLE_CLIENT_ID;
  const secret = provider === "github" ? env.GITHUB_CLIENT_SECRET : env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new OAuthError(`${provider} sign-in is not configured`);
  return { clientId: id, clientSecret: secret };
}

export function redirectUri(env: Env, provider: OAuthProviderName): string {
  return `${env.API_PUBLIC_URL}/auth/${provider}/callback`;
}

const b64url = (buf: Buffer) => buf.toString("base64url");

/** Fresh state + PKCE pair for one authorization attempt. */
export function newAuthAttempt(): { state: string; verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(48));
  return {
    state: b64url(randomBytes(32)),
    verifier,
    challenge: b64url(createHash("sha256").update(verifier).digest()),
  };
}

export function authorizeUrl(env: Env, provider: OAuthProviderName, state: string, challenge: string): string {
  const spec = SPECS[provider];
  const url = new URL(spec.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: credsFor(env, provider).clientId,
    redirect_uri: redirectUri(env, provider),
    response_type: "code",
    scope: spec.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(provider === "google" ? { prompt: "select_account" } : { allow_signup: "true" }),
  }).toString();
  return url.toString();
}

/** Exchanges the authorization code and returns the verified identity. */
export async function completeAuth(env: Env, provider: OAuthProviderName, code: string, verifier: string): Promise<ExternalIdentity> {
  const spec = SPECS[provider];
  const token = await spec.exchange(code, verifier, redirectUri(env, provider), credsFor(env, provider));
  try {
    return await spec.profile(token);
  } catch (err) {
    if (err instanceof OAuthError) throw err;
    throw new OAuthError(`${provider} profile response was not understood`, { cause: err });
  }
}

/** Only same-app relative paths are allowed as post-login destinations. */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/documents";
  return value.length > 512 ? "/documents" : value;
}
