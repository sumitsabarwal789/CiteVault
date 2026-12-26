import { Check } from "lucide-react";
import waves from "./art/waves.svg";
import { AppMockup } from "./Mockups";
import { StartButtons } from "./StartButtons";

const CHECKS = ["Cited answers", "PDF, text and Markdown", "Private to your account", "Works offline"];

/** A page wearing glasses. Peeks over the top of the app preview. */
function Mascot() {
  return (
    <svg viewBox="0 0 84 100" aria-hidden="true" className="w-20">
      <g stroke="#25272d" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
        <path d="M14 10a6 6 0 0 1 6-6h34l18 18v76H14z" fill="#fff6e0" />
        <path d="M54 4v12a6 6 0 0 0 6 6h12z" fill="#f3c969" />
        <path d="M24 14h18M24 21h12" stroke="#d9c79b" />
        <path d="M41 42h4M14 39l5 1M72 39l-5 1" fill="none" />
        <circle cx="30" cy="42" r="11" fill="#fff" />
        <circle cx="56" cy="42" r="11" fill="#fff" />
        <path d="M37 59q6 6 12 0" fill="none" />
      </g>
      <circle cx="33" cy="44" r="4.5" fill="#25272d" />
      <circle cx="59" cy="44" r="4.5" fill="#25272d" />
      <circle cx="34.5" cy="42.5" r="1.5" fill="#fff" />
      <circle cx="60.5" cy="42.5" r="1.5" fill="#fff" />
      <circle cx="21" cy="57" r="3.5" fill="#f7b7a3" />
      <circle cx="65" cy="57" r="3.5" fill="#f7b7a3" />
    </svg>
  );
}

export function Hero() {
  return (
    // Starts behind the see-through site header.
    <section className="relative -mt-16 pt-16 text-center">
      <div aria-hidden="true" className="absolute inset-x-0 top-0 bottom-32 -z-10 overflow-hidden bg-hero lg:bottom-80">
        <div className="absolute inset-0 bg-top bg-repeat-x opacity-25 dark:opacity-10" style={{ backgroundImage: `url("${waves.src}")` }} />
      </div>

      <div className="mx-auto w-full max-w-[74rem] px-4 sm:px-6">
        <h1 className="pt-10 text-[clamp(1.75rem,7vw,2.75rem)] leading-[1.3] font-normal tracking-[-0.025em] sm:pt-14">
          Ask your documents.
          <br />
          <strong className="font-bold">See the source.</strong>
        </h1>

        <ul className="mx-auto mt-8 grid w-fit gap-x-7 gap-y-2 rounded-xl border-2 border-foreground bg-card px-6 py-2.5 text-left text-[15px] font-semibold shadow-soft sm:mt-12 sm:grid-cols-2 lg:flex lg:rounded-full">
          {CHECKS.map((c) => (
            <li key={c} className="flex items-center gap-2.5">
              <Check aria-hidden="true" className="size-4.5 shrink-0 text-[#2aa77a]" /> {c}
            </li>
          ))}
        </ul>

        {/* Over the preview on wide screens, above it on narrow ones where it would cover the text. */}
        <div className="relative mt-8 lg:mt-[5.5rem]">
          <div className="mb-24 lg:absolute lg:inset-x-0 lg:top-[52%] lg:z-10 lg:mb-0 lg:-translate-y-1/2">
            <StartButtons hero />
          </div>
          <div className="relative">
            <div className="absolute bottom-full left-5 -mb-8 animate-in delay-500 duration-700 fill-mode-backwards slide-in-from-bottom-24 motion-reduce:animate-none">
              <Mascot />
            </div>
            <div className="relative">
              <AppMockup />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
