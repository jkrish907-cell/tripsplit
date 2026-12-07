-- =============================================================================
-- TripSplit schema
-- Paste this whole file into Supabase → SQL Editor → Run (once, on a new project).
--
-- Design notes
--  * Money is integer paise (bigint). No floats anywhere.
--  * Who shares an expense is stored per expense in expense_shares; balances are
--    derived from these rows by deterministic TS code (src/lib/money).
--  * Composite foreign keys (trip_id, member_id) make it impossible for an expense,
--    share or payment to reference a person from a different trip.
--  * Every editable row has a `version` that a trigger bumps on each update. Clients
--    update with `.eq('version', v)`; 0 rows updated = someone else changed it first.
--  * Stops are ordered by `position` (double). Insert between a and b at (a+b)/2.
--    unique(trip_id, position) turns a simultaneous insert into a retry, not a mix-up.
--  * Expenses are only written through save_expense(), which validates shares and
--    enforces the late-joiner / early-leaver rule in one transaction.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.trips (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(trim(name)) between 1 and 80),
  origin         text not null check (char_length(trim(origin)) between 1 and 80),
  destination    text not null check (char_length(trim(destination)) between 1 and 80),
  start_date     date not null,
  end_date       date not null,
  base_currency  text not null default 'INR' check (base_currency ~ '^[A-Z]{3}$'),
  time_zone      text not null default 'Asia/Kolkata',
  join_code      text not null unique,
  status         text not null default 'open' check (status in ('open', 'closed')),
  closed_at      timestamptz,
  budget_paise   bigint check (budget_paise > 0),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        integer not null default 1,
  check (end_date >= start_date)
);

