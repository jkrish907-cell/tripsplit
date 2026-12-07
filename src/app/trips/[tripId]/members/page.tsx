import { InviteCard } from "./invite-card";
import { MemberList } from "./member-list";
import { TripSettings } from "./trip-settings";

// Loads live data in the browser (Supabase Realtime), so it isn't "instant" by design.
export const instant = false;

export default function MembersPage() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <InviteCard />
      <MemberList />
      <TripSettings />
    </div>
  );
}
