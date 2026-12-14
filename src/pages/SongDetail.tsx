import { useState } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { MySongSections } from '../components/MySong'
import { Recordings, RecordingsEditor } from '../components/Recordings'
import { Badge, Empty, Field, Loading, NumberField, PageHeader, Section, Select, TextArea } from '../components/ui'
import { useMe } from '../lib/auth'
import { useBandName, useColors, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { MySong, Setlist, SetlistItem, Song } from '../lib/types'
import { COLOR_LABELS, songKind, tint } from '../utils/colors'
import { duration, parseDuration } from '../utils/format'
import { withArtist, withKind } from '../utils/ownSongs'
import { googlePreview, webLink } from '../utils/setlist'

export default function SongDetail() {
  const { id } = useParams()
  const from = useSearchParams()[0].get('from') // the setlist this song was opened from
  const me = useMe()
  const songs = useRows<Song>('songs', { id: id! })
  const mySongs = useRows<MySong>('my_songs', { song_id: id! })
  const setlists = useRows<Setlist>('setlists', {}, 'title')
  const items = useRows<SetlistItem>('setlist_items', {}, 'position')
  const colors = useColors()
  const [editing, setEditing] = useState(false)
  if (songs.isPending || setlists.isPending || items.isPending || mySongs.isPending) return <Loading />
  const song = songs.data?.[0]
  if (!song) return <Empty>This song doesn't exist (anymore).</Empty>

  const kind = songKind(song)
  const used = (setlists.data ?? []).filter((s) => items.data?.some((i) => i.setlist_id === s.id && i.song_id === song.id))
  const setlist = used.find((s) => s.id === from)
  const order = (items.data ?? []).filter((i) => i.setlist_id === setlist?.id && i.song_id)
  const here = order.findIndex((i) => i.song_id === song.id)
  const neighbour = (item: SetlistItem | undefined, next: boolean) => item && (
    <Link className={`link inline-flex min-w-0 items-center gap-1 ${next ? 'ml-auto text-right' : ''}`} to={`/setlists/songs/${item.song_id}?from=${setlist!.id}`}>
      {!next && <ArrowLeft size={16} className="shrink-0" aria-hidden />}<span className="truncate">{item.song_title}</span>{next && <ArrowRight size={16} className="shrink-0" aria-hidden />}
    </Link>
  )
  const document = webLink(song.doc_url)
  const hasMedia = !!document || song.recordings.some((r) => webLink(r.url))

  return (
    <>
      <PageHeader title={song.title} back={setlist ? { to: `/setlists/${setlist.id}`, label: setlist.title } : { to: '/setlists/songs', label: 'Songs' }}>
        {me.is_admin && !editing && <Link className="btn-plain" to="/setlists/matches" state={{ songs: [song.id], back: { to: `/setlists/songs/${song.id}`, label: song.title } }}>Check setlists for matches</Link>}
        {me.is_admin && !editing && <button className="btn-plain" onClick={() => setEditing(true)}>Edit</button>}
      </PageHeader>
      {editing ? <SongForm song={song} onDone={() => setEditing(false)} /> : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {song.artist && <span className="mr-2 text-bear-muted">{song.artist}</span>}
            {kind && <span className="rounded-md border px-2 py-0.5 text-xs" style={tint(colors[kind])}>{COLOR_LABELS[kind]}</span>}
            {song.musical_key && <Badge tone="amber">Key {song.musical_key}</Badge>}
            {song.bpm && <Badge tone="blue">{song.bpm} bpm</Badge>}
            {song.duration_seconds ? <Badge tone="grey">{duration(song.duration_seconds)}</Badge> : null}
          </div>
          {hasMedia && (
            <div className="mb-5 grid gap-3">
              <Recordings key={song.id} list={song.recordings} />
              {document && <DocumentCard url={document} />}
            </div>
          )}
          {song.structure && <Section title="Structure"><p className="whitespace-pre-wrap">{song.structure}</p></Section>}
          {song.notes && <Section title="Notes"><p className="whitespace-pre-wrap">{song.notes}</p></Section>}
          {!song.lyrics && !song.structure && !song.notes && !hasMedia && <div className="mb-5"><Empty>Nothing here yet.{me.is_admin && ' Click Edit to add the key, lyrics, chords or a recording.'}</Empty></div>}
          <MySongSections key={song.id} song={song} mine={mySongs.data?.[0]} />
          {setlist && <nav className="mb-5 flex justify-between gap-4" aria-label="Songs in this setlist">{neighbour(order[here - 1], false)}{neighbour(order[here + 1], true)}</nav>}
          {used.length > 0 && (
            <p className="text-sm text-bear-muted">In setlists: {used.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link className="link" to={`/setlists/${s.id}`}>{s.title}</Link></span>)}</p>
          )}
        </>
      )}
    </>
  )
}

