-- When two gigs, rehearsals or creation days are merged, the comments on the one that goes
-- move to the one that stays. Comments can only be changed by who wrote them, so an admin
-- moves them through this function, and only between events they can see.

create or replace function move_comments(p_from uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_band_admin() then
    raise exception 'Only admins can merge' using errcode = '42501';
  end if;
  if p_from = p_to then
    return;
  end if;
  if exists (select 1 from gigs where id = p_from) and exists (select 1 from gigs where id = p_to) then
    update event_comments set gig_id = p_to where gig_id = p_from;
  elsif exists (select 1 from rehearsals where id = p_from and can_see_rehearsal(only_for))
    and exists (select 1 from rehearsals where id = p_to and can_see_rehearsal(only_for)) then
    update event_comments set rehearsal_id = p_to where rehearsal_id = p_from;
  else
    raise exception 'These two can''t be merged' using errcode = '42501';
  end if;
end;
$$;

revoke all on function move_comments(uuid, uuid) from public, anon;
grant execute on function move_comments(uuid, uuid) to authenticated;
