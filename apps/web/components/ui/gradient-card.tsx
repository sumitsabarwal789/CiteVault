"use client";

// From https://21st.dev/@ravikatiyar162/components/gradient-card, with dark colors added
// and the whole card made clickable.

import { cva, type VariantProps } from "class-variance-authority";
import { ArrowRight } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import Link from "next/link";
import { cn } from "@/lib/utils";

const cardVariants = cva(
  "relative flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl p-6 shadow-sm sm:p-8 transition-shadow duration-300 hover:shadow-lg",
  {
    variants: {
      gradient: {
        orange: "bg-linear-to-br from-orange-100 to-amber-200/50 dark:from-[#33291c] dark:to-[#463620]",
        gray: "bg-linear-to-br from-slate-100 to-slate-200/50 dark:from-[#222b36] dark:to-[#2b3a4c]",
        purple: "bg-linear-to-br from-purple-100 to-indigo-200/50 dark:from-[#2b2639] dark:to-[#383052]",
        green: "bg-linear-to-br from-emerald-100 to-teal-200/50 dark:from-[#1c302a] dark:to-[#22443a]",
      },
    },
    defaultVariants: { gradient: "gray" },
  },
);

const cardAnimation = {
  rest: { scale: 1, y: 0 },
  hover: { scale: 1.01, y: -2 },
};

const imageAnimation = {
  rest: { scale: 1, rotate: 0 },
  hover: { scale: 1.1, rotate: 3 },
};

interface GradientCardProps extends VariantProps<typeof cardVariants> {
  className?: string;
  badgeText: string;
  badgeColor: string;
  title: string;
  description: string;
  ctaText: string;
  ctaHref: string;
  /** Decorative, so screen readers skip it. */
  imageUrl: string;
}

export function GradientCard({ className, gradient, badgeText, badgeColor, title, description, ctaText, ctaHref, imageUrl }: GradientCardProps) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div variants={cardAnimation} initial="rest" whileHover="hover" animate="rest" className="@container h-full">
        <div className={cn(cardVariants({ gradient }), className)}>
          <motion.img
            src={imageUrl}
            alt=""
            variants={imageAnimation}
            transition={{ type: "spring", stiffness: 400, damping: 15 }}
            className="pointer-events-none absolute -right-[7%] -bottom-5 w-[38%] opacity-90 @lg:-right-[10%] @lg:-bottom-1/4 @lg:w-3/5"
          />
          <div className="z-10 flex h-full flex-col">
            <p className="mb-4 inline-flex w-fit items-center gap-2 rounded-full bg-background/50 px-3 py-1 text-sm font-medium text-foreground/80 backdrop-blur-sm">
              <span className="size-2 rounded-full" style={{ backgroundColor: badgeColor }} />
              {badgeText}
            </p>
            <div className="grow">
              <h3 className="mb-2 max-w-xs text-2xl font-bold text-balance">{title}</h3>
              <p className="max-w-xs text-pretty text-foreground/75 @lg:max-w-64">{description}</p>
            </div>
            <Link
              href={ctaHref}
              className="group mt-14 inline-flex @lg:mt-6 w-fit items-center gap-2 text-sm font-semibold outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-3 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              {ctaText}
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
          </div>
        </div>
      </motion.div>
    </MotionConfig>
  );
}
