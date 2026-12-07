import { MapPinned } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

export default function RoutePage() {
  return <EmptyState icon={MapPinned} title="No stops yet" body="Add your origin, destination and any stops in between." />;
}
