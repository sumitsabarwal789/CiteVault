"use client";

/* Adapted from "Prompt Bond", part of 000h by Cojeev (MIT licence):
   https://21st.dev/@luv-jeri_c92deb60/components/prompt-bond
   The original plays a scripted story. Here the creatures react to a real question:
   one walks along as you type, and they hop while the answer is written. */

import { ArrowUp, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createMembrane, type Cell, type Tone } from "@/components/ui/membrane";
import { createSlowCheck, isLowEnd, rememberSlow, useReducedMotion } from "@/lib/device";
import { cn } from "@/lib/utils";

/** The pill first, matching --card and --input in globals.css, then the creatures. */
const CREATURES: Tone[] = [
  { fill: "#f7b7a3", deep: "#d9836a" },
  { fill: "#f6dc9a", deep: "#d3a94c" },
  { fill: "#cbbdf5", deep: "#9683d3" },
];
const TONES = {
  light: [{ fill: "#ffffff", deep: "#d3d1cd" }, ...CREATURES],
  dark: [{ fill: "#252525", deep: "#4d4d4d" }, ...CREATURES],
};

interface PromptBondProps {
  value: string;
  onChange: (value: string) => void;
  onAsk: (question: string) => void;
  /** An answer is being written. */
  busy: boolean;
  placeholder: string;
  maxLength: number;
  /** Questions to start with. Hidden when compact. */
  suggestions: string[];
  /** Just the box, stuck to the bottom of the page. */
  compact?: boolean;
  /** Shown above the box unless compact. */
  children: React.ReactNode;
}