create table public.trip_members (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references public.trips (id) on delete cascade,
  -- null = a placeholder the admin added; the real person can claim it when joining.
  user_id       uuid references auth.users (id) on delete set null,
  display_name  text not null check (char_length(trim(display_name)) between 1 and 40),
  role          text not null default 'member' check (role in ('admin', 'member')),
  joined_at     timestamptz not null default now(),
  left_at       timestamptz,
  upi_id        text check (upi_id is null or upi_id ~ '^[A-Za-z0-9.\-_]{2,256}@[A-Za-z]{2,64}$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       integer not null default 1,
  unique (trip_id, user_id),
  unique (trip_id, id),
  check (left_at is null or left_at >= joined_at)
);

create table public.stops (
  id              uuid primary key default gen_random_uuid(),
  trip_id         uuid not null references public.trips (id) on delete cascade,
  name            text not null check (char_length(trim(name)) between 1 and 80),
  position        double precision not null,
  lat             double precision check (lat between -90 and 90),
  lng             double precision check (lng between -180 and 180),
  arrive_at       timestamptz,
  depart_at       timestamptz,
  stay_minutes    integer check (stay_minutes >= 0),
  notes           text check (char_length(notes) <= 2000),
  -- How the group travels from THIS stop to the NEXT one. Null on the last stop.
  travel_mode     text check (travel_mode in ('car', 'bus', 'train', 'flight', 'bike', 'walk')),
  travel_notes    text check (char_length(travel_notes) <= 500),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         integer not null default 1,
  unique (trip_id, position),
  unique (trip_id, id),
  check (depart_at is null or arrive_at is null or depart_at >= arrive_at)
);

create table public.expenses (
  id             uuid primary key default gen_random_uuid(),
  trip_id        uuid not null references public.trips (id) on delete cascade,
  title          text not null check (char_length(trim(title)) between 1 and 80),
  amount_paise   bigint not null check (amount_paise > 0),
  category       text not null check (category in ('stay', 'food', 'transport', 'activities', 'shopping', 'other')),
  expense_date   date not null,
  paid_by        uuid not null,
  split_type     text not null check (split_type in ('equal', 'exact', 'weights')),
  is_fixed_cost  boolean not null default false,
  stop_id        uuid,
  notes          text check (char_length(notes) <= 1000),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        integer not null default 1,
  unique (trip_id, id),
  foreign key (trip_id, paid_by) references public.trip_members (trip_id, id) on delete no action deferrable initially deferred,
  foreign key (trip_id, stop_id) references public.stops (trip_id, id) on delete set null (stop_id)
);

create table public.expense_shares (
  trip_id      uuid not null,
  expense_id   uuid not null,
  member_id    uuid not null,
  share_paise  bigint not null check (share_paise > 0),
  weight       integer check (weight >= 0),
  primary key (expense_id, member_id),
  foreign key (trip_id, expense_id) references public.expenses (trip_id, id) on delete cascade,
  foreign key (trip_id, member_id) references public.trip_members (trip_id, id) on delete no action deferrable initially deferred
);

-- Settlement payments people have actually made ("Riya paid Aman ₹1,700").
create table public.settlements (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references public.trips (id) on delete cascade,
  from_member   uuid not null,
  to_member     uuid not null,
  amount_paise  bigint not null check (amount_paise > 0),
  note          text check (char_length(note) <= 200),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  check (from_member <> to_member),
  foreign key (trip_id, from_member) references public.trip_members (trip_id, id) on delete no action deferrable initially deferred,
  foreign key (trip_id, to_member) references public.trip_members (trip_id, id) on delete no action deferrable initially deferred
);

-- Activity feed, written only by triggers.
create table public.activity (
  id            bigint generated always as identity primary key,
  trip_id       uuid not null references public.trips (id) on delete cascade,
  actor_member  uuid references public.trip_members (id) on delete set null,
  kind          text not null,   -- e.g. 'expense.added', 'stop.moved', 'member.joined'
  subject       text,            -- expense title, stop name, member name…
  detail        text,            -- e.g. new travel mode
  amount_paise  bigint,
  created_at    timestamptz not null default now()
);

create index on public.trip_members (user_id);
create index on public.stops (trip_id, position);
create index on public.expenses (trip_id, expense_date);
create index on public.expense_shares (trip_id);
create index on public.expense_shares (member_id);
create index on public.settlements (trip_id);
create index on public.activity (trip_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer so RLS policies can call them without
-- recursing into trip_members' own policy)
-- ---------------------------------------------------------------------------

create function public.is_trip_member(p_trip uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip and m.user_id = auth.uid()
  );
$$;

create function public.is_trip_admin(p_trip uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip and m.user_id = auth.uid() and m.role = 'admin'
  );
$$;

create function public.is_trip_open(p_trip uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trips t where t.id = p_trip and t.status = 'open');
$$;

create function public.my_member_id(p_trip uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.trip_members m where m.trip_id = p_trip and m.user_id = auth.uid();
$$;

-- 6-character code without look-alike characters (no 0/O, 1/I).
create function public.new_join_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.trips where join_code = code);
  end loop;
  return code;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Optimistic locking: every update bumps version and updated_at.
create function public.bump_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;

create trigger trips_bump_version before update on public.trips
  for each row execute function public.bump_version();
create trigger trip_members_bump_version before update on public.trip_members
  for each row execute function public.bump_version();
create trigger stops_bump_version before update on public.stops
  for each row execute function public.bump_version();
create trigger expenses_bump_version before update on public.expenses
  for each row execute function public.bump_version();

-- Closing/reopening a trip stamps closed_at.
create function public.stamp_closed_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'closed' and old.status <> 'closed' then
    new.closed_at := now();
  elsif new.status = 'open' then
    new.closed_at := null;
  end if;
  return new;
end;
$$;

create trigger trips_stamp_closed_at before update of status on public.trips
  for each row execute function public.stamp_closed_at();

-- A trip must always keep at least one admin.
create function public.keep_one_admin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.role = 'admin'
     and (tg_op = 'DELETE' or new.role <> 'admin')
     and not exists (
       select 1 from public.trip_members
       where trip_id = old.trip_id and role = 'admin' and id <> old.id
     )
     and exists (select 1 from public.trips where id = old.trip_id) -- skip when the trip itself is being deleted
  then
    raise exception 'A trip needs at least one admin. Make someone else admin first.';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger trip_members_keep_one_admin before update of role or delete on public.trip_members
  for each row execute function public.keep_one_admin();

-- A route always keeps at least an origin and a destination.
create function public.keep_two_stops()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.trips where id = old.trip_id)
     and (select count(*) from public.stops where trip_id = old.trip_id) <= 2
  then
    raise exception 'A route needs at least a start and an end. Edit this stop instead of deleting it.';
  end if;
  return old;
end;
$$;

create trigger stops_keep_two before delete on public.stops
  for each row execute function public.keep_two_stops();

-- Activity feed.
create function public.log_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_trip uuid;
  v_actor uuid;
  v_kind text;
  v_subject text;
  v_detail text;
  v_amount bigint;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  v_trip := r.trip_id;

  -- Nothing to log while a whole trip is being deleted.
  if not exists (select 1 from public.trips where id = v_trip) then
    return null;
  end if;

  select id into v_actor from public.trip_members
  where trip_id = v_trip and user_id = auth.uid();

  case tg_table_name
    when 'expenses' then
      v_kind := 'expense.' || case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'updated' else 'deleted' end;
      v_subject := r.title;
      v_amount := r.amount_paise;

    when 'stops' then
      v_subject := r.name;
      if tg_op = 'INSERT' then
        v_kind := 'stop.added';
      elsif tg_op = 'DELETE' then
        v_kind := 'stop.removed';
      elsif new.travel_mode is distinct from old.travel_mode then
        v_kind := 'leg.mode_changed';
        v_detail := new.travel_mode;
      elsif new.position is distinct from old.position then
        v_kind := 'stop.moved';
      else
        v_kind := 'stop.updated';
      end if;

    when 'trip_members' then
      v_subject := r.display_name;
      if tg_op = 'INSERT' then
        v_kind := 'member.joined';
      elsif tg_op = 'DELETE' then
        v_kind := 'member.removed';
      elsif new.left_at is not null and old.left_at is null then
        v_kind := 'member.left';
      elsif new.left_at is null and old.left_at is not null then
        v_kind := 'member.returned';
      elsif new.role is distinct from old.role then
        v_kind := 'member.role_changed';
        v_detail := new.role;
      elsif new.user_id is distinct from old.user_id and old.user_id is null then
        v_kind := 'member.claimed';
      else
        return null; -- name / UPI edits aren't interesting enough for the feed
      end if;

    when 'settlements' then
      v_kind := case tg_op when 'INSERT' then 'payment.recorded' else 'payment.removed' end;
      v_amount := r.amount_paise;
      select display_name into v_subject from public.trip_members where id = r.from_member;
      select display_name into v_detail from public.trip_members where id = r.to_member;
  end case;

  insert into public.activity (trip_id, actor_member, kind, subject, detail, amount_paise)
  values (v_trip, v_actor, v_kind, v_subject, v_detail, v_amount);
  return null;
end;
$$;

-- trips has no trip_id column, so it gets its own small wrapper.
create function public.log_trip_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_kind text;
begin
  if new.status is distinct from old.status then
    v_kind := case new.status when 'closed' then 'trip.closed' else 'trip.reopened' end;
  else
    v_kind := 'trip.updated';
  end if;
  insert into public.activity (trip_id, actor_member, kind, subject)
  values (new.id, public.my_member_id(new.id), v_kind, new.name);
  return null;
end;
$$;

create trigger expenses_activity after insert or update or delete on public.expenses
  for each row execute function public.log_activity();
create trigger stops_activity after insert or update or delete on public.stops
  for each row execute function public.log_activity();
create trigger trip_members_activity after insert or update or delete on public.trip_members
  for each row execute function public.log_activity();
create trigger settlements_activity after insert or delete on public.settlements
  for each row execute function public.log_activity();
create trigger trips_activity after update on public.trips
  for each row execute function public.log_trip_activity();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- Anyone signed in (including anonymous sign-ins) gets the `authenticated` role.
-- ---------------------------------------------------------------------------

alter table public.trips          enable row level security;
alter table public.trip_members   enable row level security;
alter table public.stops          enable row level security;
alter table public.expenses       enable row level security;
alter table public.expense_shares enable row level security;
alter table public.settlements    enable row level security;
alter table public.activity       enable row level security;

-- trips: members read; admins edit/close/delete. Created only via create_trip().
create policy "members read trips" on public.trips
  for select to authenticated using (public.is_trip_member(id));
create policy "admins update trips" on public.trips
  for update to authenticated using (public.is_trip_admin(id)) with check (public.is_trip_admin(id));
create policy "admins delete trips" on public.trips
  for delete to authenticated using (public.is_trip_admin(id));

-- trip_members: members read; admins add placeholders, edit (roles, join/leave dates) and remove.
-- People join themselves via join_trip(); edit their own name/UPI via update_my_profile().
create policy "members read members" on public.trip_members
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "admins add placeholder members" on public.trip_members
  for insert to authenticated with check (public.is_trip_admin(trip_id) and user_id is null);
create policy "admins update members" on public.trip_members
  for update to authenticated using (public.is_trip_admin(trip_id)) with check (public.is_trip_admin(trip_id));
create policy "admins remove members" on public.trip_members
  for delete to authenticated using (public.is_trip_admin(trip_id) and user_id is distinct from auth.uid());

-- stops: any member edits the route while the trip is open.
create policy "members read stops" on public.stops
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "members add stops" on public.stops
  for insert to authenticated with check (public.is_trip_member(trip_id) and public.is_trip_open(trip_id));
create policy "members edit stops" on public.stops
  for update to authenticated
  using (public.is_trip_member(trip_id) and public.is_trip_open(trip_id))
  with check (public.is_trip_member(trip_id) and public.is_trip_open(trip_id));
create policy "members remove stops" on public.stops
  for delete to authenticated using (public.is_trip_member(trip_id) and public.is_trip_open(trip_id));

-- expenses: read by members; written only through save_expense(); deleted by creator or admin.
create policy "members read expenses" on public.expenses
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "creator or admin deletes expenses" on public.expenses
  for delete to authenticated using (
    public.is_trip_open(trip_id)
    and (public.is_trip_admin(trip_id) or (public.is_trip_member(trip_id) and created_by = auth.uid()))
  );

create policy "members read shares" on public.expense_shares
  for select to authenticated using (public.is_trip_member(trip_id));

-- settlements: members record payments (also after the trip is closed).
create policy "members read payments" on public.settlements
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "members record payments" on public.settlements
  for insert to authenticated with check (public.is_trip_member(trip_id) and created_by = auth.uid());
create policy "creator or admin removes payments" on public.settlements
  for delete to authenticated using (public.is_trip_admin(trip_id) or created_by = auth.uid());

create policy "members read activity" on public.activity
  for select to authenticated using (public.is_trip_member(trip_id));

-- ---------------------------------------------------------------------------
-- RPCs (call with supabase.rpc('name', { ... }))
-- ---------------------------------------------------------------------------

-- Create a trip; the caller becomes its admin. Origin and destination become the first two stops.
create function public.create_trip(
  p_name text,
  p_origin text,
  p_destination text,
  p_start_date date,
  p_end_date date,
  p_display_name text,
  p_base_currency text default 'INR',
  p_time_zone text default 'Asia/Kolkata',
  p_budget_paise bigint default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_trip uuid;
begin
  if v_uid is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise exception 'Unknown time zone: %', p_time_zone;
  end if;

  insert into public.trips (name, origin, destination, start_date, end_date, base_currency,
                            time_zone, join_code, budget_paise, created_by)
  values (trim(p_name), trim(p_origin), trim(p_destination), p_start_date, p_end_date,
          upper(p_base_currency), p_time_zone, public.new_join_code(), p_budget_paise, v_uid)
  returning id into v_trip;

  -- The creator is present from the trip's first day, even if the trip is logged afterwards.
  insert into public.trip_members (trip_id, user_id, display_name, role, joined_at)
  values (v_trip, v_uid, trim(p_display_name), 'admin',
          least(now(), (p_start_date::timestamp at time zone p_time_zone)));

  insert into public.stops (trip_id, name, position, created_by)
  values (v_trip, trim(p_origin), 1000, v_uid),
         (v_trip, trim(p_destination), 2000, v_uid);

  return v_trip;
end;
$$;

-- What a join link shows before you join.
create function public.get_trip_preview(p_code text)
returns table (
  trip_id uuid, name text, origin text, destination text, start_date date, end_date date,
  status text, member_count bigint, already_member boolean,
  open_placeholders jsonb  -- [{id, display_name}] the joiner can claim
)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.origin, t.destination, t.start_date, t.end_date, t.status,
         (select count(*) from public.trip_members m where m.trip_id = t.id),
         exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = auth.uid()),
         coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name)
                                    order by m.display_name)
                   from public.trip_members m where m.trip_id = t.id and m.user_id is null), '[]'::jsonb)
  from public.trips t
  where t.join_code = upper(trim(p_code));
