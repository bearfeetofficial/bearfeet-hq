-- Marks songs as your own or a cover, and keeps the colors for them.
-- Run once, after the earlier migrations.

alter table songs add column is_cover boolean; -- null: not chosen yet

create table song_colors (
  kind text primary key check (kind in ('own', 'cover', 'note')),
  color text not null check (color ~ '^#[0-9a-f]{6}$')
);
alter table song_colors enable row level security;
revoke all on song_colors from anon;
grant select, insert, update, delete on song_colors to authenticated;
create policy "members read" on song_colors for select to authenticated using (is_band_member());
create policy "admin access" on song_colors for all to authenticated using (is_band_admin()) with check (is_band_admin());

insert into song_colors (kind, color) values ('own', '#e8c547'), ('cover', '#7bb0fa'), ('note', '#5cc08d');
