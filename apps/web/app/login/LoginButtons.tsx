"use client";

import { useEffect, useState } from "react";
import { api, loginUrl } from "@/lib/api";

const LABELS: Record<string, string> = { github: "Continue with GitHub", google: "Continue with Google" };

export function LoginButtons({ returnTo }: { returnTo: string }) {
  const [providers, setProviders] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api<{ providers: string[] }>("/auth/providers").then(
      (r) => setProviders(r.providers),
      () => setFailed(true),
    );
  }, []);

  if (failed) return <p className="text-sm text-red-700">Can't reach the server. Try again in a moment.</p>;
  if (!providers) return <p className="text-sm text-zinc-500">Loading…</p>;
  if (providers.length === 0) {
    return <p className="text-sm text-zinc-500">No sign-in providers are configured on the server.</p>;
  }
  return (
    <div className="space-y-3">
      {providers.map((p) => (
        <a
          key={p}
          href={loginUrl(p, returnTo)}
          className="block rounded-md border border-zinc-300 px-4 py-2 text-center text-sm font-medium hover:bg-zinc-50"
        >
          {LABELS[p] ?? p}
        </a>
      ))}
    </div>
  );
}
