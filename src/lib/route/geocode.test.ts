import { describe, expect, it, vi } from "vitest";
import {
  buildGeocodeUrl,
  createGeocoder,
  getCachedCoordinates,
  invalidateCachedCoordinates,
  isValidCoordinates,
  normalizePlaceName,
  parseNominatimResponse,
  persistStopCoordinates,
  setCachedCoordinates,
} from "./geocode";

function makeMemoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

describe("coordinate validation and normalization", () => {
  it("validates latitude and longitude bounds", () => {
    expect(isValidCoordinates(26.9124, 75.7873)).toBe(true);
    expect(isValidCoordinates(-90, 180)).toBe(true);
    expect(isValidCoordinates(90, -180)).toBe(true);
    expect(isValidCoordinates(91, 75)).toBe(false);
    expect(isValidCoordinates(26, -181)).toBe(false);
    expect(isValidCoordinates(NaN, 75)).toBe(false);
    expect(isValidCoordinates(null, null)).toBe(false);
  });

  it("normalizes place names and builds properly encoded Nominatim URLs", () => {
    expect(normalizePlaceName("  New   Delhi  ")).toBe("new delhi");
    const url = buildGeocodeUrl("https://nominatim.openstreetmap.org/search", "Ajmer, Rajasthan");
    expect(url).toBe("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=Ajmer%2C+Rajasthan");
  });

  it("parses valid Nominatim responses and rejects invalid payloads", () => {
    expect(parseNominatimResponse([{ lat: "26.9124", lon: "75.7873" }])).toEqual({
      lat: 26.9124,
      lng: 75.7873,
    });
    expect(parseNominatimResponse([])).toBeNull();
    expect(parseNominatimResponse([{ lat: "999", lon: "75" }])).toBeNull();
    expect(parseNominatimResponse({ not: "array" })).toBeNull();
  });
});

describe("geocode cache", () => {
  it("stores, reads, invalidates, and recovers from corrupt JSON", () => {
    const storage = makeMemoryStorage();
    setCachedCoordinates("Jaipur", { lat: 26.9124, lng: 75.7873 }, storage, 1000);
    expect(getCachedCoordinates("  jaipur ", storage, 2000)).toEqual({ lat: 26.9124, lng: 75.7873 });

    invalidateCachedCoordinates("JAIPUR", storage, 2000);
    expect(getCachedCoordinates("Jaipur", storage, 2000)).toBeNull();

    const corrupt: Pick<Storage, "getItem" | "setItem"> = {
      getItem: () => "{corrupt",
      setItem: () => {},
    };
    expect(getCachedCoordinates("Jaipur", corrupt, 2000)).toBeNull();
  });
});

