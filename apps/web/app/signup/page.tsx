import { AuthForm } from "../login/AuthForm";
import { LoginButtons } from "../login/LoginButtons";
import { Page } from "@/components/Page";
import { safeReturnTo } from "@/lib/returnTo";

export const metadata = { title: "Create account · CiteVault" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { returnTo } = await searchParams;
  const target = safeReturnTo(returnTo);
  return (
    <Page narrow title="Create an account" description="Upload a document and start asking.">
      <div className="space-y-6">
      <AuthForm mode="register" returnTo={target} />
      <LoginButtons returnTo={target} />
      </div>
    </Page>
  );
}
