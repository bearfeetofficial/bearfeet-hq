-- Essential members, substitutes and AI replies. Run once, after the init migration.

alter table members
  add column is_essential boolean not null default false,
  add column is_substitute boolean not null default false,
  add constraint essential_or_substitute check (not (is_essential and is_substitute));

alter table band_settings
  add column min_players int not null default 1 check (min_players >= 1),
  add column reply_notes text;

-- Substitutes answer through their own link. They are not band members, so even with
-- an account they cannot see addresses, IBANs or fees of other gigs.
create or replace function is_band_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members where auth_user_id = auth.uid() and is_active and not is_substitute
  );
$$;

create or replace function is_band_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members
    where auth_user_id = auth.uid() and is_active and is_admin and not is_substitute
  );
$$;

create or replace function claim_membership() returns uuid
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
  from public.members where auth_user_id = auth.uid() and is_active and not is_substitute;
  return v_member_id;
end;
$$;

create or replace function guard_member_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not public.is_band_admin() and (
    new.is_admin is distinct from old.is_admin
    or new.is_active is distinct from old.is_active
    or new.is_essential is distinct from old.is_essential
    or new.is_substitute is distinct from old.is_substitute
    or new.email is distinct from old.email
    or new.auth_user_id is distinct from old.auth_user_id
  ) then
    raise exception 'Only an admin can change this';
  end if;
  return new;
end;
$$;

-- Substitutes are only asked when someone adds them to a request.
create or replace function add_inquiry_rsvps() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.inquiry_rsvps (inquiry_id, member_id)
  select new.id, id from public.members where is_active and not is_substitute;
  return new;
end;
$$;

-- As before, but a "no" from an essential member settles the request right away.
create or replace function submit_rsvp_by_token(p_token uuid, p_response text, p_comment text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inquiry_id uuid;
  v_status text;
  v_pending_count int;
  v_blocked boolean;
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

  select count(*) filter (where r.response = 'pending'),
         coalesce(bool_or(m.is_essential and r.response = 'unavailable'), false)
  into v_pending_count, v_blocked
  from public.inquiry_rsvps r
  join public.members m on m.id = r.member_id
  where r.inquiry_id = v_inquiry_id;

  update public.gig_inquiries
  set status = case when v_pending_count = 0 or v_blocked then 'ready_to_reply' else 'polling' end
  where id = v_inquiry_id;

  return jsonb_build_object('success', true, 'pending_remaining', v_pending_count);
end;
$$;

-- As before, but refuses when an essential member can't play, and substitutes
-- only join the lineup after saying yes.
create or replace function confirm_inquiry(p_inquiry_id uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_inquiry public.gig_inquiries;
  v_gig_id uuid;
  v_missing text;
begin
  select * into v_inquiry from public.gig_inquiries where id = p_inquiry_id for update;
  if v_inquiry.id is null then
    raise exception 'Inquiry not found';
  end if;

  select id into v_gig_id from public.gigs where inquiry_id = p_inquiry_id;
  if v_gig_id is not null then
    return v_gig_id;
  end if;

  select string_agg(m.name, ', ' order by m.name) into v_missing
  from public.inquiry_rsvps r join public.members m on m.id = r.member_id
  where r.inquiry_id = p_inquiry_id and m.is_essential and r.response = 'unavailable';
  if v_missing is not null then
    raise exception 'Not possible without %', v_missing;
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
  select v_gig_id, r.member_id,
    case when m.is_substitute then r.response = 'available' else r.response <> 'unavailable' end
  from public.inquiry_rsvps r join public.members m on m.id = r.member_id
  where r.inquiry_id = p_inquiry_id;

  update public.gig_inquiries set status = 'accepted' where id = p_inquiry_id;
  return v_gig_id;
end;
$$;
