"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useUser } from "@/lib/useUser";
import { cn } from "@/lib/utils";

const HERO_BUTTON = "h-13 w-60 rounded-md border-2 border-foreground font-semibold";

/** The hero has its own outlined look. The default sits on the grey section at the end of the page. */
export function StartButtons({ hero = false }: { hero?: boolean }) {
  const user = useUser();
  return (
    // Hidden until we know who this is, so the label doesn't change under the pointer.
    <div className={cn("flex flex-wrap justify-center gap-3", hero && "flex-col items-center gap-4", user === undefined && "invisible")}>
      <Button asChild size="lg" className={cn(hero && [HERO_BUTTON, "bg-foreground text-background hover:bg-foreground/85"])}>
        <Link href={user ? "/documents" : "/signup"}>{user ? "Open your documents" : "Get started"}</Link>
      </Button>
      <Button asChild size="lg" variant="secondary" className={hero ? cn(HERO_BUTTON, "bg-card text-foreground hover:bg-accent") : "bg-card dark:bg-secondary"}>
        {user ? <Link href="/#how-it-works">How it works</Link> : <Link href="/login">Sign in</Link>}
      </Button>
    </div>
  );
}
