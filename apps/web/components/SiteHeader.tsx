"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUser } from "@/lib/useUser";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { UserMenu } from "./UserMenu";

export function SiteHeader() {
  const user = useUser();
  const pathname = usePathname();
  const links = user
    ? [{ href: "/documents", label: "Documents" }, ...(user.isAdmin ? [{ href: "/admin", label: "Admin" }] : [])]
    : user === null
      ? [{ href: "/#how-it-works", label: "How it works" }]
      : [];
  const isActive = (href: string) => pathname === href || (href === "/documents" && pathname.startsWith("/chat/"));

  return (
    <header className="sticky top-0 z-20 bg-background">
      <div className="flex h-16 items-center gap-1 px-3 sm:grid sm:gap-2 sm:grid-cols-[1fr_auto_1fr] sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 justify-self-start rounded-lg text-lg font-bold tracking-tight">
          <Logo />
          <span className="max-sm:sr-only">CiteVault</span>
        </Link>
        <nav aria-label="Main" className="flex items-center text-sm font-medium sm:gap-1">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(l.href) ? "page" : undefined}
              className={cn("rounded-md px-2 py-1.5 whitespace-nowrap sm:px-2.5 transition-colors hover:bg-accent", isActive(l.href) && "bg-accent")}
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
