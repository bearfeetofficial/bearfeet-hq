-- Who wrote last about a request, undoing a confirmed gig, and the song list for weddings.
-- Run once, after the earlier migrations.

alter table gig_inquiries
  add column last_sent_at timestamptz,     -- by the band
  add column last_received_at timestamptz, -- from the organizer
  add column settled_at timestamptz;       -- their messages up to here need no answer

-- Removes the gig and opens the request again, with everyone's answers.
create function reopen_inquiry(p_inquiry_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.gig_inquiries where id = p_inquiry_id for update;
  if not found then
    raise exception 'Inquiry not found';
  end if;
  if exists (
    select 1 from public.gig_payouts p join public.gigs g on g.id = p.gig_id
    where g.inquiry_id = p_inquiry_id and p.is_paid
  ) then
    raise exception 'Someone is already marked as paid for this gig';
  end if;
  delete from public.gigs where inquiry_id = p_inquiry_id;
  update public.gig_inquiries
  set status = case when exists (
    select 1 from public.inquiry_rsvps where inquiry_id = p_inquiry_id and response = 'pending'
  ) then 'polling' else 'ready_to_reply' end
  where id = p_inquiry_id;
end;
$$;
revoke execute on function reopen_inquiry(uuid) from public, anon;
grant execute on function reopen_inquiry(uuid) to authenticated;

-- One small file, sent along with wedding replies.
create table wedding_file (
  id int primary key default 1 check (id = 1),
  name text not null,
  mime text not null,
  data text not null check (length(data) < 2900000) -- base64, so about 2 MB
);
alter table wedding_file enable row level security;
revoke all on wedding_file from anon;
grant select, insert, update, delete on wedding_file to authenticated;
create policy "admin access" on wedding_file for all to authenticated using (is_band_admin()) with check (is_band_admin());
