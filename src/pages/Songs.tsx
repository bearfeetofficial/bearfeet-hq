import { useState } from 'react'
import { FolderInput, ListChecks, Plus, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link, useNavigate } from 'react-router-dom'
import { ColorLegend } from '../components/ColorLegend'
import { SetlistTabs } from '../components/SetlistTabs'
import { Empty, Field, Loading, PageHeader, RowLink, Section, Select, TextArea } from '../components/ui'
import { useMe } from '../lib/auth'
import { isGoogleConfigured } from '../lib/googleAuth'
import { useBandName, useColors, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { SetlistItem, Song } from '../lib/types'
import { COLOR_LABELS, songKind, tint, type ColorKind } from '../utils/colors'
import { isBand, markOwn } from '../utils/ownSongs'
import { ALL_SONGS, choices, NONE, SORTS, viewSongs, type SongView, type Sort } from '../utils/songList'
import { facts, parseSongs } from '../utils/setlist'

const count = (n: number) => `${n} song${n === 1 ? '' : 's'}`

const VIEW = 'songs-view'
/** Still the same when you come back from a song, until you close the app. */
function readView(): SongView {
  try {
    const view = { ...ALL_SONGS, ...(JSON.parse(sessionStorage.getItem(VIEW) ?? '{}') as Partial<SongView>) }
    return { ...view, sort: view.sort in SORTS ? view.sort : 'title' }
  } catch {
    return ALL_SONGS
  }
}

export default function Songs() {
  const songs = useRows<Song>('songs', {}, 'title')
  const items = useRows<SetlistItem>('setlist_items', {}, 'position')
  const colors = useColors()
  const band = useBandName()
  const me = useMe()
  const { run, busy } = useRun()
  const [saved, setSaved] = useState(readView)
  const show = (changes: Partial<SongView>) => {
    const next = { ...view, ...changes }
    sessionStorage.setItem(VIEW, JSON.stringify(next))
    setSaved(next)
  }
  const navigate = useNavigate()
  const [picked, setPicked] = useState<string[] | null>(null) // null: not selecting
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  if (songs.isPending) return <Loading />
  const all = songs.data ?? []
  const { artists, kinds, keys } = choices(all)
  // A filter for something that is gone by now would hide everything
  const still = (list: { value: string }[], value: string) => (list.some((x) => x.value === value) ? value : '')
  const view = { ...saved, artist: still(artists, saved.artist), kind: still(kinds, saved.kind), key: still(keys, saved.key) }
  const shown = viewSongs(all, view)
  const filtered = !!(view.search.trim() || view.artist || view.kind || view.key)
  const unseen = picked?.filter((id) => !shown.some((s) => s.id === id)).length ?? 0

  const inSetlist = new Set(items.data?.map((i) => i.song_id))
  const own = shown.filter((s) => songKind(s) === 'own' || isBand(s.artist, band))
  const mark = (is_cover: boolean) => {
    const chosen = all.filter((s) => picked!.includes(s.id))
    const others = chosen.filter((s) => s.artist && !isBand(s.artist, band))
    if (!is_cover && others.length && !window.confirm(`${others.length === 1 ? 'This song has another artist' : 'These songs have another artist'}, which becomes “${band}”:\n\n${others.slice(0, 8).map((s) => `• ${s.title} (${s.artist})`).join('\n')}${others.length > 8 ? `\n… and ${others.length - 8} more` : ''}`)) return
    run(async () => {
      const ids = (list: Song[]) => list.map((s) => s.id)
      if (!is_cover) await db.many<Song>('songs', ids(chosen), { is_cover, artist: band })
      else {
        await db.many<Song>('songs', ids(chosen.filter((s) => !isBand(s.artist, band))), { is_cover })
        await db.many<Song>('songs', ids(chosen.filter((s) => isBand(s.artist, band))), { is_cover, artist: null })
      }
      setPicked([])
    }, `${count(chosen.length)} marked as ${is_cover ? 'cover' : 'own'}`)
  }
  const removePicked = () => {
    const chosen = all.filter((s) => picked!.includes(s.id))
    const used = chosen.filter((s) => inSetlist.has(s.id)).length
    const names = chosen.slice(0, 8).map((s) => `• ${s.title}`).join('\n') + (chosen.length > 8 ? `\n… and ${chosen.length - 8} more` : '')
    const question = `Delete ${count(chosen.length)}? You can't undo this.\n\n${names}\n\n${used ? `${used} of these ${used === 1 ? 'is' : 'are'} in a setlist, which then only keeps the title as text. ` : ''}The lyrics, links and notes are gone, and so are everyone's own notes and copies.`
    if (window.confirm(question)) run(async () => {
      await db.many<Song>('songs', chosen.map((s) => s.id), null)
      setPicked([])
    }, `${count(chosen.length)} deleted`)
  }

  const add = () =>
    run(async () => {
      const known = new Set(all.map((s) => s.title.toLowerCase()))
      const fresh = parseSongs(text).filter((s) => !known.has(s.title.toLowerCase()) && known.add(s.title.toLowerCase()))
      if (!fresh.length) throw new Error('These songs are already in the list')
      await db.upsert<Song>('songs', fresh.map((s) => markOwn<Partial<Song>>({ ...s, is_cover: null }, band)), 'id')
      toast.success(`${fresh.length} song${fresh.length === 1 ? '' : 's'} added`)
      setText('')
      setAdding(false)
    })

  return (
    <>
      <PageHeader title="Songs">
        {me.is_admin && isGoogleConfigured && <Link className="btn-plain" to="/setlists/import"><FolderInput size={18} aria-hidden /> Import from Google Drive</Link>}
        {me.is_admin && all.length > 0 && !picked && <button className="btn-plain" onClick={() => setPicked([])}><ListChecks size={18} aria-hidden /> Select songs</button>}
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
        <div className="card sticky top-0 z-[5] mb-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="font-semibold">{count(picked.length)} selected{unseen > 0 && <span className="font-normal text-bear-amber"> · {unseen} not shown by your filters</span>}</span>
            <button className="link text-sm" onClick={() => setPicked(null)}>Done</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <button className="link" onClick={() => setPicked([...new Set([...picked, ...shown.map((s) => s.id)])])}>Select all</button>
            {items.data && <button className="link" onClick={() => setPicked(shown.filter((s) => !inSetlist.has(s.id)).map((s) => s.id))}>Select songs that aren't in a setlist</button>}
            {own.length > 0 && <button className="link" onClick={() => setPicked(own.map((s) => s.id))}>Select own songs</button>}
            {picked.length > 0 && <button className="link" onClick={() => setPicked([])}>Select none</button>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-plain" disabled={busy || !picked.length} onClick={() => mark(false)}>Own song</button>
            <button className="btn-plain" disabled={busy || !picked.length} onClick={() => mark(true)}>Cover</button>
            <button className="btn-plain" disabled={busy || !picked.length} onClick={() => navigate('/setlists/matches', { state: { songs: picked } })}>Check setlists for matches</button>
            <button className="btn-danger" disabled={busy || !picked.length} onClick={removePicked}><Trash2 size={16} aria-hidden /> Delete</button>
          </div>
        </div>
      )}
      {all.length > 1 && (
        <div className="mb-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Search" className="col-span-2 sm:col-span-4" value={view.search} onChange={(search) => show({ search })} />
            <Select label="Artist" value={view.artist} onChange={(artist) => show({ artist })}>
              <option value="">All artists</option>
              {artists.map((a) => <option key={a.value} value={a.value}>{a.label || 'No artist'} ({a.count})</option>)}
            </Select>
            <Select label="Own or cover" value={view.kind} onChange={(kind) => show({ kind })}>
              <option value="">All songs</option>
              {kinds.map((k) => <option key={k.value} value={k.value}>{k.value === NONE ? 'Not chosen yet' : COLOR_LABELS[k.value as ColorKind]} ({k.count})</option>)}
            </Select>
            <Select label="Key" value={view.key} onChange={(key) => show({ key })}>
              <option value="">All keys</option>
              {keys.map((k) => <option key={k.value} value={k.value}>{k.label || 'No key'} ({k.count})</option>)}
            </Select>
            <Select label="Sort by" value={view.sort} onChange={(sort) => show({ sort: sort as Sort })}>
              {Object.entries(SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </div>
          {filtered && <p className="mt-3 text-sm text-bear-muted">{shown.length} of {count(all.length)} · <button className="link" onClick={() => show({ ...ALL_SONGS, sort: view.sort })}>Clear filters</button></p>}
        </div>
      )}
      <ColorLegend colors={colors} kinds={(['own', 'cover'] as const).filter((k) => shown.some((s) => songKind(s) === k))} />
      {shown.length ? (
        <div className="grid gap-2">
          {shown.map((s) => picked ? (
            <label key={s.id} className="card flex items-center gap-3" style={tint(colors[songKind(s)!])}>
              <input type="checkbox" className="size-5 shrink-0 accent-bear-amber" checked={picked.includes(s.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} />
              <span className="min-w-0">
                <span className="block truncate font-medium">{s.title}</span>
                <span className="block text-sm text-bear-muted">{[s.artist, facts(s), items.data && !inSetlist.has(s.id) && 'Not in a setlist'].filter(Boolean).join(' · ')}</span>
              </span>
            </label>
          ) : <RowLink key={s.id} color={colors[songKind(s)!]} to={`/setlists/songs/${s.id}`} title={s.title} subtitle={[s.artist, facts(s)].filter(Boolean).join(' · ')} />)}
        </div>
      ) : <Empty>{all.length ? 'No song found.' : 'No songs yet.'}</Empty>}
    </>
  )
}
