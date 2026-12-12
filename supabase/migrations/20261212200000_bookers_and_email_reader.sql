-- Booker profiles and the details the AI reads from emails. Run once, after the earlier migrations.

create table bookers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text,
  organization text,
  notes text,
  last_contacted_at date,
  no_contact boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index bookers_email_key on bookers (lower(email));

alter table gig_inquiries
  add column booker_id uuid references bookers(id) on delete set null,
  add column sender_phone text,
  add column organization text,
  add column event_type text,
  add column audience_size int check (audience_size >= 0),
  add column gig_size text check (gig_size in ('small', 'medium', 'large')),
  add column bring_pa boolean;

alter table gigs add column booker_id uuid references bookers(id) on delete set null;

-- Emails the booking manager or the AI already sorted out, so they aren't read (and paid for) twice.
create table scanned_emails (
  gmail_thread_id text primary key,
  created_at timestamptz not null default now()
);

alter table bookers enable row level security;
alter table scanned_emails enable row level security;
revoke all on bookers, scanned_emails from anon;
grant select, insert, update, delete on bookers, scanned_emails to authenticated;
create policy "band access" on bookers for all to authenticated using (is_band_member()) with check (is_band_member());
create policy "admin access" on scanned_emails for all to authenticated using (is_band_admin()) with check (is_band_admin());

-- Every request and gig with an email address belongs to a booker, who is created when new.
-- What someone already filled in on the profile is never overwritten.
create function link_booker() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_new jsonb := to_jsonb(new);
  v_is_gig boolean := tg_table_name = 'gigs';
  v_email text := trim(case when v_is_gig then v_new->>'contact_email' else v_new->>'sender_email' end);
  v_name text := trim(case when v_is_gig then v_new->>'contact_name' else v_new->>'sender_name' end);
  v_phone text := case when v_is_gig then v_new->>'contact_phone' else v_new->>'sender_phone' end;
begin
  if coalesce(v_email, '') = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if lower(v_email) is not distinct from
       lower(trim(case when v_is_gig then to_jsonb(old)->>'contact_email' else to_jsonb(old)->>'sender_email' end)) then
      return new;
    end if;
  end if;
  insert into public.bookers as b (name, email, phone, organization)
  values (coalesce(nullif(v_name, ''), v_email), lower(v_email), v_phone, v_new->>'organization')
  on conflict (lower(email)) do update
  set phone = coalesce(b.phone, excluded.phone),
      organization = coalesce(b.organization, excluded.organization)
  returning b.id into new.booker_id;
  return new;
end;
$$;
create trigger link_booker before insert or update on gig_inquiries for each row execute function link_booker();
create trigger link_booker before insert or update on gigs for each row execute function link_booker();

-- Bookers of everything that is already in the app
insert into bookers (name, email, phone)
select distinct on (lower(trim(email))) coalesce(nullif(trim(name), ''), trim(email)), lower(trim(email)), phone
from (
  select sender_name as name, sender_email as email, null::text as phone, created_at from gig_inquiries
  union all
  select contact_name, contact_email, contact_phone, created_at from gigs
) known
where trim(email) <> ''
order by lower(trim(email)), phone nulls last, created_at desc;
update gig_inquiries i set booker_id = b.id from bookers b where lower(b.email) = lower(trim(i.sender_email));
update gigs g set booker_id = b.id from bookers b where lower(b.email) = lower(trim(g.contact_email));

-- The AI can tell gig requests from other mail, so the search may be wider than one label.
alter table band_settings alter column gmail_query set default
  'in:inbox newer_than:60d -from:me -category:promotions -category:social {optreden optredens boeken boeking band groep muziek gage feest trouw huwelijk festival concert gig booking wedding party mariage fête}';
update band_settings set gmail_query = default where gmail_query = 'label:Gig-Requests is:unread';

-- As before, and the gig now keeps the phone number and practical details of the request.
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
    venue_lat, venue_lng, contact_name, contact_email, contact_phone, gross_fee, km_rate, band_cut_pct, logistics_notes
  )
  select v_inquiry.id,
    coalesce(v_inquiry.venue_name, v_inquiry.subject, 'Gig'),
    v_inquiry.proposed_date, v_inquiry.start_time, v_inquiry.end_time,
    coalesce(v_inquiry.venue_name, 'Venue to be confirmed'), v_inquiry.venue_address,
    v_inquiry.venue_lat, v_inquiry.venue_lng, v_inquiry.sender_name, v_inquiry.sender_email, v_inquiry.sender_phone,
    coalesce(v_inquiry.offered_fee, 0), s.default_km_rate, s.default_band_cut_pct,
    nullif(concat_ws(E'\n',
      v_inquiry.event_type,
      'Audience: ' || v_inquiry.audience_size,
      case v_inquiry.bring_pa when true then 'We bring our own PA' when false then 'PA on site' end,
      v_inquiry.notes), '')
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
