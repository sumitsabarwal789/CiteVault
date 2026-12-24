import { AuthForm } from "./AuthForm";
import { safeReturnTo } from "@/lib/returnTo";
import { LoginButtons } from "./LoginButtons";

export const metadata = { title: "Sign in · CiteVault" };

const ERRORS: Record<string, string> = {
  access_denied: "Sign-in was cancelled.",
  invalid_state: "That sign-in link expired. Please try again.",
  email_unverified: "Your account needs a verified email address.",
  oauth_failed: "Sign-in failed. Please try again.",
  invalid_request: "Sign-in failed. Please try again.",
};


export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; returnTo?: string }> }) {
  const { error, returnTo } = await searchParams;
  const message = error ? (ERRORS[error] ?? ERRORS.oauth_failed) : null;
  const target = safeReturnTo(returnTo);

  return (
    <section className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      {message && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}
      <AuthForm mode="login" returnTo={target} />
      <LoginButtons returnTo={target} />
    </section>
  );
}
