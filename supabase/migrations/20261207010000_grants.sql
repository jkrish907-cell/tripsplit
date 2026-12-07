-- =============================================================================
-- Table privileges for signed-in users (including anonymous sign-ins).
--
-- Newer Supabase projects don't grant the Data API roles access to new tables
-- automatically, so every table gets an explicit, minimal grant here. Row Level
-- Security (in the init migration) still decides WHICH rows a user can touch.
--
-- Anything not granted here is impossible from the app, by design:
--   * trips and expenses are created only via create_trip() / save_expense()
--   * expense_shares and activity are written only by those functions / triggers
--   * the `anon` role (not signed in) gets no table access at all
-- =============================================================================

grant usage on schema public to authenticated;

grant select, update, delete         on public.trips          to authenticated;
grant select, insert, update, delete on public.trip_members   to authenticated;
grant select, insert, update, delete on public.stops          to authenticated;
grant select, delete                 on public.expenses       to authenticated;
grant select                         on public.expense_shares to authenticated;
grant select, insert, delete         on public.settlements    to authenticated;
grant select                         on public.activity       to authenticated;

-- Helper functions used inside RLS policies must be callable by the same role.
grant execute on function
  public.is_trip_member(uuid),
  public.is_trip_admin(uuid),
  public.is_trip_open(uuid),
  public.my_member_id(uuid)
to authenticated;
