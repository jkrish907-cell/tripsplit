"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { Field, inputLg, NativeSelect } from "@/components/form";
import { NotConfigured, Spinner } from "@/components/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ensureSignedIn, rememberedName, rememberName } from "@/lib/auth";
import { addDays, browserTimeZone, todayIn } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { toMinor } from "@/lib/money";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

// Two-decimal currencies only: all money is stored in 1/100 units.
const CURRENCIES = [
  ["INR", "₹ Indian Rupee"],
  ["USD", "$ US Dollar"],
  ["EUR", "€ Euro"],
  ["GBP", "£ British Pound"],
  ["AED", "AED UAE Dirham"],
  ["SGD", "S$ Singapore Dollar"],
  ["THB", "฿ Thai Baht"],
  ["AUD", "A$ Australian Dollar"],
] as const;

export function CreateTripForm() {
  const router = useRouter();
  const [tz] = useState(browserTimeZone);
  const [form, setForm] = useState(() => {
    const today = todayIn(tz);
    return { name: "", origin: "", destination: "", start: today, end: addDays(today, 3), you: "", currency: "INR", budget: "" };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
    setForm((f) => (f.you ? f : { ...f, you: rememberedName() }));
  }, []);

  if (!isSupabaseConfigured) return <NotConfigured />;

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((errs) => ({ ...errs, [key]: "" }));
  };

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Give your trip a name.";
    if (!form.origin.trim()) errs.origin = "Where does the trip start?";
    if (!form.destination.trim()) errs.destination = "Where does it end?";
    if (!form.start) errs.start = "Pick a start date.";
    if (!form.end) errs.end = "Pick an end date.";
    else if (form.end < form.start) errs.end = "The trip can't end before it starts.";
    if (!form.you.trim()) errs.you = "So your friends know who you are.";
    if (form.budget && toMinor(form.budget) === null) errs.budget = "Enter an amount like 25000.";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setSaving(true);
    try {
      await ensureSignedIn();
      const { data, error } = await getSupabase().rpc("create_trip", {
        p_name: form.name.trim(),
        p_origin: form.origin.trim(),
        p_destination: form.destination.trim(),
        p_start_date: form.start,
        p_end_date: form.end,
        p_display_name: form.you.trim(),
        p_base_currency: form.currency,
        p_time_zone: tz,
        p_budget_paise: form.budget ? toMinor(form.budget) : null,
      });
      if (error) throw error;
      rememberName(form.you);
      toast.success("Trip created! Share the code from the Members page.");
      router.push(`/trips/${data}/route`);
    } catch (err) {
      toast.error(friendlyError(err));
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-md px-5 pt-6 pb-12">
      <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm", className: "-ml-2 mb-4" })}>
        <ArrowLeft /> Back
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Create a trip</h1>
      <p className="mt-1 text-sm text-muted-foreground">You&apos;ll be the admin. Add stops and invite friends next.</p>

      <form onSubmit={onSubmit} className="mt-6 grid gap-4" noValidate>
        <Field label="Trip name" htmlFor="name" error={errors.name}>
          <Input id="name" className={inputLg} placeholder="Rajasthan Trip" value={form.name} onChange={set("name")} maxLength={80} autoFocus aria-invalid={!!errors.name} />
        </Field>

        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
          <Field label="From" htmlFor="origin" error={errors.origin}>
            <Input id="origin" className={inputLg} placeholder="Delhi" value={form.origin} onChange={set("origin")} maxLength={80} aria-invalid={!!errors.origin} />
          </Field>
          <ArrowRight className="mt-9 size-4 text-muted-foreground" aria-hidden />
          <Field label="To" htmlFor="destination" error={errors.destination}>
            <Input id="destination" className={inputLg} placeholder="Udaipur" value={form.destination} onChange={set("destination")} maxLength={80} aria-invalid={!!errors.destination} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts" htmlFor="start" error={errors.start}>
            <Input id="start" type="date" className={inputLg} value={form.start} onChange={set("start")} aria-invalid={!!errors.start} />
          </Field>
          <Field label="Ends" htmlFor="end" error={errors.end}>
            <Input id="end" type="date" className={inputLg} value={form.end} min={form.start} onChange={set("end")} aria-invalid={!!errors.end} />
          </Field>
        </div>

        <Field label="Your name" htmlFor="you" error={errors.you}>
          <Input id="you" className={inputLg} placeholder="Aman" value={form.you} onChange={set("you")} maxLength={40} autoComplete="given-name" aria-invalid={!!errors.you} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Currency" htmlFor="currency">
            <NativeSelect id="currency" value={form.currency} onChange={set("currency")}>
              {CURRENCIES.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Budget (optional)" htmlFor="budget" error={errors.budget}>
            <Input id="budget" inputMode="decimal" className={inputLg} placeholder="50000" value={form.budget} onChange={set("budget")} aria-invalid={!!errors.budget} />
          </Field>
        </div>

        <Button type="submit" size="lg" className="mt-2 h-12 text-base" disabled={saving}>
          {saving ? <Spinner /> : null}
          {saving ? "Creating…" : "Create trip"}
        </Button>
      </form>
    </main>
  );
}
