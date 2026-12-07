import { Suspense } from "react";
import { redirect } from "next/navigation";

async function RedirectToRoute({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  redirect(`/trips/${tripId}/route`);
  return null;
}

export default function TripIndex({ params }: PageProps<"/trips/[tripId]">) {
  return (
    <Suspense fallback={null}>
      <RedirectToRoute params={params} />
    </Suspense>
  );
}
