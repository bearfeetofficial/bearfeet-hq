import { describe, expect, it } from 'vitest'
import type { Setlist, Song } from '../src/lib/types'
import { cleanText, findFacts, nameToSong, parseSetlist, planImport, suggest, titleKey } from '../src/utils/songImport'

const DOC = 'application/vnd.google-apps.document'
const song = (title: string, extra: Partial<Song> = {}): Song => ({ id: `id-${title}`, title, artist: null, musical_key: null, bpm: null, duration_seconds: null, structure: null, lyrics: null, audio_url: null, doc_url: null, notes: null, ...extra })

it('recognises the same song in different file names', () => {
  for (const n of ['Jolene', 'jolene (live).mp3', 'Jolène - chords.docx', 'JOLENE lyrics v2.pdf']) expect(titleKey(n)).toBe('jolene')
  expect(titleKey('Song 2')).toBe('song 2')
  expect(nameToSong('03. Jolene - Dolly Parton (chords).docx')).toEqual({ title: 'Jolene', artist: 'Dolly Parton' })
  expect(nameToSong('Ons_lied lyrics & chords')).toEqual({ title: 'Ons lied', artist: null })
  expect(nameToSong('99 Red Balloons')).toEqual({ title: '99 Red Balloons', artist: null })
  expect(nameToSong('Lyrics')).toEqual({ title: 'Lyrics', artist: null })
})

it('only reads details that have a label', () => {
  expect(findFacts('Artiest: Dolly Parton\nToonaard: C# mineur | Tempo: 110\nDuur: 2:41\nStructuur: Intro, strofe')).toEqual({ artist: 'Dolly Parton', musical_key: 'C#m', bpm: 110, duration_seconds: 161, structure: 'Intro, strofe' })
  expect(findFacts('Key: Bb\n120 bpm')).toMatchObject({ musical_key: 'Bb', bpm: 120 })
  expect(findFacts('Key: Different every night\nAm  C\nThe key to my heart\nArtist:\nnot this')).toEqual({ artist: null, musical_key: null, bpm: null, duration_seconds: null, structure: null })
})

it('keeps the text as written, without the comments Google adds', () => {
  expect(cleanText('\uFEFFAm      F\r\nMijn tekst[a]  \r\n\r\n[Am]Nog iets[b]\r\n[a]private\r\n[b]gossip')).toBe('Am      F\nMijn tekst\n\n[Am]Nog iets')
  expect(cleanText('Intro\n[a]capella')).toBe('Intro\n[a]capella')
  expect(cleanText('[Am]Hey\n[G]you')).toBe('[Am]Hey\n[G]you')
})

describe('setlists', () => {
  const known = [song('Jolene', { artist: 'Dolly Parton' }), song('Home'), song('99 Red Balloons')]
  it('finds songs, notes, breaks and headers', () => {
    const lines = parseSetlist('Setlist Gent 12/5\n1. Jolene - Dolly Parton\n2) Home (capo 2)\n99 Red Balloons\n3 Home Am\nPauze\nHome Sweet Home', 'Gent', known)
    expect(lines.map((l) => [l.key, l.notes, l.use])).toEqual([
      [null, null, 'skip'], ['jolene', null, 'song'], ['home', '(capo 2)', 'song'], ['99 red balloons', null, 'song'], ['home', 'Am', 'song'], [null, null, 'text'], [null, null, 'song'],
    ])
  })
  it('reads the first text column of a spreadsheet', () => {
    expect(parseSetlist('1,"Jolene",G\n2,"Hello, you",A\n,,', 'x', known, true).map((l) => [l.text, l.key])).toEqual([['Jolene', 'jolene'], ['Hello, you', null]])
  })
})

it('plans an import without replacing anything', () => {
  const library = [song('Home', { lyrics: 'ours', musical_key: 'C' })]
  const files = [
    { id: 'd1', name: 'Jolene - Dolly Parton', mimeType: DOC },
    { id: 'd2', name: 'Home chords', mimeType: DOC },
    { id: 'd3', name: 'Zomer', mimeType: DOC },
    { id: 'd4', name: 'Jolene lyrics', mimeType: DOC },
    { id: 'p1', name: 'Wals.pdf', mimeType: 'application/pdf' },
    { id: 'a1', name: 'Dolly Parton - Jolene.mp3', mimeType: 'audio/mpeg' },
    { id: 'a2', name: 'home live.m4a', mimeType: 'audio/x-m4a' },
    { id: 'a3', name: 'Los idee.mp3', mimeType: 'audio/mpeg' },
    { id: 'x', name: 'photo.jpg', mimeType: 'image/jpeg' },
  ]
  const texts = new Map<string, string | null>([['d1', 'Key: Am\nJolene\nJolene\nJolene'], ['d2', 'Key: D\ntheirs'], ['d3', 'Jolene\nHome\nWals\nPauze\nNieuw lied'], ['d4', 'other'], ['p1', null]])
  const { docs, sounds } = suggest(files, texts, library)
  expect(docs.map((d) => d.use)).toEqual(['song', 'song', 'setlist', 'skip', 'song'])
  expect(sounds.map((s) => s.target)).toEqual(['doc:d1', 'doc:d2', 'new'])

  const plan = planImport(docs, sounds, library, [])
  expect(plan.create.map((s) => s.title)).toEqual(['Jolene', 'Wals', 'Los idee', 'Nieuw lied'])
  expect(plan.create[0]).toMatchObject({ artist: 'Dolly Parton', musical_key: 'Am', audio_url: 'https://drive.google.com/file/d/a1/view', doc_url: 'https://docs.google.com/document/d/d1/edit' })
  expect(plan.create[1]).toMatchObject({ lyrics: null, doc_url: 'https://drive.google.com/file/d/p1/view' })
  expect(plan.update).toEqual([{ id: 'id-Home', changes: { doc_url: 'https://docs.google.com/document/d/d2/edit', audio_url: 'https://drive.google.com/file/d/a2/view' } }])
  expect(plan.setlists[0].items.map((i) => [i.song_title, i.song_id === null])).toEqual([['Jolene', false], ['Home', false], ['Wals', false], ['Pauze', true], ['Nieuw lied', false]])
  expect(planImport(docs, sounds, library, [{ id: 's', title: 'zomer', notes: null } as Setlist]).setlists).toEqual([])
})
