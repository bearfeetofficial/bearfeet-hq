-- Open requests: a venue that asks which dates suit the band ("we have concerts every Wednesday and
-- Friday, any free dates in March or April?") instead of naming one date.
-- open_dates: the dates they could have the band, null for a request with one date.
-- offered_dates: the dates the band offers them in its reply.
-- proposed_date stays filled in with the last possible date, so the request stays open until then.
-- Once they pick a date, it becomes a normal request for that date and both lists are emptied.
-- Run once, after the earlier migrations.

alter table gig_inquiries
  add column open_dates date[] check (open_dates is null or cardinality(open_dates) between 1 and 120),
  add column offered_dates date[] check (offered_dates is null or cardinality(offered_dates) <= 120),
  add constraint open_requests_have_no_gig check (open_dates is null or status <> 'accepted');

-- Band members are only asked once there is a date.
create or replace function my_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'token', r.rsvp_token, 'response', r.response, 'proposed_date', i.proposed_date, 'venue_name', i.venue_name
  ) order by i.proposed_date), '[]')
  from public.inquiry_rsvps r
  join public.gig_inquiries i on i.id = r.inquiry_id
  join public.members m on m.id = r.member_id
  where m.auth_user_id = auth.uid() and public.is_band_member()
    and i.status in ('new', 'polling', 'ready_to_reply') and i.open_dates is null;
$$;
revoke execute on function my_requests() from public, anon;
grant execute on function my_requests() to authenticated;
