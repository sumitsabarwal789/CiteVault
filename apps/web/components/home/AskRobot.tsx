"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { createSlowCheck, isLowEnd, rememberSlow } from "@/lib/device";
import { cn } from "@/lib/utils";
import still from "./art/robot.webp";

const CompanionRobot = dynamic(() => import("@/components/ui/companion-robot"), { ssr: false });

/**
 * A picture of the robot, swapped for the 3D one when the reader scrolls near it. The 3D code is large
 * and draws all the time, so weak devices keep the picture, and so do ones that turn out to be slow.
 */
export function AskRobot() {
  const box = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"picture" | "loading" | "live">("picture");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        near.disconnect();
        if (!isLowEnd()) setMode("loading");
      },
      { rootMargin: "600px 0px" },
    );
    near.observe(el);
    return () => near.disconnect();
  }, []);

  useEffect(() => {
    const el = box.current;
    if (mode !== "live" || !el) return;
    let frame = 0;
    let isSlow = createSlowCheck();
    function tick(now: number) {
      if (isSlow(now)) {
        rememberSlow();
        setMode("picture");
        return;
      }
      frame = requestAnimationFrame(tick);
    }
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (!entry?.isIntersecting) return;
      isSlow = createSlowCheck();
      frame = requestAnimationFrame(tick);
    });
    seen.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
    };
  }, [mode]);

  const onReady = useCallback(() => setMode("live"), []);

  return (
    <div ref={box} className="relative mx-auto aspect-[4/5] w-full max-w-72 sm:max-w-96 lg:max-w-[27rem]">
      <img
        src={still.src}
        width={still.width}
        height={still.height}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn("pointer-events-none absolute inset-0 size-full", mode === "live" && "invisible")}
      />
      {mode !== "picture" && <CompanionRobot label="CiteVault robot" screenTitle="Ask me" ledColor="#4a9ff0" onReady={onReady} />}
    </div>
  );
}
