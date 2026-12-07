-- Fix: Postgres regex repetition counts max out at 255, so the original UPI check
-- ({2,256}) raised "invalid repetition count(s)" for every UPI ID.
alter table public.trip_members drop constraint if exists trip_members_upi_id_check;
alter table public.trip_members
  add constraint trip_members_upi_id_check
  check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z]{2,64}$');
