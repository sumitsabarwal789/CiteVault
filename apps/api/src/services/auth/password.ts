import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (password: string, salt: Buffer, keylen: number, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );

// OWASP-recommended scrypt cost (N=2^15, r=8, p=1): ~50-100 ms per hash.
const PARAMS = { N: 2 ** 15, r: 8, p: 1 };
const KEYLEN = 64;
const MAXMEM = 128 * 1024 * 1024;

/** Password length bounds. The upper bound caps hashing cost per request. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** Returns `scrypt$N$r$p$salt$hash` (base64url), so parameters can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, KEYLEN, { ...PARAMS, maxmem: MAXMEM });
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/** Constant-time check. Returns false (never throws) for malformed stored hashes. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const N = Number(n);
  const R = Number(r);
  const P = Number(p);
  if (![N, R, P].every(Number.isInteger) || N > 2 ** 20 || R > 32 || P > 16) return false;
  const expected = Buffer.from(hashB64 ?? "", "base64url");
  if (expected.length !== KEYLEN) return false;
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64 ?? "", "base64url"), KEYLEN, {
    N,
    r: R,
    p: P,
    maxmem: MAXMEM,
  });
  return timingSafeEqual(actual, expected);
}

let dummy: Promise<string> | undefined;
/**
 * A real hash of a random password. Verifying against it when the email is
 * unknown makes "no such user" take as long as "wrong password".
 */
export function dummyHash(): Promise<string> {
  return (dummy ??= hashPassword(randomBytes(24).toString("base64url")));
}