export function PromptBond({ value, onChange, onAsk, busy, placeholder, maxLength, suggestions, compact = false, children }: PromptBondProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const eyesRef = useRef<(HTMLSpanElement | null)[]>([]);
  const still = useReducedMotion();
  const [plain, setPlain] = useState(false);

  // What the drawing loop reads, so typing doesn't restart it.
  const live = useRef({ busy, compact, value });
  const redraw = useRef<() => void>(() => {});
  useEffect(() => {
    live.current = { busy, compact, value };
    redraw.current();
  }, [busy, compact, value]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const form = formRef.current;
    const input = inputRef.current;
    if (!stage || !canvas || !form || !input) return;

    let membrane = createMembrane(canvas);
    if (!membrane) {
      setPlain(true);
      return;
    }

    const text = document.createElement("canvas").getContext("2d");
    const pill = { x: 0, y: 0, hw: 0, hh: 0 };
    let bodies: { x: number; y: number }[] | null = null;
    let pointer: { x: number; y: number } | null = null;
    let frame = 0;
    let last = 0;
    let time = 0;
    let visible = false;
    // Slow devices get fewer pixels and half the frames. If that isn't enough, the loop stops.
    let low = isLowEnd();
    let stopped = still;
    let isSlow = createSlowCheck();

    function measure() {
      const s = stage!.getBoundingClientRect();
      const f = form!.getBoundingClientRect();
      Object.assign(pill, { x: f.left - s.left + f.width / 2, y: f.top - s.top + f.height / 2, hw: f.width / 2, hh: f.height / 2 });
      membrane?.resize(s.width, s.height, low ? 1 : 2);
      if (text) text.font = getComputedStyle(input!).font;
      paint(0);
    }

    function paint(delta: number) {
      if (!membrane || pill.hw === 0) return;
      time += delta;
      const { busy, compact, value } = live.current;
      const left = pill.x - pill.hw;
      const top = pill.y - pill.hh;
      const k = compact ? 0.78 : 1;
      const caret = Math.min(left + 20 + (text?.measureText(value).width ?? 0), pill.x + pill.hw - 64);

      const targets = [
        { x: Math.max(left + 44, caret), y: top - 11 * k },
        compact ? { x: pill.x + pill.hw - 40, y: top - 8 * k } : { x: pill.x + pill.hw * 0.62, y: pill.y + pill.hh + 11 },
        { x: pill.x + pill.hw * 0.55 + Math.sin(time * 0.35) * 46, y: top - 58 + Math.sin(time * 0.8) * 9 },
      ].slice(0, compact ? 2 : 3);
      if (busy) {
        targets.forEach((t, i) => {
          t.x = pill.x + Math.sin(time * 1.5 + i * 2.2) * pill.hw * 0.7;
          if (i < 2) t.y += (t.y < pill.y ? -1 : 1) * Math.abs(Math.sin(time * 5 + i)) * 12 * k;
        });
      }

      const ease = delta === 0 ? 1 : 1 - Math.exp(-delta * 7);
      bodies = targets.map((t, i) => {
        const b = bodies?.[i] ?? t;
        return { x: b.x + (t.x - b.x) * ease, y: b.y + (t.y - b.y) * ease };
      });

      const breath = 1 + Math.sin(time * 2) * 0.03;
      const sizes = [
        { hw: 17 * k, hh: 23 * k },
        { hw: 16 * k, hh: compact ? 16 * k : 22 },
        { hw: 16, hh: 12 },
      ];
      const cells: Cell[] = [{ ...pill, r: pill.hh, tone: 0, rot: 0 }];
      bodies.forEach((b, i) => {
        const size = sizes[i]!;
        // Leans the way it is walking.
        const lean = Math.max(-0.35, Math.min(0.35, (targets[i]!.x - b.x) * 0.012));
        cells.push({ ...b, hw: size.hw / breath, hh: size.hh * breath, r: size.hw, tone: i + 1, rot: i === 2 ? Math.sin(time * 0.6) * 0.25 : lean });
      });
      membrane.draw(cells, time);

      const look = pointer ?? { x: caret, y: pill.y };
      eyesRef.current.forEach((el, i) => {
        const b = bodies![i];
        if (!el) return;
        el.style.opacity = b ? "1" : "0";
        if (!b) return;
        const far = Math.hypot(look.x - b.x, look.y - b.y) || 1;
        const reach = Math.min(1, far / 60) * 4 * k;
        const blink = (time + i * 1.9) % 5 < 0.14 ? 0.1 : 1;
        const lift = i === 0 || (i === 1 && compact) ? -6 * k : i === 1 ? 6 : 0;
        el.style.transform = `translate(${b.x + ((look.x - b.x) / far) * reach}px, ${b.y + lift + ((look.y - b.y) / far) * reach}px) translate(-50%, -50%) scale(${k}, ${k * blink})`;
      });
    }

    function tick(now: number) {
      if (isSlow(now)) {
        rememberSlow();
        stopped = low;
        low = true;
        measure();
        if (stopped) return;
      }
      frame = requestAnimationFrame(tick);
      if (low && now - last < 30) return;
      paint(Math.min((now - last) / 1000, 0.05));
      last = now;
    }
    /** Runs only while it can be seen. */
    function schedule() {
      cancelAnimationFrame(frame);
      if (!visible || stopped) return;
      isSlow = createSlowCheck();
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    function recolor() {
      membrane?.setTones(document.documentElement.classList.contains("dark") ? TONES.dark : TONES.light);
      paint(0);
    }
    function onPointer(e: PointerEvent) {
      if (e.pointerType === "touch") return;
      const s = stage!.getBoundingClientRect();
      pointer = { x: e.clientX - s.left, y: e.clientY - s.top };
    }
    function onType() {
      pointer = null; // look at the text instead
    }
    function onLost(e: Event) {
      e.preventDefault();
      membrane = null;
    }
    function onRestored() {
      membrane = createMembrane(canvas!);
      recolor();
      measure();
    }

    // Without the loop, each change draws one frame.
    redraw.current = () => stopped && paint(0);
    recolor();
    const sizes = new ResizeObserver(measure);
    sizes.observe(stage);
    sizes.observe(form);
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      schedule();
    });
    seen.observe(stage);
    const theme = new MutationObserver(recolor);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    if (!still) window.addEventListener("pointermove", onPointer, { passive: true });
    input.addEventListener("input", onType);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    return () => {
      cancelAnimationFrame(frame);
      redraw.current = () => {};
      sizes.disconnect();
      seen.disconnect();
      theme.disconnect();
      window.removeEventListener("pointermove", onPointer);
      input.removeEventListener("input", onType);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      membrane?.dispose();
    };
  }, [still]);

  function submit(question: string) {
    const q = question.trim();
    if (q && !busy) onAsk(q);
  }

  return (
    <div className={cn("isolate", compact ? "sticky bottom-4 mt-4" : "relative my-auto text-center")}>
      {!compact && children}

      <div className={cn("relative", !compact && "mt-20")}>
        <div ref={stageRef} aria-hidden="true" className="pointer-events-none absolute -inset-x-4 -top-24 -bottom-12 -z-10">
          <canvas ref={canvasRef} className="absolute inset-0 size-full" />
          {!plain &&
            CREATURES.map((c, i) => (
              <span key={c.fill} ref={(el) => void (eyesRef.current[i] = el)} className="absolute top-0 left-0 flex gap-1.5 opacity-0">
                <i className="h-[7px] w-[3.5px] rounded-full bg-[#25272d]" />
                <i className="h-[7px] w-[3.5px] rounded-full bg-[#25272d]" />
              </span>
            ))}
        </div>
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            submit(value);
          }}
          className={cn(
            "flex h-14 items-center gap-2 rounded-full pr-2.5 pl-5 shadow-float focus-within:ring-3 focus-within:ring-ring/40",
            plain && "border border-input bg-card",
          )}
        >
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            maxLength={maxLength}
            aria-label="Question"
            className="min-w-0 flex-1 bg-transparent py-1.5 outline-none placeholder:text-muted-foreground"
          />
          <Button type="submit" size="icon-lg" disabled={busy || !value.trim()} aria-label={busy ? "Answering" : "Ask"} className="rounded-full">
            {busy ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <ArrowUp />}
          </Button>
        </form>
      </div>

      {!compact && (
        <div className="mt-14">
          <p className="text-sm font-medium">Or start with one of these</p>
          <ul className="mt-3 flex flex-wrap justify-center gap-2.5">
            {suggestions.map((s) => (
              <li key={s}>
                <Button type="button" variant="outline" onClick={() => submit(s)} className="h-auto min-h-9 rounded-full bg-card py-1.5 whitespace-normal hover:bg-accent dark:bg-card dark:hover:bg-accent">
                  {s}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
