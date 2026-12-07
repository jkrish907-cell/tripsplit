import type { Stop } from "@/lib/db/types";
import { getSupabase } from "@/lib/supabase/client";

export const DEFAULT_NOMINATIM_ENDPOINT = "https://nominatim.openstreetmap.org/search";
export const GEOCODE_CACHE_KEY = "tripsplit:geocode-cache:v1";
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_MIN_INTERVAL_MS = 1100; // > 1s to strictly respect Nominatim 1 req/sec policy
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000;

export interface Coordinates {
  lat: number;
  lng: number;
}

export type GeocodeResult =
  | { status: "ok"; lat: number; lng: number; source: "cache" | "network" }
  | { status: "not_found" }
  | { status: "rate_limited"; retryAfterMs: number }
  | { status: "offline" }
  | { status: "error"; message: string };

interface CacheEntry {
  lat: number;
  lng: number;
  cachedAt: number;
}

export function normalizePlaceName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function isValidCoordinates(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function parseNominatimResponse(payload: unknown): Coordinates | null {
  if (!Array.isArray(payload) || payload.length === 0) return null;
  const first = payload[0];
  if (typeof first !== "object" || first === null) return null;
  const record = first as { lat?: unknown; lon?: unknown };
  const lat = typeof record.lat === "string" || typeof record.lat === "number" ? Number(record.lat) : NaN;
  const lng = typeof record.lon === "string" || typeof record.lon === "number" ? Number(record.lon) : NaN;
  if (!isValidCoordinates(lat, lng)) return null;
  return { lat, lng };
}

function readCacheMap(
  storage: Pick<Storage, "getItem"> | undefined,
  nowMs: number,
): Record<string, CacheEntry> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(GEOCODE_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, CacheEntry> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v !== "object" || v === null) continue;
      const entry = v as { lat?: unknown; lng?: unknown; cachedAt?: unknown };
      if (
        typeof entry.lat === "number" &&
        typeof entry.lng === "number" &&
        isValidCoordinates(entry.lat, entry.lng) &&
        typeof entry.cachedAt === "number" &&
        Number.isFinite(entry.cachedAt) &&
        nowMs - entry.cachedAt < CACHE_TTL_MS
      ) {
        out[k] = { lat: entry.lat, lng: entry.lng, cachedAt: entry.cachedAt };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeCacheMap(
  storage: Pick<Storage, "setItem"> | undefined,
  map: Record<string, CacheEntry>,
): void {
  if (!storage) return;
  try {
    storage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function getCachedCoordinates(
  placeName: string,
  storage: Pick<Storage, "getItem"> | undefined = typeof window !== "undefined" ? window.localStorage : undefined,
  nowMs = Date.now(),
): Coordinates | null {
  const key = normalizePlaceName(placeName);
  if (!key) return null;
  const entry = readCacheMap(storage, nowMs)[key];
  return entry ? { lat: entry.lat, lng: entry.lng } : null;
}

export function setCachedCoordinates(
  placeName: string,
  coords: Coordinates,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined = typeof window !== "undefined"
    ? window.localStorage
    : undefined,
  nowMs = Date.now(),
): void {
  const key = normalizePlaceName(placeName);
  if (!key || !isValidCoordinates(coords.lat, coords.lng)) return;
  const map = readCacheMap(storage, nowMs);
  map[key] = { lat: coords.lat, lng: coords.lng, cachedAt: nowMs };
  writeCacheMap(storage, map);
}

export function invalidateCachedCoordinates(
  placeName: string,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined = typeof window !== "undefined"
    ? window.localStorage
    : undefined,
  nowMs = Date.now(),
): void {
  const key = normalizePlaceName(placeName);
  if (!key) return;
  const map = readCacheMap(storage, nowMs);
  if (key in map) {
    delete map[key];
    writeCacheMap(storage, map);
  }
}

export function getGeocoderEndpoint(): string {
  const configured = process.env.NEXT_PUBLIC_GEOCODER_URL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_NOMINATIM_ENDPOINT;
}

export function buildGeocodeUrl(endpoint: string, query: string): string {
  const url = new URL(endpoint);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  url.searchParams.set("q", query.trim());
  return url.toString();
}

export interface GeocoderOptions {
  endpoint?: string;
  minIntervalMs?: number;
  fetchFn?: typeof fetch;
  storage?: Pick<Storage, "getItem" | "setItem">;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  isOnline?: () => boolean;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createGeocoder(options: GeocoderOptions = {}) {
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? defaultSleep;
  const isOnline =
    options.isOnline ??
    (() => (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean" ? true : navigator.onLine));

  let queue: Promise<void> = Promise.resolve();
  let lastRequestAt = -Infinity;
  let rateLimitUntil = 0;
  const inFlight = new Map<string, Promise<GeocodeResult>>();
  const sessionNotFound = new Set<string>();

  function getStorage() {
    if (options.storage) return options.storage;
    return typeof window !== "undefined" ? window.localStorage : undefined;
  }

  function getFetch() {
    if (options.fetchFn) return options.fetchFn;
    return globalThis.fetch.bind(globalThis);
  }

  async function geocode(placeName: string, opts?: { force?: boolean }): Promise<GeocodeResult> {
    const trimmed = placeName.trim();
    const key = normalizePlaceName(trimmed);
    if (!key) return { status: "not_found" };

    const storage = getStorage();
    if (!opts?.force) {
      const cached = getCachedCoordinates(trimmed, storage, now());
      if (cached) {
        return { status: "ok", lat: cached.lat, lng: cached.lng, source: "cache" };
      }
      if (sessionNotFound.has(key)) {
        return { status: "not_found" };
      }
    } else {
      sessionNotFound.delete(key);
    }

    if (!isOnline()) {
      return { status: "offline" };
    }

    const existing = inFlight.get(key);
    if (existing) return existing;

    const task = new Promise<GeocodeResult>((resolve) => {
      queue = queue
        .catch(() => undefined)
        .then(async () => {
          // Re-check cache in case an earlier queued item populated it.
          if (!opts?.force) {
            const cachedNow = getCachedCoordinates(trimmed, storage, now());
            if (cachedNow) {
              resolve({ status: "ok", lat: cachedNow.lat, lng: cachedNow.lng, source: "cache" });
              return;
            }
          }

          if (!isOnline()) {
            resolve({ status: "offline" });
            return;
          }

          const currentTime = now();
          if (currentTime < rateLimitUntil) {
            resolve({ status: "rate_limited", retryAfterMs: rateLimitUntil - currentTime });
            return;
          }

          const elapsed = currentTime - lastRequestAt;
          if (elapsed < minIntervalMs) {
            await sleep(minIntervalMs - elapsed);
          }

          lastRequestAt = now();
          const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

          try {
            const endpoint = options.endpoint ?? getGeocoderEndpoint();
            const url = buildGeocodeUrl(endpoint, trimmed);
            const res = await getFetch()(url, {
              method: "GET",
              headers: { Accept: "application/json" },
              referrerPolicy: "strict-origin-when-cross-origin",
              signal: controller?.signal,
            });

            if (res.status === 429 || res.status === 503) {
              const retryHeader = res.headers?.get?.("Retry-After");
              const parsedSec = retryHeader ? Number(retryHeader) : NaN;
              const retryAfterMs =
                Number.isFinite(parsedSec) && parsedSec > 0
                  ? Math.min(parsedSec * 1000, 5 * 60_000)
                  : DEFAULT_RATE_LIMIT_COOLDOWN_MS;
              rateLimitUntil = now() + retryAfterMs;
              resolve({ status: "rate_limited", retryAfterMs });
              return;
            }

            if (!res.ok) {
              resolve({ status: "error", message: `Geocoding service returned ${res.status}.` });
              return;
            }

            const json: unknown = await res.json();
            const coords = parseNominatimResponse(json);
            if (!coords) {
              sessionNotFound.add(key);
              resolve({ status: "not_found" });
              return;
            }

            setCachedCoordinates(trimmed, coords, storage, now());
            resolve({ status: "ok", lat: coords.lat, lng: coords.lng, source: "network" });
          } catch (e) {
            if (!isOnline()) {
              resolve({ status: "offline" });
            } else {
              resolve({
                status: "error",
                message: e instanceof Error ? e.message : "Could not reach geocoding service.",
              });
            }
          } finally {
            if (timer) clearTimeout(timer);
          }
        });
    }).finally(() => {
      inFlight.delete(key);
    });

    inFlight.set(key, task);
    return task;
  }

  function clearSessionNotFound(placeName?: string) {
    if (placeName === undefined) sessionNotFound.clear();
    else sessionNotFound.delete(normalizePlaceName(placeName));
  }

  return { geocode, clearSessionNotFound };
}

export const defaultGeocoder = createGeocoder();

export interface PersistStopCoordsParams {
  stop: Pick<Stop, "id" | "name" | "lat" | "lng">;
  lat: number;
  lng: number;
  isClosed: boolean;
  latestStops: readonly Pick<Stop, "id" | "name" | "lat" | "lng">[];
  supabaseUpdate?: (args: {
    id: string;
    expectedName: string;
    lat: number;
    lng: number;
  }) => Promise<{ updated: boolean; error?: unknown }>;
}

/**
 * Conditionally persists resolved coordinates to Supabase `stops` only when:
 * - trip is open
 * - coordinates are valid
 * - the stop still exists with the same name (not renamed while request was in-flight)
 * - another group member has not already saved coordinates (`lat` is still null)
 */
export async function persistStopCoordinates(
  params: PersistStopCoordsParams,
): Promise<{ persisted: boolean; reason?: "closed" | "invalid" | "stale_or_renamed" | "already_located" | "conflict_or_rls" | "error" }> {
  const { stop, lat, lng, isClosed, latestStops } = params;
  if (isClosed) return { persisted: false, reason: "closed" };
  if (!isValidCoordinates(lat, lng)) return { persisted: false, reason: "invalid" };

  const current = latestStops.find((s) => s.id === stop.id);
  if (!current || current.name !== stop.name) {
    return { persisted: false, reason: "stale_or_renamed" };
  }
  if (isValidCoordinates(current.lat, current.lng)) {
    return { persisted: false, reason: "already_located" };
  }

  try {
    if (params.supabaseUpdate) {
      const res = await params.supabaseUpdate({ id: stop.id, expectedName: stop.name, lat, lng });
      if (res.error) return { persisted: false, reason: "error" };
      return res.updated ? { persisted: true } : { persisted: false, reason: "conflict_or_rls" };
    }

    const { data, error } = await getSupabase()
      .from("stops")
      .update({ lat, lng })
      .eq("id", stop.id)
      .eq("name", stop.name)
      .is("lat", null)
      .select("id")
      .maybeSingle();

    if (error) return { persisted: false, reason: "error" };
    return data ? { persisted: true } : { persisted: false, reason: "conflict_or_rls" };
  } catch {
    return { persisted: false, reason: "error" };
  }
}
