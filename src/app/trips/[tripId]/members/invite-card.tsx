"use client";

import { Copy, MessageCircle, Share2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { copyText, inviteText, inviteUrl, shareInvite, whatsappUrl } from "@/lib/share";
import { useTrip } from "@/lib/trip-context";

export function InviteCard() {
  const { trip, isClosed } = useTrip();
  if (isClosed) return null;

  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="font-medium">Invite people</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Anyone with the link or code can join, even mid-trip. They only share costs from the day they join.
      </p>
      <button
        type="button"
        onClick={() => copyText(trip.join_code, "Code copied")}
        className="mt-4 flex w-full items-center justify-center gap-3 rounded-lg border border-dashed bg-accent/50 py-3 transition-colors hover:bg-accent"
        aria-label={`Join code ${trip.join_code}. Tap to copy.`}
      >
        <span className="font-mono text-2xl font-semibold tracking-[0.3em] text-primary">{trip.join_code}</span>
        <Copy className="size-4 text-muted-foreground" />
      </button>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Button variant="outline" className="h-10" onClick={() => copyText(inviteUrl(trip.join_code), "Invite link copied")}>
          <Copy /> Link
        </Button>
        <a
          href={whatsappUrl(inviteText(trip.name, trip.join_code))}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "outline", className: "h-10" })}
        >
          <MessageCircle /> WhatsApp
        </a>
        <Button variant="outline" className="h-10" onClick={() => shareInvite(trip.name, trip.join_code)}>
          <Share2 /> Share
        </Button>
      </div>
    </section>
  );
}
