"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useUser } from "@/lib/useUser";
import { cn } from "@/lib/utils";

/** Centred in the hero. The default lines up with the text beside the robot on wide screens. */
export function StartButtons({ hero = false }: { hero?: boolean }) {
  const user = useUser();
  return (
    // Hidden until we know who this is, so the label doesn't change under the pointer.
    <div className={cn("flex flex-wrap justify-center gap-3", !hero && "lg:justify-start", user === undefined && "invisible")}>
      <Button asChild size="lg" className="h-12 rounded-full px-6 font-semibold">
        <Link href={user ? "/documents" : "/signup"}>{user ? "Open your documents" : "Get started"}</Link>
      </Button>
      <Button asChild size="lg" variant="secondary" className="h-12 rounded-full bg-card px-6 font-semibold text-foreground shadow-soft hover:bg-accent dark:bg-accent dark:hover:bg-input">
        {user ? <Link href="/#how-it-works">How it works</Link> : <Link href="/login">Sign in</Link>}
      </Button>
    </div>
  );
}
