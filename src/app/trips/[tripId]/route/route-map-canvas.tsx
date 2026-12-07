"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import {
  AlertTriangle,
  ExternalLink,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatDuration } from "@/lib/dates";
import type { Stop, TripMember } from "@/lib/db/types";
import { CATEGORY_LABELS } from "@/lib/expenses/categories";
import { CATEGORIES, formatMoney } from "@/lib/money";
import {
  formatDistanceKm,
  TRAVEL_MODE_LINE_STYLES,
  type MapRouteData,
  type RouteExpenseOverview,
} from "@/lib/route/map-utils";
import { directionsUrl, TRAVEL_MODE_LABELS } from "@/lib/route/modes";
import { cn } from "@/lib/utils";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createStopDivIcon(
  index: number,
  total: number,
  highlighted: boolean,
): L.DivIcon {
  const isFirst = index === 0;
  const isLast = index === total - 1 && total > 1;
  const num = escapeHtml(String(index + 1));

  const bg = isFirst || isLast ? "#0f9488" : "#ffffff";
  const fg = isFirst || isLast ? "#ffffff" : "#0f766e";
  const border = isLast ? "#f59e0b" : "#0f9488";
  const ring = highlighted ? "0 0 0 4px rgba(15, 148, 136, 0.35)," : "";
  const endBadge = isLast
    ? `<span style="position:absolute;top:-4px;right:-4px;width:11px;height:11px;border-radius:9999px;background:#f59e0b;border:2px solid #ffffff;box-shadow:0 1px 2px rgba(0,0,0,0.25);"></span>`
    : "";

  return L.divIcon({
    className: "tripsplit-stop-marker",
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -10],
    html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:${bg};color:${fg};border:2.5px solid ${border};font-weight:700;font-size:12px;line-height:1;box-shadow:${ring}0 2px 6px rgba(0,0,0,0.25);">${num}${endBadge}</div>`,
  });
}

function MapViewportController({
  mapRef,
  coordsList,
  focusedPoint,
  focusedStopId,
  focusedSeq,
  markerRefs,
  enlarged,
  containerRef,
}: {
  mapRef: React.RefObject<L.Map | null>;
  coordsList: [number, number][];
  focusedPoint: [number, number] | null;
  focusedStopId: string | null;
  focusedSeq: number;
  markerRefs: React.RefObject<Record<string, L.Marker | null>>;
  enlarged: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const map = useMap();

  useEffect(() => {
    mapRef.current = map;
    return () => {
      if (mapRef.current === map) mapRef.current = null;
    };
  }, [map, mapRef]);

  // Fit bounds on initial mount and whenever stop coordinates change.
  useEffect(() => {
    if (coordsList.length === 0) return;
    if (coordsList.length === 1) {
      map.setView(coordsList[0], 11, { animate: false });
      return;
    }
    const bounds = L.latLngBounds(coordsList);
    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 12, animate: false });
  }, [map, coordsList]);

  // Focus & open popup when a stop card or chip requests map focus.
  useEffect(() => {
    if (focusedSeq === 0 || !focusedPoint || !focusedStopId) return;
    map.setView(focusedPoint, Math.max(map.getZoom(), 10), { animate: true });
    const marker = markerRefs.current[focusedStopId];
    if (marker) {
      marker.openPopup();
    }
  }, [map, focusedPoint, focusedStopId, focusedSeq, markerRefs]);

  // Enable scroll wheel zoom only when enlarged so mobile/page scrolling is never hijacked.
  useEffect(() => {
    if (enlarged) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
  }, [map, enlarged]);

  // Recalculate Leaflet container dimensions on expand/enlarge/resize.
  useEffect(() => {
    const raf = requestAnimationFrame(() => map.invalidateSize());
    const timer = setTimeout(() => map.invalidateSize(), 240);
    const el = containerRef.current;
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(el);
    }
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      ro?.disconnect();
    };
  }, [map, enlarged, containerRef]);

  return null;
}

