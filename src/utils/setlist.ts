import type { SetlistItem, Song } from '../lib/types'
import { duration } from './format'

/** A line of a setlist: a song from the library, or free text such as a break. */
export type Line = Pick<SetlistItem, 'id' | 'song_id' | 'song_title' | 'musical_key' | 'bpm' | 'duration_seconds' | 'performance_notes'>

/** Shows what the library says now, instead of what was copied when the setlist was saved. */
export function withSongs<T extends Line>(items: T[], songs: Song[]): (T & { song?: Song })[] {
  return items.map((i) => {
    const song = songs.find((s) => s.id === i.song_id)
    return song ? { ...i, song, song_title: song.title, musical_key: song.musical_key, bpm: song.bpm, duration_seconds: song.duration_seconds } : i
  })
}

export const facts = (s: { musical_key: string | null; bpm: number | null; duration_seconds: number | null }) =>
  [s.musical_key, s.bpm && `${s.bpm} bpm`, duration(s.duration_seconds)].filter(Boolean).join(' · ')

/** Songs are numbered; breaks and other text are not. */
export function numbers(lines: Line[]): (number | null)[] {
  let n = 0
  return lines.map((l) => (l.song_id ? ++n : null))
}

/** "Title - Artist" per line. */
export function parseSongs(text: string): { title: string; artist: string | null }[] {
  return text.split('\n').flatMap((line) => {
    const [title, ...artist] = line.replace(/^\s*(\d+[.)]|[-*•])\s+/, '').split(/\s+[-–—]\s+|\t/)
    return title.trim() ? [{ title: title.trim(), artist: artist.join(' - ').trim() || null }] : []
  })
}

/** Google's own small player or reader, for a share link to a file or document. */
export function googlePreview(url: string | null): string | null {
  const file = url?.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?(?:.*&)?id=|uc\?(?:.*&)?id=)([\w-]+)/)
  if (file) return `https://drive.google.com/file/d/${file[1]}/preview`
  const doc = url?.match(/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]+)/)
  return doc ? `https://docs.google.com/document/d/${doc[1]}/preview` : null
}

/** Only web links: anything else in an address could run code. */
export const webLink = (url: string | null) => (url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null)
