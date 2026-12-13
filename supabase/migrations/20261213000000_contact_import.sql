-- Importing contacts and past gigs. Run once, after the earlier migrations.

-- A contact list often has a phone number or website but no email address.
alter table bookers
  alter column email drop not null,
  add column website text,
  add column address text;

-- The scan for past gigs reads other emails than the inbox scan, so each keeps its own list.
alter table scanned_emails add column scan text not null default 'inbox' check (scan in ('inbox', 'past'));
alter table scanned_emails drop constraint scanned_emails_pkey, add primary key (gmail_thread_id, scan);

-- Adds contacts that are new and fills in the blanks of known ones. What is on a profile already
-- is never overwritten. Known means the same email or, without an email, the same name and organization.
create function import_bookers(p_contacts jsonb) returns int
language plpgsql set search_path = '' as $$
declare
  c record;
  v_id uuid;
  v_added int := 0;
begin
  for c in
    select nullif(trim(x.name), '') as name, nullif(lower(trim(x.email)), '') as email, nullif(trim(x.phone), '') as phone,
      nullif(trim(x.organization), '') as organization, nullif(trim(x.website), '') as website,
      nullif(trim(x.address), '') as address, nullif(trim(x.notes), '') as notes
    from jsonb_to_recordset(p_contacts)
      as x(name text, email text, phone text, organization text, website text, address text, notes text)
  loop
    if coalesce(c.name, c.organization, c.email) is null then
      continue;
    end if;
    select b.id into v_id from public.bookers b
    where case when c.email is not null then lower(b.email) = c.email
      else lower(b.name) = lower(coalesce(c.name, c.organization))
        and lower(coalesce(b.organization, '')) = lower(coalesce(c.organization, '')) end
    limit 1;
    if v_id is null then
      insert into public.bookers (name, email, phone, organization, website, address, notes)
      values (coalesce(c.name, c.organization, c.email), c.email, c.phone, c.organization, c.website, c.address, c.notes);
      v_added := v_added + 1;
    else
      update public.bookers b
      set phone = coalesce(b.phone, c.phone), organization = coalesce(b.organization, c.organization),
        website = coalesce(b.website, c.website), address = coalesce(b.address, c.address), notes = coalesce(b.notes, c.notes)
      where b.id = v_id;
    end if;
  end loop;
  return v_added;
end;
$$;
revoke execute on function import_bookers(jsonb) from public, anon;
grant execute on function import_bookers(jsonb) to authenticated;
