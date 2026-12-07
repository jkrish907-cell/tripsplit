"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { ensureSignedIn } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase/client";

type Table = "trips" | "trip_members" | "stops" | "expenses" | "expense_shares" | "settlements" | "activity";

/**
 * Calls `onChange` whenever any of `tables` changes for this trip (Supabase Realtime),
 * and also when the tab regains focus, as a fallback if a realtime message was missed.
 */
export function useTripChanges(tripId: string | undefined, tables: Table[], onChange: () => void, enabled = true) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });
  const key = tables.join(",");

  useEffect(() => {
    if (!tripId || !enabled) return;
    const supabase = getSupabase();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Several rows often change together (an expense + its shares): batch them.
    const fire = () => {
      clearTimeout(timer);
      timer = setTimeout(() => callback.current(), 150);
    };

    let channel: RealtimeChannel | null = null;
    let cancelled = false;

    // Realtime applies Row Level Security using the token the socket joined with.
    // Subscribing before the session is loaded joins as an anonymous visitor, and RLS
    // then silently filters out every change. So: sign in, hand the token over, subscribe.
    (async () => {
      await ensureSignedIn();
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      await supabase.realtime.setAuth(data.session?.access_token ?? null);
      if (cancelled) return;

      let ch = supabase.channel(`trip:${tripId}:${key}:${Math.random().toString(36).slice(2)}`);
      for (const table of key.split(",")) {
        ch = ch.on(
          "postgres_changes",
          { event: "*", schema: "public", table, filter: table === "trips" ? `id=eq.${tripId}` : `trip_id=eq.${tripId}` },
          fire,
        );
      }
      channel = ch.subscribe((status, err) => {
        if (status === "SUBSCRIBED") console.debug(`[realtime] live: ${key}`);
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") console.warn(`[realtime] ${status} (${key})`, err?.message ?? "");
      });
    })().catch((e) => console.warn("[realtime] could not subscribe", e));

    const onFocus = () => document.visibilityState === "visible" && fire();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("online", fire);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("online", fire);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [tripId, key, enabled]);
}
