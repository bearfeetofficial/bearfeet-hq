import { useState } from 'react'
import { FolderInput, ListChecks } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { SetlistTabs } from '../components/SetlistTabs'
import { Empty, Field, Loading, PageHeader, RowLink } from '../components/ui'
import { useMe } from '../lib/auth'
import { isGoogleConfigured } from '../lib/googleAuth'
import { useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Setlist, SetlistItem, Song } from '../lib/types'
import { duration } from '../utils/format'
import { withSongs } from '../utils/setlist'

export default function Setlists() {
  const me = useMe()
  const setlists = useRows<Setlist>('setlists', {}, 'title')
  const library = useRows<Song>('songs', {}, 'title').data ?? []
  const items = withSongs(useRows<SetlistItem>('setlist_items', {}, 'position').data ?? [], library)
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [title, setTitle] = useState('')
  if (setlists.isPending) return <Loading />
  return (
    <>
      <PageHeader title="Setlists">
        {me.is_admin && isGoogleConfigured && <Link className="btn-plain" to="/setlists/import" state={{ back: { to: '/setlists', label: 'Setlists' } }}><FolderInput size={18} aria-hidden /> Import from Google Drive</Link>}
        {me.is_admin && !!setlists.data?.length && <Link className="btn-plain" to="/setlists/matches" state={{ back: { to: '/setlists', label: 'Setlists' } }}><ListChecks size={18} aria-hidden /> Check songs for matches</Link>}
      </PageHeader>
      <SetlistTabs />
      {me.is_admin && <form className="mb-6 flex items-end gap-2" onSubmit={(e) => {
        e.preventDefault()
        run(async () => navigate(`/setlists/${(await db.insert<Setlist>('setlists', { title })).id}`))
      }}>
        <Field label="New setlist" required placeholder="Summer festivals" className="flex-1" value={title} onChange={setTitle} />
        <button className="btn-primary" disabled={busy}>Create</button>
      </form>}
      {setlists.data?.length ? (
        <div className="grid gap-2">
          {setlists.data.map((s) => {
            const songs = items.filter((i) => i.setlist_id === s.id)
            const count = songs.filter((i) => i.song_id).length
            const total = duration(songs.reduce((sum, i) => sum + (i.duration_seconds ?? 0), 0))
            return <RowLink key={s.id} to={`/setlists/${s.id}`} title={s.title} subtitle={[`${count} song${count === 1 ? '' : 's'}`, total].filter(Boolean).join(' · ')} />
          })}
        </div>
      ) : <Empty>No setlists yet.</Empty>}
    </>
  )
}
