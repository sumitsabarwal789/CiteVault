"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { loginSchema, registerSchema } from "@/lib/authSchemas";

type FieldErrors = { email?: string[]; password?: string[]; displayName?: string[] };

interface Props {
  mode: "login" | "register";
  returnTo: string;
}

export function AuthForm({ mode, returnTo }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const formId = useId();
  const passwordId = `${formId}-password`;
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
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
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {register && (
        <label className="block space-y-1.5 text-sm">
          <span className="block font-medium">Name (optional)</span>
          <Input {...invalid("displayName")} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={100} />
          {fieldError("displayName")}
        </label>
      )}
      <label className="block space-y-1.5 text-sm">
        <span className="block font-medium">Email</span>
        <Input {...invalid("email")} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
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
            className="pr-10 [&::-ms-reveal]:hidden"
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-4"
            >
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
              {showPassword && <path d="m3 3 18 18" />}
            </svg>
          </button>
        </div>
        {fieldError("password")}
        {register && !fieldErrors.password && (
          <p id={`${passwordId}-hint`} className="text-xs text-muted-foreground">
            At least 8 characters.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-tag-red px-3.5 py-2.5 text-sm text-tag-red-ink">
          {error}
        </p>
      )}

      <Button type="submit" size="lg" disabled={submitting} className="w-full">
        {submitting ? (register ? "Creating account…" : "Signing in…") : register ? "Create account" : "Sign in"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {register ? "Already have an account? " : "New here? "}
        <Link href={`${other}${otherQuery}`} className="font-medium text-secondary-foreground hover:underline">
          {register ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
