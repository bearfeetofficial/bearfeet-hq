-- The band's Google Calendar, and when members are usually busy.
-- Run once, after the earlier migrations.

-- Times that come back every week, such as work: [{"days": [1,2,3,4,5], "from": "09:00", "to": "17:00"}] with 0 for
-- Sunday. Private: there is no place for a reason, other members can't read it, and only the member can change it.
-- Admins can read it, because the search for a rehearsal day runs in their browser. The app doesn't show it to them.
create table member_busy (
  member_id uuid primary key references members(id) on delete cascade,
  times jsonb not null default '[]' check (jsonb_typeof(times) = 'array')
);
alter table member_busy enable row level security;
revoke all on member_busy from anon;
grant select, insert, update, delete on member_busy to authenticated;
create policy "your own" on member_busy for all to authenticated using (is_me(member_id)) with check (is_me(member_id));
create policy "admins search" on member_busy for select to authenticated using (is_band_admin());

-- The Google account whose calendar gets the gigs and rehearsals. Null: not used.
alter table band_settings add column calendar_account text;

-- An event that was in the calendar before the app knew the gig. The app leaves that event alone and adds no second one.
alter table gigs add column calendar_event_id text;

-- Calendar events that were looked at already are remembered like emails.
alter table scanned_emails drop constraint scanned_emails_scan_check;
alter table scanned_emails add constraint scanned_emails_scan_check check (scan in ('inbox', 'past', 'calendar'));
