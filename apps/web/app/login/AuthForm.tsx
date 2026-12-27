"use client";

import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import { z } from "zod";
import { Creature } from "@/components/Creature";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { loginSchema, registerSchema } from "@/lib/authSchemas";
import { LoginButtons } from "./LoginButtons";

const FIELD = "h-11 rounded-xl px-3.5";

type FieldErrors = { email?: string[]; password?: string[]; displayName?: string[] };

interface Props {
  mode: "login" | "register";
  returnTo: string;
  /** Shown until the next attempt. */
  initialError?: string | null;
}

export function AuthForm({ mode, returnTo, initialError = null }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [inPassword, setInPassword] = useState(false);
  const formId = useId();
  const passwordId = `${formId}-password`;
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(initialError);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const register = mode === "register";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = register ? registerSchema.safeParse({ email, password, displayName }) : loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: FieldErrors = z.flattenError(parsed.error).fieldErrors;
      setFieldErrors(errors);
      const first = (["displayName", "email", "password"] as const).find((name) => errors[name]);
      if (first) (e.currentTarget as HTMLFormElement).querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      await api(register ? "/auth/register" : "/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      window.location.href = returnTo;
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError("Too many attempts. Wait a minute and try again.");
      else setError((err as Error).message);
      setSubmitting(false);
    }
  }

  const invalid = (name: keyof FieldErrors) => ({
    name,
    "aria-invalid": fieldErrors[name] ? true : undefined,
    "aria-describedby": fieldErrors[name] ? `${formId}-${name}-error` : undefined,
  });
  const fieldError = (name: keyof FieldErrors) =>
    fieldErrors[name] && (
      <span id={`${formId}-${name}-error`} className="block text-xs text-destructive">
        {fieldErrors[name][0]}
      </span>
    );
  const other = register ? "/login" : "/signup";
  const otherQuery = returnTo !== "/documents" ? `?returnTo=${encodeURIComponent(returnTo)}` : "";

  return (
    <div className="relative">
      {/* They look away while you type a hidden password. */}
      <Creature color="peach" busy={submitting} eyesClosed={inPassword && !showPassword} className="left-6" />
      <Creature color="yellow" busy={submitting} eyesClosed={inPassword && !showPassword} className="right-8 w-14" />
      <div className="space-y-6 rounded-2xl bg-card p-6 shadow-float sm:p-8">
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {error && (
            <p role="alert" className="rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">
              {error}
            </p>
          )}
          {register && (
            <label className="block space-y-1.5 text-sm">
              <span className="block font-medium">Name (optional)</span>
              <Input
                {...invalid("displayName")}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
                maxLength={100}
                className={FIELD}
              />
              {fieldError("displayName")}
            </label>
          )}
          <label className="block space-y-1.5 text-sm">
            <span className="block font-medium">Email</span>
            <Input
              {...invalid("email")}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className={FIELD}
            />
            {fieldError("email")}
          </label>
          <div className="space-y-1.5 text-sm">
            <label htmlFor={passwordId} className="block font-medium">
              Password
            </label>
            <div className="relative">
              <Input
                {...invalid("password")}
                id={passwordId}
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={register ? "new-password" : "current-password"}
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={fieldErrors.password ? `${formId}-password-error` : register ? `${passwordId}-hint` : undefined}
                onFocus={() => setInPassword(true)}
                onBlur={() => setInPassword(false)}
                className={`${FIELD} pr-11 [&::-ms-reveal]:hidden`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((shown) => !shown)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
              </button>
            </div>
            {fieldError("password")}
            {register && !fieldErrors.password && (
              <p id={`${passwordId}-hint`} className="text-xs text-muted-foreground">
                At least 8 characters.
              </p>
            )}
          </div>

          <Button type="submit" size="lg" disabled={submitting} className="h-11 w-full rounded-full">
            {submitting ? (register ? "Creating account…" : "Signing in…") : register ? "Create account" : "Sign in"}
          </Button>
        </form>
        <LoginButtons returnTo={returnTo} />
        <p className="text-center text-sm text-muted-foreground">
          {register ? "Already have an account? " : "New here? "}
          <Link href={`${other}${otherQuery}`} className="font-medium text-secondary-foreground hover:underline">
            {register ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </div>
    </div>
  );
}
