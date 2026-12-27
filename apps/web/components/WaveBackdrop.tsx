import waves from "@/components/home/art/waves.svg";
import { cn } from "@/lib/utils";

/** The home page's banner, behind the whole page. Pass "absolute" to fill a relative, isolated parent instead. */
export function WaveBackdrop({ className = "fixed" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("inset-0 -z-10 bg-hero", className)}>
      <div className="absolute inset-0 bg-top bg-repeat opacity-25 dark:opacity-10" style={{ backgroundImage: `url("${waves.src}")` }} />
    </div>
  );
}
