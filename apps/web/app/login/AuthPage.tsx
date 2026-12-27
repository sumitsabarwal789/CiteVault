import { Page } from "@/components/Page";
import { WaveBackdrop } from "@/components/WaveBackdrop";
import { AuthForm } from "./AuthForm";

interface AuthPageProps {
  mode: "login" | "register";
  /** The second line of the heading, in bold. */
  title: string;
  /** The line above it. */
  intro: string;
  returnTo: string;
  /** Why the last sign-in attempt failed. */
  error?: string | null;
}

/** The layout shared by the sign-in and sign-up pages. */
export function AuthPage({ mode, title, intro, returnTo, error = null }: AuthPageProps) {
  return (
    <>
      <WaveBackdrop />
      <Page narrow>
        <h1 className="mb-20 text-center text-3xl leading-[1.25] tracking-[-0.025em] text-balance sm:text-4xl">
          {intro} <strong className="block font-bold">{title}</strong>
        </h1>
        <AuthForm mode={mode} returnTo={returnTo} initialError={error} />
      </Page>
    </>
  );
}
