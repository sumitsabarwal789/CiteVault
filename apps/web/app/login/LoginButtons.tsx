"use client";

import { useEffect, useState } from "react";
import { api, loginUrl } from "@/lib/api";

const LABELS: Record<string, string> = { github: "Continue with GitHub", google: "Continue with Google" };

/** OAuth buttons, shown only for providers the server has configured. */
export function LoginButtons({ returnTo }: { returnTo: string }) {
  const [providers, setProviders] = useState<string[]>([]);

  useEffect(() => {
    api<{ providers: string[] }>("/auth/providers").then(
      (r) => setProviders(r.providers),
      () => setProviders([]),
    );
  }, []);

  if (providers.length === 0) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs text-zinc-500">
        <span className="h-px flex-1 bg-zinc-200" />
        or
        <span className="h-px flex-1 bg-zinc-200" />
      </div>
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
