"use client";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase/client";

let pending: Promise<User> | null = null;

/**
 * Returns the signed-in user, signing in anonymously the first time.
 * No passwords: each browser gets its own guest identity, and the join code / link
 * is what gives access to a trip. Deduplicates concurrent calls and allows retry after failure.
 */
export function ensureSignedIn(supabase: SupabaseClient = getSupabase()): Promise<User> {
  if (pending) return pending;

  const run = (async () => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (data.session?.user) return data.session.user;

    const { data: anonData, error } = await supabase.auth.signInAnonymously();
    if (error || !anonData.user) throw error ?? new Error("Couldn't sign in. Please try again.");
    return anonData.user;
  })();

  const tracked = run.finally(() => {
    if (pending === tracked) pending = null;
  });
  pending = tracked;
  return tracked;
}

/** The current user if this browser already has a session, without creating one. */
export async function currentUser(): Promise<User | null> {
  const { data } = await getSupabase().auth.getSession();
  return data.session?.user ?? null;
}

const NAME_KEY = "tripsplit:name";

/** Last name the person used, to pre-fill forms. */
export function rememberedName(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(NAME_KEY) ?? "";
}

export function rememberName(name: string) {
  if (typeof window !== "undefined") localStorage.setItem(NAME_KEY, name.trim());
}
