"use client";

import { useState, type FormEvent } from "react";
import { Crown, Pencil, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Field, inputLg, NativeSelect } from "@/components/form";
import { MemberAvatar } from "@/components/member-avatar";
import { Spinner } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dayToTimestamp, todayIn, toDay, tripDayNumber } from "@/lib/dates";
import { updateVersioned } from "@/lib/db/mutations";
import type { Role, TripMember } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { presenceLabel } from "@/lib/presence";
import { getSupabase } from "@/lib/supabase/client";
import { useTrip } from "@/lib/trip-context";

export function MemberList() {
  const { trip, members, me, isAdmin, isClosed, refresh } = useTrip();
  const [editing, setEditing] = useState<TripMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const active = members.filter((m) => !m.left_at);
  const left = members.filter((m) => m.left_at);

  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-medium">
          Members <span className="text-muted-foreground">· {members.length}</span>
        </h2>
        {isAdmin && !isClosed && (
          <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
            <UserPlus /> Add person
          </Button>
        )}
      </div>

      <ul className="divide-y rounded-xl border bg-card">
        {[...active, ...left].map((m) => {
          const isMe = m.id === me.id;
          const canEdit = isAdmin || isMe;
          return (
            <li key={m.id}>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => (isAdmin ? setEditing(m) : setProfileOpen(true))}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors enabled:hover:bg-muted/60 disabled:cursor-default"
              >
                <MemberAvatar id={m.id} name={m.display_name} dim={!!m.left_at} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-medium">
                    <span className="truncate">{m.display_name}</span>
                    {isMe && <span className="text-xs font-normal text-muted-foreground">(you)</span>}
                    {m.role === "admin" && <Crown className="size-3.5 shrink-0 text-amber-500" aria-label="Admin" />}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{presenceLabel(m, trip)}</p>
                </div>
                {m.left_at && <Badge variant="secondary">Left</Badge>}
                {!m.user_id && <Badge variant="outline">Not joined yet</Badge>}
                {canEdit && <Pencil className="size-3.5 text-muted-foreground" />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 px-1 text-xs text-muted-foreground">
        {isAdmin ? "Tap someone to change their role or the days they were on the trip." : "Tap your name to change your name or UPI ID."}
      </p>

      {isAdmin && editing && <EditMemberDialog member={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {adding && <AddPersonDialog onClose={() => setAdding(false)} onSaved={refresh} />}
      {profileOpen && <ProfileDialog onClose={() => setProfileOpen(false)} onSaved={refresh} />}
      {isAdmin && (
        <div className="mt-3">
          <Button variant="outline" size="sm" onClick={() => setProfileOpen(true)}>
            Edit my name &amp; UPI ID
          </Button>
        </div>
      )}
    </section>
  );
}

/** Admin: role, name, join day, leave day, remove. */
function EditMemberDialog({ member, onClose, onSaved }: { member: TripMember; onClose: () => void; onSaved: () => Promise<void> }) {
  const { trip, me } = useTrip();
  const isMe = member.id === me.id;
  const origJoinDay = toDay(member.joined_at, trip.time_zone);
  const origLeftDay = member.left_at ? toDay(member.left_at, trip.time_zone) : "";
  const [name, setName] = useState(member.display_name);
  const [role, setRole] = useState<Role>(member.role);
  const [joinDay, setJoinDay] = useState(origJoinDay);
  const [hasLeft, setHasLeft] = useState(!!member.left_at);
  const [leftDay, setLeftDay] = useState(origLeftDay || todayIn(trip.time_zone));
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error("Name can't be empty.");
    if (hasLeft && leftDay < joinDay) return toast.error("They can't leave before they joined.");
    setBusy(true);
    try {
      const patch: Record<string, unknown> = { display_name: name.trim(), role };
      const joinedAt = joinDay === origJoinDay ? member.joined_at : dayToTimestamp(joinDay);
      if (joinDay !== origJoinDay) patch.joined_at = joinedAt;
      if (!hasLeft) patch.left_at = null;
      else if (leftDay !== origLeftDay) {
        const t = dayToTimestamp(leftDay);
        patch.left_at = t < joinedAt ? joinedAt : t;
      }
      await updateVersioned("trip_members", member.id, member.version, patch);
      await onSaved();
      toast.success("Saved");
      onClose();
    } catch (err) {
      toast.error(friendlyError(err));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    const { error } = await getSupabase().from("trip_members").delete().eq("id", member.id);
    if (error) {
      toast.error(error.code === "23503" ? `${member.display_name} is part of some expenses. Mark them as left instead.` : friendlyError(error));
      setBusy(false);
      setConfirmRemove(false);
      return;
    }
    await onSaved();
    toast.success(`${member.display_name} removed`);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{member.display_name}</DialogTitle>
            <DialogDescription>Changes to dates apply to new expenses. Existing expenses keep who they were split with.</DialogDescription>
          </DialogHeader>

          <Field label="Name" htmlFor="m-name">
            <Input id="m-name" className={inputLg} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Role" htmlFor="m-role" hint="Admins manage members, trip settings, and can include anyone in any expense.">
            <NativeSelect id="m-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </NativeSelect>
          </Field>
          <Field
            label="On the trip from"
            htmlFor="m-join"
            hint={joinDay <= trip.start_date ? "From Day 1" : `Day ${tripDayNumber(joinDay, trip.start_date)}`}
          >
            <Input id="m-join" type="date" className={inputLg} value={joinDay} onChange={(e) => setJoinDay(e.target.value)} />
          </Field>

          <div className="grid gap-2">
            <div className="flex items-center gap-2">
              <Checkbox id="m-has-left" aria-labelledby="m-has-left-label" checked={hasLeft} onCheckedChange={(v) => setHasLeft(!!v)} />
              <Label id="m-has-left-label" htmlFor="m-has-left" className="cursor-pointer font-normal">
                Left the trip early
              </Label>
            </div>
            {hasLeft && (
              <Field label="Last day on the trip" htmlFor="m-left" hint="Not charged for expenses after this day.">
                <Input id="m-left" type="date" className={inputLg} value={leftDay} min={joinDay} onChange={(e) => setLeftDay(e.target.value)} />
              </Field>
            )}
          </div>

          <DialogFooter className="sm:justify-between">
            {!isMe &&
              (confirmRemove ? (
                <Button type="button" variant="destructive" onClick={remove} disabled={busy}>
                  Really remove {member.display_name}?
                </Button>
              ) : (
                <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmRemove(true)} disabled={busy}>
                  Remove from trip
                </Button>
              ))}
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Admin: add someone who hasn't opened the app yet. They can claim this spot when they join. */
function AddPersonDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { trip } = useTrip();
  const [name, setName] = useState("");
  const [joinDay, setJoinDay] = useState(trip.start_date);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error("Enter their name.");
    setBusy(true);
    const { error } = await getSupabase()
      .from("trip_members")
      .insert({ trip_id: trip.id, display_name: name.trim(), role: "member", joined_at: dayToTimestamp(joinDay) });
    if (error) {
      toast.error(friendlyError(error));
      setBusy(false);
      return;
    }
    await onSaved();
    toast.success(`${name.trim()} added. They can claim this spot when they open the invite link.`);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add a person</DialogTitle>
            <DialogDescription>For friends who haven&apos;t opened the app yet. You can add expenses for them right away.</DialogDescription>
          </DialogHeader>
          <Field label="Name" htmlFor="p-name">
            <Input id="p-name" className={inputLg} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus placeholder="Karan" />
          </Field>
          <Field label="On the trip from" htmlFor="p-join" hint={joinDay <= trip.start_date ? "From Day 1" : `Day ${tripDayNumber(joinDay, trip.start_date)}`}>
            <Input id="p-join" type="date" className={inputLg} value={joinDay} onChange={(e) => setJoinDay(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />} Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Anyone: own name and UPI ID (used for "Pay now" links when settling up). */
function ProfileDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { trip, me } = useTrip();
  const [name, setName] = useState(me.display_name);
  const [upi, setUpi] = useState(me.upi_id ?? "");
  const [busy, setBusy] = useState(false);
  const upiValid = !upi.trim() || /^[A-Za-z0-9._-]{2,64}@[A-Za-z]{2,64}$/.test(upi.trim());

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error("Name can't be empty.");
    if (!upiValid) return toast.error("That doesn't look like a UPI ID (e.g. name@okaxis).");
    setBusy(true);
    const { error } = await getSupabase().rpc("update_my_profile", { p_trip_id: trip.id, p_display_name: name.trim(), p_upi_id: upi.trim() || null });
    if (error) {
      toast.error(friendlyError(error));
      setBusy(false);
      return;
    }
    await onSaved();
    toast.success("Saved");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Your details</DialogTitle>
            <DialogDescription>Only people in this trip can see these.</DialogDescription>
          </DialogHeader>
          <Field label="Name" htmlFor="me-name">
            <Input id="me-name" className={inputLg} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          </Field>
          <Field label="UPI ID (optional)" htmlFor="me-upi" error={upiValid ? null : "Format: name@bank"} hint="Lets friends pay you in one tap when settling up.">
            <Input id="me-upi" className={inputLg} value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="aman@okaxis" autoCapitalize="none" spellCheck={false} />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
