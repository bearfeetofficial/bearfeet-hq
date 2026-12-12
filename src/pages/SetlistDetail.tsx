import { useState } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Plus, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { Empty, Field, Loading, NumberField, PageHeader, Section, TextArea } from '../components/ui'
import { useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Setlist, SetlistItem } from '../lib/types'
import { duration, parseDuration } from '../utils/format'

type Song = Omit<SetlistItem, 'setlist_id' | 'position'>

export default function SetlistDetail() {
  const { id } = useParams()
  const setlists = useRows<Setlist>('setlists', { id: id! })
  const items = useRows<SetlistItem>('setlist_items', { setlist_id: id! }, 'position')
  if (setlists.isPending || items.isPending) return <Loading />
  const setlist = setlists.data?.[0]
  if (!setlist || !items.data) return <Empty>This setlist doesn't exist (anymore).</Empty>
  return <Editor key={id} setlist={setlist} items={items.data} />
}

function Editor({ setlist, items }: { setlist: Setlist; items: SetlistItem[] }) {
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [title, setTitle] = useState(setlist.title)
  const [notes, setNotes] = useState(setlist.notes)
  const [songs, setSongs] = useState<Song[]>(items)
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const total = songs.reduce((sum, s) => sum + (s.duration_seconds ?? 0), 0)

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const index = (id: unknown) => songs.findIndex((s) => s.id === id)
    setSongs(arrayMove(songs, index(active.id), index(over.id)))
  }
  const addSong = () =>
    setSongs([...songs, { id: crypto.randomUUID(), song_title: '', musical_key: null, bpm: null, duration_seconds: null, performance_notes: null }])
  const save = () =>
    run(async () => {
      await db.update<Setlist>('setlists', setlist.id, { title, notes })
      await db.rpc('save_setlist_items', { p_setlist_id: setlist.id, p_items: songs })
    }, 'Setlist saved')

  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      save()
    }}>
      <PageHeader title={setlist.title} back={{ to: '/setlists', label: 'Setlists' }}>
        <button className="btn-primary" disabled={busy}>Save</button>
      </PageHeader>
      <Section title="Songs" action={<span className="text-sm text-bear-muted">{songs.length} songs{total > 0 && ` · ${duration(total)}`}</span>}>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={songs} strategy={verticalListSortingStrategy}>
            <ol className="grid gap-2">
              {songs.map((s, i) => (
                <SongRow key={s.id} song={s} number={i + 1}
                  onChange={(changes) => setSongs(songs.map((x) => (x.id === s.id ? { ...x, ...changes } : x)))}
                  onRemove={() => setSongs(songs.filter((x) => x.id !== s.id))} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        <button type="button" className="btn-plain mt-3" onClick={addSong}><Plus size={16} aria-hidden /> Add song</button>
      </Section>
      <Section title="About this setlist">
        <div className="grid gap-4">
          <Field label="Title" required value={title} onChange={setTitle} />
          <TextArea label="Notes" value={notes} onChange={(v) => setNotes(v || null)} />
        </div>
      </Section>
      <div className="flex justify-between">
        <button className="btn-primary" disabled={busy}>Save</button>
        <button type="button" className="btn-danger" disabled={busy} onClick={async () => {
          if (window.confirm(`Delete "${setlist.title}"? Gigs and rehearsals using it will have no setlist.`) && (await run(() => db.remove('setlists', setlist.id), 'Setlist deleted'))) navigate('/setlists')
        }}>Delete setlist</button>
      </div>
    </form>
  )
}

function SongRow({ song, number, onChange, onRemove }: { song: Song; number: number; onChange: (c: Partial<Song>) => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: song.id })
  const [length, setLength] = useState(duration(song.duration_seconds))
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`rounded-lg border border-bear-border bg-bear-bg2 p-3 ${isDragging ? 'relative z-10 border-bear-amber' : ''}`}>
      <div className="flex items-center gap-2">
        <button type="button" className="touch-none p-2 text-bear-muted" aria-label={`Move song ${number}`} {...attributes} {...listeners}><GripVertical size={18} /></button>
        <span className="w-5 text-right text-sm text-bear-muted tabular-nums">{number}</span>
        <input className="input font-medium" required aria-label={`Title of song ${number}`} placeholder="Song title" value={song.song_title} onChange={(e) => onChange({ song_title: e.target.value })} />
        <button type="button" className="p-2 text-bear-muted hover:text-bear-red" aria-label={`Remove ${song.song_title || `song ${number}`}`} onClick={onRemove}><Trash2 size={18} /></button>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-[5rem_5rem_5rem_1fr]">
        <Field label="Key" placeholder="Am" value={song.musical_key} onChange={(v) => onChange({ musical_key: v || null })} />
        <NumberField label="BPM" step="1" value={song.bpm} empty={null} onNumber={(bpm) => onChange({ bpm })} />
        <Field label="Length" placeholder="3:45" value={length} onChange={(v) => {
          setLength(v)
          onChange({ duration_seconds: parseDuration(v) })
        }} />
        <Field label="Notes" className="col-span-3 sm:col-span-1" placeholder="Capo 2, segue into next" value={song.performance_notes} onChange={(v) => onChange({ performance_notes: v || null })} />
      </div>
    </li>
  )
}
