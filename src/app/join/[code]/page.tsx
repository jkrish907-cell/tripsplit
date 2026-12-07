import { Suspense } from "react";
import { ListSkeleton } from "@/components/states";
import { JoinTrip } from "./join-trip";

export const metadata = { title: "Join trip · TripSplit" };

export default function JoinCodePage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-md px-5 pt-10">
          <ListSkeleton rows={3} />
        </main>
      }
    >
      <JoinTrip />
    </Suspense>
  );
}
