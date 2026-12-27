import { FileSearch, Landmark, Quote, ReceiptText, ScrollText } from "lucide-react";
import laptopArt from "@/components/home/art/laptop.svg";
import lockArt from "@/components/home/art/lock.svg";
import questionArt from "@/components/home/art/question.svg";
import sourceArt from "@/components/home/art/source.svg";
import { AskRobot } from "@/components/home/AskRobot";
import { Footer } from "@/components/home/Footer";
import { Hero } from "@/components/home/Hero";
import { StartButtons } from "@/components/home/StartButtons";
import { GradientCard } from "@/components/ui/gradient-card";

const HEADING = "text-4xl font-bold tracking-[-0.035em] text-balance sm:text-[3.375rem] sm:leading-[1.1]";
const WIDTH = "mx-auto w-full max-w-[78rem] px-6";

const QUESTIONS = [
  { icon: ScrollText, color: "#a9d3f5", text: "Find a clause in a contract" },
  { icon: ReceiptText, color: "#f6dc9a", text: "Look up a rule in a policy" },
  { icon: FileSearch, color: "#f7b7a3", text: "Pull a figure from a report" },
  { icon: Landmark, color: "#a8e0c0", text: "Check a date in a lease" },
  { icon: Quote, color: "#cbbdf5", text: "Locate a quote in a paper" },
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

export default function HomePage() {
  return (
    <>
      <main>
        <Hero />

        <section className={`${WIDTH} pt-24 sm:pt-32`}>
          <h2 className="text-2xl font-bold tracking-[-0.03em]">Things to try</h2>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {QUESTIONS.map(({ icon: Icon, color, text }) => (
              <li key={text} className="rounded-2xl bg-muted p-5 sm:max-lg:last:col-span-2 max-lg:flex max-lg:items-center max-lg:gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full text-[#25272d]" style={{ background: color }}>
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

        <section className="bg-muted py-16 sm:py-20">
          <div className={`${WIDTH} grid items-center gap-10 lg:grid-cols-2 lg:gap-16`}>
            <div className="text-center lg:text-left">
              <h2 className={HEADING}>Ask your first question.</h2>
              <p className="mx-auto mt-5 mb-8 max-w-md text-lg text-pretty text-muted-foreground lg:mx-0">
                Add a document and ask about it in your own words. The answer comes with the passages it used.
              </p>
              <StartButtons />
            </div>
            <AskRobot />
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
