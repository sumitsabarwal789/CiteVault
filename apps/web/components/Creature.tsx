"use client";

import { motion, useReducedMotion } from "motion/react";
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
  className?: string;
}

/** Melts into the top edge of a card. Place it with bottom-full in a relative parent. */
export function Creature({ color, busy = false, className }: CreatureProps) {
  const id = useId();
  const still = useReducedMotion();
  const { fill, edge } = COLORS[color];
  return (
    <motion.svg
      viewBox="0 0 72 44"
      aria-hidden="true"
      className={cn("pointer-events-none absolute bottom-full z-10 -mb-0.5 w-18", className)}
      style={{ originY: 1 }}
      animate={still ? undefined : { scaleY: busy ? [1, 1.25, 0.85, 1] : [1, 1.05, 1] }}
      transition={{ duration: busy ? 0.6 : 3, repeat: Infinity, ease: "easeInOut" }}
    >
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0.45" stopColor={fill} />
        <stop offset="1" stopColor="var(--card)" />
      </linearGradient>
      <path d="M2 44C16 43 19 34 19 20a17 17 0 0 1 34 0C53 34 56 43 70 44Z" fill={`url(#${id})`} />
      <path d="M8 42.4C17 39 19 31 19 20a17 17 0 0 1 34 0C53 31 55 39 64 42.4" fill="none" stroke={edge} strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
      <motion.g
        fill="#25272d"
        animate={still ? undefined : { scaleY: [1, 1, 0.1, 1] }}
        transition={{ duration: color === "peach" ? 4.6 : 5.7, times: [0, 0.94, 0.97, 1], repeat: Infinity }}
      >
        <rect x="30" y="17" width="3.5" height="7" rx="1.75" />
        <rect x="38.5" y="17" width="3.5" height="7" rx="1.75" />
      </motion.g>
    </motion.svg>
  );
}
