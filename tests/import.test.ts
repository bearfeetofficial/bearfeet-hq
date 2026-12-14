import { describe, expect, it } from 'vitest'
import type { Setlist, Song } from '../src/lib/types'
import { tabTexts } from '../src/utils/docTabs'
import { cleanText, findFacts, nameToSong, parseSetlist, planImport, pullFacts, recordingLabel, splitRecording, suggest, titleKey } from '../src/utils/songImport'

const DOC = 'application/vnd.google-apps.document'
const song = (title: string, extra: Partial<Song> = {}): Song => ({ id: `id-${title}`, title, artist: null, musical_key: null, bpm: null, duration_seconds: null, structure: null, lyrics: null, recordings: [], doc_url: null, notes: null, is_cover: null, ...extra })

it('recognises the same song in different file names', () => {
  for (const n of ['Jolene', 'jolene (live).mp3', 'Jolène - chords.docx', 'JOLENE lyrics v2.pdf']) expect(titleKey(n)).toBe('jolene')
  expect(titleKey('Song 2')).toBe('song2')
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
      [null, null, 'skip'], ['jolene', null, 'song'], ['home', '(capo 2)', 'song'], ['99redballoons', null, 'song'], ['home', null, 'song'], [null, null, 'text'], [null, null, 'song'],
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
  expect(plan.create[0]).toMatchObject({ artist: 'Dolly Parton', musical_key: 'Am', recordings: [{ label: '', url: 'https://drive.google.com/file/d/a1/view' }], doc_url: 'https://docs.google.com/document/d/d1/edit' })
  expect(plan.create[1]).toMatchObject({ lyrics: null, doc_url: 'https://drive.google.com/file/d/p1/view' })
  expect(plan.update).toEqual([{ id: 'id-Home', changes: { doc_url: 'https://docs.google.com/document/d/d2/edit', recordings: [{ label: 'live', url: 'https://drive.google.com/file/d/a2/view' }] } }])
  expect(plan.setlists[0].items.map((i) => [i.song_title, i.song_id === null])).toEqual([['Jolene', false], ['Home', false], ['Wals', false], ['Pauze', true], ['Nieuw lied', false]])
  expect(planImport(docs, sounds, library, [{ id: 's', title: 'zomer', notes: null } as Setlist]).setlists).toEqual([])
})

