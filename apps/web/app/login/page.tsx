import { AuthForm } from "./AuthForm";
import { Page } from "@/components/Page";
import { safeReturnTo } from "@/lib/returnTo";
import { LoginButtons } from "./LoginButtons";

export const metadata = { title: "Sign in · CiteVault" };

const ERRORS: Record<string, string> = {
  access_denied: "Sign-in was cancelled.",
  invalid_state: "That sign-in link expired. Please try again.",
  email_unverified: "Your account needs a verified email address.",
  oauth_failed: "Sign-in failed. Please try again.",
  signups_closed: "Sign-up is closed on this site.",
  invalid_request: "Sign-in failed. Please try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; returnTo?: string }> }) {
  const { error, returnTo } = await searchParams;
  const message = error ? (ERRORS[error] ?? ERRORS.oauth_failed) : null;
  const target = safeReturnTo(returnTo);

  return (
    <Page narrow title="Sign in" description="Welcome back.">
      <div className="space-y-6">
      {message && <p className="rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">{message}</p>}
      <AuthForm mode="login" returnTo={target} />
      <LoginButtons returnTo={target} />
      </div>
    </Page>
  );
}
