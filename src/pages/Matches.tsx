import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Empty, Loading, PageHeader, Section } from '../components/ui'
import { useBandName, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Setlist, SetlistItem, Song } from '../lib/types'
import { markOwn } from '../utils/ownSongs'
import { findMatches, type Match } from '../utils/matches'

/** What to check, passed along by the button that opens this page. Nothing: everything. */
export interface MatchScope {
  songs?: string[]
  setlist?: string
  back?: { to: string; label: string }
}

const LABELS: [keyof Song, string][] = [['lyrics', 'lyrics and chords'], ['duration_seconds', 'length'], ['structure', 'structure'], ['recordings', 'recordings'], ['doc_url', 'document'], ['notes', 'notes']]

function describe({ song, changes, linked, items, doubles }: Match): string[] {
  const other = LABELS.flatMap(([field, label]) => (changes[field] ? label : []))
  return [
    changes.title && `Title becomes “${changes.title}”`,
    changes.musical_key && `Key ${changes.musical_key}`,
    changes.bpm && `${changes.bpm} bpm`,
    changes.artist ? `Artist: ${changes.artist}` : changes.artist === null && `“${song.artist}” is removed as the artist`,
    other.length && `Also filled in: ${other.join(', ')}`,
    linked.length && `Gets linked in ${linked.join(', ')}`,
    !linked.length && items.length && 'The key and tempo are removed from the notes in the setlist, because the song shows them',
    doubles.length && `You have this song ${doubles.length + 1} times: ${[song, ...doubles].map((s) => `“${s.title}”`).join(' and ')}. Setlists will use the first one. The other one stays in your songs, so you can delete it yourself.`,
  ].filter((x): x is string => !!x)
}

export default function Matches() {
  const scope = (useLocation().state ?? {}) as MatchScope
  const songs = useRows<Song>('songs', {}, 'title')
  const setlists = useRows<Setlist>('setlists', {}, 'title')
  const items = useRows<SetlistItem>('setlist_items', {}, 'position')
  const { run, busy } = useRun()
  const band = useBandName()
  const [off, setOff] = useState<string[]>([])
  if (songs.isPending || setlists.isPending || items.isPending) return <Loading />
  if (!songs.data || !setlists.data || !items.data) return <Empty>Could not load your songs and setlists. Reload the page to try again.</Empty>

  const { matches, complete, unknown } = findMatches(songs.data, items.data, setlists.data, scope)
  const chosen = matches.filter((m) => !off.includes(m.song.id))
  const about = scope.setlist ? setlists.data.find((s) => s.id === scope.setlist)?.title : scope.songs ? `${scope.songs.length} song${scope.songs.length === 1 ? '' : 's'}` : 'all songs and setlists'
  const save = () =>
    run(async () => {
      for (const m of chosen) {
        if (Object.keys(m.changes).length) await db.update<Song>('songs', m.song.id, markOwn(m.changes, band, m.song.is_cover))
        for (const i of m.items) await db.update<SetlistItem>('setlist_items', i.id, i.changes)
      }
    }, 'Saved')

  return (
    <>
      <PageHeader title="Check for matches" back={scope.back ?? { to: '/setlists/songs', label: 'Songs' }} />
      <p className="mb-5 text-sm text-bear-muted">Checked: {about}. Songs and setlist lines with the same name fill in what the other one is missing. Nothing you already filled in is replaced.</p>
      {matches.length > 0 ? (
        <>
          <ul className="grid gap-2">
            {matches.map((m) => (
              <li key={m.song.id} className="card">
                <label className="flex items-start gap-3">
                  <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-bear-amber" checked={!off.includes(m.song.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== m.song.id) : [...off, m.song.id])} />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="font-medium">{m.song.title}</span>
                    {m.setlists.length > 0 && <span className="block text-sm text-bear-muted">Named in {m.setlists.join(', ')}</span>}
                    {describe(m).map((line) => <span key={line} className="mt-1 block text-sm">{line}</span>)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button className="btn-primary mt-5" disabled={busy || !chosen.length} onClick={save}>{busy ? 'Saving…' : `Save ${chosen.length} match${chosen.length === 1 ? '' : 'es'}`}</button>
        </>
      ) : <Empty>{complete ? 'Everything that matches is already linked and filled in.' : 'No matches found.'}</Empty>}
      {matches.length > 0 && complete > 0 && <p className="mt-4 text-sm text-bear-muted">{complete} other song{complete === 1 ? ' is' : 's are'} already linked and filled in.</p>}
      {unknown.length > 0 && (
        <div className="mt-6">
          <Section title="Not found in your songs">
            <ul className="grid gap-1 text-sm">
              {unknown.map((u, i) => <li key={i} className="break-words">{u.title} <span className="text-bear-muted">· {u.setlist}</span></li>)}
            </ul>
            <p className="mt-3 text-sm text-bear-muted">Is one of these a song? Add it under Songs with this title and check again.</p>
          </Section>
        </div>
      )}
    </>
  )
}
