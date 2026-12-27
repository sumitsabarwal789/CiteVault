"use client";

import { useInView } from "motion/react";
import dynamic from "next/dynamic";
import { useRef } from "react";

const CompanionRobot = dynamic(() => import("@/components/ui/companion-robot"), { ssr: false });

/** The 3D code is large, so it only loads once the reader scrolls near it. */
export function AskRobot() {
  const box = useRef<HTMLDivElement>(null);
  const near = useInView(box, { once: true, margin: "600px 0px" });
  return (
    // Holds the robot's space, so nothing moves when it arrives.
    <div ref={box} className="mx-auto aspect-[4/5] w-full max-w-72 sm:max-w-96 lg:max-w-[27rem]">
      {near && <CompanionRobot label="CiteVault robot" screenTitle="Ask me" ledColor="#4a9ff0" />}
    </div>
  );
}
