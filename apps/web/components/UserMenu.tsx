"use client";

import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useUser } from "@/lib/useUser";

export function UserMenu() {
  const user = useUser();

  async function signOut() {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/login";
  }

  return (
    <div className="ml-auto flex max-w-full min-w-0 items-center gap-2 justify-self-end text-sm max-sm:gap-0.5">
      <ThemeToggle />
      {user && (
        <>
          <span className="truncate px-1 text-foreground/75 max-sm:hidden">{user.displayName ?? user.email}</span>
          <Button variant="ghost" className="px-2.5 max-[22.5rem]:px-1.5 max-[19rem]:px-1 max-[19rem]:text-[13px]" onClick={() => void signOut()}>
            Sign out
          </Button>
        </>
      )}
      {user === null && (
        <>
          <Button asChild variant="ghost" className="px-2.5">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/signup">Get started</Link>
          </Button>
        </>
      )}
    </div>
  );
}
