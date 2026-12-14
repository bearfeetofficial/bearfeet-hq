import { useState } from 'react'
import { FolderInput, ListChecks, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link, useNavigate } from 'react-router-dom'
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
  const navigate = useNavigate()
  const [picked, setPicked] = useState<string[] | null>(null) // null: not choosing songs to check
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
        {me.is_admin && all.length > 0 && !picked && <button className="btn-plain" onClick={() => setPicked([])}><ListChecks size={18} aria-hidden /> Check setlists for matches</button>}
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
      {picked && (
        <Section title="Check setlists for matches">
          <p className="text-sm text-bear-muted">Tick the songs you want to check, or check them all.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => navigate('/setlists/matches', { state: picked.length ? { songs: picked } : {} })}>{picked.length ? `Check ${picked.length} song${picked.length === 1 ? '' : 's'}` : 'Check all songs'}</button>
            <button className="btn-plain" onClick={() => setPicked(null)}>Cancel</button>
          </div>
        </Section>
      )}
      {all.length > 8 && <div className="mb-4"><Field label="Search" value={search} onChange={setSearch} /></div>}
      {shown.length ? (
        <div className="grid gap-2">
          {shown.map((s) => picked ? (
            <label key={s.id} className="card flex items-center gap-3">
              <input type="checkbox" className="size-5 shrink-0 accent-bear-amber" checked={picked.includes(s.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} />
              <span className="min-w-0">
                <span className="block truncate font-medium">{s.title}</span>
                <span className="block text-sm text-bear-muted">{[s.artist, facts(s)].filter(Boolean).join(' · ')}</span>
              </span>
            </label>
          ) : <RowLink key={s.id} to={`/setlists/songs/${s.id}`} title={s.title} subtitle={[s.artist, facts(s)].filter(Boolean).join(' · ')} />)}
        </div>
      ) : <Empty>{all.length ? 'No song found.' : 'No songs yet.'}</Empty>}
    </>
  )
}
