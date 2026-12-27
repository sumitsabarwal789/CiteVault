"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { FILL, LINE, Swatch } from "./Panel";

export interface HealthScore {
  label: string;
  /** 0 to 100, where 100 is healthy. */
  value: number;
  /** Shown instead of the value when it isn't exact. */
  text?: string;
}

const COLORS = [FILL.green, FILL.blue, FILL.yellow, FILL.purple, FILL.red];
const RADIUS = 80;

/** Needs at least three scores to have a shape. */
export function HealthRadar({ scores }: { scores: HealthScore[] }) {
  const [active, setActive] = useState<number | null>(null);
  const point = (value: number, i: number) => {
    const angle = (2 * Math.PI * i) / scores.length - Math.PI / 2;
    const r = (value / 100) * RADIUS;
    return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
  };
  const outline = (value: (i: number) => number) =>
    scores
      .map((_, i) => point(value(i), i))
      .map((p) => `${p.x},${p.y}`)
      .join(" ");

  return (
    <div className="flex flex-1 flex-col items-center gap-6 sm:flex-row">
      <motion.svg
        viewBox="-95 -95 190 190"
        aria-hidden="true"
        className="w-full max-w-64 min-w-0 flex-1"
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 200, damping: 20 }}
      >
        {[100, 75, 50, 25].map((level) => (
          <polygon key={level} points={outline(() => level)} fill="none" className="stroke-foreground/25" strokeWidth="1.5" strokeDasharray="4 4" />
        ))}
        {scores.map((s, i) => {
          const end = point(100, i);
          return <line key={s.label} x2={end.x} y2={end.y} className="stroke-foreground/25" strokeWidth="1.5" />;
        })}
        <polygon points={outline((i) => scores[i]!.value)} fill={FILL.purple} className={cn("[fill-opacity:0.4] dark:[fill-opacity:0.65]", LINE)} strokeWidth="2.5" strokeLinejoin="round" />
        {scores.map((s, i) => {
          const p = point(s.value, i);
          return (
            <g key={s.label} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)}>
              <circle cx={p.x} cy={p.y} r="16" fill="transparent" />
              <circle cx={p.x} cy={p.y} r={active === i ? 8 : 5.5} fill={COLORS[i % COLORS.length]} className={cn("transition-[r]", LINE)} strokeWidth="2.5" />
            </g>
          );
        })}
      </motion.svg>

      <dl className="w-full sm:w-52">
        {scores.map((s, i) => (
          <div
            key={s.label}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(null)}
            className={cn("flex items-center gap-2 rounded-lg border-2 border-transparent p-2 text-sm transition-colors", active === i && "border-input bg-card")}
          >
            <Swatch color={COLORS[i % COLORS.length]!} />
            <dt className="font-medium">{s.label}</dt>
            <dd className="ml-auto font-bold tabular-nums">{s.text ?? `${Math.floor(s.value)}%`}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
