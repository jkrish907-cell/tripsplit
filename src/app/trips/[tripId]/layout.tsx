import { Suspense } from "react";
import { ListSkeleton } from "@/components/states";
import { TripShell } from "@/components/trip/trip-shell";

// Note: this project runs Next.js 16 with `cacheComponents` on. Anything that reads
// params/cookies/data must sit inside <Suspense>, or the build fails. The trip UI is
// client-side (Supabase + Realtime), so the shell reads the trip id with useParams().
// Trip tabs load live data in the browser before rendering, so navigation into them
// isn't "instant" in Next's sense; opt out of that dev-time validation.
export const instant = false;

export default function TripLayout({ children }: LayoutProps<"/trips/[tripId]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-md px-4 pt-16">
          <ListSkeleton />
        </div>
      }
    >
      <TripShell>{children}</TripShell>
    </Suspense>
  );
}
