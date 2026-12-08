"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration, todayIn } from "@/lib/dates";
import type { Stop, TripMember } from "@/lib/db/types";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import { formatMoney } from "@/lib/money";
import {
  defaultGeocoder,
  isValidCoordinates,
  persistStopCoordinates,
  type Coordinates,
} from "@/lib/route/geocode";
import {
  buildMapRouteData,
  computeRouteDurationMinutes,
  formatDistanceKm,
  summarizeStopExpenses,
  TRAVEL_MODE_LINE_STYLES,
} from "@/lib/route/map-utils";
import { MODE_ICONS, TRAVEL_MODE_LABELS } from "@/lib/route/modes";
import { cn } from "@/lib/utils";

const MAP_OPEN_STORAGE_KEY = "tripsplit:route-map-open";

const DynamicRouteMapCanvas = dynamic(
  () => import("./route-map-canvas").then((m) => m.RouteMapCanvas),
  {
    ssr: false,
    loading: () => <Skeleton className="h-full w-full rounded-xl" />,
  },
);

type GeoStatus =
  | { name: string; status: "locating" }
  | { name: string; status: "ok" }
  | { name: string; status: "not_found" | "rate_limited" | "offline" | "error"; message?: string };

export function RouteMapCard({
  stops,
  expenses,
  members,
  currency,
  timeZone,
  isClosed,
  focusedStopId,
  focusedSeq,
  onFocusStop,
  onViewStop,
  onClearFocus,
  onEditStop,
  onCoordsPersisted,
}: {
  stops: Stop[];
  expenses: ExpenseWithShares[];
  members: TripMember[];
  currency: string;
  timeZone: string;
  isClosed: boolean;
  focusedStopId: string | null;
  focusedSeq: number;
  onFocusStop: (stopId: string) => void;
  onViewStop: (stopId: string) => void;
  onClearFocus: () => void;
  onEditStop?: (stop: Stop) => void;
  onCoordsPersisted: () => Promise<unknown> | void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [enlarged, setEnlarged] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  // Keyed by `${stop.id}:${stop.name}` so renaming a stop automatically ignores stale session coordinates.
  const [resolvedByKey, setResolvedByKey] = useState<Record<string, Coordinates>>({});
  const [statusByKey, setStatusByKey] = useState<Record<string, GeoStatus>>({});

  const stopsRef = useRef(stops);
  useEffect(() => {
    stopsRef.current = stops;
  }, [stops]);

  // Hydrate persisted collapse preference safely on client.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MAP_OPEN_STORAGE_KEY);
      if (saved === "false") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- sync persisted collapse state from localStorage
        setExpanded(false);
      }
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  // Expand map automatically when user explicitly focuses a stop from a card.
  useEffect(() => {
    if (focusedSeq > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- expand map when user triggers focus on a stop
      setExpanded(true);
    }
  }, [focusedSeq]);

  // Escape exits enlarged view.
  useEffect(() => {
    if (!enlarged) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEnlarged(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enlarged]);

  function toggleExpanded() {
    const next = !expanded;
    setExpanded(next);
    if (!next) setEnlarged(false);
    try {
      window.localStorage.setItem(MAP_OPEN_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors.
    }
  }

  const resolvedForStops = useMemo(() => {
    const map: Record<string, Coordinates> = {};
    for (const s of stops) {
      const key = `${s.id}:${s.name}`;
      if (resolvedByKey[key]) {
        map[s.id] = resolvedByKey[key];
      }
    }
    return map;
  }, [stops, resolvedByKey]);

  const routeData = useMemo(() => buildMapRouteData(stops, resolvedForStops), [stops, resolvedForStops]);

  const today = todayIn(timeZone);
  const expenseOverview = useMemo(
    () => summarizeStopExpenses(stops, expenses, today),
    [stops, expenses, today],
  );

  const durationMinutes = useMemo(() => computeRouteDurationMinutes(stops), [stops]);

  // Geocode stops missing coordinates ONLY while expanded, sequentially, and with stale-response protection.
  useEffect(() => {
    if (!expanded || stops.length === 0) return;

    let cancelled = false;
    const missing = stops.filter((s) => {
      if (isValidCoordinates(s.lat, s.lng)) return false;
      const key = `${s.id}:${s.name}`;
      if (resolvedByKey[key]) return false;
      const existingStatus = statusByKey[key]?.status;
      if (existingStatus === "locating" || existingStatus === "not_found") return false;
      return true;
    });

    if (missing.length === 0) return;

    (async () => {
      for (const stop of missing) {
        if (cancelled) return;
        const key = `${stop.id}:${stop.name}`;

        setStatusByKey((prev) => ({
          ...prev,
          [key]: { name: stop.name, status: "locating" },
        }));

        const res = await defaultGeocoder.geocode(stop.name, { force: retryNonce > 0 });
        if (cancelled) return;

        // Ensure stop still exists with the exact same name before applying response.
        const latest = stopsRef.current.find((s) => s.id === stop.id);
        if (!latest || latest.name !== stop.name) continue;

        if (res.status === "ok") {
          setResolvedByKey((prev) => ({ ...prev, [key]: { lat: res.lat, lng: res.lng } }));
          setStatusByKey((prev) => ({ ...prev, [key]: { name: stop.name, status: "ok" } }));

          const saved = await persistStopCoordinates({
            stop,
            lat: res.lat,
            lng: res.lng,
            isClosed,
            latestStops: stopsRef.current,
          });
          if (!cancelled && saved.persisted) {
            await onCoordsPersisted();
          }
        } else {
          setStatusByKey((prev) => ({
            ...prev,
            [key]: {
              name: stop.name,
              status: res.status,
              message: res.status === "error" ? res.message : undefined,
            },
          }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // Intentionally re-check when stops/expanded/retryNonce change without thrashing on every statusByKey update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, stops, isClosed, retryNonce]);

  const handleRetryLocate = useCallback(() => {
    setStatusByKey((prev) => {
      const next: Record<string, GeoStatus> = {};
      for (const s of stopsRef.current) {
        const key = `${s.id}:${s.name}`;
        if (prev[key]?.status === "ok") next[key] = prev[key];
      }
      return next;
    });
    for (const s of stopsRef.current) {
      defaultGeocoder.clearSessionNotFound(s.name);
    }
    setRetryNonce((n) => n + 1);
  }, []);

  const fmt = (m: number) => formatMoney(m, currency);

  const locatingCount = stops.filter((s) => statusByKey[`${s.id}:${s.name}`]?.status === "locating").length;
  const unresolvedFailures = routeData.unresolvedStops.map((s) => ({
    stop: s,
    status: statusByKey[`${s.id}:${s.name}`],
  }));
  const hasOffline = unresolvedFailures.some((u) => u.status?.status === "offline");
  const hasRateLimited = unresolvedFailures.some((u) => u.status?.status === "rate_limited");
  const hasNotFoundOrError = unresolvedFailures.some(
    (u) => u.status?.status === "not_found" || u.status?.status === "error",
  );

  const expensesStops = stops.filter((s) => (expenseOverview.byStop[s.id]?.totalPaise ?? 0) > 0);
  const legendModes = routeData.modesUsed.length > 0 ? routeData.modesUsed : [];

  return (
    <>
      {enlarged && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs"
          onClick={() => setEnlarged(false)}
          aria-hidden
        />
      )}

      <section
        id="trip-route-map"
        aria-label="Trip Route Map"
        className={cn(
          "mb-4 overflow-hidden rounded-xl border bg-card",
          enlarged && "fixed inset-3 z-50 mb-0 flex flex-col rounded-2xl shadow-2xl",
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <button
            type="button"
            onClick={toggleExpanded}
            aria-expanded={expanded}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
              <MapIcon className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-sm font-semibold">Trip Route Map</h2>
                <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                  {stops.length} {stops.length === 1 ? "stop" : "stops"}
                </Badge>
              </div>
              <p className="truncate text-[11px] text-muted-foreground">
                {routeData.locatedCount === stops.length
                  ? routeData.totalDistanceKm > 0
                    ? `~${formatDistanceKm(routeData.totalDistanceKm)} straight-line · ${routeData.plottedLegCount} legs`
                    : `${routeData.locatedCount} located`
                  : `${routeData.locatedCount} of ${stops.length} stops located`}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {expanded && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={enlarged ? "Restore map panel" : "Fullscreen map"}
                onClick={() => setEnlarged((v) => !v)}
              >
                {enlarged ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={expanded ? "Collapse map" : "Expand map"}
              onClick={toggleExpanded}
            >
              {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
          </div>
        </div>

        {/* Collapsible body */}
        {expanded && (
          <div className={cn("grid gap-3 border-t p-3", enlarged && "flex-1 overflow-y-auto")}>
            {/* Status banners */}
            {locatingCount > 0 && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <RefreshCw className="size-3.5 animate-spin text-primary" />
                Locating {locatingCount} {locatingCount === 1 ? "destination" : "destinations"} (1/sec rate-limited)…
              </p>
            )}

            {stops.length === 0 ? (
              <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed text-center text-xs text-muted-foreground">
                No destinations added yet. Add stops to see them on the map.
              </div>
            ) : routeData.locatedCount === 0 && locatingCount === 0 ? (
              <div className="flex h-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 text-center">
                {hasOffline ? <WifiOff className="size-5 text-muted-foreground" /> : <AlertTriangle className="size-5 text-amber-600" />}
                <p className="text-xs font-medium">
                  {hasOffline
                    ? "You're offline — destinations couldn't be located."
                    : hasRateLimited
                      ? "Geocoding service is busy (rate-limited). Try again shortly."
                      : "Destinations couldn't be located automatically."}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button type="button" size="xs" variant="outline" onClick={handleRetryLocate}>
                    <RefreshCw className="size-3" /> Retry locating
                  </Button>
                </div>
              </div>
            ) : (
              <div className={cn("w-full", enlarged ? "min-h-[340px] flex-1 h-[55dvh]" : "h-[220px]")}>
                <DynamicRouteMapCanvas
                  routeData={routeData}
                  expenseOverview={expenseOverview}
                  members={members}
                  currency={currency}
                  timeZone={timeZone}
                  focusedStopId={focusedStopId}
                  focusedSeq={focusedSeq}
                  enlarged={enlarged}
                  onToggleEnlarge={() => setEnlarged((v) => !v)}
                  onViewStop={(stopId) => {
                    setEnlarged(false);
                    onViewStop(stopId);
                  }}
                  onClearFocus={onClearFocus}
                />
              </div>
            )}

            {/* Partial / unresolved warning */}
            {routeData.locatedCount > 0 && routeData.unresolvedStops.length > 0 && locatingCount === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/50 bg-amber-50/70 px-2.5 py-2 text-xs dark:bg-amber-950/30">
                <div className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                  <span>
                    {routeData.unresolvedStops.length}{" "}
                    {routeData.unresolvedStops.length === 1 ? "stop" : "stops"} couldn&apos;t be located (
                    {routeData.unresolvedStops.map((s) => s.name).join(", ")}).
                    {hasRateLimited ? " Rate-limited — retry shortly." : hasOffline ? " Check connection." : ""}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {(hasNotFoundOrError || hasRateLimited || hasOffline) && (
                    <Button type="button" size="xs" variant="outline" onClick={handleRetryLocate}>
                      <RefreshCw className="size-3" /> Retry
                    </Button>
                  )}
                  {onEditStop && routeData.unresolvedStops[0] && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => onEditStop(routeData.unresolvedStops[0])}
                    >
                      Set coords
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Compact travel mode legend + disclaimer */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {legendModes.map((m) => {
                  const st = TRAVEL_MODE_LINE_STYLES[m];
                  const Icon = MODE_ICONS[m];
                  return (
                    <span key={m} className="inline-flex items-center gap-1">
                      <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden>
                        <line
                          x1="0"
                          y1="3"
                          x2="18"
                          y2="3"
                          stroke={st.color}
                          strokeWidth="2.5"
                          strokeDasharray={st.dashArray}
                        />
                      </svg>
                      <Icon className="size-3" style={{ color: st.color }} />
                      <span>{TRAVEL_MODE_LABELS[m]}</span>
                    </span>
                  );
                })}
                {routeData.segments.some((s) => !s.travelMode) && (
                  <span className="inline-flex items-center gap-1">
                    <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden>
                      <line
                        x1="0"
                        y1="3"
                        x2="18"
                        y2="3"
                        stroke={TRAVEL_MODE_LINE_STYLES.unset.color}
                        strokeWidth="2"
                        strokeDasharray={TRAVEL_MODE_LINE_STYLES.unset.dashArray}
                      />
                    </svg>
                    <span>Mode unset</span>
                  </span>
                )}
              </div>
              <span className="text-[10px]">Straight-line sequence, not road navigation</span>
            </div>

            {/* Compact route statistics */}
            <div className={cn("grid grid-cols-3 gap-1.5 text-center", enlarged && "sm:grid-cols-6")}>
              <StatTile label="Stops" value={String(stops.length)} />
              <StatTile label="Legs" value={String(routeData.totalLegs)} />
              <StatTile label="Duration" value={durationMinutes ? formatDuration(durationMinutes) : "–"} />
              <StatTile
                label="Straight-line"
                value={routeData.totalDistanceKm > 0 ? `~${formatDistanceKm(routeData.totalDistanceKm)}` : "–"}
              />
              <StatTile label="Route spend" value={fmt(expenseOverview.totalLinkedPaise)} />
              <StatTile
                label="Top stop"
                value={expenseOverview.mostExpensiveStop ? expenseOverview.mostExpensiveStop.name : "–"}
              />
            </div>

            {/* Destination expenditure breakdown chips */}
            {expensesStops.length > 0 && (
              <div className="space-y-1.5 border-t pt-2.5">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">Spend by destination</span>
                  <span>
                    {expenseOverview.mostExpensiveStop &&
                      `Highest: ${expenseOverview.mostExpensiveStop.name} (${fmt(expenseOverview.mostExpensiveStop.totalPaise)})`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {expensesStops.map((s) => {
                    const sum = expenseOverview.byStop[s.id];
                    const isTop = expenseOverview.mostExpensiveStop?.stopId === s.id;
                    const idx = stops.findIndex((x) => x.id === s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onFocusStop(s.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition hover:bg-muted",
                          isTop && "border-primary/50 bg-accent/60 font-medium",
                        )}
                      >
                        <span className="font-semibold text-primary">{idx + 1}.</span>
                        <span className="max-w-[100px] truncate">{s.name}</span>
                        <span className="tabular-nums text-muted-foreground">{fmt(sum.totalPaise)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border bg-muted/20 px-2 py-1.5">
      <p className="truncate text-[10px] text-muted-foreground">{label}</p>
      <p className="truncate text-xs font-semibold tabular-nums">{value}</p>
    </div>
  );
}
