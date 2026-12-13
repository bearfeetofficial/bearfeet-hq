import { useState } from 'react'
import { useMe } from '../lib/auth'
import { useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { MySong, Song } from '../lib/types'
import { Section, TextArea } from './ui'

/** The lyrics and chords, as the band has them or as you changed them, and your own notes. */
export function MySongSections({ song, mine }: { song: Song; mine: MySong | undefined }) {
  const me = useMe()
  const { run, busy } = useRun()
  const [notes, setNotes] = useState<string | null>(null) // null: not editing
  const [lyrics, setLyrics] = useState<string | null>(null)
  const [showBand, setShowBand] = useState(false)
  const own = mine?.lyrics ?? null

  const save = (changes: Partial<MySong>, message: string) =>
    run(() => db.upsert<MySong>('my_songs', [{ song_id: song.id, member_id: me.id, ...changes }], 'member_id,song_id'), message)
  const buttons = (cancel: () => void) => (
    <div className="mt-3 flex gap-2">
      <button className="btn-primary" disabled={busy}>Save</button>
      <button type="button" className="btn-plain" onClick={cancel}>Cancel</button>
    </div>
  )

  const version = (label: string, band: boolean) => (
    <button className={`btn ${showBand === band ? 'bg-bear-bg4' : 'text-bear-muted'}`} aria-pressed={showBand === band} onClick={() => setShowBand(band)}>{label}</button>
  )
  return (
    <>
      <Section title="My notes" action={notes === null && <button className="link text-sm" onClick={() => setNotes(mine?.notes ?? '')}>{mine?.notes ? 'Edit my notes' : 'Add notes'}</button>}>
        {notes === null ? (
          <p className={mine?.notes ? 'whitespace-pre-wrap' : 'text-sm text-bear-muted'}>{mine?.notes ?? 'Only you see these.'}</p>
        ) : (
          <form onSubmit={async (e) => {
            e.preventDefault()
            if (await save({ notes: notes.trim() || null }, 'Notes saved')) setNotes(null)
          }}>
            <TextArea label="Only you see these" rows={4} value={notes} onChange={setNotes} />
            {buttons(() => setNotes(null))}
          </form>
        )}
      </Section>
      {(song.lyrics || own !== null || lyrics !== null) && (
        <Section title="Lyrics and chords" action={lyrics === null && (own !== null
          ? <div className="flex">{version('Mine', false)}{version("Band's", true)}</div>
          : <button className="link text-sm" onClick={() => setLyrics(song.lyrics ?? '')}>Make my own copy</button>)}>
          {lyrics !== null ? (
            <form onSubmit={async (e) => {
              e.preventDefault()
              if (await save({ lyrics }, 'Your copy is saved')) {
                setLyrics(null)
                setShowBand(false)
              }
            }}>
              <label className="block text-sm">
                <span className="mb-1 block text-bear-muted">Your copy. The band's version stays as it is.</span>
                <textarea className="input overflow-x-auto font-mono whitespace-pre" rows={18} value={lyrics} onChange={(e) => setLyrics(e.target.value)} />
              </label>
              {buttons(() => setLyrics(null))}
            </form>
          ) : (
            <>
              <pre className="overflow-x-auto font-mono text-sm leading-relaxed">{own !== null && !showBand ? own : song.lyrics ?? 'The band has no lyrics here anymore.'}</pre>
              {own !== null && !showBand && (
                <p className="mt-4 flex flex-wrap gap-5 text-sm">
                  <button className="link" onClick={() => setLyrics(own)}>Edit my copy</button>
                  <button className="text-bear-red" disabled={busy} onClick={() => {
                    if (window.confirm("Delete your copy? You'll see the band's version again.")) save({ lyrics: null }, 'Your copy is deleted')
                  }}>Delete my copy</button>
                </p>
              )}
            </>
          )}
        </Section>
      )}
    </>
  )
}
