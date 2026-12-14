import type { DriveFile } from '../lib/driveApi'
import type { Setlist, SetlistItem, Song } from '../lib/types'
import { parseDuration } from './format'
import { addRecordings } from './recordings'
import { parseSongs } from './setlist'

type Facts = Pick<Song, 'artist' | 'musical_key' | 'bpm' | 'duration_seconds' | 'structure'>
type Titled = { title: string; artist: string | null }

const EXTENSION = /\.(docx?|pdf|txt|odt|rtf|csv|xlsx?|mp3|m4a|wav|aac|ogg|flac|aiff?|mp4|mov)$/i
const NOISE = /^(lyrics?|chords?|tekst|songtekst|akkoorden|accoorden|paroles|accords|tabs?|demo|live|final|master|mix|opname|recording|versie|version|v\d+)$/

const words = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ'’]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** The same for "Train Song", "trainsong (live).mp3" and "Train song - chords", to see which files belong together. */
export function titleKey(title: string): string {
  const all = words(title.replace(EXTENSION, ''))
  let end = all.length
  while (end > 1 && NOISE.test(all[end - 1])) end--
  const kept = all.slice(0, end)
  // "Wild & Free" is "Wild and Free"
  return kept.filter((w, i) => w !== 'and' || !i || i === end - 1).join('')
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

// What a recording is, next to the name of its song: "Jolene - no drums", "Jolene_bass stem"
const PART = /^(drums?|bass|bas|vocals?|vox|voc|zang|stem(s|men)?|lead|backings?|bv|gitaar|guitars?|gtr|acoustic|electric|akoestisch|elektrisch|keys|keyboards?|piano|synth|strings|strijkers|viool|violin|cello|brass|blazers|sax|trumpet|trompet|percussion|perc|click|clicktrack|metronome|instrumental|instrumentaal|karaoke|playback|track|mix|master|rough|live|demo|rehearsal|repetitie|take|batterie|basse|voix|guitare)$/
const LINK = /^(no|without|with|zonder|met|only|alleen|solo|minus|sans|avec|and|en|et|full|band|version|versie|v?\d+|alt)$/
const isPart = (text: string) => {
  const all = words(text)
  return all.some((w) => PART.test(w)) && all.every((w) => PART.test(w) || LINK.test(w))
}
const CUT = /\s+[-–—]\s+|\s*[()[\]]\s*/
const bare = (name: string) => name.replace(EXTENSION, '').replace(/_/g, ' ').replace(/^\s*\d{1,2}\s*[-–.)]\s*/, '').trim()

/** "Big Yellow Taxi (no drums).mp3" → Big Yellow Taxi, "no drums". Knowing the songs helps. */
export function splitRecording(name: string, songs: Titled[]): Titled & { label: string; known: boolean } {
  const clean = bare(name)
  const pieces = clean.split(CUT).filter((p) => p.trim())
  const label = (rest: string[], artist: string | null) => rest.filter((p) => !artist || titleKey(p) !== titleKey(artist)).join(', ')
  const byKey = new Map(songs.map((s) => [titleKey(s.title), s]))
  // "Jolene - bass", "Dolly Parton - Jolene"
  const at = pieces.findIndex((p) => byKey.has(words(p).join('')) || byKey.has(titleKey(p)))
  if (at >= 0) {
    const song = byKey.get(words(pieces[at]).join('')) ?? byKey.get(titleKey(pieces[at]))!
    // "Jolene live" is found as "Jolene": what was left out is the label
    const extra = pieces[at].split(/\s+/)
    let n = extra.length
    while (n > 1 && titleKey(extra.slice(0, n - 1).join(' ')) === titleKey(song.title)) n--
    const rest = titleKey(extra.slice(0, n).join(' ')) === titleKey(song.title) ? extra.slice(n).join(' ') : ''
    return { title: song.title, artist: song.artist, label: label([...(rest ? [rest] : []), ...pieces.filter((_, i) => i !== at)], song.artist), known: true }
  }
  // "Jolene no drums"
  const all = clean.split(/\s+/)
  for (let n = all.length - 1; n > 0; n--) {
    const song = byKey.get(titleKey(all.slice(0, n).join(' ')))
    if (song && isPart(all.slice(n).join(' '))) return { title: song.title, artist: song.artist, label: all.slice(n).join(' '), known: true }
  }
  const parts = pieces.filter(isPart)
  const others = pieces.filter((p) => !isPart(p))
  if (!others.length) return { title: clean, artist: null, label: clean, known: false }
  return { ...nameToSong(parts.length ? others.join(' - ') : name), label: parts.join(', '), known: false }
}

