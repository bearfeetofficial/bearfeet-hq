import { Fragment, useEffect, useState } from 'react'
import { FolderInput } from 'lucide-react'
import toast from 'react-hot-toast'
import { useLocation, useNavigate } from 'react-router-dom'
import { Empty, Field, Loading, NumberField, PageHeader, Section, Select } from '../components/ui'
import { pickFiles, preloadPicker, readFile, type DriveFile, type ReadFile } from '../lib/driveApi'
import { isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useBandName, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Setlist, Song } from '../lib/types'
import { markOwn } from '../utils/ownSongs'
import { documentId, isDocument, isSound, knownSongs, planImport, setlistLines, suggest, titleKey, type ImportDoc, type ImportPlan, type ImportSound, type SetlistLine } from '../utils/songImport'

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

async function save({ create, update, setlists }: ImportPlan) {
  if (create.length) await db.upsert<Song>('songs', create, 'id')
  for (const { id, changes } of update) await db.update<Song>('songs', id, changes)
  for (const { title, items } of setlists) {
    const { id } = await db.insert<Setlist>('setlists', { title })
    try {
      await db.rpc('save_setlist_items', { p_setlist_id: id, p_items: items })
    } catch (e) {
      await db.remove('setlists', id) // an empty one would be skipped as "already there" the next time
      throw e
    }
  }
}