/** Nothing is loaded from Google before you ask for it. */
function DocumentCard({ url }: { url: string }) {
  const [open, setOpen] = useState(false)
  const preview = googlePreview(url)
  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-semibold">Document</span>
        <span className="flex items-center gap-4 text-sm">
          {preview && <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show here'}</button>}
          <a className="link inline-flex items-center gap-1" href={url} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden /> Open</a>
        </span>
      </div>
      {open && preview && <iframe className="mt-3 h-[70vh] w-full rounded-lg bg-white" src={preview} title="Document" />}
    </div>
  )
}

function SongForm({ song, onDone }: { song: Song; onDone: () => void }) {
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const band = useBandName()
  const [s, setS] = useState(song)
  const [length, setLength] = useState(duration(song.duration_seconds))
  const set = (key: keyof Song) => (value: string) => setS({ ...s, [key]: value || null })
  return (
    <form onSubmit={async (e) => {
      e.preventDefault()
      const { title, artist, musical_key, bpm, duration_seconds, structure, lyrics, doc_url, notes, is_cover } = s
      const recordings = s.recordings.map((r) => ({ label: r.label.trim(), url: r.url.trim() }))
      if (await run(() => db.update<Song>('songs', song.id, { title, artist, musical_key, bpm: bpm || null, duration_seconds, structure, lyrics, recordings, doc_url, notes, is_cover }), 'Song saved')) onDone()
    }}>
      <Section title="Song">
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="Title" required className="sm:col-span-3" value={s.title} onChange={(title) => setS({ ...s, title })} />
          <Field label="Artist" className="sm:col-span-3" value={s.artist} onChange={(v) => setS({ ...s, ...withArtist(s, v || null, band) })} />
          <div className="sm:col-span-6">
            <Select label="Own song or cover" value={songKind(s) ?? ''} onChange={(v) => setS({ ...s, ...withKind(s, v ? v === 'cover' : null, band) })}>
              <option value="">Not chosen yet</option>
              <option value="own">Own song</option>
              <option value="cover">Cover</option>
            </Select>
          </div>
          <Field label="Key" className="sm:col-span-2" placeholder="Am" value={s.musical_key} onChange={set('musical_key')} />
          <div className="sm:col-span-2"><NumberField label="BPM" step="1" value={s.bpm} empty={null} onNumber={(bpm) => setS({ ...s, bpm })} /></div>
          <Field label="Length" className="sm:col-span-2" placeholder="3:45" value={length} onChange={(v) => {
            setLength(v)
            setS({ ...s, duration_seconds: parseDuration(v) })
          }} />
          <Field label="Link to the document" type="url" className="sm:col-span-6" placeholder="https://docs.google.com/document/d/…" value={s.doc_url} onChange={set('doc_url')} />
          <div className="sm:col-span-6"><TextArea label="Structure" rows={3} value={s.structure} onChange={set('structure')} placeholder="Intro, verse, chorus, verse, chorus, bridge, chorus ×2" /></div>
          <div className="sm:col-span-6"><TextArea label="Notes" rows={2} value={s.notes} onChange={set('notes')} placeholder="Capo 2, the singer starts alone" /></div>
          <label className="block text-sm sm:col-span-6">
            <span className="mb-1 block text-bear-muted">Lyrics and chords</span>
            <textarea className="input overflow-x-auto font-mono whitespace-pre" rows={18} value={s.lyrics ?? ''} onChange={(e) => set('lyrics')(e.target.value)} placeholder="Copy them from your document and paste them here" />
          </label>
        </div>
      </Section>
      <RecordingsEditor song={s} list={s.recordings} onChange={(recordings) => setS((now) => ({ ...now, recordings }))} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy}>Save</button>
        <button type="button" className="btn-plain" onClick={onDone}>Cancel</button>
        <button type="button" className="btn-danger ml-auto" disabled={busy} onClick={async () => {
          if (window.confirm(`Delete "${song.title}"? Setlists keep the title, but the lyrics, links and notes are gone, and so are everyone's own notes and copies.`) && (await run(() => db.remove('songs', song.id), 'Song deleted'))) navigate('/setlists/songs')
        }}>Delete song</button>
      </div>
    </form>
  )
}
