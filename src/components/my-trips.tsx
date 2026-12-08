"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Lock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { currentUser } from "@/lib/auth";
import { formatDateRange } from "@/lib/dates";
import type { Trip } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

type TripRow = Pick<Trip, "id" | "name" | "origin" | "destination" | "start_date" | "end_date" | "status">;

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; trips: TripRow[] };

/** Trips this browser has joined. Doesn't create a guest session just to look. */
export function MyTrips() {
  const [state, setState] = useState<LoadState>(() =>
    isSupabaseConfigured ? { status: "loading" } : { status: "idle" },
  );

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setState({ status: "idle" });
      return;
    }
    setState({ status: "loading" });
    try {
      const user = await currentUser();
      if (!user) {
        setState({ status: "ready", trips: [] });
        return;
      }
      const { data, error } = await getSupabase()
        .from("trips")
        .select("id,name,origin,destination,start_date,end_date,status")
        .order("start_date", { ascending: false });
      if (error) throw error;
      setState({ status: "ready", trips: (data ?? []) as TripRow[] });
    } catch (e) {
      setState({ status: "error", message: friendlyError(e) });
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    (async () => {
      try {
        const user = await currentUser();
        if (!user) {
          if (!cancelled) setState({ status: "ready", trips: [] });
          return;
        }
        const { data, error } = await getSupabase()
          .from("trips")
          .select("id,name,origin,destination,start_date,end_date,status")
          .order("start_date", { ascending: false });
        if (error) throw error;
        if (!cancelled) setState({ status: "ready", trips: (data ?? []) as TripRow[] });
      } catch (e) {
        if (!cancelled) setState({ status: "error", message: friendlyError(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "idle") return null;
  if (state.status === "loading") return <Skeleton className="mt-8 h-20 rounded-xl" aria-label="Loading your trips" />;
  if (state.status === "error") {
    return (
      <section className="mt-8 rounded-xl border border-destructive/30 bg-card p-4 text-sm" role="alert">
        <p className="font-medium text-destructive">Couldn&apos;t load your trips</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{state.message}</p>
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
          <RefreshCw className="size-3.5" /> Try again
        </Button>
      </section>
    );
  }

  const { trips } = state;
  if (trips.length === 0) return null;

  return (
    <section className="mt-8">
      <h2 className="mb-2 text-sm font-medium text-muted-foreground">Your trips</h2>
      <ul className="grid gap-2">
        {trips.map((t) => (
          <li key={t.id}>
            <Link
              href={`/trips/${t.id}/route`}
              className="flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-accent/50"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{t.name}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {t.origin} → {t.destination} · {formatDateRange(t.start_date, t.end_date)}
                </p>
              </div>
              {t.status === "closed" && <Lock className="size-4 text-muted-foreground" aria-label="Closed" />}
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
