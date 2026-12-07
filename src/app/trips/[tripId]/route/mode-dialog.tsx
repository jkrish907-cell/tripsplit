"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, inputLg } from "@/components/form";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TRAVEL_MODES, type Stop, type TravelMode } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { MODE_ICONS, TRAVEL_MODE_LABELS } from "@/lib/route/modes";
import { cn } from "@/lib/utils";

/** Pick how the group travels from one stop to the next. */
export function ModeDialog({
  from,
  to,
  onClose,
  onSave,
}: {
  from: Stop;
  to: Stop;
  onClose: () => void;
  onSave: (mode: TravelMode | null, notes: string | null) => Promise<void>;
}) {
  const [mode, setMode] = useState<TravelMode | null>(from.travel_mode);
  const [notes, setNotes] = useState(from.travel_notes ?? "");
  const [busy, setBusy] = useState(false);

  async function save(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    try {
      await onSave(mode, notes.trim() || null);
      onClose();
    } catch (err) {
      toast.error(friendlyError(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {from.name} → {to.name}
            </DialogTitle>
            <DialogDescription>How is the group travelling on this journey?</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Travel mode">
            {TRAVEL_MODES.map((m) => {
              const Icon = MODE_ICONS[m];
              const selected = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setMode(m)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-medium transition-colors",
                    selected ? "border-primary bg-accent text-accent-foreground ring-2 ring-primary/30" : "hover:bg-muted",
                  )}
                >
                  <Icon className={cn("size-6", selected ? "text-primary" : "text-muted-foreground")} />
                  {TRAVEL_MODE_LABELS[m]}
                </button>
              );
            })}
          </div>
          <Field label="Details (optional)" htmlFor="leg-notes" hint="Train number, bus operator, pickup time…">
            <Input id="leg-notes" className={inputLg} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="12958 Swarna Jayanti, 6:05 am" />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={busy || !mode}>
              {busy && <Spinner />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
