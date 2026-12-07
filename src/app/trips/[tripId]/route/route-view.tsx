"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronRight, Clock, ExternalLink, Flag, LocateFixed, MapPin, Plus, StickyNote, ArrowDownUp } from "lucide-react";
import { toast } from "sonner";
import { ErrorMessage, ListSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatDuration } from "@/lib/dates";
import type { Stop } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { useExpenses } from "@/lib/expenses/use-expenses";
import { directionsUrl, MODE_ICONS, TRAVEL_MODE_LABELS } from "@/lib/route/modes";
import { useStops } from "@/lib/route/use-stops";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";
import { ModeDialog } from "./mode-dialog";
import { RouteMapCard } from "./route-map";
import { StopDialog } from "./stop-dialog";

type Editing = { kind: "new"; index: number } | { kind: "edit"; stop: Stop } | { kind: "mode"; from: Stop; to: Stop } | null;

export function RouteView() {
  const { trip, members, isClosed } = useTrip();
  const route = useStops(trip.id);
  const expensesData = useExpenses(trip.id);
  const [editing, setEditing] = useState<Editing>(null);
  const [reordering, setReordering] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [focusedStopId, setFocusedStopId] = useState<string | null>(null);
  const [focusedSeq, setFocusedSeq] = useState(0);
  const [highlightedStopId, setHighlightedStopId] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (route.error && !route.stops) return <ErrorMessage message={route.error} onRetry={route.refresh} />;
  if (!route.stops) return <ListSkeleton rows={5} />;

  const stops = route.stops;
  const canEdit = !isClosed;
  const legs = Math.max(stops.length - 1, 0);
  const missingModes = stops.slice(0, -1).filter((s) => !s.travel_mode).length;

  function focusOnMap(stopId: string, scrollIntoView = false) {
    setFocusedStopId(stopId);
    setFocusedSeq((n) => n + 1);
    if (scrollIntoView) {
      document.getElementById("trip-route-map")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function viewStopCard(stopId: string) {
    setHighlightedStopId(stopId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightedStopId(null), 2200);
    const el = document.getElementById(`stop-card-${stopId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function move(index: number, to: number) {
    setMoving(stops[index].id);
    try {
      await route.move(index, to);
    } catch (e) {
      toast.error(friendlyError(e));
    }
    setMoving(null);
  }

  return (
    <div>
      <RouteMapCard
        stops={stops}
        expenses={expensesData.expenses ?? []}
        members={members}
        currency={trip.base_currency}
        timeZone={trip.time_zone}
        isClosed={isClosed}
        focusedStopId={focusedStopId}
        focusedSeq={focusedSeq}
        onFocusStop={focusOnMap}
        onViewStop={viewStopCard}
        onClearFocus={() => {
          setFocusedStopId(null);
          setFocusedSeq(0);
        }}
        onEditStop={canEdit ? (stop) => setEditing({ kind: "edit", stop }) : undefined}
        onCoordsPersisted={route.refresh}
      />

      <div className="mb-4 flex items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Route</h1>
          <p className="text-sm text-muted-foreground">
            {stops.length} stops · {legs} {legs === 1 ? "journey" : "journeys"}
            {missingModes > 0 && canEdit && <span className="text-amber-600 dark:text-amber-400"> · {missingModes} need a travel mode</span>}
          </p>
        </div>
        {canEdit && stops.length > 2 && (
          <Button variant={reordering ? "default" : "outline"} size="sm" onClick={() => setReordering((r) => !r)}>
            {reordering ? <Check /> : <ArrowDownUp />} {reordering ? "Done" : "Reorder"}
          </Button>
        )}
      </div>

      <ol className="relative">
        {stops.map((stop, i) => {
          const isFirst = i === 0;
          const isLast = i === stops.length - 1;
          const next = stops[i + 1];
          return (
            <li key={stop.id} id={`stop-card-${stop.id}`}>
              <StopCard
                stop={stop}
                index={i}
                isFirst={isFirst}
                isLast={isLast}
                timeZone={trip.time_zone}
                reordering={reordering}
                busy={moving === stop.id}
                highlighted={highlightedStopId === stop.id}
                onFocusMap={() => focusOnMap(stop.id, true)}
                onOpen={
                  canEdit && !reordering
                    ? () => {
                        focusOnMap(stop.id);
                        setEditing({ kind: "edit", stop });
                      }
                    : undefined
                }
                onUp={() => move(i, i - 1)}
                onDown={() => move(i, i + 1)}
              />
              {next && (
                <LegRow
                  from={stop}
                  to={next}
                  canEdit={canEdit && !reordering}
                  onMode={() => setEditing({ kind: "mode", from: stop, to: next })}
                  onInsert={() => setEditing({ kind: "new", index: i + 1 })}
                />
              )}
            </li>
          );
        })}
      </ol>

      {canEdit && !reordering && (
        <Button variant="outline" className="mt-4 h-11 w-full border-dashed" onClick={() => setEditing({ kind: "new", index: stops.length })}>
          <Plus /> Add a stop at the end
        </Button>
      )}
      {canEdit && !reordering && (
        <p className="mt-3 text-center text-xs text-muted-foreground">Tap a stop to edit it, or a journey to change how you travel.</p>
      )}

      {editing?.kind === "new" && (
        <StopDialog
          mode="new"
          title={
            editing.index === stops.length
              ? `New stop after ${stops.at(-1)?.name}`
              : `New stop between ${stops[editing.index - 1]?.name} and ${stops[editing.index]?.name}`
          }
          timeZone={trip.time_zone}
          canDelete={false}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            await route.insertAt(editing.index, input);
            toast.success(`${input.name} added to the route`);
          }}
        />
      )}
      {editing?.kind === "edit" && (
        <StopDialog
          mode="edit"
          stop={editing.stop}
          title={`Edit ${editing.stop.name}`}
          timeZone={trip.time_zone}
          canDelete={stops.length > 2}
          onClose={() => setEditing(null)}
          onSave={(input) => route.update(editing.stop, input)}
          onDelete={async () => {
            await route.remove(editing.stop);
            toast.success(`${editing.stop.name} removed from the route`);
          }}
        />
      )}
      {editing?.kind === "mode" && (
        <ModeDialog
          from={editing.from}
          to={editing.to}
          onClose={() => setEditing(null)}
          onSave={(mode, notes) => route.setMode(editing.from, mode, notes)}
        />
      )}
    </div>
  );
}

function StopCard({
  stop,
  index,
  isFirst,
  isLast,
  timeZone,
  reordering,
  busy,
  highlighted,
  onFocusMap,
  onOpen,
  onUp,
  onDown,
}: {
  stop: Stop;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  timeZone: string;
  reordering: boolean;
  busy: boolean;
  highlighted?: boolean;
  onFocusMap: () => void;
  onOpen?: () => void;
  onUp: () => void;
  onDown: () => void;
}) {
  const Icon = isLast ? Flag : MapPin;
  const label = isFirst ? "Start" : isLast ? "End" : `Stop ${index}`;
  const stay =
    stop.arrive_at && stop.depart_at
      ? Math.round((Date.parse(stop.depart_at) - Date.parse(stop.arrive_at)) / 60000)
      : stop.stay_minutes;

  const body = (
    <>
      <div
        className={cn(
          "z-10 flex size-9 shrink-0 items-center justify-center rounded-full ring-4 ring-background",
          isFirst || isLast ? "bg-primary text-primary-foreground" : "bg-accent text-primary",
        )}
      >
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1 py-0.5">
        <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
        <p className="truncate text-base font-semibold leading-tight">{stop.name}</p>
        {(stop.arrive_at || stop.depart_at || stay) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <Clock className="size-3" />
            {stop.arrive_at && <span>Arrive {formatDateTime(stop.arrive_at, timeZone)}</span>}
            {stop.depart_at && <span>Leave {formatDateTime(stop.depart_at, timeZone)}</span>}
            {stay ? <span className="font-medium text-foreground/80">Stay {formatDuration(stay)}</span> : null}
          </p>
        )}
        {stop.notes && (
          <p className="mt-1 flex gap-1.5 text-xs text-muted-foreground">
            <StickyNote className="mt-0.5 size-3 shrink-0" />
            <span className="line-clamp-2">{stop.notes}</span>
          </p>
        )}
      </div>
    </>
  );

  if (reordering) {
    return (
      <div className={cn("flex items-center gap-3 rounded-xl border bg-card p-3", busy && "opacity-60")}>
        {body}
        <div className="flex flex-col gap-1">
          <Button variant="outline" size="icon-sm" aria-label={`Move ${stop.name} up`} disabled={isFirst || busy} onClick={onUp}>
            <ArrowUp />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label={`Move ${stop.name} down`} disabled={isLast || busy} onClick={onDown}>
            <ArrowDown />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex w-full items-start gap-2 rounded-xl border bg-card p-3 transition-all",
        highlighted && "border-primary bg-accent/30 ring-2 ring-primary/30",
      )}
    >
      <button
        type="button"
        disabled={!onOpen}
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-start gap-3 text-left transition-colors enabled:hover:opacity-90 disabled:cursor-default"
      >
        {body}
      </button>
      <div className="mt-1 flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Show ${stop.name} on map`}
          title="Focus on map"
          onClick={onFocusMap}
        >
          <LocateFixed className="size-3.5 text-muted-foreground" />
        </Button>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            aria-label={`Edit ${stop.name}`}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted"
          >
            <ChevronRight className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}

function LegRow({ from, to, canEdit, onMode, onInsert }: { from: Stop; to: Stop; canEdit: boolean; onMode: () => void; onInsert: () => void }) {
  const mode = from.travel_mode;
  const Icon = mode ? MODE_ICONS[mode] : null;
  return (
    <div className="relative ml-[1.1rem] flex items-center gap-2 border-l-2 border-dashed border-primary/30 py-2 pl-5">
      <button
        type="button"
        disabled={!canEdit}
        onClick={onMode}
        aria-label={`Travel from ${from.name} to ${to.name}: ${mode ? TRAVEL_MODE_LABELS[mode] : "not set"}. Change.`}
        className={cn(
          "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors enabled:hover:bg-muted",
          mode ? "bg-background" : "border-dashed border-amber-400 text-amber-700 dark:text-amber-300",
        )}
      >
        {Icon ? <Icon className="size-3.5 text-primary" /> : <Plus className="size-3.5" />}
        <span>{mode ? TRAVEL_MODE_LABELS[mode] : "How are you travelling?"}</span>
      </button>
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={from.travel_notes ?? undefined}>{from.travel_notes}</span>
      <div className="ml-auto flex shrink-0 items-center">
        <a
          href={directionsUrl(from.name, to.name, mode)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 rounded-full px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={`Directions from ${from.name} to ${to.name}`}
        >
          <ExternalLink className="size-3.5" /> Map
        </a>
        {canEdit && (
          <button
            type="button"
            onClick={onInsert}
            className="flex items-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium text-primary hover:bg-accent"
            aria-label={`Add a stop between ${from.name} and ${to.name}`}
          >
            <Plus className="size-3.5" /> Stop
          </button>
        )}
      </div>
    </div>
  );
}
