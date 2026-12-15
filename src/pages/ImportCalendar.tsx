import { useEffect, useState } from 'react'
import { addYears, format } from 'date-fns'
import { CalendarSearch } from 'lucide-react'
import toast from 'react-hot-toast'
import { KindBadge } from '../components/inquiry'
import { Badge, Empty, Field, Loading, PageHeader, Section, Select } from '../components/ui'
import { mailbox } from '../lib/gmailApi'
import { connectCalendar, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useMembers, useRows, useRun, useSettings } from '../lib/hooks'
import { EVENTS_AT_ONCE, matchFor, readCalendar, takeOver, takeOverRehearsal, type EventGig, type EventRehearsal } from '../lib/importCalendar'
import { markScanned } from '../lib/inquiries'
import { WhoFor } from '../components/WhoFor'
import { useMe } from '../lib/auth'
import type { Gig, Member, Rehearsal } from '../lib/types'
import { KINDS } from '../utils/events'
import { euro, shortDate, timeRange, today } from '../utils/format'

/** Makes gigs, bookers, rehearsals and creation days from what is in the band's Google Calendar, or adds it to the gigs that are here already. */
export default function ImportCalendar() {
  const settings = useSettings()
  const gigs = useRows<Gig>('gigs', {}, 'gig_date')
  const { run, busy } = useRun()
  const [from, setFrom] = useState(() => today())
  const [until, setUntil] = useState(() => format(addYears(new Date(), 1), 'yyyy-MM-dd'))
  const [account, setAccount] = useState<string | null>(null)
  const [found, setFound] = useState<EventGig[]>([])
  const [off, setOff] = useState<Set<string>>(new Set())
  const [target, setTarget] = useState<Record<string, string>>({}) // a gig's id, or 'new'
  const [more, setMore] = useState(false)
  const [practice, setPractice] = useState<EventRehearsal[]>([])
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (isGoogleConfigured) preloadGoogle().catch(() => {}) // reported when the button is used
  }, [])
  if (gigs.isPending || !settings) return <Loading />
  if (!isGoogleConfigured) return <Empty>This works once Google is connected.</Empty>

  const all = gigs.data ?? []
  const invalid = !from || !until || from > until
  const choose = (e: EventGig, known: Gig[]) => (target[e.event.id] === 'new' ? undefined : known.find((g) => g.id === target[e.event.id]) ?? matchFor(known, e))
  const chosen = found.filter((e) => !off.has(e.event.id))

  const read = () => run(async () => {
    await connectCalendar()
    const mine = await mailbox()
    if (settings.calendar_account && mine.toLowerCase() !== settings.calendar_account.toLowerCase()) throw new Error(`You are connected as ${mine}. The band calendar is the one of ${settings.calendar_account}.`)
    setAccount(mine)
    const result = await readCalendar(from, until, [...found, ...practice].map((e) => e.event.id))
    setFound([...found, ...result.found])
    setPractice([...practice, ...result.rehearsals])
    setOff(new Set([...off, ...result.found.filter((e) => !e.agreed).map((e) => e.event.id)]))
    setMore(result.more)
    setDone(true)
    if (result.aiError) toast.error(`The AI stopped early. ${result.aiError}`, { duration: 8000 })
  })

  const save = () => run(async () => {
    const known = [...all]
    for (const e of chosen) {
      const into = choose(e, known) ?? null
      const gig = await takeOver(e, into, settings)
      if (gig) {
        const at = known.findIndex((g) => g.id === gig.id)
        if (at >= 0) known[at] = gig
        else known.push(gig) // the next event may be about this one
      }
      // One by one, so that a failure halfway doesn't add the first ones twice
      setFound((f) => f.filter((x) => x !== e))
    }
  }, 'Added to your gigs')

  const dismiss = () => run(async () => {
    await markScanned(found.filter((e) => off.has(e.event.id)).map((e) => e.event.id), 'calendar_skip')
    setFound(chosen)
  })

  return (
    <>
      <PageHeader title="Take over from Google" back={{ to: '/calendar', label: 'Calendar' }} />
      <Section title="Read the band calendar">
        <p className="mb-4 text-sm text-bear-muted">The AI reads the events, {EVENTS_AT_ONCE} at a time, and picks out the gigs and their contacts. The rest become rehearsals and creation days. Events that repeat, or that say rehearsal, repetitie or creatie in their title, don't go to the AI. Nothing is saved until you add it, and nothing in Google changes.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-40" label="From" type="date" required disabled={busy} value={from} onChange={(v) => { setFrom(v); setMore(false); setDone(false) }} />
          <Field className="w-40" label="Until" type="date" required disabled={busy} value={until} onChange={(v) => { setUntil(v); setMore(false); setDone(false) }} />
          <button className="btn-primary" disabled={busy || invalid} onClick={read}><CalendarSearch size={16} aria-hidden /> {busy ? 'Working…' : more ? 'Read the next 20' : 'Read the calendar'}</button>
        </div>
        {account && <p className="mt-3 text-sm text-bear-muted">Calendar of {account}</p>}
        {done && !busy && found.length === 0 && practice.length === 0 && <p className="mt-3 text-sm">{more ? 'Nothing new in this part. There is more to read.' : 'Nothing here that the app does not know yet.'}</p>}
      </Section>
      {found.length > 0 && (
        <Section title={`${found.length} found`}>
          <ul className="divide-y divide-bear-border">
            {found.map((e) => {
              const id = e.event.id
              const day = all.filter((g) => g.gig_date === e.event.date && g.status !== 'cancelled')
              const into = choose(e, all)
              const f = e.fields
              return (
                <li key={id} className="py-4 first:pt-0">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-bear-amber" checked={!off.has(id)} onChange={() => {
                      const next = new Set(off)
                      if (!next.delete(id)) next.add(id)
                      setOff(next)
                    }} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{e.event.title}</span>
                      <span className="block text-sm break-words text-bear-muted">{[shortDate(e.event.date), timeRange(f.start_time ?? null, f.end_time ?? null), f.venue_name, f.venue_address].filter(Boolean).join(' · ')}</span>
                      <span className="block text-sm break-words text-bear-muted">{[f.sender_name, f.organization, f.sender_email, f.sender_phone, f.offered_fee && euro(f.offered_fee)].filter(Boolean).join(' · ') || 'No contact in this event'}</span>
                      <span className="mt-2 flex flex-wrap gap-1">
                        <KindBadge kind={f.occasion} />
                        {into ? <Badge tone="green">Same as a gig you have</Badge> : e.agreed ? <Badge tone="blue">New gig</Badge> : <Badge tone="grey">Option or cancelled, contact only</Badge>}
                      </span>
                    </span>
                  </label>
                  {day.length > 0 && (
                    <div className="mt-3 ml-8">
                      <Select label="Add it to" value={into?.id ?? 'new'} onChange={(v) => setTarget({ ...target, [id]: v })}>
                        {day.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
                        <option value="new">{e.agreed ? 'A new gig' : 'No gig, keep the contact only'}</option>
                      </Select>
                      {into && <p className="mt-1 text-sm text-bear-muted">Only fills in what is still empty there.</p>}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy || !chosen.length} onClick={save}>Add {chosen.length} selected</button>
            {chosen.length < found.length && <button className="btn-plain" disabled={busy} onClick={dismiss}>Never show the {found.length - chosen.length} others again</button>}
          </div>
        </Section>
      )}
      {practice.length > 0 && <Practice items={practice} onDone={(ids) => setPractice(practice.filter((e) => !ids.includes(e.event.id)))} />}
    </>
  )
}

/** Rehearsals and creation days: everything in the band calendar that is not a gig. */
function Practice({ items, onDone }: { items: EventRehearsal[]; onDone: (ids: string[]) => void }) {
  const me = useMe()
  const members = useMembers().data ?? []
  const last = (useRows<Rehearsal>('rehearsals', { kind: 'creation' }, 'rehearsal_date').data ?? []).at(-1)
  const { run, busy } = useRun()
  // What you changed; the rest goes by what the app thinks. Stays right when the list grows or shrinks.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const [kinds, setKinds] = useState<Record<string, Rehearsal['kind']>>({})
  const isOn = (e: EventRehearsal) => ticked[e.event.id] ?? e.sure
  const kindOf = (e: EventRehearsal) => kinds[e.event.id] ?? e.kind
  const [onlyFor, setOnlyFor] = useState<string[] | null>(null)
  const who = onlyFor ?? last?.only_for ?? [me.id]
  const chosen = items.filter(isOn)
  const creations = chosen.filter((e) => kindOf(e) === 'creation').length
  return (
    <Section title={`Rehearsals and creation days (${items.length})`}>
      <p className="mb-4 text-sm text-bear-muted">Untick what isn't band stuff. Ticked ones that were unsure are on a gig's day or were read before.</p>
      <ul className="divide-y divide-bear-border">
        {items.map((e) => {
          const id = e.event.id
          return (
            <li key={id} className="flex items-start gap-3 py-3">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-bear-amber" aria-label={`Take over ${e.event.title}`} checked={isOn(e)} onChange={() => setTicked({ ...ticked, [id]: !isOn(e) })} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium break-words">{e.event.title}</span>
                <span className="block text-sm break-words text-bear-muted">{[shortDate(e.event.date), e.event.start ? timeRange(e.event.start, e.event.end) : 'All day', e.event.location, e.event.repeats && 'Repeats'].filter(Boolean).join(' · ')}</span>
              </span>
              <button className="shrink-0" onClick={() => setKinds({ ...kinds, [id]: kindOf(e) === 'creation' ? 'rehearsal' : 'creation' })} aria-label={`Change kind of ${e.event.title}`}>
                <Badge tone={KINDS[kindOf(e) === 'creation' ? 'Creation day' : 'Rehearsal'].tone}>{kindOf(e) === 'creation' ? 'Creation day' : 'Rehearsal'}</Badge>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-bear-muted">Tap the label to switch between rehearsal and creation day.</p>
      {creations > 0 && <div className="mt-4"><WhoFor members={members as Member[]} value={who} onChange={setOnlyFor} /></div>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy || !chosen.length} onClick={() => run(async () => {
          const done: string[] = []
          try {
            for (const e of chosen) {
              await takeOverRehearsal({ ...e, kind: kindOf(e) }, who)
              done.push(e.event.id)
            }
          } finally {
            onDone(done) // one by one, so that a failure halfway doesn't add the first ones twice
          }
        }, `Added ${chosen.length}`)}>Add {chosen.length} selected</button>
        {chosen.length < items.length && (
          <button className="btn-plain" disabled={busy} onClick={() => run(async () => {
            const others = items.filter((e) => !isOn(e)).map((e) => e.event.id)
            await markScanned(others, 'calendar_skip')
            onDone(others)
          })}>Never show the {items.length - chosen.length} others again</button>
        )}
      </div>
    </Section>
  )
}
