"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";

interface NavLinksProps {
  links: { href: string; label: string; active: boolean }[];
  className?: string;
}

/** The header's links. A highlight slides to whichever one the mouse is over. */
export function NavLinks({ links, className }: NavLinksProps) {
  const [spot, setSpot] = useState({ left: 0, width: 0, shown: false, slide: false });

  function onEnter(e: React.PointerEvent<HTMLAnchorElement>) {
    if (e.pointerType !== "mouse") return;
    const { offsetLeft: left, offsetWidth: width } = e.currentTarget;
    // It fades in under the first link, and only slides once it's showing.
    setSpot((prev) => ({ left, width, shown: true, slide: prev.shown }));
  }

  return (
    <nav
      aria-label="Main"
      onPointerLeave={() => setSpot((prev) => ({ ...prev, shown: false }))}
      className={cn("relative isolate flex items-center text-sm font-medium sm:gap-1", className)}
    >
      <span
        aria-hidden="true"
        style={{ width: spot.width, transform: `translateX(${spot.left}px)` }}
        className={cn(
          "absolute inset-y-0 left-0 -z-10 rounded-full bg-primary/20 duration-300 dark:bg-primary/40 ease-out motion-reduce:transition-none",
          spot.slide ? "transition-[transform,width,opacity]" : "transition-opacity",
          spot.shown ? "opacity-100" : "opacity-0",
        )}
      />
      {links.map(({ href, label, active }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          onPointerEnter={onEnter}
          className={cn(
            "rounded-full px-2.5 py-1.5 whitespace-nowrap pointer-coarse:py-3 max-[22.5rem]:px-2 max-[19rem]:px-1.5 max-[19rem]:text-[13px] sm:px-3.5",
            active && "bg-foreground/8",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
