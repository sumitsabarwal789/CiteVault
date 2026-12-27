"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useUser } from "@/lib/useUser";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { NavLinks } from "./NavLinks";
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
  const isActive = (href: string) => pathname === href || (href === "/documents" && Boolean(pathname?.startsWith("/chat/")));

  return (
    // See-through over the home page's coloured hero, until you scroll. The margin and padding
    // cover the gap left by the scrollbar, which a dialog hides while it is open.
    <header className={cn("sticky top-0 z-20 mr-[calc(-1*var(--removed-body-scroll-bar-size,0px))] pr-(--removed-body-scroll-bar-size) transition-colors", pathname === "/" && atTop ? "bg-transparent" : "bg-background")}>
      <div className="flex h-16 items-center gap-1 px-3 max-[22.5rem]:px-2 max-[19rem]:gap-0 sm:grid sm:gap-2 sm:grid-cols-[1fr_auto_minmax(0,1fr)] sm:px-6">
        <Link href="/" className="group flex items-center gap-2.5 justify-self-start rounded-lg text-lg pointer-coarse:py-1.5 font-bold tracking-tight">
          <span className="transition-transform duration-300 ease-out group-hover:-rotate-8 group-hover:scale-105 motion-reduce:transition-none">
            <Logo />
          </span>
          <span className="max-sm:sr-only">CiteVault</span>
        </Link>
        <NavLinks links={links.map((l) => ({ ...l, active: isActive(l.href) }))} className={user ? undefined : "max-sm:hidden"} />
        <UserMenu />
      </div>
    </header>
  );
}
