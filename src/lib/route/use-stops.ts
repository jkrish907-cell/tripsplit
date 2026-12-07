"use client";

import { useCallback, useEffect, useState } from "react";
import { updateVersioned } from "@/lib/db/mutations";
import { DB_ERRORS, type Stop, type TravelMode } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { useTripChanges } from "@/lib/realtime";
import { needsRespace, positionBetween, positionForMove, respacePositions } from "@/lib/route/position";
import { getSupabase } from "@/lib/supabase/client";

export type StopInput = Partial<
  Pick<Stop, "name" | "arrive_at" | "depart_at" | "stay_minutes" | "notes" | "travel_mode" | "travel_notes" | "lat" | "lng">
>;

/**
 * The trip's route, kept live. All writes touch a single stop row, so two people
 * editing different stops never clash; editing the same stop gives a conflict message.
 */
export function useStops(tripId: string) {
  const [stops, setStops] = useState<Stop[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { data, error } = await getSupabase().from("stops").select("*").eq("trip_id", tripId).order("position");
    if (error) {
      setError(friendlyError(error));
      return null;
    }
    setError(null);
    setStops(data as Stop[]);
    return data as Stop[];
  }, [tripId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch from Supabase (external system)
    void refresh();
  }, [refresh]);

  useTripChanges(tripId, ["stops"], refresh);

  /** Insert a stop at `index` in the current order (0 = new start, stops.length = new end). */
  const insertAt = useCallback(
    async (index: number, input: StopInput & { name: string }) => {
      // Retry once if someone else inserted at exactly the same spot (unique position).
      for (let attempt = 0; attempt < 2; attempt++) {
        const current = (attempt === 0 ? stops : await refresh()) ?? [];
        const before = current[index - 1]?.position;
        const after = current[index]?.position;
        if (before !== undefined && after !== undefined && needsRespace(before, after)) {
          await respace(current);
          continue;
        }
        const { error } = await getSupabase()
          .from("stops")
          .insert({ trip_id: tripId, position: positionBetween(before, after), ...input });
        if (!error) return refresh();
        if (error.code !== DB_ERRORS.UNIQUE || attempt === 1) throw error;
      }
    },
    [stops, tripId, refresh],
  );

  const update = useCallback(
    async (stop: Stop, patch: StopInput) => {
      const renamed = patch.name !== undefined && patch.name.trim() !== stop.name;
      const finalPatch: StopInput =
        renamed && patch.lat === undefined && patch.lng === undefined
          ? { ...patch, lat: null, lng: null }
          : patch;
      try {
        await updateVersioned("stops", stop.id, stop.version, finalPatch);
      } finally {
        await refresh();
      }
    },
    [refresh],
  );

  const remove = useCallback(
    async (stop: Stop) => {
      const { error } = await getSupabase().from("stops").delete().eq("id", stop.id);
      await refresh();
      if (error) throw error;
    },
    [refresh],
  );

  /** Move the stop at `from` to index `to`. Only that stop's position changes. */
  const move = useCallback(
    async (from: number, to: number) => {
      if (!stops || from === to || to < 0 || to >= stops.length) return;
      const others = stops.filter((_, i) => i !== from);
      const before = others[to - 1]?.position;
      const after = others[to]?.position;
      if (before !== undefined && after !== undefined && needsRespace(before, after)) await respace(stops);
      const fresh = (await refresh()) ?? stops;
      const stop = fresh[from];
      try {
        await updateVersioned("stops", stop.id, stop.version, { position: positionForMove(fresh, from, to) });
      } finally {
        await refresh();
      }
    },
    [stops, refresh],
  );

  const setMode = useCallback(
    (stop: Stop, travel_mode: TravelMode | null, travel_notes?: string | null) =>
      update(stop, travel_notes === undefined ? { travel_mode } : { travel_mode, travel_notes }),
    [update],
  );

  return { stops, error, refresh, insertAt, update, remove, move, setMode };
}

/** Rare fallback when a gap is exhausted: re-space every stop 1000 apart (two passes avoid unique clashes). */
async function respace(stops: Stop[]) {
  const supabase = getSupabase();
  const temp = stops.map((s, i) => ({ id: s.id, position: -1_000_000 - i }));
  for (const t of temp) await supabase.from("stops").update({ position: t.position }).eq("id", t.id);
  for (const r of respacePositions(stops.map((s) => s.id))) {
    await supabase.from("stops").update({ position: r.position }).eq("id", r.id);
  }
}
