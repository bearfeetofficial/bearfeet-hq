import { expect, it } from 'vitest'
import type { Song } from '../src/lib/types'
import { ALL_SONGS, choices, NONE, viewSongs, type SongView } from '../src/utils/songList'

const song = (title: string, artist: string | null, musical_key: string | null, bpm: number | null, is_cover: boolean | null): Song => ({ id: title, title, artist, musical_key, bpm, is_cover, duration_seconds: null, structure: null, lyrics: null, recordings: [], doc_url: null, notes: null })
const songs = [song('Alfa', 'Bearfeet', 'Am', 95, false), song('beta', 'Joni', 'Db', 172, true), song('Coda', 'bearfeet', 'C', null, false), song('Delta', null, null, 75, null), song('Echo', 'Joni', 'C# majeur', 120, true), song('Fox', 'Joni', 'Cm', 95, true)]
const titles = (view: Partial<SongView>) => viewSongs(songs, { ...ALL_SONGS, ...view }).map((s) => s.title).join(' ')

it('sorts songs, with empty ones last', () => {
  expect(titles({})).toBe('Alfa beta Coda Delta Echo Fox')
  expect(titles({ sort: 'bpmUp' })).toBe('Delta Alfa Fox Echo beta Coda')
  expect(titles({ sort: 'bpmDown' })).toBe('beta Echo Alfa Fox Delta Coda')
  expect(titles({ sort: 'key' })).toBe('Coda Fox beta Echo Alfa Delta')
  expect(titles({ sort: 'artist' })).toBe('Alfa Coda beta Echo Fox Delta')
})

it('filters songs, also on what is missing', () => {
  expect(titles({ artist: 'bearfeet' })).toBe('Alfa Coda')
  expect(titles({ artist: 'joni', sort: 'bpmUp' })).toBe('Fox Echo beta')
  expect(titles({ kind: 'cover', search: 'e' })).toBe('beta Echo')
  expect(titles({ key: NONE })).toBe('Delta')
  expect(choices(songs).artists).toEqual([{ value: 'bearfeet', label: 'Bearfeet', count: 2 }, { value: 'joni', label: 'Joni', count: 3 }, { value: NONE, label: '', count: 1 }])
  expect(choices(songs).keys.map((k) => k.value)).toEqual(['C', 'Cm', 'C#', 'Db', 'Am', NONE])
})
