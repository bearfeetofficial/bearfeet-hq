import { useState } from 'react'
import toast from 'react-hot-toast'
import { useRun } from '../lib/hooks'
import { mergeRehearsals } from '../lib/mergeRehearsals'
import type { Rehearsal } from '../lib/types'
import { rehearsalDoubles, rehearsalFilledIn } from '../utils/events'
import { shortDate, timeRange } from '../utils/format'

const KEY = 'not-the-same-rehearsal'
const pairKey = (a: Rehearsal, b: Rehearsal) => [a.id, b.id].sort().join('+')
const what = (r: Rehearsal) => (r.kind === 'creation' ? 'creation day' : 'rehearsal')

/** Two rehearsals or creation days on the same day, with a button to put them together. For admins. */
export function RehearsalDoubles({ rehearsals }: { rehearsals: Rehearsal[] }) {
  const [apart, setApart] = useState<string[]>(() => JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  const pairs = rehearsalDoubles(rehearsals).filter(([a, b]) => !apart.includes(pairKey(a, b)))
  if (!pairs.length) return null
  const keepApart = (a: Rehearsal, b: Rehearsal) => {
    const next = [...apart, pairKey(a, b)]
    localStorage.setItem(KEY, JSON.stringify(next))
    setApart(next)
  }
  const kinds = new Set(pairs.map(([a]) => what(a)))
  const name = kinds.size === 1 ? `${[...kinds][0]}s` : 'rehearsals or creation days'
  return (
    <section className="mb-8">
      <h2 className="mb-1 font-semibold">{pairs.length === 1 ? `Two ${name} on one day` : `Days with two ${name}`}</h2>
      <p className="mb-3 text-sm text-bear-muted">Put in twice? Then merge them: the app keeps one and takes over what's missing, the answers and the comments from the other.</p>
      <div className="grid gap-2">
        {pairs.map(([a, b]) => <Pair key={pairKey(a, b)} a={a} b={b} onApart={() => keepApart(a, b)} />)}
      </div>
    </section>
  )
}

function Pair({ a, b, onApart }: { a: Rehearsal; b: Rehearsal; onApart: () => void }) {
  const [keepId, setKeepId] = useState(rehearsalFilledIn(b) > rehearsalFilledIn(a) ? b.id : a.id)
  const { run, busy } = useRun()
  const keep = keepId === a.id ? a : b
  const other = keep === a ? b : a
  const merge = () => {
    if (!window.confirm(`Merge into "${keep.title}"? "${other.title}" will be gone from the app. This can't be undone.`)) return
    run(async () => {
      await mergeRehearsals(keep, other)
      if (other.calendar_event_id && keep.calendar_event_id) {
        toast(`"${other.title}" is still in the band's Google Calendar. The app won't show it again; delete it in Google if you don't need it.`, { duration: 10000 })
      }
    }, 'Merged')
  }
  return (
    <div className="card">
      <p className="mb-2 font-medium">{shortDate(a.rehearsal_date)}</p>
      <fieldset>
        <legend className="mb-1 text-sm text-bear-muted">Keep this one</legend>
        {[a, b].map((r) => (
          <label key={r.id} className="flex items-start gap-2 py-1">
            <input type="radio" className="mt-1" name={`keep-${a.id}-${b.id}`} checked={keepId === r.id} onChange={() => setKeepId(r.id)} />
            <span>{r.title}<span className="text-bear-muted"> · {[r.start_time ? timeRange(r.start_time, r.end_time) : 'All day', r.location_name].filter(Boolean).join(' · ')}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy} onClick={merge}>Merge</button>
        <button className="btn-plain" disabled={busy} onClick={onApart}>Not the same {what(a)}</button>
      </div>
    </div>
  )
}
