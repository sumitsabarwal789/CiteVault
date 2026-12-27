"use client";

import { LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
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
        // Not modal, so opening it doesn't lock scrolling and shift the page.
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <Button size="icon-lg" aria-label="Account" className="rounded-full bg-hero text-foreground hover:bg-hero hover:brightness-95 dark:hover:brightness-125 pointer-coarse:size-11">
              <UserRound />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              collisionPadding={12}
              className="z-30 w-60 origin-(--radix-dropdown-menu-content-transform-origin) rounded-2xl bg-popover p-1.5 text-sm text-popover-foreground shadow-float ring-1 ring-border duration-150 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none"
            >
              <DropdownMenu.Label className="px-3 py-2">
                {user.displayName && <span className="block truncate font-semibold">{user.displayName}</span>}
                <span className={user.displayName ? "block truncate text-xs text-muted-foreground" : "block truncate font-semibold"}>{user.email}</span>
              </DropdownMenu.Label>
              <DropdownMenu.Separator className="mx-1.5 my-1 h-px bg-border" />
              <DropdownMenu.Item
                onSelect={() => void signOut()}
                className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 font-medium outline-none data-highlighted:bg-accent pointer-coarse:min-h-11"
              >
                <LogOut aria-hidden="true" className="size-4" /> Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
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
