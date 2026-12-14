import type { Song } from '../lib/types'
import { songKind } from './colors'
import { pullFacts, titleKey } from './songImport'

export const SORTS = {
  title: 'Title',
  artist: 'Artist',
  key: 'Key',
  bpmUp: 'Slowest first',
  bpmDown: 'Fastest first',
  lengthUp: 'Shortest first',
  lengthDown: 'Longest first',
}
export type Sort = keyof typeof SORTS

/** Empty text: no filter. NONE: only songs where it isn't filled in. */
export interface SongView {
  search: string
  artist: string
  kind: string
  key: string
  sort: Sort
}
export const NONE = '-'
export const ALL_SONGS: SongView = { search: '', artist: '', kind: '', key: '', sort: 'title' }

const keyOf = (s: Song) => (s.musical_key?.trim() ? pullFacts(s.musical_key).musical_key ?? s.musical_key.trim() : null)
const artistOf = (s: Song) => (s.artist?.trim() ? titleKey(s.artist) : null)

/** Up the piano from C, with minor after major. Db and C# are the same place. */
function keyPlace(key: string | null): number | null {
  const m = key?.match(/^([A-G])([#b]?)(m?)$/)
  if (!m) return key ? 99 : null
  const note = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)
  return ((note + 12) % 12) * 2 + (m[3] ? 1 : 0)
}

/** What there is to choose from, each with its number of songs. */
export function choices(songs: Song[]) {
  const collect = (value: (s: Song) => string | null, label: (s: Song) => string) => {
    const found = new Map<string, { value: string; label: string; count: number }>()
    for (const s of songs) {
      const v = value(s) ?? NONE
      const entry = found.get(v) ?? { value: v, label: v === NONE ? '' : label(s), count: 0 }
      entry.count++
      found.set(v, entry)
    }
    return [...found.values()]
  }
  const last = (a: { value: string }, b: { value: string }) => Number(a.value === NONE) - Number(b.value === NONE)
  return {
    artists: collect(artistOf, (s) => s.artist!.trim()).sort((a, b) => last(a, b) || a.label.localeCompare(b.label)),
    kinds: collect(songKind, (s) => songKind(s)!).sort(last),
    keys: collect(keyOf, (s) => keyOf(s)!).sort((a, b) => last(a, b) || keyPlace(a.value)! - keyPlace(b.value)! || a.label.localeCompare(b.label)),
  }
}

export function viewSongs(songs: Song[], { search, artist, kind, key, sort }: SongView): Song[] {
  const fits = (wanted: string, value: string | null) => !wanted || wanted === (value ?? NONE)
  const text = search.trim().toLowerCase()
  const value = (s: Song): string | number | null =>
    sort === 'artist' ? s.artist?.trim().toLowerCase() || null
    : sort === 'key' ? keyPlace(keyOf(s))
    : sort === 'bpmUp' || sort === 'bpmDown' ? s.bpm
    : sort === 'lengthUp' || sort === 'lengthDown' ? s.duration_seconds || null
    : 0
  const down = sort === 'bpmDown' || sort === 'lengthDown' ? -1 : 1
  return songs
    .filter((s) => `${s.title} ${s.artist ?? ''}`.toLowerCase().includes(text) && fits(artist, artistOf(s)) && fits(kind, songKind(s)) && fits(key, keyOf(s)))
    .sort((a, b) => {
      const [x, y] = [value(a), value(b)]
      const order = x === null || y === null ? Number(x === null) - Number(y === null) // what isn't filled in always comes last
        : typeof x === 'string' ? x.localeCompare(String(y)) : (x - Number(y)) * down
      return order || a.title.localeCompare(b.title)
    })
}
