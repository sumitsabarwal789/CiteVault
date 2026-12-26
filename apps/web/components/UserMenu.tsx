"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type UserProfile } from "@/lib/api";

export function UserMenu() {
  const [user, setUser] = useState<UserProfile | null | undefined>(undefined);

  useEffect(() => {
    api<UserProfile>("/auth/me").then(setUser, () => setUser(null));
  }, []);

  async function signOut() {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/login";
  }

  if (user === undefined) return <span className="ml-auto" />;
  if (!user) {
    return (
      <Link href="/login" className="ml-auto text-zinc-600 hover:text-zinc-900">
        Sign in
      </Link>
    );
  }
  return (
    <div className="ml-auto flex min-w-0 items-center gap-3">
      {user.isAdmin && (
        <Link href="/admin" className="text-zinc-600 hover:text-zinc-900">
          Admin
        </Link>
      )}
      <span className="truncate text-zinc-600">{user.displayName ?? user.email}</span>
      <button type="button" onClick={signOut} className="shrink-0 text-zinc-600 hover:text-zinc-900">
        Sign out
      </button>
    </div>
  );
}
