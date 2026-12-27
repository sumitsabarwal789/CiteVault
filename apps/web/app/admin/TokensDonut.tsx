"use client";

import { motion } from "motion/react";
import { useState } from "react";
import type { AdminOverview } from "@/lib/api";
import { cn } from "@/lib/utils";
import { FILL, LINE, Swatch } from "./Panel";

const COLORS = [FILL.blue, FILL.yellow, FILL.green, FILL.purple, FILL.red];

interface Slice {
  label: string;
  tokens: number;
}

/** One slice per model, biggest first. Past five, the smallest are added together. */
function toSlices(models: AdminOverview["models"]): Slice[] {
  const byModel = new Map<string, number>();
  for (const m of models) {
    const label = m.model ?? m.provider;
    byModel.set(label, (byModel.get(label) ?? 0) + m.promptTokens + m.completionTokens);
  }
  const all = [...byModel].map(([label, tokens]) => ({ label, tokens })).filter((s) => s.tokens > 0);
  all.sort((a, b) => b.tokens - a.tokens);
  if (all.length <= COLORS.length) return all;
  const rest = all.slice(COLORS.length - 1);
  return [...all.slice(0, COLORS.length - 1), { label: `${rest.length} other models`, tokens: rest.reduce((sum, s) => sum + s.tokens, 0) }];
}

const at = (share: number) => ({ x: Math.cos(2 * Math.PI * share), y: Math.sin(2 * Math.PI * share) });

/** Short enough for the hole: 9,999, then 10K, 1.3M. */
const centre = (n: number) => (n < 10_000 ? n.toLocaleString() : n.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 1 }));

const percent = (share: number) => (share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`);

export function TokensDonut({ models }: { models: AdminOverview["models"] }) {
  const [active, setActive] = useState<number | null>(null);
  const slices = toSlices(models);
  const total = slices.reduce((sum, s) => sum + s.tokens, 0);
  const shares = slices.map((s) => s.tokens / total);
  const starts = shares.map((_, i) => shares.slice(0, i).reduce((sum, s) => sum + s, 0));
  const current = active === null ? undefined : slices[active];

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6">
      <div className="relative w-full max-w-96" aria-hidden="true">
        <motion.svg
          viewBox="-1.15 -1.15 2.3 2.3"
          className="w-full overflow-visible"
          initial={{ rotate: -180, scale: 0 }}
          animate={{ rotate: -90, scale: 1 }}
          transition={{ type: "spring", stiffness: 100, damping: 20 }}
        >
          {slices.map((s, i) => {
            const share = shares[i]!;
            const from = at(starts[i]!);
            const to = at(starts[i]! + share);
            const middle = at(starts[i]! + share / 2);
            const shape = {
              fill: COLORS[i],
              className: cn("transition-[translate,opacity] duration-200", LINE),
              strokeWidth: 0.022,
              strokeLinejoin: "round" as const,
              style: {
                opacity: active === null || active === i ? 1 : 0.3,
                translate: active === i && slices.length > 1 ? `${middle.x * 0.08}px ${middle.y * 0.08}px` : "0px 0px",
              },
              onPointerEnter: () => setActive(i),
              onPointerLeave: () => setActive(null),
            };
            // An arc can't go all the way round, so a lone model gets a circle.
            return slices.length === 1 ? (
              <circle key={s.label} r="1" {...shape} />
            ) : (
              <path key={s.label} d={`M${from.x} ${from.y}A1 1 0 ${share > 0.5 ? 1 : 0} 1 ${to.x} ${to.y}L0 0Z`} {...shape} />
            );
          })}
          <circle r="0.58" className={cn("fill-card", LINE)} strokeWidth="0.022" />
        </motion.svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold tracking-tight tabular-nums">{centre(current?.tokens ?? total)}</span>
          <span className="mt-1.5 rounded-full border-2 border-input bg-hero px-2.5 py-0.5 text-xs font-semibold">{active === null ? "tokens in total" : `${percent(shares[active] ?? 0)} of tokens`}</span>
        </div>
      </div>

      <ul className="w-full">
        {slices.map((s, i) => (
          <li
            key={s.label}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(null)}
            className={cn("flex items-center gap-2 rounded-lg border-2 border-transparent p-2 text-sm transition-colors", active === i && "border-input bg-card")}
          >
            <Swatch color={COLORS[i]!} />
            <span className="min-w-0 font-medium break-words">{s.label}</span>
            <span className="ml-auto text-muted-foreground tabular-nums">{s.tokens.toLocaleString()}</span>
            <span className="w-11 text-right font-bold tabular-nums">{percent(shares[i]!)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
