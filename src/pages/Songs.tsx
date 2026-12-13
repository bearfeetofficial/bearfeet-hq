import { useState } from 'react'
import { FolderInput, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { SetlistTabs } from '../components/SetlistTabs'
import { Empty, Field, Loading, PageHeader, RowLink, Section, TextArea } from '../components/ui'
import { useMe } from '../lib/auth'
import { isGoogleConfigured } from '../lib/googleAuth'
import { useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Song } from '../lib/types'
import { facts, parseSongs } from '../utils/setlist'

export default function Songs() {
  const songs = useRows<Song>('songs', {}, 'title')
  const me = useMe()
  const { run, busy } = useRun()
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  if (songs.isPending) return <Loading />
  const all = songs.data ?? []
  const shown = all.filter((s) => `${s.title} ${s.artist ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))

  const add = () =>
    run(async () => {
      const known = new Set(all.map((s) => s.title.toLowerCase()))
      const fresh = parseSongs(text).filter((s) => !known.has(s.title.toLowerCase()) && known.add(s.title.toLowerCase()))
      if (!fresh.length) throw new Error('These songs are already in the list')
      await db.upsert<Song>('songs', fresh, 'id')
      toast.success(`${fresh.length} song${fresh.length === 1 ? '' : 's'} added`)
      setText('')
      setAdding(false)
    })

  return (
    <>
      <PageHeader title="Songs">
        {me.is_admin && isGoogleConfigured && <Link className="btn-plain" to="/setlists/import"><FolderInput size={18} aria-hidden /> Import from Google Drive</Link>}
        {me.is_admin && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={18} aria-hidden /> Add songs</button>}
      </PageHeader>
      <SetlistTabs />
      {adding && (
        <Section title="Add songs">
          <form onSubmit={(e) => {
            e.preventDefault()
            add()
          }}>
            <TextArea label="One song per line, with the artist if you like" rows={6} value={text} onChange={setText} placeholder={'Jolene - Dolly Parton\nOur own song'} />
            <div className="mt-3 flex gap-2">
              <button className="btn-primary" disabled={busy || !text.trim()}>Add</button>
              <button type="button" className="btn-plain" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        </Section>
      )}
      {all.length > 8 && <div className="mb-4"><Field label="Search" value={search} onChange={setSearch} /></div>}
      {shown.length ? (
        <div className="grid gap-2">
          {shown.map((s) => <RowLink key={s.id} to={`/setlists/songs/${s.id}`} title={s.title} subtitle={[s.artist, facts(s)].filter(Boolean).join(' · ')} />)}
        </div>
      ) : <Empty>{all.length ? 'No song found.' : 'No songs yet.'}</Empty>}
    </>
  )
}
