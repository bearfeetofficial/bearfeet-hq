-- Wedding ceremonies and other events, with their own lineup and reply, and the mailbox of each request.
-- Run once, after the earlier migrations.

alter table gig_inquiries
  add column gig_type text check (gig_type in ('wedding', 'event')),
  add column gmail_account text;

alter table members add column plays_weddings boolean not null default false;
alter table band_settings add column wedding_reply text;

create or replace function guard_member_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not public.is_band_admin() and (
    new.is_admin is distinct from old.is_admin
    or new.is_active is distinct from old.is_active
    or new.is_essential is distinct from old.is_essential
    or new.is_substitute is distinct from old.is_substitute
    or new.plays_weddings is distinct from old.plays_weddings
    or new.email is distinct from old.email
    or new.auth_user_id is distinct from old.auth_user_id
  ) then
    raise exception 'Only an admin can change this';
  end if;
  return new;
end;
$$;

-- For a wedding only the members who play weddings are asked, or everyone while nobody is marked.
-- When the type changes later, people who already answered stay on the list.
create or replace function add_inquiry_rsvps() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_asked uuid[];
begin
  if tg_op = 'UPDATE' then
    if new.gig_type is not distinct from old.gig_type or new.status not in ('new', 'polling', 'ready_to_reply') then
      return new;
    end if;
  end if;

  select array_agg(id) into v_asked from public.members
  where is_active and not is_substitute and (
    new.gig_type is distinct from 'wedding'
    or plays_weddings
    or not exists (select 1 from public.members where is_active and not is_substitute and plays_weddings)
  );

  if tg_op = 'UPDATE' then
    delete from public.inquiry_rsvps r using public.members m
    where r.inquiry_id = new.id and m.id = r.member_id
      and r.response = 'pending' and not m.is_substitute and m.id <> all (v_asked);
  end if;

  insert into public.inquiry_rsvps (inquiry_id, member_id)
  select new.id, unnest(v_asked)
  on conflict (inquiry_id, member_id) do nothing;
  return new;
end;
$$;
create trigger change_rsvps after update of gig_type on gig_inquiries for each row execute function add_inquiry_rsvps();
