"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Lock, LockOpen, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Field, inputLg } from "@/components/form";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { updateVersioned } from "@/lib/db/mutations";
import { friendlyError } from "@/lib/errors";
import { toMinor } from "@/lib/money";
import { getSupabase } from "@/lib/supabase/client";
import { useTrip } from "@/lib/trip-context";

/** Admin-only: rename, dates, budget, close/reopen, delete. */
export function TripSettings() {
  const { trip, isAdmin, isClosed, refresh } = useTrip();
  const router = useRouter();
  const [name, setName] = useState(trip.name);
  const [start, setStart] = useState(trip.start_date);
  const [end, setEnd] = useState(trip.end_date);
  const [budget, setBudget] = useState(trip.budget_paise ? String(trip.budget_paise / 100) : "");
  const [busy, setBusy] = useState<null | "save" | "status" | "delete">(null);
  const [confirm, setConfirm] = useState<null | "close" | "delete">(null);

  if (!isAdmin) return null;

  const dirty =
    name.trim() !== trip.name || start !== trip.start_date || end !== trip.end_date || (budget ? toMinor(budget) : null) !== trip.budget_paise;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error("The trip needs a name.");
    if (end < start) return toast.error("The trip can't end before it starts.");
    if (budget && toMinor(budget) === null) return toast.error("Enter the budget as a number, like 50000.");
    setBusy("save");
    try {
      await updateVersioned("trips", trip.id, trip.version, {
        name: name.trim(),
        start_date: start,
        end_date: end,
        budget_paise: budget ? toMinor(budget) : null,
      });
      await refresh();
      toast.success("Trip updated");
    } catch (err) {
      toast.error(friendlyError(err));
    }
    setBusy(null);
  }

  async function setStatus(status: "open" | "closed") {
    setBusy("status");
    try {
      await updateVersioned("trips", trip.id, trip.version, { status });
      await refresh();
      toast.success(status === "closed" ? "Trip closed. The summary and settlement are ready." : "Trip reopened");
      setConfirm(null);
      if (status === "closed") router.push(`/trips/${trip.id}/summary`);
    } catch (err) {
      toast.error(friendlyError(err));
    }
    setBusy(null);
  }

  async function deleteTrip() {
    setBusy("delete");
    const { error } = await getSupabase().from("trips").delete().eq("id", trip.id);
    if (error) {
      toast.error(friendlyError(error));
      setBusy(null);
      return;
    }
    toast.success("Trip deleted");
    router.replace("/");
  }

  return (
    <section id="settings" className="scroll-mt-20">
      <h2 className="mb-2 font-medium">Trip settings</h2>
      <form onSubmit={save} className="grid gap-4 rounded-xl border bg-card p-4">
        <Field label="Trip name" htmlFor="t-name">
          <Input id="t-name" className={inputLg} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} disabled={isClosed} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts" htmlFor="t-start">
            <Input id="t-start" type="date" className={inputLg} value={start} onChange={(e) => setStart(e.target.value)} disabled={isClosed} />
          </Field>
          <Field label="Ends" htmlFor="t-end">
            <Input id="t-end" type="date" className={inputLg} value={end} min={start} onChange={(e) => setEnd(e.target.value)} disabled={isClosed} />
          </Field>
        </div>
        <Field label={`Budget in ${trip.base_currency} (optional)`} htmlFor="t-budget" hint="You'll see how much of it is used on the Balances tab.">
          <Input id="t-budget" inputMode="decimal" className={inputLg} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="50000" disabled={isClosed} />
        </Field>
        {!isClosed && (
          <Button type="submit" disabled={!dirty || busy !== null}>
            {busy === "save" && <Spinner />} Save changes
          </Button>
        )}
      </form>

      <div className="mt-4 grid gap-2">
        {isClosed ? (
          <Button variant="outline" className="h-11" onClick={() => setStatus("open")} disabled={busy !== null}>
            {busy === "status" ? <Spinner /> : <LockOpen />} Reopen trip
          </Button>
        ) : (
          <Button className="h-11" onClick={() => setConfirm("close")} disabled={busy !== null}>
            <Lock /> Close trip &amp; settle up
          </Button>
        )}
        <Button variant="ghost" className="text-destructive" onClick={() => setConfirm("delete")} disabled={busy !== null}>
          <Trash2 /> Delete trip
        </Button>
      </div>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          {confirm === "close" ? (
            <>
              <DialogHeader>
                <DialogTitle>Close {trip.name}?</DialogTitle>
                <DialogDescription>
                  The route and expenses become read-only, and everyone gets the final summary and who-pays-whom. You can reopen it later if something was missed.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button onClick={() => setStatus("closed")} disabled={busy !== null}>
                  {busy === "status" && <Spinner />} Close trip
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Delete {trip.name}?</DialogTitle>
                <DialogDescription>
                  This permanently deletes the trip, its route, every expense and payment for all members. It can&apos;t be undone.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button variant="destructive" onClick={deleteTrip} disabled={busy !== null}>
                  {busy === "delete" && <Spinner />} Delete forever
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
