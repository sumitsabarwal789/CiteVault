import { cn } from "@/lib/utils";

/** The home page's rounded outline with the solid shadow of https://21st.dev/@daiwiikharihar/components/bento-dashboard */
export const BLOCK = "rounded-2xl border-2 border-input bg-card shadow-[4px_4px_0_0] shadow-input/60";

/** The outline of the shapes inside charts. */
export const LINE = "stroke-muted-foreground";

/** Bright in light mode, pastel in dark mode. */
export const FILL = {
  red: "light-dark(#f87171, #f5b5b0)",
  green: "light-dark(#4ade80, #a8e0c0)",
  blue: "light-dark(#60a5fa, #a9cdf5)",
  yellow: "light-dark(#fbbf24, #f6dc9a)",
  purple: "light-dark(#a78bfa, #cbbdf5)",
  orange: "light-dark(#fb923c, #f8c9a0)",
};

export function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" className="size-3.5 shrink-0 rounded-sm border-2 border-muted-foreground" style={{ background: color }} />;
}

interface PanelProps {
  title: string;
  note?: string;
  className?: string;
  children: React.ReactNode;
}

export function Panel({ title, note, className, children }: PanelProps) {
  return (
    <section className={cn("relative isolate flex min-w-0 flex-col overflow-hidden p-5 sm:p-7", BLOCK, className)}>
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(var(--foreground)_1px,transparent_1px)] bg-size-[14px_14px] opacity-[0.06]"
      />
      <div className="mb-5 border-b-2 border-input pb-3">
        <h2 className="text-2xl font-bold tracking-[-0.03em]">{title}</h2>
        {note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}
