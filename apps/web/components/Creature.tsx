import { useId } from "react";
import { cn } from "@/lib/utils";

/** Same colors as the creatures on the question box. */
const COLORS = {
  peach: { fill: "#f7b7a3", edge: "#d9836a" },
  yellow: { fill: "#f6dc9a", edge: "#d3a94c" },
};

interface CreatureProps {
  color: keyof typeof COLORS;
  /** Hops while something is happening. */
  busy?: boolean;
  /** Closes its eyes. */
  eyesClosed?: boolean;
  className?: string;
}

/** Melts into the top edge of a card. Place it with bottom-full in a relative parent. */
export function Creature({ color, busy = false, eyesClosed = false, className }: CreatureProps) {
  const id = useId();
  const { fill, edge } = COLORS[color];
  return (
    <svg
      viewBox="0 0 72 44"
      aria-hidden="true"
      className={cn("pointer-events-none absolute bottom-full z-10 -mb-0.5 w-18 origin-bottom motion-reduce:animate-none", busy ? "animate-hop" : "animate-breathe", className)}
    >
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0.45" stopColor={fill} />
        <stop offset="1" stopColor="var(--card)" />
      </linearGradient>
      <path d="M2 44C16 43 19 34 19 20a17 17 0 0 1 34 0C53 34 56 43 70 44Z" fill={`url(#${id})`} />
      <path d="M8 42.4C17 39 19 31 19 20a17 17 0 0 1 34 0C53 31 55 39 64 42.4" fill="none" stroke={edge} strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
      <g fill="#25272d" className={cn("origin-center [transform-box:fill-box] transition-transform", eyesClosed ? "scale-y-15" : "animate-blink motion-reduce:animate-none")} style={{ animationDuration: color === "peach" ? "4.6s" : "5.7s" }}>
        <rect x="30" y="17" width="3.5" height="7" rx="1.75" />
        <rect x="38.5" y="17" width="3.5" height="7" rx="1.75" />
      </g>
    </svg>
  );
}
