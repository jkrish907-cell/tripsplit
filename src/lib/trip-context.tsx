"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ensureSignedIn } from "@/lib/auth";
import type { Trip, TripMember } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { useTripChanges } from "@/lib/realtime";
import { getSupabase } from "@/lib/supabase/client";

type TripState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "not_member" }
  | { status: "ready"; trip: Trip; members: TripMember[]; me: TripMember };

export interface TripContextValue {
  tripId: string;
  state: TripState;
  refresh: () => Promise<void>;
}

const TripContext = createContext<TripContextValue | null>(null);

export function TripProvider({ tripId, children }: { tripId: string; children: ReactNode }) {
  const [state, setState] = useState<TripState>({ status: "loading" });

  const refresh = useCallback(async () => {
    if (!/^[0-9a-f-]{36}$/i.test(tripId)) {
      setState({ status: "not_member" }); // malformed link
      return;
    }
    try {
      const user = await ensureSignedIn();
      const supabase = getSupabase();
      const [tripRes, membersRes] = await Promise.all([
        supabase.from("trips").select("*").eq("id", tripId).maybeSingle(),
        supabase.from("trip_members").select("*").eq("trip_id", tripId).order("joined_at").order("display_name"),
      ]);
      if (tripRes.error) throw tripRes.error;
      if (membersRes.error) throw membersRes.error;
      const members = (membersRes.data ?? []) as TripMember[];
      const me = members.find((m) => m.user_id === user.id);
      if (!tripRes.data || !me) {
        setState({ status: "not_member" });
        return;
      }
      setState({ status: "ready", trip: tripRes.data as Trip, members, me });
    } catch (e) {
      // Keep showing the last good data if a background refresh fails.
      setState((prev) => (prev.status === "ready" ? prev : { status: "error", error: friendlyError(e) }));
    }
  }, [tripId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useTripChanges(tripId, ["trips", "trip_members"], refresh);

  const value = useMemo(() => ({ tripId, state, refresh }), [tripId, state, refresh]);
  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTripContext(): TripContextValue {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error("useTripContext must be used inside <TripProvider>");
  return ctx;
}

/** For screens rendered only once the trip is loaded (inside <TripShell>). */
export function useTrip() {
  const { state, refresh, tripId } = useTripContext();
  if (state.status !== "ready") throw new Error("useTrip() used before the trip loaded");
  const { trip, members, me } = state;
  return {
    tripId,
    trip,
    members,
    me,
    isAdmin: me.role === "admin",
    isClosed: trip.status === "closed",
    memberById: (id: string) => members.find((m) => m.id === id),
    refresh,
  };
}
