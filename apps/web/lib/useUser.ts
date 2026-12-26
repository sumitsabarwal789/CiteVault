import { useEffect, useState } from "react";
import { api, type UserProfile } from "./api";

// Shared by the header and home page. Signing in or out reloads the page, which clears it.
let request: Promise<UserProfile | null> | undefined;

/** The signed-in user, null when signed out, undefined while loading. */
export function useUser(): UserProfile | null | undefined {
  const [user, setUser] = useState<UserProfile | null | undefined>(undefined);
  useEffect(() => {
    request ??= api<UserProfile>("/auth/me").catch(() => null);
    void request.then(setUser);
  }, []);
  return user;
}
