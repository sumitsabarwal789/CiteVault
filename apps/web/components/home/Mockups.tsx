import { ArrowUp, Check, FileText, Upload } from "lucide-react";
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
      className="overflow-hidden rounded-xl border border-border bg-card text-left text-sm shadow-float"
    >
      <div className="flex h-9 items-center gap-1.5 border-b border-border bg-muted px-4">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-2.5 rounded-full bg-input" />
        ))}
      </div>
      <div className="grid md:h-[27rem] md:grid-cols-[1fr_19rem] lg:grid-cols-[12rem_1fr_21rem]">
        <div className="space-y-1 border-r border-border bg-surface p-3 text-[13px] max-lg:hidden">
          <p className="flex items-center gap-2 px-2 pt-1 pb-3 font-semibold">
            <Logo className="size-5" /> CiteVault
          </p>
          <p className="px-2 pb-1 text-xs text-muted-foreground">Documents</p>
          {FILES.map((f, i) => (
            <p key={f.name} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5", i === 0 && "bg-accent font-medium")}>
              <FileText className="size-3.5 shrink-0" style={{ color: f.color }} />
              {f.name}
            </p>
          ))}
        </div>
        <div className="flex min-h-80 flex-col p-5 sm:p-7">
          <p className="text-xl font-bold tracking-tight">Employee handbook</p>
          <p className="mt-6 ml-auto max-w-[85%] rounded-xl bg-accent px-3.5 py-2.5">How many vacation days do I get?</p>
          <p className="mt-5 leading-relaxed">
            Full-time employees get twenty days of paid vacation each calendar year. <PagePill />
          </p>
          <div className="mt-auto flex items-center justify-between rounded-xl border border-border py-1.5 pr-1.5 pl-4 text-muted-foreground shadow-soft">
            Ask another question
            <span className="grid size-8 place-items-center rounded-full bg-primary text-white">
              <ArrowUp className="size-4" />
            </span>
          </div>
        </div>
        <div className="border-l border-border bg-muted p-5 max-md:hidden">
          <Paper />
        </div>
      </div>
    </div>
  );
}

export function UploadMockup() {
  return (
    <div role="img" aria-label="A list of uploaded documents, three ready and one processing" className="rounded-t-xl bg-card p-5 shadow-soft sm:p-8">
      <p className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
        <Upload className="size-6 text-[#2383e2]" /> Documents
      </p>
      <div className="mt-5 divide-y divide-border border-y border-border text-sm">
        {FILES.map((f, i) => (
          <p key={f.name} className="flex items-center gap-2.5 py-3 font-medium">
            <FileText className="size-4 shrink-0" style={{ color: f.color }} />
            <span className="flex-1">{f.name}</span>
            <span className={cn("rounded-sm px-1.5 py-0.5 text-xs", i === 3 ? "bg-tag-yellow text-tag-yellow-ink" : "bg-tag-green text-tag-green-ink")}>
              {i === 3 ? "Processing" : "Ready"}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function AnswerMockup() {
  return (
    <div role="img" aria-label="An answer with a link to page 12" className="flex h-full flex-col rounded-t-xl bg-card p-5 shadow-soft sm:p-8">
      <p className="ml-auto max-w-[85%] rounded-xl bg-accent px-3.5 py-2.5 text-[15px]">When are expense reports due?</p>
      <p className="mt-5 text-[15px] leading-relaxed">
        Within thirty days of the purchase date. <PagePill />
      </p>
      <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
        <Check className="size-4 text-[#2f9e4f]" /> Found in Employee handbook
      </p>
    </div>
  );
}

export function PassageMockup() {
  return (
    <div role="img" aria-label="A document page with the cited passage highlighted" className="flex justify-center gap-5 px-6 pt-8 sm:justify-end lg:pr-12">
      <div className="mt-10 w-56 rounded-t-xl bg-card p-5 text-sm shadow-soft max-sm:hidden">
        <p className="leading-relaxed">
          You get twenty days each year. <PagePill />
        </p>
      </div>
      <Paper className="w-72 rounded-t-xl" />
    </div>
  );
}
