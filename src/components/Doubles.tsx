import { useState } from 'react'
import toast from 'react-hot-toast'
import { useRun } from '../lib/hooks'
import { mergeGigs } from '../lib/mergeGigs'
import type { Gig } from '../lib/types'
import { shortDate } from '../utils/format'
import { doubles, filledIn } from '../utils/sameGig'

const KEY = 'not-the-same-gig'
const pairKey = (a: Gig, b: Gig) => [a.id, b.id].sort().join('+')

/** Gigs on the same day, with a button to put them together. For admins. */
export function Doubles({ gigs }: { gigs: Gig[] }) {
  const [apart, setApart] = useState<string[]>(() => JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  const pairs = doubles(gigs).filter(([a, b]) => !apart.includes(pairKey(a, b)))
  if (!pairs.length) return null
  const keepApart = (a: Gig, b: Gig) => {
    const next = [...apart, pairKey(a, b)]
    localStorage.setItem(KEY, JSON.stringify(next))
    setApart(next)
  }
  return (
    <section className="mb-8">
      <h2 className="mb-1 font-semibold">{pairs.length === 1 ? 'Two gigs on one day' : 'Days with two gigs'}</h2>
      <p className="mb-3 text-sm text-bear-muted">Is it one gig? Then merge them: the app keeps one and fills in what is missing from the other.</p>
      <div className="grid gap-2">
        {pairs.map(([a, b]) => <Pair key={pairKey(a, b)} a={a} b={b} onApart={() => keepApart(a, b)} />)}
      </div>
    </section>
  )
}

function Pair({ a, b, onApart }: { a: Gig; b: Gig; onApart: () => void }) {
  const [keepId, setKeepId] = useState(filledIn(b) > filledIn(a) ? b.id : a.id)
  const { run, busy } = useRun()
  const keep = keepId === a.id ? a : b
  const other = keep === a ? b : a
  const merge = () => {
    if (!window.confirm(`Merge into "${keep.title}"? "${other.title}" will be gone from the app. This can't be undone.`)) return
    run(async () => {
      await mergeGigs(keep, other)
      if (keep.calendar_event_id && other.calendar_event_id) {
        toast(`"${other.title}" is still in the band's Google Calendar, as an event made there. Delete it in Google if you don't need it.`, { duration: 10000 })
      }
    }, 'Merged')
  }
  return (
    <div className="card">
      <p className="mb-2 font-medium">{shortDate(a.gig_date)}</p>
      <fieldset>
        <legend className="mb-1 text-sm text-bear-muted">Keep this one</legend>
        {[a, b].map((g) => (
          <label key={g.id} className="flex items-start gap-2 py-1">
            <input type="radio" className="mt-1" name={`keep-${a.id}-${b.id}`} checked={keepId === g.id} onChange={() => setKeepId(g.id)} />
            <span>{g.title}{g.venue_name !== g.title && <span className="text-bear-muted"> · {g.venue_name}</span>}</span>
          </label>
        ))}
      </fieldset>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy} onClick={merge}>Merge</button>
        <button className="btn-plain" disabled={busy} onClick={onApart}>Not the same gig</button>
      </div>
    </div>
  )
}
