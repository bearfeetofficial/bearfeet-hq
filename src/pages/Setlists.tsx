import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Empty, Field, Loading, PageHeader, RowLink } from '../components/ui'
import { useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Setlist, SetlistItem } from '../lib/types'
import { duration } from '../utils/format'

export default function Setlists() {
  const setlists = useRows<Setlist>('setlists', {}, 'title')
  const items = useRows<SetlistItem>('setlist_items', {}, 'position').data ?? []
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [title, setTitle] = useState('')
  if (setlists.isPending) return <Loading />
  return (
    <>
      <PageHeader title="Setlists" />
      <form className="mb-6 flex items-end gap-2" onSubmit={(e) => {
        e.preventDefault()
        run(async () => navigate(`/setlists/${(await db.insert<Setlist>('setlists', { title })).id}`))
      }}>
        <Field label="New setlist" required placeholder="Summer festivals" className="flex-1" value={title} onChange={setTitle} />
        <button className="btn-primary" disabled={busy}>Create</button>
      </form>
      {setlists.data?.length ? (
        <div className="grid gap-2">
          {setlists.data.map((s) => {
            const songs = items.filter((i) => i.setlist_id === s.id)
            const total = duration(songs.reduce((sum, i) => sum + (i.duration_seconds ?? 0), 0))
            return <RowLink key={s.id} to={`/setlists/${s.id}`} title={s.title} subtitle={[`${songs.length} song${songs.length === 1 ? '' : 's'}`, total].filter(Boolean).join(' · ')} />
          })}
        </div>
      ) : <Empty>No setlists yet.</Empty>}
    </>
  )
}
