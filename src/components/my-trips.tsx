"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, Lock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { currentUser } from "@/lib/auth";
import { formatDateRange } from "@/lib/dates";
import type { Trip } from "@/lib/db/types";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

type TripRow = Pick<Trip, "id" | "name" | "origin" | "destination" | "start_date" | "end_date" | "status">;

/** Trips this browser has joined. Doesn't create a guest session just to look. */
export function MyTrips() {
  const [trips, setTrips] = useState<TripRow[] | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    (async () => {
      const user = await currentUser();
      if (!user) return void (!cancelled && setTrips([]));
      const { data } = await getSupabase()
        .from("trips")
        .select("id,name,origin,destination,start_date,end_date,status")
        .order("start_date", { ascending: false });
      if (!cancelled) setTrips((data ?? []) as TripRow[]);
    })().catch(() => !cancelled && setTrips([]));
    return () => {
      cancelled = true;
    };
  }, []);

  if (trips === null) return <Skeleton className="mt-8 h-20 rounded-xl" />;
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
