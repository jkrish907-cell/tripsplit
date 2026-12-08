"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Lock, Minus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Field, inputLg, NativeSelect } from "@/components/form";
import { MemberAvatar } from "@/components/member-avatar";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDay, todayIn, tripDayNumber } from "@/lib/dates";
import { DB_ERRORS, type Expense, type SaveExpenseArgs, type TripMember } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { CATEGORY_ICONS, CATEGORY_LABELS, CATEGORY_STYLES } from "@/lib/expenses/categories";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import {
  CATEGORIES,
  formatMoney,
  ineligibility,
  toMinor,
  tryBuildShares,
  type Category,
  type Ineligibility,
  type SplitMode,
} from "@/lib/money";
import { presenceOf } from "@/lib/presence";
import { useStops } from "@/lib/route/use-stops";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";

const SPLIT_MODES: { value: SplitMode; label: string; hint: string }[] = [
  { value: "equal", label: "Equally", hint: "Split evenly; leftover paise go to the first people so it adds up exactly." },
  { value: "exact", label: "Exact amounts", hint: "Type what each person owes. It must add up to the total." },
  { value: "weights", label: "By shares", hint: "e.g. a couple counts as 2, a child as 0 or 1." },
];

export function ExpenseSheet({
  expense,
  onClose,
  save,
  remove,
}: {
  expense?: ExpenseWithShares;
  onClose: () => void;
  save: (args: SaveExpenseArgs) => Promise<Expense>;
  remove: (expense: Expense) => Promise<void>;
}) {
  const { trip, members, me, isAdmin, isClosed } = useTrip();
  const { stops } = useStops(trip.id);
  const editing = !!expense;
  const readOnly = isClosed;
  const cur = trip.base_currency;
  const money = (m: number) => formatMoney(m, cur);

  const defaultDate = (() => {
    const t = todayIn(trip.time_zone);
    return t < trip.start_date ? trip.start_date : t > trip.end_date ? trip.end_date : t;
  })();

  const [amount, setAmount] = useState(expense ? String(expense.amount_paise / 100) : "");
  const [title, setTitle] = useState(expense?.title ?? "");
  const [category, setCategory] = useState<Category>(expense?.category ?? "food");
  const [date, setDate] = useState(expense?.expense_date ?? defaultDate);
  const [paidBy, setPaidBy] = useState(expense?.paid_by ?? me.id);
  const [mode, setMode] = useState<SplitMode>(expense?.split_type ?? "equal");
  const [fixed, setFixed] = useState(expense?.is_fixed_cost ?? false);
  const [stopId, setStopId] = useState(expense?.stop_id ?? "");
  const [notes, setNotes] = useState(expense?.notes ?? "");
  // Until the user touches the checkboxes, "who's in" follows the date (late-joiner rule).
  const [picked, setPicked] = useState<Set<string> | null>(expense ? new Set(expense.shares.map((s) => s.member_id)) : null);
  const [exact, setExact] = useState<Record<string, string>>(() =>
    Object.fromEntries((expense?.shares ?? []).map((s) => [s.member_id, String(s.share_paise / 100)])),
  );
  const [weights, setWeights] = useState<Record<string, number>>(() =>
    Object.fromEntries((expense?.shares ?? []).filter((s) => s.weight != null).map((s) => [s.member_id, s.weight!])),
  );
  const [busy, setBusy] = useState<null | "save" | "delete">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const originallyIn = useMemo(() => new Set(expense?.shares.map((s) => s.member_id) ?? []), [expense]);
  const why = (m: TripMember): Ineligibility | null => ineligibility(presenceOf(m, trip), date);
  // Admins may include anyone; members can't add someone who wasn't there (unless already in it).
  const canInclude = (m: TripMember) => !why(m) || isAdmin || originallyIn.has(m.id);

  const selected = picked ?? new Set(members.filter((m) => !why(m)).map((m) => m.id));
  const selectedIds = members.filter((m) => selected.has(m.id)).map((m) => m.id);
  const amountMinor = toMinor(amount) ?? 0;
  const preview = tryBuildShares({ amount: amountMinor, mode, selected: selectedIds, exact, weights });
  const previewOf = (id: string) => preview.shares?.find((s) => s.memberId === id)?.amount ?? 0;
  const exactRemaining = amountMinor - selectedIds.reduce((s, id) => s + (toMinor(exact[id] ?? "") ?? 0), 0);

  function toggle(m: TripMember, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(m.id);
    else next.delete(m.id);
    setPicked(next);
  }

  function selectPresent() {
    setPicked(new Set(members.filter((m) => !why(m)).map((m) => m.id)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    if (!amountMinor) return toast.error("Enter the amount.");
    if (!preview.shares) return toast.error(preview.error ?? "Check the split.");
    setBusy("save");
    try {
      await save({
        p_trip_id: trip.id,
        p_title: title.trim() || CATEGORY_LABELS[category],
        p_amount_paise: amountMinor,
        p_category: category,
        p_expense_date: date,
        p_paid_by: paidBy,
        p_split_type: mode,
        p_shares: preview.shares.map((s) => ({
          member_id: s.memberId,
          share_paise: s.amount,
          weight: mode === "weights" ? (weights[s.memberId] ?? 1) : null,
        })),
        p_is_fixed_cost: fixed,
        p_stop_id: stopId || null,
        p_notes: notes.trim() || null,
        p_expense_id: expense?.id ?? null,
        p_expected_version: expense?.version ?? null,
      });
      toast.success(editing ? "Expense updated" : `Added ${money(amountMinor)} · split ${preview.shares.length} ways`);
      onClose();
    } catch (err) {
      const code = (err as { code?: string }).code;
      toast.error(friendlyError(err));
      if (code === DB_ERRORS.CONFLICT || code === DB_ERRORS.NOT_FOUND) onClose(); // the list now shows the latest version
      else setBusy(null);
    }
  }

  async function doDelete() {
    if (!expense) return;
    setBusy("delete");
    try {
      await remove(expense);
      toast.success(`Deleted ${expense.title}`);
      onClose();
    } catch (err) {
      toast.error(friendlyError(err));
      setBusy(null);
      setConfirmDelete(false);
    }
  }

  const canDelete = editing && !readOnly && (isAdmin || expense.created_by === me.user_id);
  const dayN = tripDayNumber(date, trip.start_date);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="bottom" className="mx-auto max-h-[94dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-2xl p-0">
        <form onSubmit={submit} className="flex flex-col">
          <SheetHeader className="px-5 pt-5 pb-2">
            <SheetTitle>{readOnly ? expense?.title : editing ? "Edit expense" : "Add expense"}</SheetTitle>
            <SheetDescription className="sr-only">Amount, category, who paid and who shares it.</SheetDescription>
          </SheetHeader>

          <fieldset disabled={readOnly} className="grid gap-5 px-5 pb-28">
            {/* Amount */}
            <div className="flex items-center gap-2 border-b pb-2 focus-within:border-primary">
              <span className="text-2xl font-medium text-muted-foreground">{money(0).replace(/[\d.,\s]/g, "") || cur}</span>
              <input
                aria-label="Amount"
                inputMode="decimal"
                autoFocus={!editing}
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-transparent text-4xl font-semibold tabular-nums outline-none placeholder:text-muted-foreground/40"
              />
            </div>

            {/* Category */}
            <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Category">
              {CATEGORIES.map((c) => {
                const Icon = CATEGORY_ICONS[c];
                const on = category === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setCategory(c)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-xl p-1.5 text-[10px] font-medium transition outline-none focus-visible:bg-muted",
                      on ? "bg-accent text-accent-foreground ring-2 ring-primary" : "opacity-60 hover:opacity-100",
                    )}
                  >
                    <span className={cn("flex size-9 items-center justify-center rounded-lg", CATEGORY_STYLES[c])}>
                      <Icon className="size-4.5" />
                    </span>
                    {CATEGORY_LABELS[c]}
                  </button>
                );
              })}
            </div>

            <Field label="What for" htmlFor="exp-title">
              <Input id="exp-title" className={inputLg} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={`${CATEGORY_LABELS[category]} (optional)`} />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" htmlFor="exp-date" hint={dayN >= 1 ? `Day ${dayN}` : "Before the trip"}>
                <Input id="exp-date" type="date" className={inputLg} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
              </Field>
              <Field label="Paid by" htmlFor="exp-payer">
                <NativeSelect id="exp-payer" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id === me.id ? `${m.display_name} (you)` : m.display_name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            {/* Split */}
            <section className="grid gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium">Split</h3>
                {!readOnly && (
                  <button type="button" onClick={selectPresent} className="text-xs font-medium text-primary hover:underline">
                    Everyone on the trip that day
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 rounded-lg bg-muted p-0.5 text-xs font-medium" role="radiogroup" aria-label="Split type">
                {SPLIT_MODES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    role="radio"
                    aria-checked={mode === s.value}
                    onClick={() => setMode(s.value)}
                    className={cn("rounded-md py-1.5 transition", mode === s.value ? "bg-background shadow-sm" : "text-muted-foreground")}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{SPLIT_MODES.find((s) => s.value === mode)?.hint}</p>

              <ul className="divide-y rounded-xl border">
                {members.map((m) => {
                  const reason = why(m);
                  const allowed = canInclude(m);
                  const on = selected.has(m.id);
                  const p = presenceOf(m, trip);
                  return (
                    <li key={m.id} className={cn("flex items-center gap-3 px-3 py-2.5", !on && "bg-muted/30")}>
                      <Checkbox
                        id={`split-${m.id}`}
                        checked={on}
                        disabled={!allowed && !on}
                        onCheckedChange={(v) => toggle(m, !!v)}
                        aria-label={`Include ${m.display_name}`}
                      />
                      <MemberAvatar id={m.id} name={m.display_name} className="size-7 text-[10px]" dim={!on} />
                      <label htmlFor={`split-${m.id}`} className="min-w-0 flex-1 cursor-pointer">
                        <span className="block truncate text-sm font-medium">
                          {m.display_name}
                          {m.id === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                        </span>
                        {reason && (
                          <span className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                            {!allowed && <Lock className="size-3" />}
                            {reason === "not_joined_yet"
                              ? `Joined ${formatDay(p.joinedDay)}, after this date`
                              : `Left ${formatDay(p.leftDay!)}, before this date`}
                            {on && allowed && " · included by admin"}
                          </span>
                        )}
                      </label>
                      {on && mode === "exact" && (
                        <Input
                          aria-label={`${m.display_name}'s amount`}
                          inputMode="decimal"
                          className="h-8 w-24 text-right tabular-nums"
                          placeholder="0"
                          value={exact[m.id] ?? ""}
                          onChange={(e) => setExact((x) => ({ ...x, [m.id]: e.target.value }))}
                        />
                      )}
                      {on && mode === "weights" && (
                        <div className="flex items-center gap-1">
                          <Button type="button" variant="outline" size="icon-xs" aria-label={`Fewer shares for ${m.display_name}`} onClick={() => setWeights((w) => ({ ...w, [m.id]: Math.max(0, (w[m.id] ?? 1) - 1) }))}>
                            <Minus />
                          </Button>
                          <span className="w-5 text-center text-sm tabular-nums">{weights[m.id] ?? 1}</span>
                          <Button type="button" variant="outline" size="icon-xs" aria-label={`More shares for ${m.display_name}`} onClick={() => setWeights((w) => ({ ...w, [m.id]: Math.min(20, (w[m.id] ?? 1) + 1) }))}>
                            <Plus />
                          </Button>
                        </div>
                      )}
                      {on && mode !== "exact" && (
                        <span className="w-20 text-right text-sm tabular-nums text-muted-foreground">{amountMinor ? money(previewOf(m.id)) : "–"}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {mode === "exact" && amountMinor > 0 && (
                <p className={cn("text-right text-xs font-medium tabular-nums", exactRemaining === 0 ? "text-owed" : "text-owes")}>
                  {exactRemaining === 0 ? "Adds up ✓" : exactRemaining > 0 ? `${money(exactRemaining)} left to assign` : `${money(-exactRemaining)} too much`}
                </p>
              )}
              {preview.error && amountMinor > 0 && mode !== "exact" && <p className="text-xs text-owes">{preview.error}</p>}
              {!isAdmin && members.some((m) => why(m) && !canInclude(m)) && (
                <p className="text-[11px] text-muted-foreground">
                  People who weren&apos;t on the trip that day are left out. Only the admin can include them.
                </p>
              )}
            </section>

            <div className="flex items-start gap-3 rounded-xl border p-3 text-sm">
              <Checkbox id="exp-fixed" aria-labelledby="exp-fixed-label" checked={fixed} onCheckedChange={(v) => setFixed(!!v)} className="mt-0.5" />
              <label id="exp-fixed-label" htmlFor="exp-fixed" className="cursor-pointer">
                <span className="font-medium">Booked in advance</span>
                <span className="block text-xs text-muted-foreground">Hotel, cab, rental or tickets paid up front. Pick exactly who must pay above.</span>
              </label>
            </div>

            {stops && stops.length > 0 && (
              <Field label="Where (optional)" htmlFor="exp-stop">
                <NativeSelect id="exp-stop" value={stopId} onChange={(e) => setStopId(e.target.value)}>
                  <option value="">Not linked to a stop</option>
                  {stops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}

            <Field label="Notes (optional)" htmlFor="exp-notes">
              <Input id="exp-notes" className={inputLg} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="Bill number, what it covered…" />
            </Field>

            {canDelete && (
              <div>
                {confirmDelete ? (
                  <Button type="button" variant="destructive" className="w-full" onClick={doDelete} disabled={busy !== null}>
                    {busy === "delete" && <Spinner />} Really delete this expense?
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" className="w-full text-destructive" onClick={() => setConfirmDelete(true)}>
                    <Trash2 /> Delete expense
                  </Button>
                )}
              </div>
            )}
          </fieldset>

          {!readOnly && (
            <div className="sticky bottom-0 border-t bg-popover/95 px-5 py-3 backdrop-blur">
              <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy !== null || !amountMinor || !preview.shares}>
                {busy === "save" && <Spinner />}
                {amountMinor && preview.shares
                  ? `${editing ? "Save" : "Add"} ${money(amountMinor)} · ${preview.shares.length} ${preview.shares.length === 1 ? "person" : "people"}`
                  : editing
                    ? "Save"
                    : "Add expense"}
              </Button>
            </div>
          )}
        </form>
      </SheetContent>
    </Sheet>
  );
}
