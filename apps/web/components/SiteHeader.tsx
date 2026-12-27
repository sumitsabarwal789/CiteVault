"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useUser } from "@/lib/useUser";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { UserMenu } from "./UserMenu";

function onScroll(callback: () => void) {
  window.addEventListener("scroll", callback, { passive: true });
  return () => window.removeEventListener("scroll", callback);
}

export function SiteHeader() {
  const user = useUser();
  const pathname = usePathname();
  const atTop = useSyncExternalStore(onScroll, () => window.scrollY < 8, () => true);
  const links = user
    ? [{ href: "/documents", label: "Documents" }, ...(user.isAdmin ? [{ href: "/admin", label: "Admin" }] : [])]
    : user === null
      ? [{ href: "/#how-it-works", label: "How it works" }]
      : [];
  const isActive = (href: string) => pathname === href || (href === "/documents" && pathname?.startsWith("/chat/"));

  return (
    // See-through over the home page's coloured hero, until you scroll. The margin and padding
    // cover the gap left by the scrollbar, which a dialog hides while it is open.
    <header className={cn("sticky top-0 z-20 mr-[calc(-1*var(--removed-body-scroll-bar-size,0px))] pr-(--removed-body-scroll-bar-size) transition-colors", pathname === "/" && atTop ? "bg-transparent" : "bg-background")}>
      <div className="flex h-16 items-center gap-1 px-3 max-[22.5rem]:px-2 max-[19rem]:gap-0 sm:grid sm:gap-2 sm:grid-cols-[1fr_auto_minmax(0,1fr)] sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 justify-self-start rounded-lg text-lg pointer-coarse:py-1.5 font-bold tracking-tight">
          <Logo />
          <span className="max-sm:sr-only">CiteVault</span>
        </Link>
        <nav aria-label="Main" className="flex items-center text-sm font-medium sm:gap-1">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(l.href) ? "page" : undefined}
              className={cn("rounded-md px-2 py-1.5 whitespace-nowrap pointer-coarse:py-3 max-[22.5rem]:px-1.5 max-[19rem]:px-1 max-[19rem]:text-[13px] sm:px-2.5 transition-colors hover:bg-accent", isActive(l.href) && "bg-accent", !user && "max-sm:hidden")}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <UserMenu />
      </div>
    </header>
  );
}
