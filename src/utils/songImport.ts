import type { DriveFile } from '../lib/driveApi'
import type { Setlist, SetlistItem, Song } from '../lib/types'
import { parseDuration } from './format'
import { parseSongs } from './setlist'

type Facts = Pick<Song, 'artist' | 'musical_key' | 'bpm' | 'duration_seconds' | 'structure'>
type Titled = { title: string; artist: string | null }

const EXTENSION = /\.(docx?|pdf|txt|odt|rtf|csv|xlsx?|mp3|m4a|wav|aac|ogg|flac|aiff?|mp4|mov)$/i
const NOISE = /^(lyrics?|chords?|tekst|songtekst|akkoorden|accoorden|paroles|accords|tabs?|demo|live|final|master|mix|opname|recording|versie|version|v\d+)$/

const words = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ'’]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** The same for "Jolene", "jolene (live).mp3" and "Jolene - chords", to see which files belong together. */
export function titleKey(title: string): string {
  const all = words(title.replace(EXTENSION, ''))
  let end = all.length
  while (end > 1 && NOISE.test(all[end - 1])) end--
  return all.slice(0, end).join(' ')
}

/** "03. Jolene - Dolly Parton (chords).docx" → Jolene, Dolly Parton */
export function nameToSong(name: string): Titled {
  const clean = name
    .replace(EXTENSION, '')
    .replace(/_/g, ' ')
    .replace(/^\s*\d{1,2}\s*[-–.)]\s*/, '')
    .replace(/(?:\s*[-–]\s*|\s+)?[([]?\b(?:lyrics?|chords?|songtekst|tekst|akkoorden|paroles|accords)\b(?:\s*(?:and|en|et|&|\+)\s*(?:lyrics?|chords?|songtekst|tekst|akkoorden|paroles|accords)\b)?[)\]]?\s*$/i, '')
  return parseSongs(clean)[0] ?? { title: name.replace(EXTENSION, '').trim() || name, artist: null }
}

/** Google adds the comments on a document to the text: "word[a]" and, at the end, "[a]the comment". */
export function cleanText(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim().split('\n')
  let start = lines.length
  while (start > 0 && /^\[[a-z]{1,2}\]\S/.test(lines[start - 1])) start--
  const marks = lines.slice(start).map((l) => l.slice(0, l.indexOf(']') + 1))
  const body = lines.slice(0, start).join('\n')
  if (marks[0] !== '[a]' || !marks.every((mark) => body.includes(mark))) return lines.join('\n')
  return marks.reduce((t, mark) => t.replaceAll(mark, ''), body).trim()
}

