"use client";

import { ConflictError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase/client";

/**
 * Optimistic-locking update: only applies if the row still has `version`.
 * Throws ConflictError if someone else saved first (instead of overwriting them).
 */
export async function updateVersioned<T>(
  table: "trips" | "trip_members" | "stops",
  id: string,
  version: number,
  patch: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await getSupabase()
    .from(table)
    .update(patch)
    .eq("id", id)
    .eq("version", version)
    .select()
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ConflictError();
  return data as T;
}
