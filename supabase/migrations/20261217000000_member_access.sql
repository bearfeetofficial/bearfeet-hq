-- What band members may see and change. Admins manage requests, email, bookers, gigs, payments and
-- rehearsals, songs and setlists. Members answer for themselves, read what is planned, and keep their own
-- notes and chords per song.
-- Run once, after the earlier migrations.

-- Requests come from emails and name people who may never book the band: admins only.
-- Other people's answer links are in inquiry_rsvps, so members don't read that table either.
drop policy "band access" on gig_inquiries;
drop policy "band access" on inquiry_rsvps;
drop policy "band access" on bookers;
drop policy "members read settings" on band_settings; -- holds the standard emails
create policy "admin access" on gig_inquiries for all to authenticated using (is_band_admin()) with check (is_band_admin());
create policy "admin access" on inquiry_rsvps for all to authenticated using (is_band_admin()) with check (is_band_admin());
create policy "admin access" on bookers for all to authenticated using (is_band_admin()) with check (is_band_admin());
create policy "admins read settings" on band_settings for select to authenticated using (is_band_admin());

-- The open requests the caller was asked for, with their own link. No organizer, email or notes.
create function my_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'token', r.rsvp_token, 'response', r.response, 'proposed_date', i.proposed_date, 'venue_name', i.venue_name
  ) order by i.proposed_date), '[]')
  from public.inquiry_rsvps r
  join public.gig_inquiries i on i.id = r.inquiry_id
  join public.members m on m.id = r.member_id
  where m.auth_user_id = auth.uid() and public.is_band_member()
    and i.status in ('new', 'polling', 'ready_to_reply');
$$;
revoke execute on function my_requests() from public, anon;
grant execute on function my_requests() to authenticated;

-- Members read gigs through band_gigs, where the contact and logistics are only there while a gig is
-- active: confirmed, and not more than a week ago.
drop policy "band access" on gigs;
create policy "admin access" on gigs for all to authenticated using (is_band_admin()) with check (is_band_admin());

create view band_gigs with (security_barrier = true) as
select g.id, g.title, g.gig_date, g.load_in_time, g.soundcheck_time, g.doors_time, g.set_start_time, g.set_end_time,
  g.venue_name, g.venue_address, g.gross_fee, g.km_rate, g.band_cut_pct, g.extra_expenses, g.extra_expenses_note,
  g.setlist_id, g.status,
  case when a.active then g.contact_name end as contact_name,
  case when a.active then g.contact_phone end as contact_phone,
  case when a.active then g.contact_email end as contact_email,
  case when a.active then g.logistics_notes end as logistics_notes
from gigs g
cross join lateral (select g.status = 'confirmed' and g.gig_date >= current_date - 7 as active) a
where is_band_member();
revoke all on band_gigs from public, anon, authenticated;
grant select on band_gigs to authenticated;

-- Read by everyone in the band, changed by admins
drop policy "band access" on gig_payouts;
drop policy "band access" on rehearsals;
create policy "members read" on gig_payouts for select to authenticated using (is_band_member());
create policy "admin access" on gig_payouts for all to authenticated using (is_band_admin()) with check (is_band_admin());
create policy "members read" on rehearsals for select to authenticated using (is_band_member());
create policy "admin access" on rehearsals for all to authenticated using (is_band_admin()) with check (is_band_admin());

-- Everyone answers for themselves
create function is_me(p_member_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_band_member() and exists (
    select 1 from public.members where id = p_member_id and auth_user_id = auth.uid()
  );
$$;
revoke execute on function is_me(uuid) from public, anon;
grant execute on function is_me(uuid) to authenticated;

drop policy "band access" on rehearsal_attendance;
create policy "members read" on rehearsal_attendance for select to authenticated using (is_band_member());
create policy "admin access" on rehearsal_attendance for all to authenticated using (is_band_admin()) with check (is_band_admin());
create policy "answer for yourself" on rehearsal_attendance for insert to authenticated with check (is_me(member_id));
create policy "change your answer" on rehearsal_attendance for update to authenticated using (is_me(member_id)) with check (is_me(member_id));

-- Songs and setlists are the same for everyone, so only admins change them
drop policy "band access" on songs;
drop policy "band access" on setlists;
drop policy "band access" on setlist_items;
create policy "members read" on songs for select to authenticated using (is_band_member());
create policy "admin access" on songs for all to authenticated using (is_band_admin()) with check (is_band_admin());
create policy "members read" on setlists for select to authenticated using (is_band_member());
create policy "admin access" on setlists for all to authenticated using (is_band_admin()) with check (is_band_admin());
create policy "members read" on setlist_items for select to authenticated using (is_band_member());
create policy "admin access" on setlist_items for all to authenticated using (is_band_admin()) with check (is_band_admin());

-- Everyone's own notes and own version of the lyrics and chords, which nobody else in the app sees
create table my_songs (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references songs(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  notes text,
  lyrics text, -- null: the band's version
  unique (member_id, song_id)
);
alter table my_songs enable row level security;
revoke all on my_songs from anon;
grant select, insert, update, delete on my_songs to authenticated;
create policy "only your own" on my_songs for all to authenticated using (is_me(member_id)) with check (is_me(member_id));