/** Only what is written down with a label, such as "Key: G" or "120 bpm". Nothing is guessed. */
export function findFacts(text: string): Facts {
  const top = text.split('\n').slice(0, 25).join('\n')
  const key = top.match(/\b(?:[Kk]ey|KEY|[Tt]oonaard|[Tt]oonsoort|[Tt]onalité)\s*[:=]\s*([A-G](?:#|b|♯|♭)?)\s*(minor|min|mineur|klein|major|maj|majeur|groot|m)?(?![\p{L}\p{N}])/u)
  const bpm = Number((top.match(/\b(?:bpm|tempo)\s*[:=]?\s*(\d{2,3})\b/i) ?? top.match(/\b(\d{2,3})\s*bpm\b/i))?.[1])
  const line = (label: string) => top.match(new RegExp(`^\\s*(?:${label})\\s*[:=][ \\t]*(\\S.*)$`, 'im'))?.[1].trim() ?? null
  return {
    artist: line('artist|artiest|artiste'),
    musical_key: key ? key[1].replace('♯', '#').replace('♭', 'b') + (/^(m|min|minor|mineur|klein)$/.test(key[2] ?? '') ? 'm' : '') : null,
    bpm: bpm >= 30 && bpm <= 300 ? bpm : null,
    duration_seconds: parseDuration(top.match(/\b(?:duration|length|duur|lengte|durée)\s*[:=]\s*(\d{1,2}:\d{2})\b/i)?.[1] ?? ''),
    structure: line('structure|structuur'),
  }
}

export const isSound = (f: DriveFile) => /^(audio|video)\//.test(f.mimeType)
export const isDocument = (f: DriveFile) =>
  /^text\/|^application\/(pdf|msword|rtf|vnd\.google-apps\.(document|spreadsheet)|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|vnd\.oasis\.opendocument\.text)$/.test(f.mimeType)

export const fileLink = (f: DriveFile) =>
  f.mimeType === 'application/vnd.google-apps.document' ? `https://docs.google.com/document/d/${f.id}/edit`
  : f.mimeType === 'application/vnd.google-apps.spreadsheet' ? `https://docs.google.com/spreadsheets/d/${f.id}/edit`
  : `https://drive.google.com/file/d/${f.id}/view`

export interface SetlistLine {
  text: string
  /** The known song at the start of the line */
  key: string | null
  /** What follows the title, such as "(capo 2)" */
  notes: string | null
  use: 'song' | 'text' | 'skip'
}

const BREAK = /^\W*(pauze|break|pause|entracte|encore|bis(nummers?)?|toegift|set\s*\d+|(1st|2nd|3rd|first|second|third|1e|2e|3e|eerste|tweede|derde)\s+set|deel\s*\d+|part\s*\d+)\b.{0,15}$/i
const HEADER = /^\W*(setlist|set\s+list|songs?|title|titel|titre|nr|#)\b|\b\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?\b|\b20\d\d\b/i

/** The cells of one line of a spreadsheet. */
const cells = (row: string) => [...row.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2] ?? '').trim())

export function parseSetlist(text: string, name: string, songs: Titled[], csv = false): SetlistLine[] {
  const artists = new Map(songs.map((s) => [titleKey(s.title), s.artist]))
  return text.split('\n').flatMap((raw): SetlistLine[] => {
    // In a spreadsheet the title is the first cell that isn't a number
    const line = (csv ? cells(raw).find((c) => /\p{L}/u.test(c)) ?? '' : raw).replace(/^\s*(\d+\s*[.):-]|\d+\s(?=\s*\p{L})|[-*•●○])\s*/u, '').trim()
    if (!/\p{L}|\p{N}/u.test(line)) return []
    const tokens = line.split(/\s+/)
    const whole = raw.trim().split(/\s+/)
    // The whole line first: "99 Red Balloons" doesn't start with a line number
    for (const parts of csv ? [tokens] : [whole, tokens]) {
      for (let n = parts.length; n > 0; n--) {
        const key = titleKey(parts.slice(0, n).join(' '))
        if (!artists.has(key)) continue
        const after = parts.slice(n).join(' ')
        // "Home Sweet Home" isn't the song "Home", but "Home (capo 2)", "Home, slow" and "Home Am" are
        if (after && !/^(?:[^\p{L}]|[A-G][#b♯♭]?m?(?:\s|$)|capo\b)/u.test(after) && !/[^\p{L}\p{N})?!.'’]$/u.test(parts[n - 1])) continue
        const rest = after.replace(/^[\s\-–—|·,:]+/, '').trim()
        return [{ text: line, key, notes: rest && titleKey(rest) !== titleKey(artists.get(key) ?? '') ? rest : null, use: 'song' }]
      }
    }
    if (BREAK.test(line)) return [{ text: line, key: null, notes: null, use: 'text' }]
    const header = HEADER.test(line) || titleKey(line) === titleKey(name)
    return [{ text: line, key: null, notes: null, use: header ? 'skip' : 'song' }]
  })
}

/** A setlist by its name, or because at least half of its (3 or more) lines are songs we know. */
export function looksLikeSetlist(text: string, name: string, songs: Titled[], csv = false): boolean {
  if (/set\s*-?list|playlist|repertoire|songlist|song list/i.test(name) || csv) return true
  const lines = parseSetlist(text, name, songs)
  // Different songs: a chorus can repeat the title of the song itself
  return new Set(lines.flatMap((l) => l.key ?? [])).size >= Math.max(3, lines.length / 2)
}

export interface ImportDoc extends Facts {
  file: DriveFile
  use: 'song' | 'setlist' | 'skip'
  title: string
  /** Null when the text can't be read, e.g. of a PDF: then only the link is kept */
  text: string | null
  /** Choices that differ from what the app suggests, per line of a setlist */
  lineUse: Record<number, SetlistLine['use']>
}
export interface ImportSound extends Titled {
  file: DriveFile
  /** '' to leave it out, 'new', 'doc:<file id>' or 'song:<song id>' */
  target: string
}

export const isCsv = (f: DriveFile) => f.mimeType === 'text/csv' || f.mimeType === 'application/vnd.google-apps.spreadsheet'

/** What the checking screen starts with. `texts` holds the text per file id. */
export function suggest(files: DriveFile[], texts: Map<string, string | null>, library: Song[]): { docs: ImportDoc[]; sounds: ImportSound[] } {
  const documents = files.filter(isDocument)
  const named: Titled[] = [...library, ...documents.map((f) => nameToSong(f.name))]
  const seen = new Set<string>()
  const docs = documents.map((file): ImportDoc => {
    const raw = texts.get(file.id) ?? null
    const text = raw === null ? null : cleanText(raw)
    const facts = findFacts(text ?? '')
    if (text !== null && looksLikeSetlist(text, file.name, named.filter((s) => s.title !== nameToSong(file.name).title), isCsv(file)))
      return { ...facts, file, use: 'setlist', title: file.name.replace(EXTENSION, ''), text, lineUse: {} }
    const { title, artist } = nameToSong(file.name)
    const double = seen.has(titleKey(title))
    seen.add(titleKey(title))
    return { ...facts, file, use: double ? 'skip' : 'song', title, artist: facts.artist ?? artist, text, lineUse: {} }
  })
  const taken = new Set<string>()
  const sounds = files.filter(isSound).map((file): ImportSound => {
    const { title, artist } = nameToSong(file.name)
    // "Dolly Parton - Jolene.mp3" is Jolene too
    const find = <T extends Titled>(list: T[]) => list.find((s) => titleKey(s.title) === titleKey(title)) ?? list.find((s) => artist && titleKey(s.title) === titleKey(artist))
    const doc = find(docs.filter((d) => d.use === 'song'))
    const song = find(library)
    const target = doc ? `doc:${doc.file.id}` : song ? `song:${song.id}` : 'new'
    const id = target === 'new' ? titleKey(title) : target
    const double = taken.has(id)
    taken.add(id)
    return { file, title, artist, target: double ? '' : target }
  })
  return { docs, sounds }
}

/** Songs that setlist lines can point to: the library and everything in this import. */
export const knownSongs = (docs: ImportDoc[], sounds: ImportSound[], library: Song[]): Titled[] =>
  [...docs.filter((d) => d.use === 'song'), ...sounds.filter((s) => s.target === 'new'), ...library]

export const setlistLines = (doc: ImportDoc, known: Titled[]) =>
  parseSetlist(doc.text ?? '', doc.title, known, isCsv(doc.file)).map((l, i) => ({ ...l, use: doc.lineUse[i] ?? l.use }))

type Item = Pick<SetlistItem, 'song_id' | 'song_title' | 'musical_key' | 'bpm' | 'duration_seconds' | 'performance_notes'>
export interface ImportPlan {
  create: Song[]
  update: { id: string; changes: Partial<Song> }[]
  setlists: { title: string; items: Item[] }[]
}

/** What to save. Songs that exist only get what they don't have yet: nothing is ever replaced. */
export function planImport(docs: ImportDoc[], sounds: ImportSound[], library: Song[], setlists: Setlist[]): ImportPlan {
  const songs = new Map<string, { song: Song; isNew: boolean; changes: Partial<Song> }>()
  for (const song of library) if (!songs.has(titleKey(song.title))) songs.set(titleKey(song.title), { song, isNew: false, changes: {} })
  const find = ({ title, artist }: Titled) => {
    const key = titleKey(title)
    let entry = songs.get(key)
    if (!entry) {
      const song: Song = { id: crypto.randomUUID(), title: title.trim(), artist, musical_key: null, bpm: null, duration_seconds: null, structure: null, lyrics: null, audio_url: null, doc_url: null, notes: null }
      songs.set(key, (entry = { song, isNew: true, changes: {} }))
    }
    return entry
  }
  const fill = (entry: ReturnType<typeof find>, values: Partial<Song>) => {
    for (const [field, value] of Object.entries(values) as [keyof Song, never][])
      if (value && !entry.song[field] && !entry.changes[field]) entry.changes[field] = value
  }

  const used = new Set<string>()
  for (const d of docs) {
    if (d.use !== 'song' || !d.title.trim() || used.has(titleKey(d.title))) continue
    used.add(titleKey(d.title))
    fill(find(d), { artist: d.artist, musical_key: d.musical_key, bpm: d.bpm, duration_seconds: d.duration_seconds, structure: d.structure, lyrics: d.text, doc_url: fileLink(d.file) })
  }
  for (const s of sounds) {
    const [kind, id] = s.target.split(':')
    const target = kind === 'new' ? s : kind === 'doc' ? docs.find((d) => d.file.id === id && d.use === 'song') : library.find((x) => x.id === id)
    if (target?.title.trim()) fill(find(target), { artist: target.artist, audio_url: fileLink(s.file) })
  }

  const known = knownSongs(docs, sounds, library)
  const titles = new Set(setlists.map((s) => s.title.trim().toLowerCase()))
  const lists: { title: string; lines: { entry?: ReturnType<typeof find>; text: string; notes: string | null }[] }[] = []
  for (const d of docs) {
    const title = d.title.trim()
    if (d.use !== 'setlist' || !title || titles.has(title.toLowerCase())) continue
    titles.add(title.toLowerCase())
    const lines = setlistLines(d, known).filter((l) => l.use !== 'skip')
    lists.push({ title, lines: lines.map((l) => ({ text: l.text, notes: l.notes, entry: l.use === 'song' ? (l.key && songs.get(l.key)) || find(parseSongs(l.text)[0] ?? { title: l.text, artist: null }) : undefined })) })
  }
  const all = [...songs.values()]
  return {
    create: all.filter((e) => e.isNew).map((e) => ({ ...e.song, ...e.changes })),
    update: all.filter((e) => !e.isNew && Object.keys(e.changes).length).map((e) => ({ id: e.song.id, changes: e.changes })),
    setlists: lists.filter((l) => l.lines.length).map((l) => ({
      title: l.title,
      items: l.lines.map(({ entry, text, notes }) => {
        const s = entry && { ...entry.song, ...entry.changes }
        return { song_id: s?.id ?? null, song_title: s?.title ?? text, musical_key: s?.musical_key ?? null, bpm: s?.bpm ?? null, duration_seconds: s?.duration_seconds ?? null, performance_notes: s ? notes : null }
      }),
    })),
  }
}
