import { BalancesView } from "./balances-view";

// Loads live data in the browser (Supabase Realtime), so it isn't "instant" by design.
export const instant = false;

export default function Page() {
  return <BalancesView />;
}
