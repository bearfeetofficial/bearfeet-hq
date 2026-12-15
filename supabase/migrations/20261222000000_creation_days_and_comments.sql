-- Creation days, rehearsals from Google, and comments on gigs and rehearsals.
-- Run once, after the earlier migrations.

-- Who a rehearsal is for. Only they see it. Null: the whole band.
-- A creation day is always for a list, such as two people writing songs.
alter table rehearsals add column kind text not null default 'rehearsal' check (kind in ('rehearsal', 'creation'));
alter table rehearsals add column only_for uuid[] check (only_for is null or cardinality(only_for) > 0);
alter table rehearsals add constraint creation_days_are_private check (kind = 'rehearsal' or only_for is not null);
-- All day when there is no start time, like a day in Google without hours.
alter table rehearsals alter column start_time drop not null;
-- An event that was in Google before the app knew the rehearsal. The app leaves that event alone and adds no second one.
alter table rehearsals add column calendar_event_id text;

create function can_see_rehearsal(p_only_for uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_only_for is null then public.is_band_member()
    else exists (select 1 from unnest(p_only_for) m where public.is_me(m)) end;
$$;
revoke execute on function can_see_rehearsal(uuid[]) from public, anon;
grant execute on function can_see_rehearsal(uuid[]) to authenticated;

drop policy "members read" on rehearsals;
drop policy "admin access" on rehearsals;
create policy "members read" on rehearsals for select to authenticated using (can_see_rehearsal(only_for));
-- Admins see every rehearsal, so they can take someone off the list. A creation day stays private, also to them:
-- they can't see or change one they are not part of, and can't make one without themselves.
create policy "admin access" on rehearsals for all to authenticated
  using (is_band_admin() and (kind = 'rehearsal' or can_see_rehearsal(only_for)))
  with check (is_band_admin() and (kind = 'rehearsal' or can_see_rehearsal(only_for)));

-- Who comes to a creation day is as private as the day itself
drop policy "members read" on rehearsal_attendance;
drop policy "admin access" on rehearsal_attendance;
drop policy "answer for yourself" on rehearsal_attendance;
drop policy "change your answer" on rehearsal_attendance;
create policy "members read" on rehearsal_attendance for select to authenticated using (rehearsal_id in (select id from rehearsals));
create policy "admin access" on rehearsal_attendance for all to authenticated
  using (is_band_admin() and rehearsal_id in (select id from rehearsals)) with check (is_band_admin() and rehearsal_id in (select id from rehearsals));
create policy "answer for yourself" on rehearsal_attendance for insert to authenticated with check (is_me(member_id) and rehearsal_id in (select id from rehearsals));
create policy "change your answer" on rehearsal_attendance for update to authenticated using (is_me(member_id)) with check (is_me(member_id) and rehearsal_id in (select id from rehearsals));

-- Short notes from members, such as "I'll be half an hour late" or "I'll bring the PA"
create table event_comments (
  id uuid primary key default gen_random_uuid(),
  gig_id uuid references gigs(id) on delete cascade,
  rehearsal_id uuid references rehearsals(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  check (num_nonnulls(gig_id, rehearsal_id) = 1)
);
create index on event_comments (gig_id);
create index on event_comments (rehearsal_id);
alter table event_comments enable row level security;
revoke all on event_comments from anon;
grant select, insert, update, delete on event_comments to authenticated;
create policy "members read" on event_comments for select to authenticated
  using (is_band_member() and (gig_id is not null or rehearsal_id in (select id from rehearsals)));
create policy "write your own" on event_comments for insert to authenticated
  with check (is_me(member_id) and (gig_id is not null or rehearsal_id in (select id from rehearsals)));
create policy "change your own" on event_comments for update to authenticated using (is_me(member_id)) with check (is_me(member_id));
create policy "remove your own" on event_comments for delete to authenticated using (is_me(member_id) or is_band_admin());

-- Calendar events you said are not band events
alter table scanned_emails drop constraint scanned_emails_scan_check;
alter table scanned_emails add constraint scanned_emails_scan_check check (scan in ('inbox', 'past', 'calendar', 'calendar_skip'));