$$;

-- Join a trip with its code. By default joined_at = now(), so earlier expenses aren't charged.
-- p_joined_at lets someone say "I've been on the trip since Day 1" (they joined the app late).
--   It can only move the join time EARLIER than now, which can only add to what they owe,
--   so it can't be used to dodge costs. The admin can still correct it.
-- Pass p_claim_member_id to take over a placeholder the admin created (keeps its join date).
create function public.join_trip(
  p_code text,
  p_display_name text,
  p_claim_member_id uuid default null,
  p_joined_at timestamptz default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips;
begin
  if v_uid is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;

  select * into v_trip from public.trips where join_code = upper(trim(p_code));
  if not found then
    raise exception 'No trip found with that code.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.trip_members where trip_id = v_trip.id and user_id = v_uid) then
    return v_trip.id; -- already a member: joining again is harmless
  end if;

  if v_trip.status = 'closed' then
    raise exception 'This trip is closed and is not accepting new members.';
  end if;

  if p_claim_member_id is not null then
    update public.trip_members
       set user_id = v_uid,
           display_name = coalesce(nullif(trim(p_display_name), ''), display_name)
     where id = p_claim_member_id and trip_id = v_trip.id and user_id is null;
    if not found then
      raise exception 'That spot has already been claimed. Join as a new member instead.';
    end if;
  else
    insert into public.trip_members (trip_id, user_id, display_name, role, joined_at)
    values (v_trip.id, v_uid, trim(p_display_name), 'member', least(coalesce(p_joined_at, now()), now()));
  end if;

  return v_trip.id;
end;
$$;

-- Members edit their own name and UPI id.
create function public.update_my_profile(p_trip_id uuid, p_display_name text, p_upi_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.trip_members
     set display_name = trim(p_display_name),
         upi_id = nullif(trim(p_upi_id), '')
   where trip_id = p_trip_id and user_id = auth.uid();
  if not found then
    raise exception 'You are not a member of this trip.' using errcode = '42501';
  end if;
end;
$$;

-- Create or update an expense and its shares in one transaction.
--
-- p_shares: [{"member_id": uuid, "share_paise": int, "weight": int|null}, ...]
--   Computed by src/lib/money (splitEqual / splitExact / splitByWeights); must sum to p_amount_paise.
-- Updating: pass p_expense_id and p_expected_version. If someone else saved first,
--   raises SQLSTATE 40001 and nothing changes.
-- Late-joiner / early-leaver rule: non-admins can't add someone who wasn't on the trip
--   on p_expense_date (by calendar day in the trip's time zone). Admins can.
create function public.save_expense(
  p_trip_id uuid,
  p_title text,
  p_amount_paise bigint,
  p_category text,
  p_expense_date date,
  p_paid_by uuid,
  p_split_type text,
  p_shares jsonb,
  p_is_fixed_cost boolean default false,
  p_stop_id uuid default null,
  p_notes text default null,
  p_expense_id uuid default null,
  p_expected_version integer default null
)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare
  v_trip public.trips;
  v_row public.expenses;
  v_sum numeric;
  v_count integer;
  v_distinct integer;
  v_bad text;
begin
  if auth.uid() is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;

  select * into v_trip from public.trips where id = p_trip_id;
  if not found or not public.is_trip_member(p_trip_id) then
    raise exception 'You are not a member of this trip.' using errcode = '42501';
  end if;
  if v_trip.status <> 'open' then
    raise exception 'This trip is closed. Ask the admin to reopen it to change expenses.';
  end if;

  if p_shares is null or jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) = 0 then
    raise exception 'Pick at least one person to split with.';
  end if;

  select coalesce(sum(s.share_paise), 0), count(*), count(distinct s.member_id)
    into v_sum, v_count, v_distinct
    from jsonb_to_recordset(p_shares) as s(member_id uuid, share_paise bigint);

  if exists (select 1 from jsonb_to_recordset(p_shares) as s(member_id uuid, share_paise bigint)
             where s.member_id is null or s.share_paise is null or s.share_paise < 0) then
    raise exception 'Every share needs a person and an amount of zero or more.';
  end if;
  if v_distinct <> v_count then
    raise exception 'Each person can only appear once in a split.';
  end if;
  if v_sum <> p_amount_paise then
    raise exception 'Shares add up to % paise, but the expense is % paise.', v_sum, p_amount_paise;
  end if;

  if exists (select 1 from jsonb_to_recordset(p_shares) as s(member_id uuid)
             where not exists (select 1 from public.trip_members m
                               where m.id = s.member_id and m.trip_id = p_trip_id)) then
    raise exception 'Someone in the split is not part of this trip.';
  end if;
  if not exists (select 1 from public.trip_members where id = p_paid_by and trip_id = p_trip_id) then
    raise exception 'The person who paid is not part of this trip.';
  end if;

  if not public.is_trip_admin(p_trip_id) then
    select string_agg(m.display_name, ', ' order by m.display_name) into v_bad
      from jsonb_to_recordset(p_shares) as s(member_id uuid, share_paise bigint)
      join public.trip_members m on m.id = s.member_id
     where s.share_paise > 0
       and ((m.joined_at at time zone v_trip.time_zone)::date > p_expense_date
            or (m.left_at is not null and (m.left_at at time zone v_trip.time_zone)::date < p_expense_date))
       -- people the admin already included in this expense can stay
       and not exists (select 1 from public.expense_shares es
                       where es.expense_id = p_expense_id and es.member_id = s.member_id);
    if v_bad is not null then
      raise exception '% wasn''t on the trip on that date. Only the trip admin can include them.', v_bad;
    end if;
  end if;

  if p_expense_id is null then
    insert into public.expenses (trip_id, title, amount_paise, category, expense_date, paid_by,
                                 split_type, is_fixed_cost, stop_id, notes)
    values (p_trip_id, trim(p_title), p_amount_paise, p_category, p_expense_date, p_paid_by,
            p_split_type, p_is_fixed_cost, p_stop_id, nullif(trim(p_notes), ''))
    returning * into v_row;
  else
    if p_expected_version is null then
      raise exception 'p_expected_version is required when updating an expense.';
    end if;
    update public.expenses
       set title = trim(p_title), amount_paise = p_amount_paise, category = p_category,
           expense_date = p_expense_date, paid_by = p_paid_by, split_type = p_split_type,
           is_fixed_cost = p_is_fixed_cost, stop_id = p_stop_id, notes = nullif(trim(p_notes), '')
     where id = p_expense_id and trip_id = p_trip_id and version = p_expected_version
    returning * into v_row;
    if not found then
      if exists (select 1 from public.expenses where id = p_expense_id) then
        raise exception 'Someone else changed this expense while you were editing. Reload to see their version.'
          using errcode = '40001';
      end if;
      raise exception 'This expense has been deleted.' using errcode = 'P0002';
    end if;
    delete from public.expense_shares where expense_id = p_expense_id;
  end if;

  insert into public.expense_shares (trip_id, expense_id, member_id, share_paise, weight)
  select p_trip_id, v_row.id, s.member_id, s.share_paise, s.weight
    from jsonb_to_recordset(p_shares) as s(member_id uuid, share_paise bigint, weight integer)
   where s.share_paise > 0;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissions on functions: only signed-in users may call the RPCs.
-- ---------------------------------------------------------------------------

revoke execute on function
  public.create_trip(text, text, text, date, date, text, text, text, bigint),
  public.get_trip_preview(text),
  public.join_trip(text, text, uuid, timestamptz),
  public.update_my_profile(uuid, text, text),
  public.save_expense(uuid, text, bigint, text, date, uuid, text, jsonb, boolean, uuid, text, uuid, integer),
  public.new_join_code()
from public, anon;

grant execute on function
  public.create_trip(text, text, text, date, date, text, text, text, bigint),
  public.get_trip_preview(text),
  public.join_trip(text, text, uuid, timestamptz),
  public.update_my_profile(uuid, text, text),
  public.save_expense(uuid, text, bigint, text, date, uuid, text, jsonb, boolean, uuid, text, uuid, integer)
to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: broadcast changes to every member's open screen.
-- REPLICA IDENTITY FULL lets delete events carry trip_id so clients can filter on it.
-- ---------------------------------------------------------------------------

alter table public.trips          replica identity full;
alter table public.trip_members   replica identity full;
alter table public.stops          replica identity full;
alter table public.expenses       replica identity full;
alter table public.expense_shares replica identity full;
alter table public.settlements    replica identity full;
alter table public.activity       replica identity full;

alter publication supabase_realtime add table
  public.trips, public.trip_members, public.stops, public.expenses,
  public.expense_shares, public.settlements, public.activity;
