"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { z } from "zod";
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

  const input = "w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none";
  const invalid = (name: keyof FieldErrors) => ({
    name,
    "aria-invalid": fieldErrors[name] ? true : undefined,
    "aria-describedby": fieldErrors[name] ? `${formId}-${name}-error` : undefined,
  });
  const fieldError = (name: keyof FieldErrors) =>
    fieldErrors[name] && (
      <span id={`${formId}-${name}-error`} className="block text-xs text-red-700">
        {fieldErrors[name][0]}
      </span>
    );
  const other = register ? "/login" : "/signup";
  const otherQuery = returnTo !== "/documents" ? `?returnTo=${encodeURIComponent(returnTo)}` : "";

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {register && (
        <label className="block space-y-1 text-sm">
          <span className="text-zinc-700">Name (optional)</span>
          <input {...invalid("displayName")} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={100} className={input} />
          {fieldError("displayName")}
        </label>
      )}
      <label className="block space-y-1 text-sm">
        <span className="text-zinc-700">Email</span>
        <input {...invalid("email")} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={input} />
        {fieldError("email")}
      </label>
      <div className="space-y-1 text-sm">
        <label htmlFor={passwordId} className="text-zinc-700">
          Password
        </label>
        <div className="relative">
          <input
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
            className={`${input} pr-10 [&::-ms-reveal]:hidden`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-zinc-600 hover:text-zinc-900"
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
          <p id={`${passwordId}-hint`} className="text-xs text-zinc-500">
            At least 8 characters.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
      >
        {submitting ? (register ? "Creating account…" : "Signing in…") : register ? "Create account" : "Sign in"}
      </button>

      <p className="text-center text-sm text-zinc-600">
        {register ? "Already have an account? " : "New here? "}
        <Link href={`${other}${otherQuery}`} className="font-medium text-zinc-900 hover:underline">
          {register ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