/** The name for a recording that was chosen for this song. */
export function recordingLabel(name: string, song: Titled): string {
  const { label, known } = splitRecording(name, [song])
  return known ? label : bare(name)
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

const KEY = '([A-G][#b♯♭]?)\\s*(?:(m|[Mm]in(?:or|eur)?|[Kk]lein)|[Mm]aj(?:or|eur)?|[Gg]root)?(?![\\p{L}\\p{N}#♯♭])'
const EDGE = '[|,;()\\[\\]·•–—]'
const BEFORE = `(^\\s*|${EDGE}\\s*|\\s[-/]\\s+)`
const AFTER = `(?=\\s*(?:$|${EDGE}|\\s[-/]\\s))`
const KEY_AND_BPM = new RegExp(`(^|\\s|\\()${KEY}[\\s,]+(\\d{2,3})(?:\\s*[Bb][Pp][Mm])?(?=[\\s)]*$)`, 'u')
const KEY_LABEL = new RegExp(`()(?:[Kk]ey|KEY|[Tt]oonaard|[Tt]oonsoort|[Tt]onalité)\\s*[:=]?\\s*${KEY}`, 'u')
const KEY_ALONE = new RegExp(`${BEFORE}(?:in\\s+)?${KEY}${AFTER}`, 'u')
const BPM_LABEL = /()(?:\b(?:bpm|tempo)\s*[:=]?\s*(\d{2,3})\b|\b(\d{2,3})\s*bpm\b)/i
const BPM_ALONE = new RegExp(`${BEFORE}(\\d{2,3})${AFTER}`, 'u')

const keyName = (note: string, minor?: string) => note.replace('♯', '#').replace('♭', 'b') + (minor ? 'm' : '')

/** Takes the key and tempo out of a line of a setlist: "Lady (F majeur), 75 BPM" → F, 75 and "Lady". */
export function pullFacts(line: string, hasTitle = false) {
  let rest = line
  let musical_key: string | null = null
  let bpm: number | null = null
  const take = (pattern: RegExp, accept: (m: RegExpMatchArray) => boolean) => {
    const m = rest.match(pattern)
    // What the line starts with is the title, also when that is "22" or "A"
    if (!m || (hasTitle && !rest.slice(0, m.index! + m[1].length).trim()) || !accept(m)) return
    rest = rest.slice(0, m.index) + m[1] + rest.slice(m.index! + m[0].length)
  }
  const setKey = (m: RegExpMatchArray) => !musical_key && !!(musical_key = keyName(m[2], m[3]))
  const setBpm = (value: string) => bpm === null && +value >= 30 && +value <= 300 && !!(bpm = +value)
  take(KEY_AND_BPM, (m) => setBpm(m[4]) && setKey(m))
  take(BPM_LABEL, (m) => setBpm(m[2] ?? m[3]))
  take(KEY_LABEL, setKey)
  take(KEY_ALONE, setKey)
  take(BPM_ALONE, (m) => setBpm(m[2]))
  if (musical_key || bpm) rest = rest.replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s*[|,;](?:\s*[|,;])+\s*/g, ' | ').replace(/([([])\s*[|,;]\s*/g, '$1').replace(/\s*[|,;]\s*([)\]])/g, '$1')
  // A bracket is only taken off when its other half went with the key or tempo
  const open = rest.split('(').length - rest.split(')').length
  if (musical_key || bpm) rest = open > 0 ? rest.replace(/\(\s*$/, '') : open < 0 ? rest.replace(/^\s*\)/, '') : rest
  return { musical_key, bpm, rest: rest.replace(/^[\s\-–—|·,;:]+|[\s\-–—|·,;:]+$/g, '').replace(/\s*\|\s*/g, ' - ') }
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

/** The document, also for one of its tabs. */
export const documentId = (f: DriveFile) => f.id.split('#')[0]
/** What a tab is about is in its own name, unless that is just "Tab 2". */
const songName = (f: DriveFile) => (f.tab && !f.tab.first && !/^(tab|tabblad|onglet)\s*\d*$/i.test(f.tab.title) ? f.tab.title : f.name)

export const fileLink = (f: DriveFile) =>
  f.mimeType === 'application/vnd.google-apps.document' ? `https://docs.google.com/document/d/${documentId(f)}/edit${f.tab ? `?tab=${f.id.split('#')[1]}` : ''}`
  : f.mimeType === 'application/vnd.google-apps.spreadsheet' ? `https://docs.google.com/spreadsheets/d/${f.id}/edit`
  : `https://drive.google.com/file/d/${f.id}/view`

export interface SetlistLine {
  text: string
  /** The known song at the start of the line */
  key: string | null
  /** The line without its key and tempo */
  title: string
  musical_key: string | null
  bpm: number | null
  /** What else follows the title, such as "(capo 2)" */
  notes: string | null
  /** A loose cell of a table, such as a key on its own line: belongs to the song above it */
  loose?: boolean
  use: 'song' | 'text' | 'skip'
}

const TALK = /^\W*(overgang|babbel\w*|praatje|bindtekst|transition|speech|talk)\b/i
const BREAK = /^\W*(intro|outro|interlude|pauze|break|pause|entracte|encore|bis(nummers?)?|toegift|set\s*\d+|(1st|2nd|3rd|first|second|third|1e|2e|3e|eerste|tweede|derde)\s+set|deel\s*\d+|part\s*\d+)\b.{0,15}$/i
const HEADER = /^\W*(key|bpm|tempo|toonaard|toonsoort|artist|artiest)\W*$|^\W*(setlist|set\s+list|songs?|title|titel|titre|nr|#)\b|\b\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?\b|\b20\d\d\b/i

/** The cells of one line of a spreadsheet. */
const cells = (row: string) => [...row.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2] ?? '').trim())