export default function ImportSongs() {
  const library = useRows<Song>('songs', {}, 'title')
  const setlists = useRows<Setlist>('setlists', {}, 'title')
  const navigate = useNavigate()
  const back = (useLocation().state as { back?: { to: string; label: string } } | null)?.back ?? { to: '/setlists/songs', label: 'Songs' }
  const { run, busy } = useRun()
  const band = useBandName()
  const [docs, setDocs] = useState<ImportDoc[]>([])
  const [sounds, setSounds] = useState<ImportSound[]>([])
  const [reading, setReading] = useState(false)
  const [tabsUnknown, setTabsUnknown] = useState(false)
  useEffect(() => {
    if (!isGoogleConfigured) return
    preloadGoogle().catch(() => {}) // reported after the click
    preloadPicker().catch(() => {})
  }, [])
  if (library.isPending || setlists.isPending) return <Loading />
  if (!library.data || !setlists.data) return <Empty>Could not load your songs. Reload the page to try again.</Empty>
  if (!isGoogleConfigured) return <Empty>Google isn't connected to this app yet.</Empty>
  const songs = library.data

  const choose = async () => {
    setReading(true)
    try {
      const have = new Set([...docs, ...sounds].map((x) => documentId(x.file)))
      const files = (await pickFiles()).filter((f) => !have.has(f.id))
      const usable = files.filter((f) => isDocument(f) || isSound(f))
      if (usable.length < files.length) toast(`${count(files.length - usable.length, 'file')} skipped: not a document or a recording`)
      const read = new Map<string, ReadFile[]>()
      const failed: { file: DriveFile; error: unknown }[] = []
      const toRead = usable.filter(isDocument)
      for (let i = 0; i < toRead.length; i += 5)
        await Promise.all(toRead.slice(i, i + 5).map(async (file) => {
          try {
            const { parts, tabsUnknown } = await readFile(file)
            read.set(file.id, parts)
            if (tabsUnknown) setTabsUnknown(true)
          } catch (error) {
            failed.push({ file, error })
          }
        }))
      if (failed.length) {
        const reason = failed[0].error instanceof Error ? failed[0].error.message : 'unknown error'
        toast.error(`Could not read ${failed.length === 1 ? failed[0].file.name : count(failed.length, 'file')}. ${reason}`, { duration: 12000 })
      }
      const bad = new Set(failed.map((f) => f.file.id))
      const fresh = usable.filter((f) => !bad.has(f.id)).flatMap((file) => read.get(file.id) ?? [{ file, text: null }])
      const found = suggest([...docs.map((d) => d.file), ...sounds.map((s) => s.file), ...fresh.map((f) => f.file)], new Map([...docs.map((d) => ({ file: d.file, text: d.text })), ...fresh].map((f) => [f.file.id, f.text])), songs)
      // Keep what was already changed on this screen
      setDocs(found.docs.map((d) => docs.find((x) => x.file.id === d.file.id) ?? d))
      setSounds(found.sounds.map((s) => sounds.find((x) => x.file.id === s.file.id) ?? s))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setReading(false)
    }
  }

  const known = knownSongs(docs, sounds, songs)
  const plan = planImport(docs, sounds, songs, setlists.data)
  const total = plan.create.length + plan.update.length + plan.setlists.length
  const changeDoc = (id: string, changes: Partial<ImportDoc>) => setDocs(docs.map((d) => (d.file.id === id ? { ...d, ...changes } : d)))
  const changeSound = (id: string, changes: Partial<ImportSound>) => setSounds(sounds.map((s) => (s.file.id === id ? { ...s, ...changes } : s)))
  const exists = (title: string) => songs.some((s) => titleKey(s.title) === titleKey(title))
  const songDocs = docs.filter((d) => d.use === 'song')

  /** The key and tempo a song gets from a setlist in this import */
  const learned = (d: ImportDoc) => {
    const old = songs.find((s) => titleKey(s.title) === titleKey(d.title))
    const now = old ? plan.update.find((u) => u.id === old.id)?.changes : plan.create.find((s) => titleKey(s.title) === titleKey(d.title))
    return [!d.musical_key && now?.musical_key && `key ${now.musical_key}`, !d.bpm && now?.bpm && `${now.bpm} bpm`].filter(Boolean).join(', ')
  }

  const noteFor = (d: ImportDoc) => {
    if (d.use === 'setlist') return setlists.data.some((s) => s.title.trim().toLowerCase() === d.title.trim().toLowerCase()) ? 'You already have a setlist with this title, so it only fills in missing keys and tempos. Change the title to add it again.' : null
    if (d.use === 'skip') return songDocs.some((x) => titleKey(x.title) === titleKey(d.title)) ? 'Another file has the same title.' : null
    if (songDocs.find((x) => titleKey(x.title) === titleKey(d.title)) !== d) return 'Another file has the same title. Only the first one is used.'
    return [exists(d.title) && 'Already in your songs: only empty details are filled in.', d.text === null && 'The text of this kind of file can\'t be copied, so only the link is added.'].filter(Boolean).join(' ') || null
  }

  return (
    <>
      <PageHeader title="Import from Google Drive" back={back}>
        <button className={total ? 'btn-plain' : 'btn-primary'} disabled={busy || reading} onClick={choose}><FolderInput size={18} aria-hidden /> {reading ? 'Working…' : docs.length + sounds.length ? 'Choose more files' : 'Choose files'}</button>
      </PageHeader>
      {!docs.length && !sounds.length && (
        <Section title="How it works">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-bear-muted">
            <li>Choose your song documents, recordings and setlists. You can select several at once.</li>
            <li>Choose a setlist with keys and tempos together with your songs: songs that don't have them yet take them over.</li>
            <li>Check what the app found. Nothing is saved until you click the button at the bottom.</li>
          </ol>
          <p className="mt-4 text-sm text-bear-muted">The app can only open the files you choose. No AI is used, and nothing changes in your Drive.</p>
        </Section>
      )}

      {tabsUnknown && (
        <p className="card mb-3 text-sm text-bear-amber">The app couldn't check if your documents have tabs, so all tabs of a document are put together as one. To choose tabs, switch on the Google Docs API in your Google project, then reload this page and choose the files again.</p>
      )}
      {docs.map((d, at) => {
        const tabs = d.file.tab && docs.findIndex((x) => documentId(x.file) === documentId(d.file)) === at ? docs.filter((x) => documentId(x.file) === documentId(d.file)) : null
        const chooser = tabs && (
          <section className="card mb-3" aria-label={`Tabs of ${d.file.tab!.document}`}>
            <p className="font-medium break-words">{d.file.tab!.document}</p>
            <p className="mt-1 text-sm text-bear-muted">This document has {tabs.length} tabs. Tick the ones you want to import.</p>
            <ul className="mt-3 divide-y divide-bear-border">
              {tabs.map((t) => (
                <li key={t.file.id} className="py-3 last:pb-0">
                  <label className="flex items-start gap-3">
                    <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-bear-amber" checked={t.use !== 'skip'} onChange={(e) => changeDoc(t.file.id, { use: e.target.checked ? t.kind : 'skip' })} />
                    <span className="min-w-0 flex-1 break-words">
                      {t.file.tab!.title}
                      <span className="block text-sm text-bear-muted">{t.kind === 'setlist' ? `Looks like a setlist with ${count(setlistLines(t, known).filter((l) => l.use === 'song').length, 'song')}` : 'Looks like a song or other text'}</span>
                    </span>
                  </label>
                  <details className="mt-2 ml-8 text-sm"><summary className="link cursor-pointer">Show what's in it</summary><pre className="mt-2 max-h-80 overflow-auto font-mono text-xs whitespace-pre-wrap">{t.text}</pre></details>
                </li>
              ))}
            </ul>
            <button className="link mt-3 text-sm" onClick={() => {
              const all = tabs.every((t) => t.use !== 'skip')
              setDocs(docs.map((x) => (!tabs.includes(x) ? x : all ? { ...x, use: x.file.tab!.first ? x.kind : 'skip' } : x.use === 'skip' ? { ...x, use: x.kind } : x)))
            }}>{tabs.every((t) => t.use !== 'skip') ? 'Only the first tab' : 'Tick all tabs'}</button>
          </section>
        )
        if (d.file.tab && d.use === 'skip') return <Fragment key={d.file.id}>{chooser}</Fragment>
        const change = (changes: Partial<ImportDoc>) => changeDoc(d.file.id, changes)
        const note = noteFor(d)
        return (
          <Fragment key={d.file.id}>
          {chooser}
          <section className="card mb-3" aria-label={d.file.name}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-40 text-sm break-words text-bear-muted">{d.file.tab ? `${d.file.tab.document} › ${d.file.tab.title}` : d.file.name}</p>
              <Select label={`Use ${d.file.name} as`} hideLabel value={d.use} onChange={(v) => change({ use: v as ImportDoc['use'] })}>
                <option value="song">Song</option>
                {d.text !== null && <option value="setlist">Setlist</option>}
                <option value="skip">Leave out</option>
              </Select>
            </div>
            {note && <p className="mt-2 text-sm text-bear-amber">{note}</p>}
            {d.use === 'song' && (
              <>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Title" className="col-span-2" value={d.title} onChange={(title) => change({ title })} />
                  <Field label="Artist" className="col-span-2" value={d.artist} onChange={(v) => change({ artist: v || null })} />
                  <Field label="Key" value={d.musical_key} onChange={(v) => change({ musical_key: v || null })} />
                  <NumberField label="Bpm" step="1" min="1" value={d.bpm} empty={null} onNumber={(v) => change({ bpm: v && Math.round(v) })} />
                </div>
                {learned(d) && <p className="mt-2 text-sm text-bear-muted">From your setlist: {learned(d)}</p>}
                {d.text && <details className="mt-3 text-sm"><summary className="link cursor-pointer">Show the text</summary><pre className="mt-2 max-h-80 overflow-auto font-mono text-xs whitespace-pre">{d.text}</pre></details>}
              </>
            )}
            {d.use === 'setlist' && (
              <>
                <Field label="Title" className="mt-3" value={d.title} onChange={(title) => change({ title })} />
                <ul className="mt-3 divide-y divide-bear-border">
                  {setlistLines(d, known).map((l, i) => l.loose ? null : (
                    <li key={i} className="flex items-center gap-3 py-2 text-sm">
                      <span className={`min-w-0 flex-1 break-words ${l.use === 'skip' ? 'text-bear-muted line-through' : ''}`}>
                        {l.use === 'song' ? l.key ? known.find((s) => titleKey(s.title) === l.key)?.title : l.title : l.text}
                        {l.use === 'song' && (l.musical_key || l.bpm || l.notes) && <span className="block text-bear-muted">{[l.musical_key && `Key ${l.musical_key}`, l.bpm && `${l.bpm} bpm`, l.notes].filter(Boolean).join(' · ')}</span>}
                      </span>
                      <Select label={`Use "${l.text}" as`} hideLabel value={l.use} onChange={(v) => change({ lineUse: { ...d.lineUse, [i]: v as SetlistLine['use'] } })}>
                        <option value="song">{l.key ? 'Song' : 'New song'}</option>
                        <option value="text">Only text</option>
                        <option value="skip">Leave out</option>
                      </Select>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          </Fragment>
        )
      })}

      {sounds.length > 0 && (
        <Section title="Recordings">
          <ul className="divide-y divide-bear-border">
            {sounds.map((s) => {
              const [kind] = s.target.split(':')
              return (
                <li key={s.file.id} className="grid gap-2 py-3 first:pt-0 last:pb-0">
                  <p className="text-sm break-words text-bear-muted">{s.file.name}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select label="Belongs to" value={s.target} onChange={(target) => changeSound(s.file.id, { target })}>
                      <option value="">Leave out</option>
                      <option value="new">A new song</option>
                      {songDocs.map((d) => <option key={d.file.id} value={`doc:${d.file.id}`}>{d.title}</option>)}
                      {songs.filter((x) => !songDocs.some((d) => titleKey(d.title) === titleKey(x.title))).map((x) => <option key={x.id} value={`song:${x.id}`}>{x.title}</option>)}
                    </Select>
                    {kind === 'new' && <Field label="Title" value={s.title} onChange={(title) => changeSound(s.file.id, { title })} />}
                    {s.target && <Field label="Name of this recording (optional)" placeholder="Without drums" value={s.label} onChange={(label) => changeSound(s.file.id, { label })} />}
                  </div>
                </li>
              )
            })}
          </ul>
        </Section>
      )}

      {docs.length + sounds.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button className="btn-primary" disabled={busy || reading || !total} onClick={async () => {
            if (await run(() => save({
              ...plan,
              create: plan.create.map((s) => markOwn(s, band)),
              update: plan.update.map((u) => ({ ...u, changes: markOwn(u.changes, band, songs.find((s) => s.id === u.id)?.is_cover) })),
            }), 'Imported')) navigate(plan.setlists.length ? '/setlists' : '/setlists/songs')
          }}>{busy ? 'Saving…' : 'Save'}</button>
          <p className="text-sm text-bear-muted">
            {[plan.create.length && count(plan.create.length, 'new song'), plan.update.length && `${count(plan.update.length, 'song')} completed`, plan.setlists.length && count(plan.setlists.length, 'setlist')].filter(Boolean).join(', ') || 'Nothing new to save'}
          </p>
        </div>
      )}
    </>
  )
}
