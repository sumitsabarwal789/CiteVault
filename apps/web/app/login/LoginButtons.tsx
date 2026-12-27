"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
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
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
      {providers.map((p) => (
        <Button key={p} asChild size="lg" variant="outline" className="h-11 w-full rounded-full">
          <a href={loginUrl(p, returnTo)}>{LABELS[p] ?? p}</a>
        </Button>
      ))}
    </div>
  );
}
