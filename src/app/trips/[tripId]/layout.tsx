import { Suspense } from "react";
import { BottomNav } from "@/components/trip/bottom-nav";

// Note: this project runs Next.js 16 with `cacheComponents` on. Anything that reads
// params/cookies/data must sit inside <Suspense>, or the build fails.
export default function TripLayout({ children }: LayoutProps<"/trips/[tripId]">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/95 px-5 py-3 backdrop-blur">
        {/* Trip name, dates and member avatars go here (Phase 4). */}
        <p className="text-lg font-semibold">Trip</p>
      </header>
      <main className="flex-1 px-5 pb-28 pt-4">{children}</main>
      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </div>
  );
}
