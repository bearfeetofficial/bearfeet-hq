import type { Setlist, SetlistItem, Song } from '../lib/types'
import { addRecordings } from './recordings'
import { parseSetlist, pullFacts, titleKey, withOwnWay } from './songImport'

export interface Match {
  song: Song
  /** What the song learns */
  changes: Partial<Song>
  /** Lines of setlists that get linked to the song, or whose notes get tidied */
  items: { id: string; changes: Partial<SetlistItem> }[]
  /** Titles of the setlists that name this song */
  setlists: string[]
  /** Titles of the setlists that only named it as text, or used its double */
  linked: string[]
  /** The same song, a second time in the library */
  doubles: Song[]
}
export interface Matches {
  matches: Match[]
  /** Songs that are linked already and have nothing to learn */
  complete: number
  /** Lines that look like a song, but aren't in the library */
  unknown: { title: string; setlist: string }[]
}

const FILLED = ['artist', 'musical_key', 'bpm', 'duration_seconds', 'structure', 'lyrics', 'doc_url', 'notes'] as const
const worth = (s: Song) => (s.lyrics ? 8 : 0) + (s.doc_url ? 4 : 0) + (s.recordings.length ? 2 : 0) + (s.musical_key || s.bpm ? 1 : 0)

/** A key and tempo that ended up in the title or the artist go where they belong. */
function tidy(song: Song): Song {
  const title = pullFacts(song.title, true)
  const artist = pullFacts(song.artist ?? '')
  const inTitle = title.rest && (title.musical_key || title.bpm)
  const inArtist = artist.musical_key || artist.bpm
  return {
    ...song,
    title: inTitle ? title.rest : song.title,
    artist: inArtist ? artist.rest || null : song.artist,
    musical_key: song.musical_key ?? (inTitle ? title.musical_key : null) ?? artist.musical_key,
    bpm: song.bpm ?? (inTitle ? title.bpm : null) ?? artist.bpm,
  }
}

/** Finds songs and lines of setlists with the same name, and what they can learn from each other. Nothing that is filled in gets replaced. */
export function findMatches(songs: Song[], items: SetlistItem[], setlists: Setlist[], only: { songs?: string[]; setlist?: string } = {}): Matches {
  const byTitle = new Map<string, { old: Song; now: Song }[]>()
  for (const old of songs) {
    const now = tidy(old)
    byTitle.set(titleKey(now.title), [...(byTitle.get(titleKey(now.title)) ?? []), { old, now }])
  }
  // Two artists with a song of the same name: those are different songs
  const groups = [...byTitle].flatMap(([key, same]): { key: string | null; same: typeof same }[] => {
    const artists = new Set(same.flatMap((s) => (s.now.artist ? titleKey(s.now.artist) : [])))
    return artists.size > 1 ? same.map((s) => ({ key: null, same: [s] })) : [{ key, same }]
  })
  const known = groups.filter((g) => g.key !== null).map((g) => g.same[0].now)
  const name = new Map(setlists.map((s) => [s.id, s.title]))
  const unknown: Matches['unknown'] = []
  const free = new Map<string, { item: SetlistItem; musical_key: string | null; bpm: number | null; notes: string | null }[]>()
  const lines = items.filter((i) => name.has(i.setlist_id) && (!only.setlist || i.setlist_id === only.setlist))
  for (const item of lines) {
    if (item.song_id) continue
    const line = parseSetlist(item.song_title, '', known)[0]
    if (line?.use !== 'song') continue
    if (!line.key) unknown.push({ title: line.title, setlist: name.get(item.setlist_id)! })
    else free.set(line.key, [...(free.get(line.key) ?? []), { item, musical_key: line.musical_key ?? item.musical_key, bpm: line.bpm ?? item.bpm, notes: line.notes }])
  }

  let complete = 0
  const matches = groups.flatMap(({ key, same }): Match[] => {
    const ids = new Set(same.map((s) => s.old.id))
    if (only.songs && !only.songs.some((id) => ids.has(id))) return []
    const texts = (key !== null && free.get(key)) || []
    const links = lines.filter((i) => i.song_id && ids.has(i.song_id)).map((item) => ({ item, ...pullFacts(item.performance_notes ?? '') }))
    if (!texts.length && !links.length && (only.setlist || same.length < 2)) return []

    const [best, ...others] = [...same].sort((a, b) => worth(b.old) - worth(a.old))
    const final: Song = { ...best.now }
    const fill = (from: Partial<Song>) => {
      for (const f of FILLED) if (!final[f] && from[f]) Object.assign(final, { [f]: from[f] })
    }
    for (const o of others) {
      fill(o.now)
      final.recordings = addRecordings(final.recordings, o.now.recordings)
    }
    for (const t of texts) fill({ musical_key: t.musical_key, bpm: t.bpm })
    for (const l of links) fill({ musical_key: l.musical_key ?? l.item.musical_key, bpm: l.bpm ?? l.item.bpm })

    const changes = Object.fromEntries((['title', ...FILLED] as const).filter((f) => final[f] !== best.old[f]).map((f) => [f, final[f]])) as Partial<Song>
    if (final.recordings.length > best.old.recordings.length) changes.recordings = final.recordings
    const copy = { song_id: best.old.id, song_title: final.title, musical_key: final.musical_key, bpm: final.bpm, duration_seconds: final.duration_seconds }
    const updates: Match['items'] = texts.map((t) => ({
      id: t.item.id,
      changes: { ...copy, performance_notes: withOwnWay(final, t, [t.notes, t.item.performance_notes].filter(Boolean).join(', ') || null) },
    }))
    for (const l of links) {
      const move = l.item.song_id !== best.old.id
      // "(C majeur), 95 BPM" under a song that says so itself is only in the way
      const said = !!(l.musical_key || l.bpm) && !withOwnWay(final, l, null)
      if (move || said) updates.push({ id: l.item.id, changes: { ...(move ? copy : {}), ...(said ? { performance_notes: l.rest || null } : {}) } })
    }
    if (!Object.keys(changes).length && !updates.length) {
      complete++
      return []
    }
    const titles = (list: { item: SetlistItem }[]) => [...new Set(list.map((x) => name.get(x.item.setlist_id)!))]
    return [{
      song: best.old, changes, items: updates, doubles: others.map((o) => o.old),
      setlists: titles([...texts, ...links]),
      linked: titles([...texts, ...links.filter((l) => l.item.song_id !== best.old.id)]),
    }]
  })
  return { matches, complete, unknown: only.songs ? [] : unknown }
}