describe('keys and tempos in setlists', () => {
  // Laid out with tabs, as many documents are
  const text = '\t•\tIntro \n\t•\tDance it off \t\t\t(C majeur), \t\t95 BPM\n\t•\tOvergang Man\n\t•\tMan In Green \t\t(F majeur),\t \t75 BPM\n* Overgang Rainsong => andere micro\n* Rain Song\t\t(B majeur), \t170 BPM\n* Young & Old\t\t(B mineur), \t196 BPM\n* Overgang + Babbeltje (tot ziens)\n* Tot Ziens\t(Db Majeur), 94 BPM'
  const list = { id: 'l', name: 'Album release', mimeType: DOC }

  it('reads them, also without knowing any of the songs', () => {
    const { docs, sounds } = suggest([list], new Map([['l', text]]), [])
    expect(docs[0].use).toBe('setlist')
    const plan = planImport(docs, sounds, [], [])
    expect(plan.create.map((s) => [s.title, s.musical_key, s.bpm])).toEqual([['Dance it off', 'C', 95], ['Man In Green', 'F', 75], ['Rain Song', 'B', 170], ['Young & Old', 'Bm', 196], ['Tot Ziens', 'Db', 94]])
    expect(plan.setlists[0].items.filter((i) => !i.song_id).map((i) => i.song_title)).toEqual(['Intro', 'Overgang Man', 'Overgang Rainsong => andere micro', 'Overgang + Babbeltje (tot ziens)'])
    expect(plan.setlists[0].items.every((i) => !i.performance_notes)).toBe(true)
  })

  it('fills in songs, keeps what they have, and notes what differs', () => {
    const library = [song('Man in green'), song('Rainsong', { musical_key: 'A', bpm: 170 })]
    const files = [{ id: 'w', name: 'Young and Old - lyrics', mimeType: DOC }, list]
    const { docs, sounds } = suggest(files, new Map([['w', 'just words'], ['l', text]]), library)
    const plan = planImport(docs, sounds, library, [])
    expect(plan.create.find((s) => s.title === 'Young and Old')).toMatchObject({ musical_key: 'Bm', bpm: 196, lyrics: 'just words' })
    expect(plan.update).toEqual([{ id: 'id-Man in green', changes: { musical_key: 'F', bpm: 75 } }])
    expect(plan.setlists[0].items.find((i) => i.song_title === 'Rainsong')).toMatchObject({ musical_key: 'A', performance_notes: 'In B' })
    // Chosen again later: no second setlist or new songs, only what was missing
    const again = planImport(docs.filter((d) => d.file.id === 'l'), [], library, [{ id: 's', title: 'Album release', notes: null } as Setlist])
    expect([again.create, again.setlists, again.update.length]).toEqual([[], [], 1])
  })

  it('reads other ways to write them, and leaves titles alone', () => {
    const read = (line: string, hasTitle = true) => { const f = pullFacts(line, hasTitle); return [f.rest, f.musical_key, f.bpm] }
    expect(read('Jolene - Am - 110')).toEqual(['Jolene', 'Am', 110])
    expect(read('Jolene Am 110 bpm')).toEqual(['Jolene', 'Am', 110])
    expect(read('Jolene (110 bpm, F#m, capo 2)')).toEqual(['Jolene (capo 2)', 'F#m', 110])
    expect(read('Jolene | Dolly Parton | Key: Bb')).toEqual(['Jolene - Dolly Parton', 'Bb', null])
    for (const t of ['Summer of 69', 'Vitamin C', '22', 'Symphony in C', 'Home (capo 2)', 'A Day in the Life']) expect(read(t)).toEqual([t, null, null])
    expect(read('(capo 2)', false)).toEqual(['(capo 2)', null, null])
  })

  it('reads tables, from a spreadsheet and from a document', () => {
    expect(parseSetlist('Nr,Title,Key,BPM\n1,Jolene,Am,110\n2,Nieuw,G,90', 'x', [song('Jolene')], true).slice(1).map((l) => [l.title, l.musical_key, l.bpm])).toEqual([['Jolene', 'Am', 110], ['Nieuw', 'G', 90]])
    const lines = parseSetlist('Title\nKey\nBPM\nJolene\nAm\n110\nNieuw\nG\n90', 'x', [song('Jolene')])
    expect(lines.filter((l) => l.use === 'song').map((l) => [l.title, l.musical_key, l.bpm])).toEqual([['Jolene', 'Am', 110], ['Nieuw', 'G', 90]])
  })
})

