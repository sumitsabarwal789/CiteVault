import { ArrowUp, FileText, Sun, Upload } from "lucide-react";
import { Logo } from "@/components/Logo";
import { cn } from "@/lib/utils";

/* Drawings of the app with made-up content. Each is one image to screen readers. */

const FILES = [
  { name: "Employee handbook", color: "#2383e2" },
  { name: "Office lease", color: "#d9730d" },
  { name: "Travel policy", color: "#2f9e4f" },
  { name: "Safety manual", color: "#cf3f36" },
];

function PagePill() {
  return <span className="rounded-full bg-secondary px-2 py-0.5 text-[0.85em] font-medium whitespace-nowrap text-secondary-foreground">p. 12</span>;
}

function PaperLines({ widths }: { widths: number[] }) {
  return widths.map((w, i) => <span key={i} className="block h-1.5 rounded-full bg-accent" style={{ width: `${w}%` }} />);
}

/** A page with the cited passage highlighted. */
function Paper({ className }: { className?: string }) {
  return (
    <div className={cn("light space-y-2.5 bg-card p-5 text-foreground text-left shadow-soft", className)}>
      <p className="text-[13px] font-bold">4. Paid leave</p>
      <PaperLines widths={[96, 88, 93]} />
      <p className="rounded-sm bg-[#fff1b8] px-1.5 py-1 text-[11px] leading-relaxed">
        Full-time employees accrue twenty days of paid vacation per calendar year.
      </p>
      <PaperLines widths={[91, 97, 64]} />
      <p className="pt-2 text-[13px] font-bold">5. Expenses</p>
      <PaperLines widths={[94, 86, 90, 42]} />
      <p className="pt-2 text-right text-[10px] text-muted-foreground">12</p>
    </div>
  );
}

export function AppMockup() {
  return (
    <div
      role="img"
      aria-label="CiteVault answering a question about an employee handbook, with the cited passage highlighted on page 12"
      className="overflow-hidden rounded-xl border-3 border-t-0 border-frame bg-frame text-left text-sm shadow-float"
    >
      <div className="flex h-9 items-center gap-1.5 px-2.5 text-xs font-medium text-white/70">
        <Logo className="mr-1 size-5" />
        <span className="flex items-center gap-1.5 rounded-sm bg-white/15 px-2 py-1 text-white">
          <FileText className="size-3.5" /> Documents
        </span>
        <span className="px-2 py-1">Admin</span>
        <Sun className="ml-auto size-3.5" />
        <span className="px-2 max-sm:hidden">you@example.com</span>
      </div>
      <div className="grid overflow-hidden rounded-t-[10px] rounded-b-lg bg-card md:grid-cols-[1fr_19rem] lg:h-[29rem] lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[15rem_1fr_19rem]">
        <div className="space-y-1 border-r border-border bg-surface p-4 max-lg:hidden">
          <p className="px-2 pt-1 pb-2 text-xs font-semibold text-muted-foreground">Documents</p>
          {FILES.map((f, i) => (
            <p key={f.name} className={cn("flex items-center gap-2.5 rounded-md px-2.5 py-2", i === 0 && "bg-accent font-medium")}>
              <FileText className="size-4 shrink-0" style={{ color: f.color }} />
              {f.name}
            </p>
          ))}
          <p className="mt-5 flex items-center justify-center gap-2 rounded-md border border-input bg-card py-1.5 font-semibold">
            <Upload className="size-4" /> Upload
          </p>
        </div>
        <div className="flex min-h-96 flex-col p-5 sm:p-7">
          <p className="text-xl font-bold tracking-tight">Employee handbook</p>
          <p className="mt-6 ml-auto max-w-[85%] rounded-xl bg-accent px-3.5 py-2.5">How many vacation days do I get?</p>
          <p className="mt-5 leading-relaxed">
            Full-time employees get twenty days of paid vacation each calendar year. <PagePill />
          </p>
          <div className="min-h-4 flex-1" />
          <p className="mb-4 rounded-lg bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">[1]</span> <PagePill /> Full-time employees accrue twenty days of paid vacation per calendar year.
          </p>
          <div className="flex items-center justify-between rounded-xl border border-border py-1.5 pr-1.5 pl-4 text-muted-foreground shadow-soft">
            Ask another question
            <span className="grid size-8 place-items-center rounded-full bg-primary text-white">
              <ArrowUp className="size-4" />
            </span>
          </div>
        </div>
        <div className="space-y-4 border-l border-border bg-muted p-5 max-md:hidden">
          <p className="text-xs font-medium">Page 12 of 34</p>
          <Paper />
          <div className="light space-y-2.5 bg-card p-5 text-foreground shadow-soft max-lg:hidden">
            <p className="text-[13px] font-bold">6. Travel</p>
            <PaperLines widths={[92, 97, 85, 95, 89, 70]} />
          </div>
        </div>
      </div>
    </div>
  );
}
