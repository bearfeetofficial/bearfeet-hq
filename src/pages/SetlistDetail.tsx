import { useState } from 'react'
import { flushSync } from 'react-dom'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CopyPlus, Eye, EyeOff, GripVertical, ListChecks, Plus, Printer, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ColorLegend } from '../components/ColorLegend'
import { PrintSheet } from '../components/PrintSheet'
import { Empty, Field, Loading, PageHeader, Section, TextArea } from '../components/ui'
import { useMe } from '../lib/auth'
import { useColors, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { MySong, Setlist, SetlistItem, Song } from '../lib/types'
import { COLOR_LABELS, lineKind, tint, type ColorKind } from '../utils/colors'
import { duration } from '../utils/format'
import { facts, numbers, withSongs, type Line } from '../utils/setlist'

const summary = (lines: Line[]) => {
  const songs = lines.filter((l) => l.song_id).length
  const total = duration(lines.reduce((sum, l) => sum + (l.duration_seconds ?? 0), 0))
  return [`${songs} song${songs === 1 ? '' : 's'}`, total].filter(Boolean).join(' · ')
}

const kindsIn = (lines: (Line & { song?: Song })[]) => (['own', 'cover', 'note'] as const).filter((k) => lines.some((l) => lineKind(l) === k))

/** Colors in setlists, on or off: remembered on this device. */
function useColorSwitch() {
  const [on, setOn] = useState(() => localStorage.getItem('setlist-colors') !== 'off')
  return [on, (next: boolean) => {
    localStorage.setItem('setlist-colors', next ? 'on' : 'off')
    setOn(next)
  }] as const
}

export default function SetlistDetail() {
  const { id } = useParams()
  const setlists = useRows<Setlist>('setlists', { id: id! })
  const items = useRows<SetlistItem>('setlist_items', { setlist_id: id! }, 'position')
  const songs = useRows<Song>('songs', {}, 'title')
  const mySongs = useRows<MySong>('my_songs')
  const me = useMe()
  const [editing, setEditing] = useState<boolean | null>(null)
  if (mySongs.isPending || setlists.isPending || items.isPending || songs.isPending) return <Loading />
  const setlist = setlists.data?.[0]
  if (!setlist || !items.data || !songs.data) return <Empty>This setlist doesn't exist (anymore).</Empty>
  // Your own chords, also on paper
  const asMine = songs.data.map((s) => ({ ...s, lyrics: mySongs.data?.find((m) => m.song_id === s.id)?.lyrics ?? s.lyrics }))
  return me.is_admin && (editing ?? !items.data.length)
    ? <Editor key={id} setlist={setlist} items={items.data} songs={songs.data} onDone={() => setEditing(false)} />
    : <View setlist={setlist} lines={withSongs(items.data, asMine)} onEdit={me.is_admin ? () => setEditing(true) : undefined} />
}

function View({ setlist, lines: all, onEdit }: { setlist: Setlist; lines: (Line & { song?: Song })[]; onEdit?: () => void }) {
  const [withLyrics, setWithLyrics] = useState(false)
  const colors = useColors()
  const [colored, setColored] = useColorSwitch()
  // Not remembered: a setlist that silently misses songs is worse than an extra click
  const [hidden, setHidden] = useState<ColorKind[]>([])
  const lines = all.filter((l) => !hidden.includes(lineKind(l)!))
  const number = numbers(lines)
  const print = (lyrics: boolean) => {
    flushSync(() => setWithLyrics(lyrics))
    const before = document.title
    document.title = setlist.title // becomes the name of the PDF
    window.addEventListener('afterprint', () => (document.title = before), { once: true })
    window.print()
  }
  return (
    <>
      <div className="print:hidden">
        <PageHeader title={setlist.title} back={{ to: '/setlists', label: 'Setlists' }}>
          {onEdit && <Link className="btn-plain" to="/setlists/matches" state={{ setlist: setlist.id, back: { to: `/setlists/${setlist.id}`, label: setlist.title } }}><ListChecks size={18} aria-hidden /> Check songs for matches</Link>}
          {onEdit && <button className="btn-plain" onClick={onEdit}>Edit</button>}
          <button className="btn-primary" disabled={!lines.length} onClick={() => print(false)}><Printer size={18} aria-hidden /> Print or PDF</button>
        </PageHeader>
        {setlist.notes && <p className="mb-5 whitespace-pre-wrap text-bear-muted">{setlist.notes}</p>}
        <Section title="Songs" action={<span className="text-sm text-bear-muted">{summary(lines)}</span>}>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            {kindsIn(all).map((k) => {
              const shown = !hidden.includes(k)
              return (
                <button key={k} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 ${shown ? 'border-bear-border' : 'border-dashed border-bear-border text-bear-muted line-through'}`} style={shown && colored ? tint(colors[k]) : undefined}
                  aria-pressed={shown} aria-label={`Show: ${COLOR_LABELS[k]}`} onClick={() => setHidden(shown ? [...hidden, k] : hidden.filter((x) => x !== k))}>
                  {shown ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />} {COLOR_LABELS[k]}
                </button>
              )
            })}
            <label className="ml-auto flex min-h-9 items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={colored} onChange={(e) => setColored(e.target.checked)} /> Colors</label>
          </div>
          {lines.length < all.length && <p className="mb-3 text-sm text-bear-amber">{all.length - lines.length} line{all.length - lines.length === 1 ? '' : 's'} hidden, also when you print.</p>}
          <ol className={colored ? 'grid gap-1.5' : 'divide-y divide-bear-border'}>
            {lines.map((l, i) => (
              <li key={l.id} className={`flex items-baseline gap-3 py-2.5 ${colored ? 'rounded-lg border border-bear-border px-3' : ''}`} style={colored ? tint(colors[lineKind(l)!]) : undefined}>
                <span className="w-5 shrink-0 text-right text-sm text-bear-muted tabular-nums">{number[i]}</span>
                <span className="min-w-0 flex-1">
                  {l.song ? <Link className="font-medium hover:text-bear-amber" to={`/setlists/songs/${l.song.id}?from=${setlist.id}`}>{l.song_title}</Link> : <span className="text-bear-muted italic">{l.song_title}</span>}
                  {l.performance_notes && <span className="block text-sm text-bear-muted">{l.performance_notes}</span>}
                </span>
                <span className="shrink-0 text-sm text-bear-muted tabular-nums">{facts(l)}</span>
              </li>
            ))}
          </ol>
        </Section>
        {lines.some((l) => l.song?.lyrics || l.song?.structure) && <button className="link text-sm" onClick={() => print(true)}>Print with lyrics and chords, one song per page</button>}
      </div>
      <PrintSheet title={setlist.title} notes={setlist.notes} lines={lines} withLyrics={withLyrics} colors={colored ? colors : null} />
    </>
  )
}

function Editor({ setlist, items, songs, onDone }: { setlist: Setlist; items: SetlistItem[]; songs: Song[]; onDone: () => void }) {
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [title, setTitle] = useState(setlist.title)
  const [notes, setNotes] = useState(setlist.notes)
  const [saved, setLines] = useState<Line[]>(items)
  const [search, setSearch] = useState('')
  const [newTitle, setNewTitle] = useState<string | null>(null) // null: not saving as a new setlist
  const colors = useColors()
  const [colored, setColored] = useColorSwitch()
  const lines = withSongs(saved, songs)
  const number = numbers(lines)
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const index = (id: unknown) => saved.findIndex((s) => s.id === id)
    setLines(arrayMove(saved, index(active.id), index(over.id)))
  }
  const add = (song_title: string, song_id: string | null) =>
    setLines((l) => [...l, { id: crypto.randomUUID(), song_id, song_title, musical_key: null, bpm: null, duration_seconds: null, performance_notes: null }])

  const wanted = search.trim()
  const matches = songs.filter((s) => `${s.title} ${s.artist ?? ''}`.toLowerCase().includes(wanted.toLowerCase()))
  const isNew = wanted && !songs.some((s) => s.title.toLowerCase() === wanted.toLowerCase())
  const addNew = () =>
    run(async () => {
      const song = await db.insert<Song>('songs', { title: wanted })
      add(song.title, song.id)
      setSearch('')
    }, 'Added to your songs too')

  // Also copies the key and tempo, for when the song is deleted later
  const saveLines = (id: string) => db.rpc('save_setlist_items', { p_setlist_id: id, p_items: lines.map((l) => ({ ...l, song: undefined })) })
  const save = () =>
    run(async () => {
      await db.update<Setlist>('setlists', setlist.id, { title, notes })
      await saveLines(setlist.id)
    }, 'Setlist saved')
  /** The setlist this started from stays as it was. */
  const saveAsNew = async () => {
    const name = newTitle!.trim()
    let id = ''
    const ok = await run(async () => {
      const made = await db.insert<Setlist>('setlists', { title: name, notes })
      try {
        await saveLines(made.id)
      } catch (e) {
        await db.remove('setlists', made.id)
        throw e
      }
      id = made.id
    }, `Saved as “${name}”`)
    if (!ok) return
    onDone()
    navigate(`/setlists/${id}`)
  }

  return (
    <form onSubmit={async (e) => {
      e.preventDefault()
      if (await save()) onDone()
    }}>
      <PageHeader title={setlist.title} back={{ to: '/setlists', label: 'Setlists' }}>
        {items.length > 0 && <button type="button" className="btn-plain" onClick={onDone}>Cancel</button>}
        <button className="btn-primary" disabled={busy}>Save</button>
      </PageHeader>
      <Section title="Order" action={<span className="text-sm text-bear-muted">{summary(lines)}</span>}>
        <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-bear-amber" checked={colored} onChange={(e) => setColored(e.target.checked)} /> Colors</label>
        {colored && <ColorLegend colors={colors} kinds={kindsIn(lines)} />}
        {!lines.length && <p className="text-sm text-bear-muted">Choose songs below. Drag them here to change the order.</p>}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={saved} strategy={verticalListSortingStrategy}>
            <ol className="grid gap-2">
              {lines.map((l, i) => (
                <LineRow key={l.id} line={l} number={number[i]} color={colored ? colors[lineKind(l)!] : undefined}
                  onChange={(changes) => setLines(saved.map((x) => (x.id === l.id ? { ...x, ...changes } : x)))}
                  onRemove={() => setLines(saved.filter((x) => x.id !== l.id))} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        <button type="button" className="btn-plain mt-3" onClick={() => add('Break', null)}><Plus size={16} aria-hidden /> Add a break</button>
      </Section>
      <Section title="Add songs">
        <Field label="Search, or type a new title" value={search} onChange={setSearch} />
        <ul className="mt-2 max-h-72 divide-y divide-bear-border overflow-y-auto">
          {matches.map((s) => {
            const count = saved.filter((l) => l.song_id === s.id).length
            return (
              <li key={s.id}>
                <button type="button" className="flex w-full items-center gap-3 py-2.5 text-left text-sm hover:text-bear-amber" onClick={() => add(s.title, s.id)}>
                  <Plus size={16} className="shrink-0 text-bear-amber" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{s.title}{s.artist && <span className="text-bear-muted"> · {s.artist}</span>}</span>
                  {count > 0 && <span className="shrink-0 text-bear-muted">In the list{count > 1 && ` ${count}×`}</span>}
                </button>
              </li>
            )
          })}
        </ul>
        {isNew && <button type="button" className="btn-plain mt-2" disabled={busy} onClick={addNew}><Plus size={16} aria-hidden /> Add “{wanted}” as a new song</button>}
      </Section>
      <Section title="About this setlist">
        <div className="grid gap-4">
          <Field label="Title" required value={title} onChange={setTitle} />
          <TextArea label="Notes" value={notes} onChange={(v) => setNotes(v || null)} />
        </div>
      </Section>
      {newTitle !== null && (
        <Section title="Save as new setlist">
          {/* Not a form of its own: it sits inside the one that saves this setlist */}
          <div onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
            e.preventDefault()
            if (newTitle.trim() && !busy) saveAsNew()
          }}>
            <Field label="Title of the new setlist" value={newTitle} onChange={setNewTitle} />
          </div>
          <p className="mt-2 text-sm text-bear-muted">Your changes go into the new setlist. “{setlist.title}” stays as it was.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-primary" disabled={busy || !newTitle.trim()} onClick={saveAsNew}>Save new setlist</button>
            <button type="button" className="btn-plain" onClick={() => setNewTitle(null)}>Cancel</button>
          </div>
        </Section>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy}>Save</button>
          {lines.length > 0 && newTitle === null && <button type="button" className="btn-plain" disabled={busy} onClick={() => setNewTitle(title.trim() !== setlist.title ? title : `${setlist.title} (new version)`)}><CopyPlus size={16} aria-hidden /> Save as new setlist</button>}
        </div>
        <button type="button" className="btn-danger" disabled={busy} onClick={async () => {
          if (window.confirm(`Delete "${setlist.title}"? Gigs and rehearsals using it will have no setlist. The songs stay in your library.`) && (await run(() => db.remove('setlists', setlist.id), 'Setlist deleted'))) navigate('/setlists')
        }}>Delete setlist</button>
      </div>
    </form>
  )
}

function LineRow({ line, number, color, onChange, onRemove }: { line: Line; number: number | null; color: string | undefined; onChange: (c: Partial<Line>) => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: line.id })
  return (
    <li ref={setNodeRef} style={{ ...tint(color), transform: CSS.Translate.toString(transform), transition }}
      className={`flex items-start gap-2 rounded-lg border border-bear-border bg-bear-bg2 p-2 ${isDragging ? 'relative z-10 border-bear-amber' : ''}`}>
      <button type="button" className="touch-none p-2 text-bear-muted" aria-label={`Move ${line.song_title}`} {...attributes} {...listeners}><GripVertical size={18} /></button>
      <div className="min-w-0 flex-1">
        {line.song_id ? (
          <p className="flex items-baseline gap-2 py-1.5">
            <span className="text-sm text-bear-muted tabular-nums">{number}</span>
            <span className="min-w-0 flex-1 font-medium break-words">{line.song_title}</span>
            <span className="shrink-0 text-xs text-bear-muted">{facts(line)}</span>
          </p>
        ) : <input className="input mb-1 italic" required aria-label="Text" value={line.song_title} onChange={(e) => onChange({ song_title: e.target.value })} />}
        <input className="input" aria-label={`Notes for ${line.song_title}`} placeholder="Notes for this gig" value={line.performance_notes ?? ''} onChange={(e) => onChange({ performance_notes: e.target.value || null })} />
      </div>
      <button type="button" className="p-2 text-bear-muted hover:text-bear-red" aria-label={`Remove ${line.song_title}`} onClick={onRemove}><Trash2 size={18} /></button>
    </li>
  )
}
