"use client";

import { InviteCard } from "./invite-card";
import { MemberList } from "./member-list";
import { TripSettings } from "./trip-settings";

export default function MembersPage() {
  return (
    <div className="grid gap-6">
      <InviteCard />
      <MemberList />
      <TripSettings />
    </div>
  );
}
