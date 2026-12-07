"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarDays, Lock, MapPinned, SearchX, Users } from "lucide-react";
import { toast } from "sonner";
import { Field, inputLg } from "@/components/form";
import { ErrorMessage, ListSkeleton, NotConfigured, PageMessage, Spinner } from "@/components/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ensureSignedIn, rememberedName, rememberName } from "@/lib/auth";
import { browserTimeZone, dayToTimestamp, formatDateRange, formatDay, todayIn, tripDayNumber } from "@/lib/dates";
import type { TripPreview } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type When = "now" | "start" | "day";

export function JoinTrip() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [preview, setPreview] = useState<TripPreview | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [claim, setClaim] = useState<string>("new");
  const [when, setWhen] = useState<When>("now");
  const [day, setDay] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      await ensureSignedIn();
      const { data, error } = await getSupabase().rpc("get_trip_preview", { p_code: code });
      if (error) throw error;
      const row = (data as TripPreview[])[0] ?? null;
      setPreview(row);
      if (row?.already_member) router.replace(`/trips/${row.trip_id}/route`);
    } catch (e) {
      setLoadError(friendlyError(e));
    }
  }, [code, router]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load + localStorage
    setName(rememberedName());
    void load();
  }, [load]);

  if (!isSupabaseConfigured) return <NotConfigured />;
  if (loadError) return <ErrorMessage message={loadError} onRetry={load} />;
  if (preview === undefined || preview?.already_member) {
    return (
      <main className="mx-auto w-full max-w-md px-5 pt-10">
        <ListSkeleton rows={3} />
      </main>
    );
  }
  if (preview === null) {
    return (
      <PageMessage
        icon={SearchX}
        title="No trip with that code"
        body={
          <>
            Check the code <span className="font-mono font-medium">{code.toUpperCase()}</span> with whoever shared it.
          </>
        }
        action={
          <Link href="/join" className={buttonVariants()}>
            Try another code
          </Link>
        }
      />
    );
  }
  if (preview.status === "closed") {
    return (
      <PageMessage
        icon={Lock}
        title={`${preview.name} has ended`}
        body="This trip is closed and isn't accepting new members."
        action={
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            Go home
          </Link>
        }
      />
    );
  }

  const trip = preview;
  const today = todayIn(browserTimeZone());
  const started = today > trip.start_date;
  const claiming = claim !== "new";
  const maxDay = today < trip.end_date ? today : trip.end_date;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!claiming && !name.trim()) return toast.error("Enter your name so the group knows who you are.");
    if (!claiming && when === "day" && !day) return toast.error("Pick the day you joined the trip.");
    setSaving(true);
    try {
      const joinedAt = claiming ? null : when === "start" ? dayToTimestamp(trip.start_date) : when === "day" ? dayToTimestamp(day) : null;
      const { data, error } = await getSupabase().rpc("join_trip", {
        p_code: code,
        // Empty when claiming = keep the name the admin gave the spot.
        p_display_name: name.trim(),
        p_claim_member_id: claiming ? claim : null,
        p_joined_at: joinedAt,
      });
      if (error) throw error;
      if (name.trim()) rememberName(name);
      toast.success(`You're in! Welcome to ${trip.name}.`);
      router.replace(`/trips/${data}/route`);
    } catch (err) {
      toast.error(friendlyError(err));
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-md px-5 pt-8 pb-12">
      <p className="text-sm font-medium text-primary">You&apos;re invited to</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight">{trip.name}</h1>
      <ul className="mt-4 grid gap-2 text-sm text-muted-foreground">
        <li className="flex items-center gap-2">
          <MapPinned className="size-4" /> {trip.origin} → {trip.destination}
        </li>
        <li className="flex items-center gap-2">
          <CalendarDays className="size-4" /> {formatDateRange(trip.start_date, trip.end_date)}
        </li>
        <li className="flex items-center gap-2">
          <Users className="size-4" /> {trip.member_count} {trip.member_count === 1 ? "person" : "people"} so far
        </li>
      </ul>

      <form onSubmit={onSubmit} className="mt-8 grid gap-5">
        {trip.open_placeholders.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Are you one of these people?</legend>
            {[...trip.open_placeholders, { id: "new", display_name: "No, I'm new here" }].map((p) => (
              <label
                key={p.id}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors",
                  claim === p.id ? "border-primary bg-accent" : "hover:bg-muted",
                )}
              >
                <input type="radio" name="claim" value={p.id} checked={claim === p.id} onChange={() => setClaim(p.id)} className="accent-[var(--primary)]" />
                {p.display_name}
              </label>
            ))}
            {claiming && <p className="text-xs text-muted-foreground">The admin already set when you joined, so your share of costs stays the same.</p>}
          </fieldset>
        )}

        <Field label={claiming ? "Your name (optional change)" : "Your name"} htmlFor="name">
          <Input
            id="name"
            className={inputLg}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={claiming ? trip.open_placeholders.find((p) => p.id === claim)?.display_name : "Neha"}
            maxLength={40}
            autoComplete="given-name"
          />
        </Field>

        {!claiming && started && (
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">When did you join the trip?</legend>
            <p className="mb-1 text-xs text-muted-foreground">
              You&apos;ll only share costs from that day on. The admin can change this later.
            </p>
            {(
              [
                ["now", "Just now", `Today, ${formatDay(today)}`],
                ["start", "From the start", `Day 1, ${formatDay(trip.start_date)}`],
                ["day", "On a specific day", null],
              ] as const
            ).map(([value, label, sub]) => (
              <label
                key={value}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors",
                  when === value ? "border-primary bg-accent" : "hover:bg-muted",
                )}
              >
                <input type="radio" name="when" value={value} checked={when === value} onChange={() => setWhen(value)} className="accent-[var(--primary)]" />
                <span className="flex-1">{label}</span>
                {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
              </label>
            ))}
            {when === "day" && (
              <div className="flex items-center gap-2">
                <Input type="date" className={inputLg} value={day} min={trip.start_date} max={maxDay} onChange={(e) => setDay(e.target.value)} aria-label="Day you joined" />
                {day && <span className="shrink-0 text-sm text-muted-foreground">Day {tripDayNumber(day, trip.start_date)}</span>}
              </div>
            )}
          </fieldset>
        )}

        <Button type="submit" size="lg" className="h-12 text-base" disabled={saving}>
          {saving && <Spinner />}
          {saving ? "Joining…" : claiming ? "That's me, join" : "Join trip"}
        </Button>
      </form>
    </main>
  );
}
