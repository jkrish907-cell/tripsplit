"use client";

import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Field, inputLg } from "@/components/form";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatDuration, isoToWallTime, wallTimeToIso } from "@/lib/dates";
import type { Stop } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { isValidCoordinates } from "@/lib/route/geocode";
import type { StopInput } from "@/lib/route/use-stops";

/** Add or edit a stop: name, planned arrival/departure, length of stay, notes. */
export function StopDialog({
  mode,
  stop,
  title,
  timeZone,
  canDelete,
  onClose,
  onSave,
  onDelete,
}: {
  mode: "new" | "edit";
  stop?: Stop;
  title: string;
  timeZone: string;
  canDelete: boolean;
  onClose: () => void;
  onSave: (input: StopInput & { name: string }) => Promise<unknown>;
  onDelete?: () => Promise<void>;
}) {
  const [name, setName] = useState(stop?.name ?? "");
  const [arrive, setArrive] = useState(stop?.arrive_at ? isoToWallTime(stop.arrive_at, timeZone) : "");
  const [depart, setDepart] = useState(stop?.depart_at ? isoToWallTime(stop.depart_at, timeZone) : "");
  const [stayHours, setStayHours] = useState(
    stop?.stay_minutes && !(stop.arrive_at && stop.depart_at) ? String(+(stop.stay_minutes / 60).toFixed(1)) : "",
  );
  const [notes, setNotes] = useState(stop?.notes ?? "");
  const [latInput, setLatInput] = useState(stop?.lat != null ? String(stop.lat) : "");
  const [lngInput, setLngInput] = useState(stop?.lng != null ? String(stop.lng) : "");
  const [busy, setBusy] = useState<null | "save" | "delete">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const computedStay = arrive && depart ? Math.round((Date.parse(depart) - Date.parse(arrive)) / 60000) : null;
  const timesInvalid = computedStay !== null && computedStay < 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error("Give the stop a name.");
    if (timesInvalid) return toast.error("Departure can't be before arrival.");
    const hours = stayHours ? Number(stayHours) : null;
    if (hours !== null && (!Number.isFinite(hours) || hours < 0)) return toast.error("Stay must be a number of hours.");

    const rawLat = latInput.trim();
    const rawLng = lngInput.trim();
    const coordsTouched =
      rawLat !== (stop?.lat != null ? String(stop.lat) : "") ||
      rawLng !== (stop?.lng != null ? String(stop.lng) : "");
    const renamed = !!stop && name.trim() !== stop.name;

    let coordPatch: { lat?: number | null; lng?: number | null } = {};
    if (rawLat !== "" || rawLng !== "") {
      if (rawLat === "" || rawLng === "") {
        return toast.error("Enter both latitude and longitude, or leave both blank.");
      }
      const latNum = Number(rawLat);
      const lngNum = Number(rawLng);
      if (!isValidCoordinates(latNum, lngNum)) {
        return toast.error("Coordinates must be valid (−90..90 lat, −180..180 lng).");
      }
      if (coordsTouched || mode === "new" || !renamed) {
        coordPatch = { lat: latNum, lng: lngNum };
      } else {
        coordPatch = { lat: null, lng: null };
      }
    } else if (coordsTouched || renamed) {
      coordPatch = { lat: null, lng: null };
    }

    setBusy("save");
    try {
      await onSave({
        name: name.trim(),
        arrive_at: arrive ? wallTimeToIso(arrive, timeZone) : null,
        depart_at: depart ? wallTimeToIso(depart, timeZone) : null,
        stay_minutes: computedStay ?? (hours !== null ? Math.round(hours * 60) : null),
        notes: notes.trim() || null,
        ...coordPatch,
      });
      onClose();
    } catch (err) {
      toast.error(friendlyError(err));
      setBusy(null);
    }
  }

  async function remove() {
    if (!onDelete) return;
    setBusy("delete");
    try {
      await onDelete();
      onClose();
    } catch (err) {
      toast.error(friendlyError(err));
      setBusy(null);
      setConfirmDelete(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {mode === "new" && <DialogDescription>Everyone in the trip sees the new stop straight away.</DialogDescription>}
          </DialogHeader>

          <Field label="Place" htmlFor="stop-name">
            <Input id="stop-name" className={inputLg} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ajmer" autoFocus={mode === "new"} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Arrive" htmlFor="stop-arrive">
              <Input id="stop-arrive" type="datetime-local" className={inputLg} value={arrive} onChange={(e) => setArrive(e.target.value)} />
            </Field>
            <Field label="Leave" htmlFor="stop-depart" error={timesInvalid ? "Before arrival" : null}>
              <Input id="stop-depart" type="datetime-local" className={inputLg} value={depart} min={arrive || undefined} onChange={(e) => setDepart(e.target.value)} />
            </Field>
          </div>
          {computedStay !== null && !timesInvalid ? (
            <p className="-mt-2 text-xs text-muted-foreground">Stay: {formatDuration(computedStay)}</p>
          ) : (
            <Field label="Stay (hours, optional)" htmlFor="stop-stay" hint="Or set arrive and leave times to work it out.">
              <Input id="stop-stay" inputMode="decimal" className={inputLg} value={stayHours} onChange={(e) => setStayHours(e.target.value)} placeholder="24" />
            </Field>
          )}
          <Field label="Notes (optional)" htmlFor="stop-notes">
            <textarea
              id="stop-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Hotel name, things to see, who's booking…"
              className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            />
          </Field>

          <details className="rounded-lg border px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">
              Map coordinates (optional)
            </summary>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <Field label="Latitude" htmlFor="stop-lat">
                <Input
                  id="stop-lat"
                  inputMode="decimal"
                  className="h-9 tabular-nums"
                  value={latInput}
                  onChange={(e) => setLatInput(e.target.value)}
                  placeholder="26.9124"
                />
              </Field>
              <Field label="Longitude" htmlFor="stop-lng">
                <Input
                  id="stop-lng"
                  inputMode="decimal"
                  className="h-9 tabular-nums"
                  value={lngInput}
                  onChange={(e) => setLngInput(e.target.value)}
                  placeholder="75.7873"
                />
              </Field>
            </div>
            {(latInput || lngInput) && (
              <button
                type="button"
                onClick={() => {
                  setLatInput("");
                  setLngInput("");
                }}
                className="mt-2 text-xs font-medium text-primary hover:underline"
              >
                Clear coordinates (re-locate automatically)
              </button>
            )}
          </details>

          <DialogFooter className="sm:justify-between">
            {mode === "edit" &&
              (canDelete ? (
                confirmDelete ? (
                  <Button type="button" variant="destructive" onClick={remove} disabled={busy !== null}>
                    {busy === "delete" && <Spinner />} Really remove {stop?.name}?
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
                    <Trash2 /> Remove stop
                  </Button>
                )
              ) : (
                <p className="self-center text-xs text-muted-foreground">A route needs a start and an end.</p>
              ))}
            <Button type="submit" disabled={busy !== null}>
              {busy === "save" && <Spinner />} {mode === "new" ? "Add stop" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
