import { expect, it } from 'vitest'
import type { Setlist, SetlistItem, Song } from '../src/lib/types'
import { findMatches } from '../src/utils/matches'

const song = (id: string, title: string, extra: Partial<Song> = {}): Song => ({ id, title, artist: null, musical_key: null, bpm: null, duration_seconds: null, structure: null, lyrics: null, audio_url: null, doc_url: null, notes: null, is_cover: null, ...extra })
const line = (id: string, song_title: string, extra: Partial<SetlistItem> = {}): SetlistItem => ({ id, setlist_id: 'L1', position: 1, song_id: null, song_title, musical_key: null, bpm: null, duration_seconds: null, performance_notes: null, ...extra })
const lists: Setlist[] = [{ id: 'L1', title: 'Gent', notes: null }, { id: 'L2', title: 'Brugge', notes: null }]

function apply(songs: Song[], items: SetlistItem[], found: ReturnType<typeof findMatches>) {
  return {
    songs: songs.map((s) => ({ ...s, ...found.matches.find((m) => m.song.id === s.id)?.changes })),
    items: items.map((i) => ({ ...i, ...found.matches.flatMap((m) => m.items).find((x) => x.id === i.id)?.changes })),
  }
}

it('links lines of text to songs, which learn the key and tempo', () => {
  const songs = [song('a', 'Rainsong', { lyrics: 'words' }), song('b', 'Home', { musical_key: 'C' }), song('c', 'Not played')]
  const items = [line('1', 'Rain Song (B majeur), 170 BPM'), line('2', 'Home Am (capo 2)', { setlist_id: 'L2' }), line('3', 'Pauze'), line('4', 'Overgang Home'), line('5', 'Other tune')]
  const found = findMatches(songs, items, lists)
  expect(found.matches.map((m) => [m.song.id, m.changes, m.linked])).toEqual([['a', { musical_key: 'B', bpm: 170 }, ['Gent']], ['b', {}, ['Brugge']]])
  expect(found.matches[1].items[0].changes).toMatchObject({ song_id: 'b', song_title: 'Home', musical_key: 'C', performance_notes: '(capo 2), In Am' })
  expect(found.unknown).toEqual([{ title: 'Other tune', setlist: 'Gent' }])
  // Nothing left to do the second time
  const after = apply(songs, items, found)
  expect(findMatches(after.songs, after.items, lists)).toMatchObject({ matches: [], complete: 2 })
  // Only what was asked for
  expect(findMatches(songs, items, lists, { songs: ['b'] }).matches.map((m) => m.song.id)).toEqual(['b'])
  expect(findMatches(songs, items, lists, { setlist: 'L1' }).matches.map((m) => m.song.id)).toEqual(['a'])
})

it('repairs keys and tempos that were saved as the artist, the title or a note', () => {
  const songs = [song('a', 'Dance', { artist: '-  - (C majeur),  -  - 95 BPM' }), song('b', 'Rosa (F majeur), 118 BPM'), song('c', 'Sun'), song('d', 'Maroon', { artist: 'Level 42' })]
  const items = [line('1', 'Dance', { song_id: 'a' }), line('2', 'Rosa', { song_id: 'b' }), line('3', 'Sun', { song_id: 'c', performance_notes: '(Db majeur), 94 BPM, capo 1' }), line('4', 'Maroon', { song_id: 'd', performance_notes: 'slow' })]
  const found = findMatches(songs, items, lists)
  expect(found.matches.map((m) => m.changes)).toEqual([{ artist: null, musical_key: 'C', bpm: 95 }, { title: 'Rosa', musical_key: 'F', bpm: 118 }, { musical_key: 'Db', bpm: 94 }])
  expect(found.matches[2].items).toEqual([{ id: '3', changes: { performance_notes: 'capo 1' } }])
  const after = apply(songs, items, found)
  expect(findMatches(after.songs, after.items, lists).matches).toEqual([])
})

it('joins a song that is there twice, but not songs of different artists', () => {
  const songs = [song('a', 'Rain Song', { musical_key: 'B', bpm: 170 }), song('b', 'Rainsong', { lyrics: 'words' }), song('c', 'Hello', { artist: 'One' }), song('d', 'Hello', { artist: 'Two', lyrics: 'x' })]
  const items = [line('1', 'Rain Song', { song_id: 'a' }), line('2', 'Hello', { song_id: 'c' }), line('3', 'Hello')]
  const found = findMatches(songs, items, lists)
  expect(found.matches).toHaveLength(1)
  expect(found.matches[0]).toMatchObject({ song: { id: 'b' }, changes: { musical_key: 'B', bpm: 170 }, items: [{ id: '1', changes: { song_id: 'b', song_title: 'Rainsong' } }], doubles: [{ id: 'a' }] })
  const after = apply(songs, items, found)
  expect(findMatches(after.songs, after.items, lists).matches).toEqual([])
})