describe('documents with tabs', () => {
  const p = (content: string) => ({ paragraph: { elements: [{ textRun: { content } }] } })
  it('reads every tab, also tabs in tabs and tables', () => {
    const cell = (text: string) => ({ content: [p(text + '\n')] })
    expect(tabTexts([
      { tabProperties: { tabId: 't.0', title: 'Final' }, documentTab: { body: { content: [{}, p('Jolene\t(Am)\n'), p('Home\u000bagain\n')] } }, childTabs: [{ tabProperties: { tabId: 't.1', title: 'Draft' }, documentTab: { body: { content: [{ table: { tableRows: [{ tableCells: [cell('Jolene'), cell('Am'), cell('110')] }] } }] } } }] },
      { tabProperties: { tabId: 't.2', title: 'Empty' }, documentTab: { body: { content: [p('\n')] } } },
    ])).toEqual([{ id: 't.0', title: 'Final', text: 'Jolene\t(Am)\nHome\nagain\n' }, { id: 't.1', title: 'Draft', text: 'Jolene\tAm\t110\n' }])
  })
  it('uses only the first tab, until you choose more', () => {
    const tab = (id: string, title: string, first = false) => ({ id: `d#${id}`, name: first ? 'Release' : `Release - ${title}`, mimeType: DOC, tab: { title, document: 'Release', first } })
    const files = [tab('t.0', 'Final', true), tab('t.1', 'Old idea'), tab('t.2', 'Rosa')]
    const { docs } = suggest(files, new Map([['d#t.0', 'One (C), 90 BPM\nTwo (D), 91 BPM\nThree (E), 92 BPM'], ['d#t.1', 'One (C), 90 BPM\nTwo (D), 91 BPM\nFour (E), 92 BPM'], ['d#t.2', 'some lyrics']]), [])
    expect(docs.map((d) => [d.use, d.kind, d.title])).toEqual([['setlist', 'setlist', 'Release'], ['skip', 'setlist', 'Release - Old idea'], ['skip', 'song', 'Rosa']])
    expect(planImport(docs, [], [], [])).toMatchObject({ create: [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }], setlists: [{ title: 'Release' }] })
    const all = planImport(docs.map((d) => ({ ...d, use: d.kind })), [], [], [])
    expect(all.setlists.map((s) => s.title)).toEqual(['Release', 'Release - Old idea'])
    expect(all.create.find((s) => s.title === 'Rosa')?.doc_url).toBe('https://docs.google.com/document/d/d/edit?tab=t.2')
  })
})

describe('several recordings of a song', () => {
  const songs = [song('Big Yellow Taxi', { artist: 'Joni Mitchell' }), song('Home'), song('Live Forever')]
  it('finds the song and what the recording is', () => {
    const read = (name: string) => { const r = splitRecording(name, songs); return [r.title, r.label, r.known] }
    expect(read('Big Yellow Taxi.mp3')).toEqual(['Big Yellow Taxi', '', true])
    expect(read('Big Yellow Taxi (no drums).mp3')).toEqual(['Big Yellow Taxi', 'no drums', true])
    expect(read('big_yellow_taxi_bass_stem.wav')).toEqual(['Big Yellow Taxi', 'bass stem', true])
    expect(read('02 - Joni Mitchell - Big Yellow Taxi - zonder drums.mp3')).toEqual(['Big Yellow Taxi', 'zonder drums', true])
    expect(read('Drums - Home.wav')).toEqual(['Home', 'Drums', true])
    expect(read('Live Forever live.mp3')).toEqual(['Live Forever', 'live', true])
    expect(read('Home Sweet Home.mp3')).toEqual(['Home Sweet Home', '', false])
    expect(read('Zomer - vocals.mp3')).toEqual(['Zomer', 'vocals', false])
    expect(read('Drums.wav')).toEqual(['Drums', 'Drums', false])
    expect(recordingLabel('Drums.wav', songs[1])).toBe('Drums')
    expect(recordingLabel('Home (demo).mp3', songs[1])).toBe('demo')
  })
  it('adds them all, next to what is there, and never twice', () => {
    const old = { label: 'Album', url: 'https://drive.google.com/open?id=aaaaaaaaaaaa' }
    const library = [song('Home', { recordings: [old] })]
    const files = [['aaaaaaaaaaaa', 'Home.mp3'], ['bbbbbbbbbbbb', 'Home - no drums.mp3'], ['cccccccccccc', 'Zomer - bass.wav'], ['dddddddddddd', 'Zomer - drums.wav']].map(([id, name]) => ({ id, name, mimeType: 'audio/mpeg' }))
    const { docs, sounds } = suggest(files, new Map(), library)
    const plan = planImport(docs, sounds, library, [])
    expect(plan.update).toEqual([{ id: 'id-Home', changes: { recordings: [old, { label: 'no drums', url: 'https://drive.google.com/file/d/bbbbbbbbbbbb/view' }] } }])
    expect(plan.create.map((s) => [s.title, s.recordings.map((r) => r.label)])).toEqual([['Zomer', ['bass', 'drums']]])
  })
})
