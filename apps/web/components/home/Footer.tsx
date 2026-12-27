"use client";

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { WaveBackdrop } from "@/components/WaveBackdrop";
import { useUser } from "@/lib/useUser";

const LINKS = [
  { href: "/documents", label: "Documents" },
  { href: "/#how-it-works", label: "How it works" },
];

const SIGNED_OUT_LINKS = [
  { href: "/login", label: "Sign in" },
  { href: "/signup", label: "Create an account" },
];

function Links({ links }: { links: typeof LINKS }) {
  return (
    <ul>
      {links.map((l) => (
        <li key={l.href}>
          <Link href={l.href} className="inline-block py-2 pointer-coarse:py-3 underline-offset-4 hover:underline">
            {l.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Footer() {
  const user = useUser();
  return (
    <footer className="relative isolate">
      <WaveBackdrop className="absolute" />
      <div className="mx-auto flex w-full max-w-[78rem] flex-wrap items-start justify-between gap-x-16 gap-y-8 px-6 py-14">
        <div>
          <p className="flex items-center gap-3 text-2xl font-bold tracking-tight">
            <Logo className="size-9" /> CiteVault
          </p>
          <p className="mt-4 text-sm text-foreground/80">Answers that show their source.</p>
        </div>
        <nav aria-label="Footer" className="flex gap-x-12 text-sm font-medium sm:gap-x-16">
          <Links links={LINKS} />
          {/* Only once we know they're signed out, so these don't flash for people who are signed in. */}
          {user === null && <Links links={SIGNED_OUT_LINKS} />}
        </nav>
      </div>
    </footer>
  );
}
