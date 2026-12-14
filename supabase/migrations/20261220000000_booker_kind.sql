-- What kind of gig a booker asked for, so that a couple who once married isn't asked for new gigs.
-- Run once, after the earlier migrations.

alter table bookers add column kind text check (kind in ('wedding', 'private', 'company', 'public'));
-- What the AI read in the request. It is only used to fill in the booker's kind.
alter table gig_inquiries add column occasion text check (occasion in ('wedding', 'private', 'company', 'public'));

-- As before, and a request now also tells the kind of booker. A kind that is filled in already stays.
create or replace function link_booker() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_new jsonb := to_jsonb(new);
  v_is_gig boolean := tg_table_name = 'gigs';
  v_email text := trim(case when v_is_gig then v_new->>'contact_email' else v_new->>'sender_email' end);
  v_name text := trim(case when v_is_gig then v_new->>'contact_name' else v_new->>'sender_name' end);
  v_phone text := case when v_is_gig then v_new->>'contact_phone' else v_new->>'sender_phone' end;
  v_kind text := coalesce(v_new->>'occasion', case when v_new->>'gig_type' = 'wedding' then 'wedding' end);
begin
  if coalesce(v_email, '') = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if lower(v_email) is not distinct from
       lower(trim(case when v_is_gig then to_jsonb(old)->>'contact_email' else to_jsonb(old)->>'sender_email' end))
       and (v_kind is null or v_kind is not distinct from
         coalesce(to_jsonb(old)->>'occasion', case when to_jsonb(old)->>'gig_type' = 'wedding' then 'wedding' end)) then
      return new;
    end if;
  end if;
  insert into public.bookers as b (name, email, phone, organization, kind)
  values (coalesce(nullif(v_name, ''), v_email), lower(v_email), v_phone, v_new->>'organization', v_kind)
  on conflict (lower(email)) do update
  set phone = coalesce(b.phone, excluded.phone),
      organization = coalesce(b.organization, excluded.organization),
      kind = coalesce(b.kind, excluded.kind)
  returning b.id into new.booker_id;
  return new;
end;
$$;

-- As before, and with the kind.
create or replace function import_bookers(p_contacts jsonb) returns int
language plpgsql set search_path = '' as $$
declare
  c record;
  v_id uuid;
  v_added int := 0;
begin
  for c in
    select nullif(trim(x.name), '') as name, nullif(lower(trim(x.email)), '') as email, nullif(trim(x.phone), '') as phone,
      nullif(trim(x.organization), '') as organization, nullif(trim(x.website), '') as website,
      nullif(trim(x.address), '') as address, nullif(trim(x.notes), '') as notes, nullif(trim(x.kind), '') as kind
    from jsonb_to_recordset(p_contacts)
      as x(name text, email text, phone text, organization text, website text, address text, notes text, kind text)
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
      insert into public.bookers (name, email, phone, organization, website, address, notes, kind)
      values (coalesce(c.name, c.organization, c.email), c.email, c.phone, c.organization, c.website, c.address, c.notes, c.kind);
      v_added := v_added + 1;
    else
      update public.bookers b
      set phone = coalesce(b.phone, c.phone), organization = coalesce(b.organization, c.organization),
        website = coalesce(b.website, c.website), address = coalesce(b.address, c.address), notes = coalesce(b.notes, c.notes),
        kind = coalesce(b.kind, c.kind)
      where b.id = v_id;
    end if;
  end loop;
  return v_added;
end;
$$;

-- Weddings that are in the app already. \m is the start of a word, so "betrouwbaar" doesn't count.
-- Gigs found in old emails have the kind of event as the first line of their notes.
update bookers b set kind = 'wedding'
where exists (
  select 1 from gig_inquiries i
  where i.booker_id = b.id and (i.gig_type = 'wedding' or i.event_type ~* '\m(trouw(feest|en|dag|ceremonie|receptie)?\M|huwelijk|bruiloft|wedding|mariage)')
) or exists (
  select 1 from gigs g
  where g.booker_id = b.id
    and concat_ws(' ', g.title, split_part(g.logistics_notes, E'\n', 1)) ~* '\m(trouw(feest|en|dag|ceremonie|receptie)?\M|huwelijk|bruiloft|wedding|mariage)'
);