export function parseSetlist(text: string, name: string, songs: Titled[], csv = false): SetlistLine[] {
  const artists = new Map(songs.map((s) => [titleKey(s.title), s.artist]))
  let above: SetlistLine | undefined
  return text.split('\n').flatMap((raw): SetlistLine[] => {
    // In a spreadsheet the title is the first cell that isn't a number
    const row = csv ? cells(raw) : []
    const first = row.findIndex((c) => /\p{L}/u.test(c))
    const tabs = (t: string) => t.trim().replace(/\s*\t\s*/g, ' | ')
    const line = tabs((csv ? row[first] ?? '' : raw).replace(/^\s*(\d+\s*[.):-]|\d+\s(?=\s*\p{L})|[-*•●○])\s*/u, ''))
    if (!/\p{L}|\p{N}/u.test(line)) return []
    const blank = { text: line.replaceAll(' | ', ' '), key: null, title: line, musical_key: null, bpm: null, notes: null }
    const asSong = (found: Partial<SetlistLine>) => {
      const extra = csv ? pullFacts(row.slice(first + 1).join(' | ')) : null
      return [(above = { ...blank, ...found, musical_key: found.musical_key ?? extra?.musical_key ?? null, bpm: found.bpm ?? extra?.bpm ?? null, use: 'song' })]
    }
    const tokens = line.split(/\s+/)
    // The whole line first: "99 Red Balloons" doesn't start with a line number
    for (const parts of csv ? [tokens] : [tabs(raw).split(/\s+/), tokens]) {
      for (let n = parts.length; n > 0; n--) {
        const key = titleKey(parts.slice(0, n).join(' '))
        if (!artists.has(key)) continue
        const after = parts.slice(n).join(' ')
        // "Home Sweet Home" isn't the song "Home", but "Home (capo 2)", "Home, slow" and "Home Am" are
        if (after && !/^(?:[^\p{L}]|(?:in\s+)?[A-G][#b♯♭]?m?(?:\s|$)|capo\b)/u.test(after) && !/[^\p{L}\p{N})?!.'’]$/u.test(parts[n - 1])) continue
        const { rest, ...facts } = pullFacts(after)
        return asSong({ key, ...facts, notes: rest && titleKey(rest) !== titleKey(artists.get(key) ?? '') ? rest : null })
      }
    }
    if (!csv) {
      const alone = pullFacts(line)
      if (/^\d{1,3}$/.test(line) || ((alone.musical_key || alone.bpm) && !alone.rest)) {
        if (above) {
          above.musical_key ??= alone.musical_key
          above.bpm ??= alone.bpm
        }
        return [{ ...blank, use: 'skip', loose: true }]
      }
    }
    if (TALK.test(line)) return [{ ...blank, use: 'text' }]
    const { rest, ...facts } = pullFacts(line, true)
    if (!facts.bpm && BREAK.test(line)) return [{ ...blank, use: 'text' }]
    if (!facts.bpm && (HEADER.test(line) || titleKey(line) === titleKey(name))) return [{ ...blank, use: 'skip' }]
    return asSong({ title: rest, ...facts })
  })
}

/** A setlist by its name, or because at least half of its (3 or more) lines are songs we know or 3 lines have a tempo. */
export function looksLikeSetlist(text: string, name: string, songs: Titled[], csv = false): boolean {
  if (/set\s*-?list|playlist|repertoire|songlist|song list/i.test(name) || csv) return true
  const lines = parseSetlist(text, name, songs).filter((l) => !l.loose)
  if (new Set(lines.filter((l) => l.bpm).map((l) => l.key ?? titleKey(l.title))).size >= 3) return true
  // Different songs: a chorus can repeat the title of the song itself
  return new Set(lines.flatMap((l) => l.key ?? [])).size >= Math.max(3, lines.length / 2)
}

export interface ImportDoc extends Facts {
  file: DriveFile
  use: 'song' | 'setlist' | 'skip'
  /** What it looks like: for a tab that isn't used yet */
  kind: 'song' | 'setlist'
  title: string
  /** Null when the text can't be read, e.g. of a PDF: then only the link is kept */
  text: string | null
  /** Choices that differ from what the app suggests, per line of a setlist */
  lineUse: Record<number, SetlistLine['use']>
}
export interface ImportSound extends Titled {
  file: DriveFile
  /** Such as "no drums" */
  label: string
  /** '' to leave it out, 'new', 'doc:<file id>' or 'song:<song id>' */
  target: string
}

export const isCsv = (f: DriveFile) => f.mimeType === 'text/csv' || f.mimeType === 'application/vnd.google-apps.spreadsheet'

/** What the checking screen starts with. `texts` holds the text per file id. */
export function suggest(files: DriveFile[], texts: Map<string, string | null>, library: Song[]): { docs: ImportDoc[]; sounds: ImportSound[] } {
  const documents = files.filter(isDocument)
  const named: Titled[] = [...library, ...documents.filter((f) => !f.tab || f.tab.first).map((f) => nameToSong(f.name))]
  const seen = new Set<string>()
  const docs = documents.map((file): ImportDoc => {
    const raw = texts.get(file.id) ?? null
    const text = raw === null ? null : cleanText(raw)
    const facts = findFacts(text ?? '')
    // Of a document with several tabs, often drafts, only the first one is used unless you choose more
    const extra = file.tab && !file.tab.first
    if (text !== null && looksLikeSetlist(text, file.name, named.filter((s) => s.title !== nameToSong(file.name).title), isCsv(file)))
      return { ...facts, file, use: extra ? 'skip' : 'setlist', kind: 'setlist', title: file.name.replace(EXTENSION, ''), text, lineUse: {} }
    const { title, artist } = nameToSong(songName(file))
    const double = seen.has(titleKey(title))
    if (!extra) seen.add(titleKey(title))
    return { ...facts, file, use: double || extra ? 'skip' : 'song', kind: 'song', title, artist: facts.artist ?? artist, text, lineUse: {} }
  })
  const songDocs = docs.filter((d) => d.use === 'song')
  const sounds = files.filter(isSound).map((file): ImportSound => {
    const { title, artist, label, known } = splitRecording(file.name, [...library, ...songDocs])
    const same = (s: Titled) => known && titleKey(s.title) === titleKey(title)
    const doc = songDocs.find(same)
    const song = library.find(same)
    return { file, title, artist, label, target: doc ? `doc:${doc.file.id}` : song ? `song:${song.id}` : 'new' }
  })
  return { docs, sounds }
}

/** Songs that setlist lines can point to: the library and everything in this import. */
export const knownSongs = (docs: ImportDoc[], sounds: ImportSound[], library: Song[]): Titled[] =>
  [...docs.filter((d) => d.use === 'song'), ...sounds.filter((s) => s.target === 'new'), ...library]

export const setlistLines = (doc: ImportDoc, known: Titled[]) =>
  parseSetlist(doc.text ?? '', doc.title, known, isCsv(doc.file)).map((l, i) => ({ ...l, use: doc.lineUse[i] ?? l.use }))

/** Played differently than the song says: worth a note, the song itself stays as it is. */
export function withOwnWay(song: Pick<Song, 'musical_key' | 'bpm'>, { musical_key, bpm }: Pick<Song, 'musical_key' | 'bpm'>, notes: string | null) {
  const own = song.musical_key && (pullFacts(song.musical_key).musical_key ?? song.musical_key)
  return [notes, own && musical_key && musical_key !== own && `In ${musical_key}`, song.bpm && bpm && bpm !== song.bpm && `${bpm} bpm`].filter(Boolean).join(', ') || null
}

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
      const song: Song = { id: crypto.randomUUID(), title: title.trim(), artist, musical_key: null, bpm: null, duration_seconds: null, structure: null, lyrics: null, recordings: [], doc_url: null, notes: null, is_cover: null }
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
    if (!target?.title.trim()) continue
    const entry = find(target)
    fill(entry, { artist: target.artist })
    const now = entry.changes.recordings ?? entry.song.recordings
    const more = addRecordings(now, [{ label: s.label.trim(), url: fileLink(s.file) }])
    if (more.length > now.length) entry.changes.recordings = more
  }

  const known = knownSongs(docs, sounds, library)
  const titles = new Set(setlists.map((s) => s.title.trim().toLowerCase()))
  const lists: { title: string; lines: (SetlistLine & { entry?: ReturnType<typeof find> })[] }[] = []
  for (const d of docs) {
    const title = d.title.trim()
    if (d.use !== 'setlist' || !title) continue
    // A setlist that is there already isn't added again, but its keys and tempos still help
    const double = titles.has(title.toLowerCase())
    titles.add(title.toLowerCase())
    const lines = setlistLines(d, known).filter((l) => l.use !== 'skip').map((l) => {
      if (l.use !== 'song') return l
      const titled = parseSongs(l.title)[0] ?? { title: l.title, artist: null }
      const entry = songs.get(l.key ?? titleKey(titled.title)) ?? (double ? undefined : find(titled))
      if (entry) fill(entry, { musical_key: l.musical_key, bpm: l.bpm })
      return { ...l, entry }
    })
    if (!double) lists.push({ title, lines })
  }
  const all = [...songs.values()]
  return {
    create: all.filter((e) => e.isNew).map((e) => ({ ...e.song, ...e.changes })),
    update: all.filter((e) => !e.isNew && Object.keys(e.changes).length).map((e) => ({ id: e.song.id, changes: e.changes })),
    setlists: lists.filter((l) => l.lines.length).map((l) => ({
      title: l.title,
      items: l.lines.map(({ entry, text, notes: written, musical_key, bpm }) => {
        const s = entry && { ...entry.song, ...entry.changes }
        const notes = s ? withOwnWay(s, { musical_key, bpm }, written) : null
        return { song_id: s?.id ?? null, song_title: s?.title ?? text, musical_key: s?.musical_key ?? null, bpm: s?.bpm ?? null, duration_seconds: s?.duration_seconds ?? null, performance_notes: notes }
      }),
    })),
  }
}
