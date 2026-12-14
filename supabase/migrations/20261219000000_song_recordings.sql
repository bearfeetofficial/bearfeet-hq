-- Several recordings per song, such as a version without drums or the separate parts.
-- Run once, after the earlier migrations.

-- A list of {"label": "Without drums", "url": "https://…"}
alter table songs add column recordings jsonb not null default '[]' check (jsonb_typeof(recordings) = 'array');
update songs set recordings = jsonb_build_array(jsonb_build_object('label', '', 'url', trim(audio_url))) where trim(audio_url) <> '';
-- audio_url isn't used anymore. It stays as it was, so nothing is lost.
