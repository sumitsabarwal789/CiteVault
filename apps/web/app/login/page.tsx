import { safeReturnTo } from "@/lib/returnTo";
import { AuthPage } from "./AuthPage";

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

  return <AuthPage mode="login" intro="Welcome back." title="Sign in to CiteVault." returnTo={safeReturnTo(returnTo)} error={message} />;
}
