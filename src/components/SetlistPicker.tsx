import { Link } from 'react-router-dom'
import { useRows } from '../lib/hooks'
import type { Setlist, SetlistItem, Song } from '../lib/types'
import { duration } from '../utils/format'
import { facts, numbers, withSongs } from '../utils/setlist'
import { Select } from './ui'

/** Choose a setlist for a gig or rehearsal, and read it right there. */
export function SetlistPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const setlists = useRows<Setlist>('setlists', {}, 'title').data ?? []
  return (
    <div className="grid gap-4">
      <Select label="Setlist" hideLabel value={value ?? ''} onChange={(v) => onChange(v || null)}>
        <option value="">No setlist yet</option>
        {setlists.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
      </Select>
      {value && <SetlistSongs id={value} />}
    </div>
  )
}

export function SetlistSongs({ id }: { id: string }) {
  const library = useRows<Song>('songs', {}, 'title').data ?? []
  const items = withSongs(useRows<SetlistItem>('setlist_items', {}, 'position').data?.filter((i) => i.setlist_id === id) ?? [], library)
  const number = numbers(items)
  const total = items.reduce((sum, i) => sum + (i.duration_seconds ?? 0), 0)
  return (
    <div className="grid gap-4">
      {items.length > 0 && (
        <ol className="grid gap-2 text-sm">
          {items.map((s, i) => (
            <li key={s.id} className="flex gap-3">
              <span className="w-5 shrink-0 text-right text-bear-muted tabular-nums">{number[i]}</span>
              <span className="min-w-0 flex-1">
                {s.song ? <Link className="hover:text-bear-amber" to={`/setlists/songs/${s.song.id}?from=${id}`}>{s.song_title}</Link> : <span className="text-bear-muted italic">{s.song_title}</span>}
                {s.performance_notes && <span className="block text-bear-muted">{s.performance_notes}</span>}
              </span>
              <span className="shrink-0 text-bear-muted tabular-nums">
                {facts(s)}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="flex justify-between text-sm">
        <Link className="link" to={`/setlists/${id}`}>Open setlist</Link>
        {total > 0 && <span className="text-bear-muted">Total {duration(total)}</span>}
      </p>
    </div>
  )
}
