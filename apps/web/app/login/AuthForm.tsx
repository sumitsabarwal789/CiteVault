"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";

interface Props {
  mode: "login" | "register";
  returnTo: string;
}

export function AuthForm({ mode, returnTo }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const register = mode === "register";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api(register ? "/auth/register" : "/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(register ? { email, password, ...(displayName.trim() ? { displayName } : {}) } : { email, password }),
      });
      window.location.href = returnTo;
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError("Too many attempts. Wait a minute and try again.");
      else setError((err as Error).message);
      setSubmitting(false);
    }
  }

  const input = "w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none";
  const other = register ? "/login" : "/signup";
  const otherQuery = returnTo !== "/documents" ? `?returnTo=${encodeURIComponent(returnTo)}` : "";

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {register && (
        <label className="block space-y-1 text-sm">
          <span className="text-zinc-700">Name (optional)</span>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={100} className={input} />
        </label>
      )}
      <label className="block space-y-1 text-sm">
        <span className="text-zinc-700">Email</span>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={input} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="text-zinc-700">Password</span>
        <input
          type="password"
          required
          minLength={register ? 8 : 1}
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={register ? "new-password" : "current-password"}
          className={input}
        />
        {register && <span className="text-xs text-zinc-500">At least 8 characters.</span>}
      </label>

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
