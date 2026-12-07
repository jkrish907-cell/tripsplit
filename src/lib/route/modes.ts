import { Bike, Bus, CarFront, Footprints, Plane, TrainFront, type LucideIcon } from "lucide-react";
import { TRAVEL_MODE_LABELS, type TravelMode } from "@/lib/db/types";

export const MODE_ICONS: Record<TravelMode, LucideIcon> = {
  car: CarFront,
  bus: Bus,
  train: TrainFront,
  flight: Plane,
  bike: Bike,
  walk: Footprints,
};

export { TRAVEL_MODE_LABELS };

/**
 * Free deep link to directions for a leg (no API key, opens Google Maps / the app).
 * Flights link to a flight search instead.
 */
export function directionsUrl(from: string, to: string, mode: TravelMode | null): string {
  if (mode === "flight") {
    return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${from} to ${to}`)}`;
  }
  const travelmode =
    mode === "walk" ? "walking" : mode === "bus" || mode === "train" ? "transit" : "driving";
  const params = new URLSearchParams({ api: "1", origin: from, destination: to, travelmode });
  return `https://www.google.com/maps/dir/?${params}`;
}