export function RouteMapCanvas({
  routeData,
  expenseOverview,
  members,
  currency,
  timeZone,
  focusedStopId,
  focusedSeq,
  enlarged,
  onToggleEnlarge,
  onViewStop,
  onClearFocus,
}: {
  routeData: MapRouteData;
  expenseOverview: RouteExpenseOverview;
  members: TripMember[];
  currency: string;
  timeZone: string;
  focusedStopId: string | null;
  focusedSeq: number;
  enlarged: boolean;
  onToggleEnlarge: () => void;
  onViewStop: (stopId: string) => void;
  onClearFocus: () => void;
}) {
  const fmt = (m: number) => formatMoney(m, currency);
  const mapRef = useRef<L.Map | null>(null);
  const markerRefs = useRef<Record<string, L.Marker | null>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [tileErrors, setTileErrors] = useState(0);

  const locatedPoints = useMemo(
    () => routeData.points.filter((p): p is typeof p & { markerCoords: [number, number] } => p.markerCoords !== null),
    [routeData.points],
  );

  const coordsList = useMemo(
    () => locatedPoints.map((p) => p.markerCoords),
    [locatedPoints],
  );

  const initialCenter: [number, number] = coordsList[0] ?? [26.9124, 75.7873];

  const focusedPoint = useMemo(() => {
    if (!focusedStopId) return null;
    const found = locatedPoints.find((p) => p.stop.id === focusedStopId);
    return found?.markerCoords ?? null;
  }, [locatedPoints, focusedStopId]);

  const memberName = (id: string) => members.find((m) => m.id === id)?.display_name ?? "Traveller";

  const coordsSignature = coordsList.map((c) => `${c[0].toFixed(4)},${c[1].toFixed(4)}`).join("|");
  const stableCoordsList = useMemo(
    () => coordsList,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refit bounds only when coordinates actually change
    [coordsSignature],
  );

  const fitRoute = useCallback(
    (closePopups: boolean) => {
      const map = mapRef.current;
      if (!map) return;
      if (closePopups) {
        map.closePopup();
        onClearFocus();
      }
      if (stableCoordsList.length === 0) return;
      if (stableCoordsList.length === 1) {
        map.setView(stableCoordsList[0], 11, { animate: true });
        return;
      }
      map.fitBounds(L.latLngBounds(stableCoordsList), {
        padding: [32, 32],
        maxZoom: 12,
        animate: true,
      });
    },
    [stableCoordsList, onClearFocus],
  );

  const stayDurationOf = (stop: Stop) =>
    stop.arrive_at && stop.depart_at
      ? Math.max(0, Math.round((Date.parse(stop.depart_at) - Date.parse(stop.arrive_at)) / 60000))
      : stop.stay_minutes;

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden rounded-xl border bg-muted/40">
      <MapContainer
        center={initialCenter}
        zoom={6}
        zoomControl={false}
        scrollWheelZoom={false}
        attributionControl={true}
        className="h-full w-full z-0"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          maxZoom={19}
          eventHandlers={{
            tileerror: () => setTileErrors((n) => n + 1),
            tileload: () => setTileErrors(0),
          }}
        />

        <MapViewportController
          mapRef={mapRef}
          coordsList={stableCoordsList}
          focusedPoint={focusedPoint}
          focusedStopId={focusedStopId}
          focusedSeq={focusedSeq}
          markerRefs={markerRefs}
          enlarged={enlarged}
          containerRef={containerRef}
        />

        {routeData.segments.map((seg) => {
          const style = TRAVEL_MODE_LINE_STYLES[seg.travelMode ?? "unset"];
          return (
            <Polyline
              key={seg.id}
              positions={[seg.fromCoord, seg.toCoord]}
              pathOptions={{
                color: style.color,
                dashArray: style.dashArray,
                weight: style.weight,
                opacity: 0.9,
              }}
            >
              <Popup autoPanPaddingTopLeft={[12, 12]} autoPanPaddingBottomRight={[52, 12]}>
                <div className="min-w-[175px] space-y-1 text-xs">
                  <p className="font-semibold">
                    {seg.fromStop.name} → {seg.toStop.name}
                  </p>
                  <p className="text-muted-foreground">
                    {seg.travelMode ? TRAVEL_MODE_LABELS[seg.travelMode] : "Travel mode not set"}
                    {seg.distanceKm > 0 ? ` · ~${formatDistanceKm(seg.distanceKm)} straight-line` : ""}
                  </p>
                  {seg.travelNotes && <p className="text-muted-foreground">{seg.travelNotes}</p>}
                  <a
                    href={directionsUrl(seg.fromStop.name, seg.toStop.name, seg.travelMode)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  >
                    <ExternalLink className="size-3" /> Open directions
                  </a>
                </div>
              </Popup>
            </Polyline>
          );
        })}

        {locatedPoints.map((pt) => {
          const { stop, index, markerCoords } = pt;
          const total = routeData.points.length;
          const isFirst = index === 0;
          const isLast = index === total - 1 && total > 1;
          const nextStop = routeData.points[index + 1]?.stop;
          const stay = stayDurationOf(stop);
          const expSummary = expenseOverview.byStop[stop.id];
          const usedCats = expSummary
            ? CATEGORIES.filter((c) => expSummary.byCategory[c] > 0)
            : [];
          const icon = createStopDivIcon(index, total, focusedStopId === stop.id);

          return (
            <Marker
              key={stop.id}
              position={markerCoords}
              icon={icon}
              ref={(ref) => {
                markerRefs.current[stop.id] = ref;
              }}
            >
              <Popup
                maxWidth={240}
                autoPan={true}
                autoPanPaddingTopLeft={[8, 8]}
                autoPanPaddingBottomRight={[48, 22]}
              >
                <div className="w-[215px] space-y-1 text-xs text-foreground">
                  <div className="flex items-start justify-between gap-1.5 pr-4">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                        Stop {index + 1} · {isFirst ? "Start" : isLast ? "Final" : "Stop"}
                      </p>
                      <p className="truncate text-sm font-semibold leading-tight">{stop.name}</p>
                    </div>
                    {expSummary && expSummary.totalPaise > 0 && (
                      <Badge variant="secondary" className="shrink-0 text-[10px] tabular-nums">
                        {fmt(expSummary.totalPaise)}
                      </Badge>
                    )}
                  </div>

                  {/* Scrollable details so tall popups never clip inside the 220px map */}
                  <div
                    className={cn(
                      "space-y-1 overflow-y-auto pr-0.5",
                      enlarged ? "max-h-[220px]" : "max-h-[64px]",
                    )}
                  >
                    {(stop.arrive_at || stop.depart_at || stay) && (
                      <div className="space-y-0.5 text-[11px] leading-snug text-muted-foreground">
                        {stop.arrive_at && <p>Arrive: {formatDateTime(stop.arrive_at, timeZone)}</p>}
                        {stop.depart_at && <p>Depart: {formatDateTime(stop.depart_at, timeZone)}</p>}
                        {stay ? <p className="font-medium text-foreground">Stay: {formatDuration(stay)}</p> : null}
                      </div>
                    )}

                    {nextStop && (
                      <p className="text-[11px] leading-snug text-muted-foreground">
                        Next ({nextStop.name}):{" "}
                        <span className="font-medium text-foreground">
                          {stop.travel_mode ? TRAVEL_MODE_LABELS[stop.travel_mode] : "Mode not set"}
                        </span>
                      </p>
                    )}

                    {expSummary && expSummary.totalPaise > 0 && (
                      <div className="space-y-0.5 rounded-md border bg-muted/40 p-1.5">
                        <div className="flex items-center justify-between text-[11px] font-medium">
                          <span>Destination spend</span>
                          <span className="tabular-nums">{fmt(expSummary.totalPaise)}</span>
                        </div>
                        {expSummary.actualPaise > 0 && expSummary.plannedPaise > 0 && (
                          <p className="text-[10px] text-muted-foreground tabular-nums">
                            Recorded {fmt(expSummary.actualPaise)} · Planned {fmt(expSummary.plannedPaise)}
                          </p>
                        )}
                        {expSummary.actualPaise === 0 && expSummary.plannedPaise > 0 && (
                          <p className="text-[10px] text-muted-foreground tabular-nums">
                            Planned {fmt(expSummary.plannedPaise)}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                          {usedCats.map((cat) => (
                            <span key={cat} className="tabular-nums">
                              {CATEGORY_LABELS[cat]}: {fmt(expSummary.byCategory[cat])}
                            </span>
                          ))}
                        </div>
                        {expSummary.travellerIds.length > 0 && (
                          <p className="text-[10px] text-muted-foreground">
                            Travellers: {expSummary.travellerIds.map(memberName).join(", ")}
                          </p>
                        )}
                      </div>
                    )}

                    {stop.notes && (
                      <p className="text-[11px] leading-snug text-muted-foreground">{stop.notes}</p>
                    )}
                  </div>

                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="w-full"
                    onClick={() => onViewStop(stop.id)}
                  >
                    <MapPin className="size-3" /> View Stop
                  </Button>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      {/* External map controls overlay so clicks are never swallowed by Leaflet panes */}
      <div className="pointer-events-auto absolute top-2 right-2 z-[1000] flex flex-col gap-1">
        <div className="flex flex-col overflow-hidden rounded-lg border bg-background/95 shadow-sm backdrop-blur">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => mapRef.current?.zoomIn()}
            className="rounded-none border-b"
          >
            <Plus className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => mapRef.current?.zoomOut()}
            className="rounded-none"
          >
            <Minus className="size-3.5" />
          </Button>
        </div>
        <div className="flex flex-col overflow-hidden rounded-lg border bg-background/95 shadow-sm backdrop-blur">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Fit entire route"
            title="Fit entire route"
            onClick={() => fitRoute(false)}
            className="rounded-none border-b"
          >
            <LocateFixed className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Reset map view"
            title="Reset map view"
            onClick={() => fitRoute(true)}
            className="rounded-none border-b"
          >
            <RotateCcw className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={enlarged ? "Exit enlarged map" : "Enlarge map"}
            title={enlarged ? "Exit enlarged map" : "Enlarge map"}
            onClick={onToggleEnlarge}
            className="rounded-none"
          >
            {enlarged ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </Button>
        </div>
      </div>

      {tileErrors >= 3 && (
        <div className="pointer-events-auto absolute inset-x-2 bottom-7 z-[1000] flex items-center gap-2 rounded-lg border bg-background/95 px-2.5 py-1.5 text-[11px] shadow">
          <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
          <span className="flex-1">Map tiles couldn&apos;t load (offline or blocked). Markers remain interactive.</span>
        </div>
      )}
    </div>
  );
}
