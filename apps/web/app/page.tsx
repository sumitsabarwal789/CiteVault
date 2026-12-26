import Link from "next/link";
import { FileSearch, Landmark, Quote, ReceiptText, ScrollText } from "lucide-react";
import laptopArt from "@/components/home/art/laptop.svg";
import lockArt from "@/components/home/art/lock.svg";
import questionArt from "@/components/home/art/question.svg";
import sourceArt from "@/components/home/art/source.svg";
import { Hero } from "@/components/home/Hero";
import { StartButtons } from "@/components/home/StartButtons";
import { Logo } from "@/components/Logo";
import { GradientCard } from "@/components/ui/gradient-card";

const HEADING = "text-4xl font-bold tracking-[-0.035em] text-balance sm:text-[3.375rem] sm:leading-[1.1]";
const WIDTH = "mx-auto w-full max-w-[78rem] px-6";

const QUESTIONS = [
  { icon: ScrollText, color: "#0075de", text: "Find a clause in a contract" },
  { icon: ReceiptText, color: "#b86e00", text: "Look up a rule in a policy" },
  { icon: FileSearch, color: "#d8402b", text: "Pull a figure from a report" },
  { icon: Landmark, color: "#1f8a3d", text: "Check a date in a lease" },
  { icon: Quote, color: "#4b3fc4", text: "Locate a quote in a paper" },
];

const PROMISES = [
  {
    gradient: "orange",
    badgeText: "No guessing",
    badgeColor: "#f59e0b",
    title: "It says when it doesn't know",
    description: "If your document doesn't cover the question, you're told so instead of getting a guess.",
    ctaText: "Ask a question",
    ctaHref: "/documents",
    imageUrl: questionArt.src,
  },
  {
    gradient: "gray",
    badgeText: "Sources included",
    badgeColor: "#2f73dc",
    title: "Every answer shows its source",
    description: "You see the passages it used, with page numbers for PDFs.",
    ctaText: "Try it on a document",
    ctaHref: "/documents",
    imageUrl: sourceArt.src,
  },
  {
    gradient: "purple",
    badgeText: "Private to you",
    badgeColor: "#8b5cf6",
    title: "Your files stay in your account",
    description: "Other people who use this app can't open your documents or search them.",
    ctaText: "Add a document",
    ctaHref: "/documents",
    imageUrl: lockArt.src,
  },
  {
    gradient: "green",
    badgeText: "Works offline",
    badgeColor: "#10b981",
    title: "It can answer without the cloud",
    description: "When the cloud model can't be reached, one running locally can take over.",
    ctaText: "Open your documents",
    ctaHref: "/documents",
    imageUrl: laptopArt.src,
  },
] as const;

const FOOTER_LINKS = [
  { href: "/documents", label: "Documents" },
  { href: "/login", label: "Sign in" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/signup", label: "Create an account" },
];

export default function HomePage() {
  return (
    <>
      <main>
        <Hero />

        <section className={`${WIDTH} pt-24 sm:pt-32`}>
          <h2 className="text-sm text-muted-foreground">Things to try</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {QUESTIONS.map(({ icon: Icon, color, text }) => (
              <li key={text} className="rounded-xl border border-border p-6 max-lg:flex max-lg:items-center max-lg:gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full text-white" style={{ background: color }}>
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <span className="block leading-6 font-bold text-balance lg:mt-6">{text}</span>
              </li>
            ))}
          </ul>
        </section>

        <section id="how-it-works" className={`${WIDTH} py-24 sm:py-32`}>
          <h2 className={HEADING}>Built to be honest.</h2>
          <ul className="mt-8 grid gap-6 md:grid-cols-2 lg:gap-8">
            {PROMISES.map((card) => (
              <li key={card.title}>
                <GradientCard {...card} />
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-muted px-6 py-24 text-center sm:py-36">
          <h2 className="mb-5 text-4xl font-bold tracking-[-0.035em] text-balance sm:text-[2.625rem]">Ask your first question.</h2>
          <StartButtons />
        </section>
      </main>

      <footer className={`${WIDTH} flex flex-wrap items-start justify-between gap-x-16 gap-y-10 py-16`}>
        <div>
          <p className="flex items-center gap-3 text-2xl font-bold tracking-tight">
            <Logo className="size-9" /> CiteVault
          </p>
          <p className="mt-4 text-sm text-muted-foreground">Answers that show their source.</p>
        </div>
        <nav aria-label="Footer" className="text-sm font-medium">
          <ul className="grid grid-cols-2 gap-x-16 gap-y-2.5">
            {FOOTER_LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="hover:text-secondary-foreground">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </footer>
    </>
  );
}
