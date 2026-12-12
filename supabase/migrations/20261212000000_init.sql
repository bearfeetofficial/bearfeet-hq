-- Bearfeet HQ: full schema. Paste into the Supabase SQL Editor and run once.

-- ---------------------------------------------------------------- tables

create table band_settings (
  id int primary key default 1 check (id = 1),
  band_name text not null default 'Bearfeet',
  default_km_rate numeric(6, 4) not null default 0.3300 check (default_km_rate >= 0),
  default_band_cut_pct numeric(5, 2) not null default 0.00 check (default_band_cut_pct between 0 and 100),
  gmail_query text not null default 'label:Gig-Requests is:unread',
  updated_at timestamptz not null default now()
);
insert into band_settings (id) values (1);

create table members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  name text not null,
  email text not null,
  role text,
  is_admin boolean not null default false,
  is_active boolean not null default true,
  google_calendar_id text,
  home_address text,
  home_lat double precision,
  home_lng double precision,
  iban text,
  created_at timestamptz not null default now()
);
create unique index members_email_key on members (lower(email));

create table gig_inquiries (
  id uuid primary key default gen_random_uuid(),
  gmail_thread_id text unique,
  gmail_message_id text,
  sender_name text not null,
  sender_email text not null,
  subject text,
  raw_snippet text,
  proposed_date date not null,
  start_time time,
  end_time time,
  venue_name text,
  venue_address text,
  venue_lat double precision,
  venue_lng double precision,
  offered_fee numeric(10, 2),
  status text not null default 'new'
    check (status in ('new', 'polling', 'ready_to_reply', 'accepted', 'declined', 'archived')),
  reply_draft_id text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table inquiry_rsvps (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references gig_inquiries(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  rsvp_token uuid not null unique default gen_random_uuid(),
  calendar_status text not null default 'unknown'
    check (calendar_status in ('free', 'busy', 'unknown')),
  response text not null default 'pending'
    check (response in ('pending', 'available', 'unavailable', 'tentative')),
  comment text,
  responded_at timestamptz,
  unique (inquiry_id, member_id)
);

create table setlists (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table setlist_items (
  id uuid primary key default gen_random_uuid(),
  setlist_id uuid not null references setlists(id) on delete cascade,
  position int not null,
  song_title text not null,
  musical_key text,
  bpm int,
  duration_seconds int,
  performance_notes text,
  unique (setlist_id, position)
);

create table gigs (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid unique references gig_inquiries(id) on delete set null,
  title text not null,
  gig_date date not null,
  load_in_time time,
  soundcheck_time time,
  doors_time time,
  set_start_time time,
  set_end_time time,
  venue_name text not null,
  venue_address text,
  venue_lat double precision,
  venue_lng double precision,
  contact_name text,
  contact_phone text,
  contact_email text,
  gross_fee numeric(10, 2) not null default 0.00,
  km_rate numeric(6, 4) not null default 0.3300,
  band_cut_pct numeric(5, 2) not null default 0.00,
  extra_expenses numeric(10, 2) not null default 0.00,
  extra_expenses_note text,
  setlist_id uuid references setlists(id) on delete set null,
  logistics_notes text,
  status text not null default 'confirmed'
    check (status in ('confirmed', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table gig_payouts (
  id uuid primary key default gen_random_uuid(),
  gig_id uuid not null references gigs(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  is_playing boolean not null default true,
  carpool_with_member_id uuid references members(id) on delete set null,
  round_trip_km numeric(8, 2) not null default 0.00,
  km_manually_overridden boolean not null default false,
  travel_compensation numeric(10, 2) not null default 0.00,
  equal_pot_share numeric(10, 2) not null default 0.00,
  total_payout numeric(10, 2) not null default 0.00,
  is_paid boolean not null default false,
  unique (gig_id, member_id),
  check (carpool_with_member_id <> member_id)
);

create table rehearsals (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Band Rehearsal',
  rehearsal_date date not null,
  start_time time not null,
  end_time time,
  location_name text not null,
  location_address text,
  setlist_id uuid references setlists(id) on delete set null,
  rehearsal_plan text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table rehearsal_attendance (
  id uuid primary key default gen_random_uuid(),
  rehearsal_id uuid not null references rehearsals(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  status text not null default 'attending'
    check (status in ('attending', 'absent', 'late')),
  note text,
  unique (rehearsal_id, member_id)
);

-- ---------------------------------------------------------------- who is asking?
-- Supabase lets anyone with an email address sign up, so "logged in" is not
-- enough: every policy checks for an active row in members.

create function is_band_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members where auth_user_id = auth.uid() and is_active
  );
$$;

create function is_band_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members where auth_user_id = auth.uid() and is_active and is_admin
  );
$$;

-- Called after login: ties the account to the member row with the same
-- (confirmed) email address. Returns null for people who are not in the band.
create function claim_membership() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_member_id uuid;
begin
  update public.members m
  set auth_user_id = u.id
  from auth.users u
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
    and lower(u.email) = lower(m.email)
    and m.auth_user_id is null
    and not exists (select 1 from public.members x where x.auth_user_id = u.id);

  select id into v_member_id
  from public.members where auth_user_id = auth.uid() and is_active;
  return v_member_id;
end;
$$;

-- ---------------------------------------------------------------- triggers

create function touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger touch before update on band_settings for each row execute function touch_updated_at();
create trigger touch before update on gig_inquiries for each row execute function touch_updated_at();
create trigger touch before update on setlists for each row execute function touch_updated_at();
create trigger touch before update on gigs for each row execute function touch_updated_at();
create trigger touch before update on rehearsals for each row execute function touch_updated_at();

-- Members may edit their own address, calendar and IBAN, but not promote themselves.
-- (security invoker on purpose: claim_membership runs as owner and is exempt)
create function guard_member_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not public.is_band_admin() and (
    new.is_admin is distinct from old.is_admin
    or new.is_active is distinct from old.is_active
    or new.email is distinct from old.email
    or new.auth_user_id is distinct from old.auth_user_id
  ) then
    raise exception 'Only an admin can change this';
  end if;
  return new;
end;
$$;
create trigger guard before update on members for each row execute function guard_member_columns();

-- Every new inquiry gets one RSVP row (and secret link) per active member.
create function add_inquiry_rsvps() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.inquiry_rsvps (inquiry_id, member_id)
  select new.id, id from public.members where is_active;
  return new;
end;
$$;
create trigger add_rsvps after insert on gig_inquiries for each row execute function add_inquiry_rsvps();

-- ---------------------------------------------------------------- row-level security

alter table band_settings enable row level security;
alter table members enable row level security;
alter table gig_inquiries enable row level security;
alter table inquiry_rsvps enable row level security;
alter table setlists enable row level security;
alter table setlist_items enable row level security;
alter table gigs enable row level security;
alter table gig_payouts enable row level security;
alter table rehearsals enable row level security;
alter table rehearsal_attendance enable row level security;

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

create policy "members read settings" on band_settings for select to authenticated using (is_band_member());
create policy "admins edit settings" on band_settings for update to authenticated using (is_band_admin()) with check (is_band_admin());

create policy "members read members" on members for select to authenticated using (is_band_member());
create policy "admins add members" on members for insert to authenticated with check (is_band_admin());
create policy "admins or self edit members" on members for update to authenticated
  using (is_band_admin() or (is_band_member() and auth_user_id = auth.uid()))
  with check (is_band_admin() or (is_band_member() and auth_user_id = auth.uid()));
create policy "admins delete members" on members for delete to authenticated using (is_band_admin());

create policy "band access" on gig_inquiries for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "band access" on inquiry_rsvps for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "band access" on setlists for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "band access" on setlist_items for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "band access" on gigs for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "band access" on gig_payouts for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "band access" on rehearsals for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "band access" on rehearsal_attendance for all to authenticated using (is_band_member()) with check (is_band_member());

-- ---------------------------------------------------------------- public RSVP links

-- What the RSVP screen shows. Only ever reveals the one inquiry behind the token.
create function get_rsvp_by_token(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'band_name', (select band_name from public.band_settings),
    'member_name', m.name,
    'response', r.response,
    'comment', r.comment,
    'is_open', i.status in ('new', 'polling', 'ready_to_reply'),
    'proposed_date', i.proposed_date,
    'start_time', i.start_time,
    'end_time', i.end_time,
    'venue_name', i.venue_name,
    'venue_address', i.venue_address,
    'offered_fee', i.offered_fee
  )
  from public.inquiry_rsvps r
  join public.gig_inquiries i on i.id = r.inquiry_id
  join public.members m on m.id = r.member_id
  where r.rsvp_token = p_token;
$$;

create function submit_rsvp_by_token(p_token uuid, p_response text, p_comment text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inquiry_id uuid;
  v_status text;
  v_pending_count int;
begin
  if p_response is null or p_response not in ('available', 'unavailable', 'tentative') then
    raise exception 'Invalid response';
  end if;

  -- Lock the inquiry so two people answering at once cannot both miss "everyone answered".
  select i.id, i.status into v_inquiry_id, v_status
  from public.gig_inquiries i
  join public.inquiry_rsvps r on r.inquiry_id = i.id
  where r.rsvp_token = p_token
  for update of i;

  if v_inquiry_id is null then
    raise exception 'Invalid RSVP token';
  end if;
  if v_status not in ('new', 'polling', 'ready_to_reply') then
    raise exception 'This request is already closed';
  end if;

  update public.inquiry_rsvps
  set response = p_response,
      comment = nullif(left(trim(p_comment), 500), ''),
      responded_at = now()
  where rsvp_token = p_token;

  select count(*) into v_pending_count
  from public.inquiry_rsvps
  where inquiry_id = v_inquiry_id and response = 'pending';

  if v_pending_count = 0 then
    update public.gig_inquiries set status = 'ready_to_reply'
    where id = v_inquiry_id and status in ('new', 'polling');
  end if;

  return jsonb_build_object('success', true, 'pending_remaining', v_pending_count);
end;
$$;

-- ---------------------------------------------------------------- multi-step writes
-- (security invoker: the policies above still apply)

-- Inquiry -> gig + one payout row per polled member, all or nothing.
create function confirm_inquiry(p_inquiry_id uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_inquiry public.gig_inquiries;
  v_gig_id uuid;
begin
  select * into v_inquiry from public.gig_inquiries where id = p_inquiry_id for update;
  if v_inquiry.id is null then
    raise exception 'Inquiry not found';
  end if;

  select id into v_gig_id from public.gigs where inquiry_id = p_inquiry_id;
  if v_gig_id is not null then
    return v_gig_id;
  end if;

  insert into public.gigs (
    inquiry_id, title, gig_date, set_start_time, set_end_time, venue_name, venue_address,
    venue_lat, venue_lng, contact_name, contact_email, gross_fee, km_rate, band_cut_pct
  )
  select v_inquiry.id,
    coalesce(v_inquiry.venue_name, v_inquiry.subject, 'Gig'),
    v_inquiry.proposed_date, v_inquiry.start_time, v_inquiry.end_time,
    coalesce(v_inquiry.venue_name, 'Venue to be confirmed'), v_inquiry.venue_address,
    v_inquiry.venue_lat, v_inquiry.venue_lng, v_inquiry.sender_name, v_inquiry.sender_email,
    coalesce(v_inquiry.offered_fee, 0), s.default_km_rate, s.default_band_cut_pct
  from public.band_settings s
  returning id into v_gig_id;

  insert into public.gig_payouts (gig_id, member_id, is_playing)
  select v_gig_id, member_id, response <> 'unavailable'
  from public.inquiry_rsvps where inquiry_id = p_inquiry_id;

  update public.gig_inquiries set status = 'accepted' where id = p_inquiry_id;
  return v_gig_id;
end;
$$;

-- Replaces the songs of a setlist in the given order.
create function save_setlist_items(p_setlist_id uuid, p_items jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.setlist_items where setlist_id = p_setlist_id;
  insert into public.setlist_items
    (setlist_id, position, song_title, musical_key, bpm, duration_seconds, performance_notes)
  select p_setlist_id, t.ord, t.item->>'song_title', t.item->>'musical_key', (t.item->>'bpm')::int,
    (t.item->>'duration_seconds')::int, t.item->>'performance_notes'
  from jsonb_array_elements(p_items) with ordinality as t(item, ord);
end;
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  is_band_member(), is_band_admin(), claim_membership(),
  confirm_inquiry(uuid), save_setlist_items(uuid, jsonb)
  to authenticated;
grant execute on function get_rsvp_by_token(uuid), submit_rsvp_by_token(uuid, text, text)
  to anon, authenticated;
