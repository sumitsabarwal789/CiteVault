"use client";

import { motion } from "motion/react";
import { useState } from "react";
import type { AdminOverview } from "@/lib/api";
import { cn } from "@/lib/utils";
import { FILL, Swatch } from "./Panel";

const SERIES = [
  { key: "cloud", label: "Cloud model", color: FILL.blue },
  { key: "ollama", label: "Ollama", color: FILL.orange },
] as const;

const PLOT_HEIGHT = 220;

/** Days are UTC, so they must be formatted in UTC too or they shift by one. */
const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });

/** The smallest of 2, 4, 10, 20, 40, 100... that fits, so the halfway line is a whole number. */
function axisMax(value: number): number {
  for (let unit = 1; ; unit *= 10) {
    for (const step of [2, 4, 10]) if (step * unit >= value) return step * unit;
  }
}

export function AnswersChart({ daily }: { daily: AdminOverview["daily"] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = axisMax(Math.max(...daily.map((d) => d.cloud + d.ollama)));
  const week = daily.length <= 7;
  const current = active === null ? undefined : daily[active];

  return (
    <div className="space-y-3">
      <div className="flex gap-4 text-xs text-muted-foreground">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <Swatch color={s.color} />
            {s.label}
          </span>
        ))}
      </div>

      <div className="flex gap-2" aria-hidden="true">
        <div className="flex flex-col justify-between text-right text-xs leading-none text-muted-foreground tabular-nums" style={{ height: PLOT_HEIGHT }}>
          {[max, max / 2, 0].map((n) => (
            <span key={n}>{n}</span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height: PLOT_HEIGHT }} onPointerLeave={() => setActive(null)}>
            <div className="absolute inset-x-0 top-0 border-t border-border" />
            <div className="absolute inset-x-0 top-1/2 border-t border-border" />
            <div className="absolute inset-x-0 bottom-0 border-t-2 border-input" />
            <div className="absolute inset-0 flex">
              {daily.map((d, i) => (
                <div
                  key={d.day}
                  className={`flex min-w-0 flex-1 flex-col-reverse items-center rounded-t-md px-px ${week ? "sm:px-1.5" : ""} ${active === i ? "bg-muted" : ""}`}
                  onPointerEnter={() => setActive(i)}
                  onPointerDown={() => setActive(i)}
                >
                  {SERIES.filter((s) => d[s.key] > 0).map((s, n, shown) => (
                    <motion.div
                      key={s.key}
                      className={cn(
                        "w-full max-w-14 shrink border-muted-foreground",
                        // 90 bars are too thin to outline.
                        daily.length <= 30 && "border-2",
                        n === shown.length - 1 ? (week ? "rounded-t-lg" : "rounded-t") : "border-t-0",
                      )}
                      style={{ background: s.color }}
                      initial={{ height: 0 }}
                      animate={{ height: `${(d[s.key] / max) * 100}%` }}
                      transition={{ type: "spring", stiffness: 200, damping: 24, delay: (i / daily.length) * 0.3 }}
                    />
                  ))}
                </div>
              ))}
            </div>
            {current && active !== null && (
              <div
                className="pointer-events-none absolute top-0 z-10 rounded-lg border-2 border-input bg-popover px-3 py-2 text-xs whitespace-nowrap"
                style={active < daily.length / 2 ? { left: `${((active + 1) / daily.length) * 100}%` } : { right: `${(1 - active / daily.length) * 100}%` }}
              >
                <p className="font-bold">{dayLabel(current.day)}</p>
                {SERIES.map((s) => (
                  <p key={s.key} className="text-muted-foreground">
                    {s.label}: {current[s.key]}
                  </p>
                ))}
              </div>
            )}
          </div>
          {week ? (
            <div className="mt-1.5 flex text-center text-xs font-medium text-muted-foreground">
              {daily.map((d) => (
                <span key={d.day} className="min-w-0 flex-1">
                  {weekday(d.day)}
                </span>
              ))}
            </div>
          ) : (
            <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
              <span>{dayLabel(daily[0]!.day)}</span>
              <span>{dayLabel(daily.at(-1)!.day)}</span>
            </div>
          )}
        </div>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">Day</th>
                {SERIES.map((s) => (
                  <th key={s.key} className="py-1 text-right font-normal">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {daily.toReversed().map((d) => (
                <tr key={d.day} className="border-t border-border">
                  <td className="py-1">{dayLabel(d.day)}</td>
                  {SERIES.map((s) => (
                    <td key={s.key} className="py-1 text-right">
                      {d[s.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
