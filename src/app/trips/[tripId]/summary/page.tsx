import { BarChart3 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

export default function SummaryPage() {
  return <EmptyState icon={BarChart3} title="Summary unlocks when the trip closes" body="The admin can close the trip to see charts and the settlement plan." />;
}
