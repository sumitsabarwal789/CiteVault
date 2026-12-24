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
  const safeReturn = returnTo?.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/documents";

  return (
    <section className="mx-auto max-w-sm space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="text-sm text-zinc-600">Use your GitHub or Google account.</p>
      </div>
      {message && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}
      <LoginButtons returnTo={safeReturn} />
    </section>
  );
}
