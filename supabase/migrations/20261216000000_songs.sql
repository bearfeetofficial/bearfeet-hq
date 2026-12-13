-- A song library for the setlists, and a standard first reply for other gigs than weddings.
-- Run once, after the earlier migrations.

alter table band_settings add column event_reply text;

create table songs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (trim(title) <> ''),
  artist text,
  musical_key text,
  bpm int check (bpm > 0),
  duration_seconds int check (duration_seconds >= 0),
  structure text,
  lyrics text,
  audio_url text,
  doc_url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger touch before update on songs for each row execute function touch_updated_at();
alter table songs enable row level security;
revoke all on songs from anon;
grant select, insert, update, delete on songs to authenticated;
create policy "band access" on songs for all to authenticated using (is_band_member()) with check (is_band_member());

-- A setlist points to the song. Its own copy of the title and key is only used when the song is gone,
-- or for lines that aren't a song, such as a break.
alter table setlist_items add column song_id uuid references songs(id) on delete set null;
create index setlist_items_song on setlist_items (song_id);

insert into songs (title, musical_key, bpm, duration_seconds)
select distinct on (lower(trim(song_title))) trim(song_title), musical_key, case when bpm > 0 then bpm end, case when duration_seconds >= 0 then duration_seconds end
from setlist_items
where trim(song_title) <> ''
order by lower(trim(song_title)), (musical_key is null), (bpm is null), position;
update setlist_items i set song_id = s.id from songs s where lower(s.title) = lower(trim(i.song_title));

create or replace function save_setlist_items(p_setlist_id uuid, p_items jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.setlist_items where setlist_id = p_setlist_id;
  insert into public.setlist_items
    (setlist_id, position, song_id, song_title, musical_key, bpm, duration_seconds, performance_notes)
  select p_setlist_id, t.ord, (t.item->>'song_id')::uuid, t.item->>'song_title', t.item->>'musical_key', (t.item->>'bpm')::int,
    (t.item->>'duration_seconds')::int, t.item->>'performance_notes'
  from jsonb_array_elements(p_items) with ordinality as t(item, ord);
end;
$$;
