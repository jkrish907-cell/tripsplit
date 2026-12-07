import type { Stop, TravelMode } from "@/lib/db/types";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import { CATEGORIES, type Category, type Day } from "@/lib/money";
import { isValidCoordinates, type Coordinates } from "./geocode";

const EARTH_RADIUS_KM = 6371;

export interface ModeLineStyle {
  color: string;
  dashArray?: string;
  weight: number;
  label: string;
}

export const TRAVEL_MODE_LINE_STYLES: Record<TravelMode | "unset", ModeLineStyle> = {
  car: { color: "#0f9488", weight: 4, label: "Car / cab" },
  bus: { color: "#d97706", dashArray: "10 6", weight: 4, label: "Bus" },
  train: { color: "#2563eb", dashArray: "12 4 3 4", weight: 4, label: "Train" },
  flight: { color: "#7c3aed", dashArray: "4 8", weight: 3, label: "Flight" },
  bike: { color: "#16a34a", dashArray: "6 4", weight: 3.5, label: "Bike / scooter" },
  walk: { color: "#ea580c", dashArray: "2 5", weight: 3, label: "Walk" },
  unset: { color: "#94a3b8", dashArray: "4 6", weight: 2.5, label: "Mode not set" },
};

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return "0 km";
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString("en-IN")} km`;
}

export interface MapStopPoint {
  stop: Stop;
  index: number;
  coords: Coordinates | null;
  /** Slightly offset display coordinates when multiple stops share identical coordinates. */
  markerCoords: [number, number] | null;
}

export interface MapLegSegment {
  id: string;
  fromStop: Stop;
  toStop: Stop;
  fromIndex: number;
  toIndex: number;
  fromCoord: [number, number];
  toCoord: [number, number];
  travelMode: TravelMode | null;
  travelNotes: string | null;
  distanceKm: number;
}

export interface MapRouteData {
  points: MapStopPoint[];
  segments: MapLegSegment[];
  locatedCount: number;
  unresolvedStops: Stop[];
  plottedLegCount: number;
  totalLegs: number;
  totalDistanceKm: number;
  modesUsed: TravelMode[];
}

/**
 * Resolves display points and leg segments in actual itinerary order.
 * Never bridges across unresolved intermediate stops.
 */
export function buildMapRouteData(
  stops: readonly Stop[],
  resolvedCoords: Record<string, Coordinates> = {},
): MapRouteData {
  const seenCoords = new Map<string, number>();

  const points: MapStopPoint[] = stops.map((stop, index) => {
    const dbValid = isValidCoordinates(stop.lat, stop.lng)
      ? { lat: stop.lat as number, lng: stop.lng as number }
      : null;
    const extra = resolvedCoords[stop.id];
    const extraValid = extra && isValidCoordinates(extra.lat, extra.lng) ? extra : null;
    const coords = dbValid ?? extraValid;

    if (!coords) {
      return { stop, index, coords: null, markerCoords: null };
    }

    // Offset exact duplicate coordinates slightly so stacked markers remain individually clickable.
    const dupKey = `${coords.lat.toFixed(5)},${coords.lng.toFixed(5)}`;
    const count = seenCoords.get(dupKey) ?? 0;
    seenCoords.set(dupKey, count + 1);
    const offset = count === 0 ? 0 : count * 0.00025;
    return {
      stop,
      index,
      coords,
      markerCoords: [coords.lat + offset, coords.lng + offset],
    };
  });

  const segments: MapLegSegment[] = [];
  let totalDistanceKm = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!a.coords || !b.coords || !a.markerCoords || !b.markerCoords) {
      continue;
    }
    const distanceKm = haversineKm(a.coords, b.coords);
    totalDistanceKm += distanceKm;
    segments.push({
      id: `${a.stop.id}->${b.stop.id}`,
      fromStop: a.stop,
      toStop: b.stop,
      fromIndex: a.index,
      toIndex: b.index,
      fromCoord: [a.coords.lat, a.coords.lng],
      toCoord: [b.coords.lat, b.coords.lng],
      travelMode: a.stop.travel_mode,
      travelNotes: a.stop.travel_notes,
      distanceKm,
    });
  }

  const modesUsed: TravelMode[] = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const m = stops[i].travel_mode;
    if (m && !modesUsed.includes(m)) modesUsed.push(m);
  }

  const unresolvedStops = points.filter((p) => !p.coords).map((p) => p.stop);

  return {
    points,
    segments,
    locatedCount: points.length - unresolvedStops.length,
    unresolvedStops,
    plottedLegCount: segments.length,
    totalLegs: Math.max(stops.length - 1, 0),
    totalDistanceKm,
    modesUsed,
  };
}

/** Computes total itinerary duration in minutes from actual stop timestamps or stay minutes; never invents times. */
export function computeRouteDurationMinutes(stops: readonly Stop[]): number | null {
  const timestamps: number[] = [];
  let staySum = 0;
  let hasStay = false;

  for (const s of stops) {
    if (s.arrive_at) {
      const ms = Date.parse(s.arrive_at);
      if (Number.isFinite(ms)) timestamps.push(ms);
    }
    if (s.depart_at) {
      const ms = Date.parse(s.depart_at);
      if (Number.isFinite(ms)) timestamps.push(ms);
    }
    if (typeof s.stay_minutes === "number" && s.stay_minutes > 0) {
      staySum += s.stay_minutes;
      hasStay = true;
    }
  }

  if (timestamps.length >= 2) {
    const min = Math.min(...timestamps);
    const max = Math.max(...timestamps);
    if (max > min) return Math.round((max - min) / 60000);
  }
  return hasStay ? staySum : null;
}

export interface StopExpenseSummary {
  stopId: string;
  totalPaise: number;
  expenseCount: number;
  actualPaise: number;
  plannedPaise: number;
  byCategory: Record<Category, number>;
  travellerIds: string[];
}

export interface RouteExpenseOverview {
  byStop: Record<string, StopExpenseSummary>;
  totalLinkedPaise: number;
  mostExpensiveStop: { stopId: string; name: string; totalPaise: number } | null;
  unlinkedCount: number;
  unlinkedPaise: number;
}

function emptyCategoryMap(): Record<Category, number> {
  return Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
}

/**
 * Aggregates expenses linked to stops without double counting.
 * Splits recorded (<= today) vs planned (> today) using calendar day in trip time zone.
 */
export function summarizeStopExpenses(
  stops: readonly Pick<Stop, "id" | "name">[],
  expenses: readonly ExpenseWithShares[],
  today: Day,
): RouteExpenseOverview {
  const stopIds = new Set(stops.map((s) => s.id));
  const byStop: Record<string, StopExpenseSummary> = {};
  const travellersByStop = new Map<string, Set<string>>();

  for (const s of stops) {
    byStop[s.id] = {
      stopId: s.id,
      totalPaise: 0,
      expenseCount: 0,
      actualPaise: 0,
      plannedPaise: 0,
      byCategory: emptyCategoryMap(),
      travellerIds: [],
    };
    travellersByStop.set(s.id, new Set());
  }

  let totalLinkedPaise = 0;
  let unlinkedCount = 0;
  let unlinkedPaise = 0;

  for (const e of expenses) {
    if (!e.stop_id || !stopIds.has(e.stop_id)) {
      unlinkedCount += 1;
      unlinkedPaise += e.amount_paise;
      continue;
    }
    const summary = byStop[e.stop_id];
    summary.totalPaise += e.amount_paise;
    summary.expenseCount += 1;
    if (e.expense_date <= today) summary.actualPaise += e.amount_paise;
    else summary.plannedPaise += e.amount_paise;
    summary.byCategory[e.category] += e.amount_paise;

    const people = travellersByStop.get(e.stop_id)!;
    people.add(e.paid_by);
    for (const sh of e.shares) people.add(sh.member_id);

    totalLinkedPaise += e.amount_paise;
  }

  let mostExpensiveStop: { stopId: string; name: string; totalPaise: number } | null = null;
  for (const s of stops) {
    const summary = byStop[s.id];
    summary.travellerIds = [...(travellersByStop.get(s.id) ?? [])];
    if (
      summary.totalPaise > 0 &&
      (!mostExpensiveStop || summary.totalPaise > mostExpensiveStop.totalPaise)
    ) {
      mostExpensiveStop = { stopId: s.id, name: s.name, totalPaise: summary.totalPaise };
    }
  }

  return {
    byStop,
    totalLinkedPaise,
    mostExpensiveStop,
    unlinkedCount,
    unlinkedPaise,
  };
}
