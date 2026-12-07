"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { ChevronLeft, Lock, Share2, UserX } from "lucide-react";
import { MemberAvatar } from "@/components/member-avatar";
import { ErrorMessage, ListSkeleton, NotConfigured, PageMessage } from "@/components/states";
import { BottomNav } from "@/components/trip/bottom-nav";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateRange } from "@/lib/dates";
import { shareInvite } from "@/lib/share";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { TripProvider, useTripContext } from "@/lib/trip-context";

export function TripShell({ children }: { children: ReactNode }) {
  const { tripId } = useParams<{ tripId: string }>();
  if (!isSupabaseConfigured) return <NotConfigured />;
  return (
    <TripProvider tripId={tripId}>
      <TripGate>{children}</TripGate>
    </TripProvider>
  );
}

function TripGate({ children }: { children: ReactNode }) {
  const { state, refresh } = useTripContext();

  if (state.status === "error") return <ErrorMessage message={state.error} onRetry={refresh} />;
  if (state.status === "not_member") {
    return (
      <PageMessage
        icon={UserX}
        title="You're not in this trip"
        body="Ask someone in the group for the invite link or join code."
        action={
          <>
            <Link href="/join" className={buttonVariants()}>
              Enter a join code
            </Link>
            <Link href="/" className={buttonVariants({ variant: "ghost" })}>
              Go home
            </Link>
          </>
        }
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-md min-w-0 flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="flex items-center gap-1 px-2 py-2">
          <Link href="/" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="All trips">
            <ChevronLeft />
          </Link>
          {state.status === "loading" ? (
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-24" />
            </div>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate font-semibold leading-tight">
                  <span className="truncate">{state.trip.name}</span>
                  {state.trip.status === "closed" && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Closed" />}
                </p>
                <p className="truncate text-xs text-muted-foreground">{formatDateRange(state.trip.start_date, state.trip.end_date)}</p>
              </div>
              <Link
                href={`/trips/${state.trip.id}/members`}
                className="flex items-center -space-x-2 rounded-full p-1 hover:bg-muted"
                aria-label={`${state.members.length} members`}
              >
                {state.members.slice(0, 3).map((m) => (
                  <MemberAvatar key={m.id} id={m.id} name={m.display_name} className="size-7 text-[10px]" dim={!!m.left_at} />
                ))}
                {state.members.length > 3 && (
                  <span className="inline-flex size-7 items-center justify-center rounded-full bg-muted text-[10px] font-semibold ring-2 ring-background">
                    +{state.members.length - 3}
                  </span>
                )}
              </Link>
              {state.trip.status === "open" && (
                <Button variant="ghost" size="icon" aria-label="Invite people" onClick={() => shareInvite(state.trip.name, state.trip.join_code)}>
                  <Share2 />
                </Button>
              )}
            </>
          )}
        </div>
        {state.status === "ready" && state.trip.status === "closed" && (
          <p className="bg-muted px-4 py-1.5 text-center text-xs text-muted-foreground">
            This trip is closed. Everything is read-only; see Summary to settle up.
          </p>
        )}
      </header>
      <main className="w-full min-w-0 flex-1 px-4 pt-4 pb-28">{state.status === "loading" ? <ListSkeleton /> : children}</main>
      <BottomNav />
    </div>
  );
}
