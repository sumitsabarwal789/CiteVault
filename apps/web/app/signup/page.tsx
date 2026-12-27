import { safeReturnTo } from "@/lib/returnTo";
import { AuthPage } from "../login/AuthPage";

export const metadata = { title: "Create account · CiteVault" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { returnTo } = await searchParams;
  return <AuthPage mode="register" intro="Create an account." title="Ask your documents." returnTo={safeReturnTo(returnTo)} />;
}
