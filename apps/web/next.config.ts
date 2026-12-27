import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// One .env for the whole monorepo: load the repo-root file so NEXT_PUBLIC_*
// values reach the browser bundle. Variables already set in the shell win.
const rootEnv = path.resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// On Vercel the API runs inside this app, at pages/api/backend, and requests can't be over 4.5 MB.
const onVercel = Boolean(process.env.VERCEL);

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Other sites can't put this one in a frame and trick people into clicking.
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Runs as plain Node code instead of being bundled.
  serverExternalPackages: ["@citevault/api"],
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || (onVercel ? "/api/backend" : "http://localhost:4000"),
    NEXT_PUBLIC_UPLOAD_MAX_MB: onVercel ? "4" : "25",
  },
};

export default nextConfig;
