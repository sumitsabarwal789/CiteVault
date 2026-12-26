"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

const WORDS = [
  { text: "Ask", pill: "#ffe2ab", dot: "#ffb110" },
  { text: "Search", pill: "#d3e9fd", dot: "#2383e2" },
  { text: "Question", pill: "#d5eedb", dot: "#2f9e4f" },
];

/** The coloured word in the headline. Goes through the list once, then stops on the first word. */
export function RotatingWord() {
  const [step, setStep] = useState(0);
  const [width, setWidth] = useState<number>();
  const wordRef = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  const word = WORDS[step % WORDS.length]!;

  useEffect(() => {
    if (reduced || step >= WORDS.length) return;
    const t = setTimeout(() => setStep((s) => s + 1), 2200);
    return () => clearTimeout(t);
  }, [reduced, step]);

  // Measured so the pill can glide between word lengths. Watches for the font loading and resizes too.
  useEffect(() => {
    const el = wordRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.offsetWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <span
      className="relative top-[0.035em] inline-flex items-center gap-[0.16em] rounded-full px-[0.34em] py-[0.02em] align-bottom font-medium text-[#111] transition-colors duration-300"
      style={{ background: word.pill }}
    >
      <span className="size-[0.36em] shrink-0 rounded-full transition-colors duration-300" style={{ background: word.dot }} />
      <span className="sr-only">{WORDS[0]!.text}</span>
      <span aria-hidden="true" className="overflow-hidden transition-[width] duration-300" style={{ width }}>
        <span ref={wordRef} className="inline-block whitespace-nowrap">
          {word.text}
        </span>
      </span>
    </span>
  );
}
