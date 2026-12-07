import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

export default function ExpensesPage() {
  return <EmptyState icon={Receipt} title="No expenses yet" body="Log the first cost and choose who shares it." />;
}
