"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useUser } from "@/lib/useUser";
import { cn } from "@/lib/utils";

export function StartButtons({ onWarm = false }: { onWarm?: boolean }) {
  const user = useUser();
  return (
    // Hidden until we know who this is, so the label doesn't change under the pointer.
    <div className={cn("flex flex-wrap justify-center gap-3", user === undefined && "invisible")}>
      <Button asChild size="lg">
        <Link href={user ? "/documents" : "/signup"}>{user ? "Open your documents" : "Get started"}</Link>
      </Button>
      <Button asChild size="lg" variant="secondary" className={cn(onWarm && "bg-card dark:bg-secondary")}>
        {user ? <Link href="/#how-it-works">How it works</Link> : <Link href="/login">Sign in</Link>}
      </Button>
    </div>
  );
}
