import { Suspense } from "react";
import { ListSkeleton } from "@/components/states";
import { CreateTripForm } from "./create-trip-form";

export const metadata = { title: "Create a trip · TripSplit" };

// The form defaults to today's date, which must be computed per visit, not at build time.
export default function NewTripPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-md px-5 pt-20">
          <ListSkeleton rows={5} />
        </main>
      }
    >
      <CreateTripForm />
    </Suspense>
  );
}
