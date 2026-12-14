import { useState } from 'react'
import { ExternalLink, FolderInput, Plus, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { pickFiles } from '../lib/driveApi'
import { isGoogleConfigured } from '../lib/googleAuth'
import type { Recording } from '../lib/types'
import { addRecordings, recordingName } from '../utils/recordings'
import { googlePreview, webLink } from '../utils/setlist'
import { fileLink, isSound, recordingLabel } from '../utils/songImport'
import { Field, Section } from './ui'

/** Every recording with its own player. Opening one closes the other, so they never play through each other. */
export function Recordings({ list: all }: { list: Recording[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const list = all.filter((r) => webLink(r.url))
  if (!list.length) return null
  return (
    <div className="card">
      {list.length > 1 && <p className="mb-1 font-semibold">Recordings</p>}
      <ul className="divide-y divide-bear-border">
        {list.map((r, i) => {
          const url = webLink(r.url)!
          const preview = googlePreview(url)
          const isAudio = !preview && /\.(mp3|m4a|wav|ogg|aac|flac)(\?|$)/i.test(url)
          const name = recordingName(list, i)
          return (
            <li key={`${i} ${url}`} className={list.length > 1 ? 'py-3 last:pb-0' : ''}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className={`min-w-0 break-words ${list.length > 1 ? '' : 'font-semibold'}`}>{name}</span>
                <span className="flex items-center gap-4 text-sm">
                  {(preview || isAudio) && <button className="link" aria-expanded={open === url} aria-label={`${open === url ? 'Hide' : 'Play here'}: ${name}`} onClick={() => setOpen(open === url ? null : url)}>{open === url ? 'Hide' : 'Play here'}</button>}
                  <a className="link inline-flex items-center gap-1" href={url} target="_blank" rel="noreferrer" aria-label={`Open: ${name}`}><ExternalLink size={14} aria-hidden /> Open</a>
                </span>
              </div>
              {open === url && (preview
                // Google's player is 206 pixels high: anything lower cuts off its waveform
                ? <iframe className="mt-3 h-52 w-full rounded-lg bg-bear-bg3" src={preview} title={name} allow="autoplay" />
                : <audio className="mt-3 w-full" controls autoPlay src={url} />)}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function RecordingsEditor({ song, list, onChange }: { song: { title: string; artist: string | null }; list: Recording[]; onChange: (list: Recording[]) => void }) {
  const [busy, setBusy] = useState(false)
  const change = (at: number, changes: Partial<Recording>) => onChange(list.map((r, i) => (i === at ? { ...r, ...changes } : r)))
  const pick = async () => {
    setBusy(true)
    try {
      const files = await pickFiles()
      const sounds = files.filter(isSound)
      if (sounds.length < files.length) toast('Only recordings were added.')
      onChange(addRecordings(list, sounds.map((f) => ({ label: recordingLabel(f.name, song), url: fileLink(f) }))))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section title="Recordings">
      {!list.length && <p className="text-sm text-bear-muted">Add as many as you like, such as a version without drums, or every instrument on its own.</p>}
      <ul className="grid gap-3">
        {list.map((r, i) => (
          <li key={i} className="flex items-end gap-2 rounded-lg border border-bear-border p-3">
            <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
              <Field label="Name" placeholder="Without drums" value={r.label} onChange={(label) => change(i, { label })} />
              <Field label="Link" type="url" required placeholder="https://drive.google.com/file/d/…" value={r.url} onChange={(url) => change(i, { url })} />
            </div>
            <button type="button" className="p-2 text-bear-muted hover:text-bear-red" aria-label={`Remove ${recordingName(list, i)}`} onClick={() => onChange(list.filter((_, x) => x !== i))}><Trash2 size={18} /></button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        {isGoogleConfigured && <button type="button" className="btn-plain" disabled={busy} onClick={pick}><FolderInput size={16} aria-hidden /> {busy ? 'Working…' : 'Choose from Google Drive'}</button>}
        <button type="button" className="btn-plain" onClick={() => onChange([...list, { label: '', url: '' }])}><Plus size={16} aria-hidden /> Add a link</button>
      </div>
    </Section>
  )
}