describe("geocoder queue, deduplication, rate limiting, and error handling", () => {
  it("deduplicates concurrent requests for the same place and uses cache afterwards", async () => {
    const storage = makeMemoryStorage();
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify([{ lat: "26.9124", lon: "75.7873" }]), { status: 200 }),
    );
    const geocoder = createGeocoder({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage,
      minIntervalMs: 1000,
      sleep: async () => {},
    });

    const [a, b] = await Promise.all([geocoder.geocode("Jaipur"), geocoder.geocode("  jaipur ")]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ status: "ok", lat: 26.9124, lng: 75.7873, source: "network" });
    expect(b).toEqual({ status: "ok", lat: 26.9124, lng: 75.7873, source: "network" });

    const c = await geocoder.geocode("Jaipur");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(c).toEqual({ status: "ok", lat: 26.9124, lng: 75.7873, source: "cache" });
  });

  it("processes sequential requests and enforces >= 1s spacing", async () => {
    const storage = makeMemoryStorage();
    let clock = 10_000;
    const sleeps: number[] = [];
    const fetchFn = vi.fn(async (url: RequestInfo | URL) => {
      const q = new URL(String(url)).searchParams.get("q");
      if (q === "Jaipur") return new Response(JSON.stringify([{ lat: "26.91", lon: "75.78" }]), { status: 200 });
      return new Response(JSON.stringify([{ lat: "24.58", lon: "73.71" }]), { status: 200 });
    });

    const geocoder = createGeocoder({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage,
      minIntervalMs: 1100,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    const [r1, r2] = await Promise.all([geocoder.geocode("Jaipur"), geocoder.geocode("Udaipur")]);
    expect(r1.status).toBe("ok");
    expect(r2.status).toBe("ok");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1100]);
  });

  it("handles rate limits (429), not-found, network errors, and offline cleanly", async () => {
    const storage = makeMemoryStorage();
    const fetch429 = vi.fn(async () => new Response("", { status: 429, headers: { "Retry-After": "12" } }));
    const g429 = createGeocoder({
      fetchFn: fetch429 as unknown as typeof fetch,
      storage,
      sleep: async () => {},
    });
    const rl = await g429.geocode("Ajmer");
    expect(rl).toEqual({ status: "rate_limited", retryAfterMs: 12_000 });
    // Subsequent call during cooldown short-circuits without hitting fetch again.
    const rl2 = await g429.geocode("Pushkar");
    expect(rl2.status).toBe("rate_limited");
    expect(fetch429).toHaveBeenCalledTimes(1);

    const fetchEmpty = vi.fn(async () => new Response("[]", { status: 200 }));
    const gEmpty = createGeocoder({ fetchFn: fetchEmpty as unknown as typeof fetch, storage, sleep: async () => {} });
    expect(await gEmpty.geocode("NowhereXYZ")).toEqual({ status: "not_found" });
    // Cached not_found avoids repeat calls unless forced.
    expect(await gEmpty.geocode("NowhereXYZ")).toEqual({ status: "not_found" });
    expect(fetchEmpty).toHaveBeenCalledTimes(1);

    const gOffline = createGeocoder({
      fetchFn: fetchEmpty as unknown as typeof fetch,
      storage,
      isOnline: () => false,
    });
    expect(await gOffline.geocode("Jaipur")).toEqual({ status: "offline" });
  });
});

describe("persistStopCoordinates", () => {
  it("never writes when the trip is closed", async () => {
    const supabaseUpdate = vi.fn(async () => ({ updated: true }));
    const res = await persistStopCoordinates({
      stop: { id: "s1", name: "Jaipur", lat: null, lng: null },
      lat: 26.9124,
      lng: 75.7873,
      isClosed: true,
      latestStops: [{ id: "s1", name: "Jaipur", lat: null, lng: null }],
      supabaseUpdate,
    });
    expect(res).toEqual({ persisted: false, reason: "closed" });
    expect(supabaseUpdate).not.toHaveBeenCalled();
  });

  it("ignores stale responses when the stop was renamed or already located", async () => {
    const supabaseUpdate = vi.fn(async () => ({ updated: true }));
    const renamed = await persistStopCoordinates({
      stop: { id: "s1", name: "Jaipur", lat: null, lng: null },
      lat: 26.9124,
      lng: 75.7873,
      isClosed: false,
      latestStops: [{ id: "s1", name: "Jodhpur", lat: null, lng: null }],
      supabaseUpdate,
    });
    expect(renamed).toEqual({ persisted: false, reason: "stale_or_renamed" });

    const alreadyLocated = await persistStopCoordinates({
      stop: { id: "s1", name: "Jaipur", lat: null, lng: null },
      lat: 26.9124,
      lng: 75.7873,
      isClosed: false,
      latestStops: [{ id: "s1", name: "Jaipur", lat: 26.9, lng: 75.8 }],
      supabaseUpdate,
    });
    expect(alreadyLocated).toEqual({ persisted: false, reason: "already_located" });
    expect(supabaseUpdate).not.toHaveBeenCalled();
  });

  it("persists valid coordinates conditionally with stop name", async () => {
    const supabaseUpdate = vi.fn(async () => ({ updated: true }));
    const res = await persistStopCoordinates({
      stop: { id: "s1", name: "Jaipur", lat: null, lng: null },
      lat: 26.9124,
      lng: 75.7873,
      isClosed: false,
      latestStops: [{ id: "s1", name: "Jaipur", lat: null, lng: null }],
      supabaseUpdate,
    });
    expect(res).toEqual({ persisted: true });
    expect(supabaseUpdate).toHaveBeenCalledWith({
      id: "s1",
      expectedName: "Jaipur",
      lat: 26.9124,
      lng: 75.7873,
    });
  });
});
