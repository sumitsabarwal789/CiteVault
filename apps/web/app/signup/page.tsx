import { AuthForm } from "../login/AuthForm";
import { LoginButtons } from "../login/LoginButtons";
import { safeReturnTo } from "@/lib/returnTo";

export const metadata = { title: "Create account · CiteVault" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { returnTo } = await searchParams;
  const target = safeReturnTo(returnTo);
  return (
    <section className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Create an account</h1>
      <AuthForm mode="register" returnTo={target} />
      <LoginButtons returnTo={target} />
    </section>
  );
}
