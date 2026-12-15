import { useEffect, useState } from 'react'
import { addDays, addWeeks, format } from 'date-fns'
import { CalendarSearch } from 'lucide-react'
import { gigWindow } from '../lib/calendarApi'
import { busyTimes } from '../lib/bandCalendar'
import { connectGoogle, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useMembers, useRows, useRun } from '../lib/hooks'
import type { Gig, MemberBusy, Rehearsal } from '../lib/types'
import { datesBetween, freeSlots, interval, rulesOn, type Interval } from '../utils/availability'
import { shortDate, time } from '../utils/format'
import { Empty, Field, Section, Select } from './ui'

interface Choice { date: string; slots: Interval[]; missing?: string }

/**
 * Looks for days on which everybody can rehearse: calendars, weekly busy times, gigs and other rehearsals.
 * Says who can't, but never why or when somebody is busy: that is private.
 */
export function FreeDays({ onPlan }: { onPlan: (date: string, start: string, end: string) => void }) {
  const members = (useMembers().data ?? []).filter((m) => m.is_active && !m.is_substitute)
  const gigs = useRows<Gig>('gigs', {}, 'gig_date')
  const rehearsals = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date')
  const weekly = useRows<MemberBusy>('member_busy')
  const { run, busy } = useRun()
  const [without, setWithout] = useState<Set<string>>(new Set())
  const [weeks, setWeeks] = useState('4')
  const [minutes, setMinutes] = useState('120')
  const [days, setDays] = useState('all')
  const [from, setFrom] = useState('10:00')
  const [to, setTo] = useState('22:30')
  const [found, setFound] = useState<{ choices: Choice[]; almost: Choice[]; notes: string[] } | null>(null)
  useEffect(() => {
    if (isGoogleConfigured) preloadGoogle().catch(() => {}) // reported when the button is used
  }, [])

  const change = (set: (v: string) => void) => (v: string) => {
    set(v)
    setFound(null)
  }
  const needed = members.filter((m) => !without.has(m.id))

  const search = () => run(async () => {
    const start = format(addDays(new Date(), 1), 'yyyy-MM-dd')
    const end = format(addWeeks(new Date(), Number(weeks)), 'yyyy-MM-dd')
    const ids = needed.flatMap((m) => m.google_calendar_id ?? [])
    const notes: string[] = []
    let calendars = new Map<string, Interval[] | null>()
    if (ids.length && isGoogleConfigured) {
      await connectGoogle()
      calendars = await busyTimes(ids, start, format(addDays(new Date(`${end}T00:00`), 1), 'yyyy-MM-dd'))
    }
    const rules = new Map((weekly.data ?? []).map((w) => [w.member_id, w.times]))
    for (const m of needed) {
      if (m.google_calendar_id && calendars.get(m.google_calendar_id)) continue
      const reason = m.google_calendar_id ? `The calendar of ${m.name} is not shared with you` : `${m.name} has no calendar linked`
      notes.push(`${reason}${rules.get(m.id)?.length ? ', so only the weekly times count' : ', and there are no weekly times. Ask them yourself'}.`)
    }
    const planned = [
      ...(gigs.data ?? []).filter((g) => g.status !== 'cancelled').map((g) => gigWindow(g.gig_date, g.set_start_time, g.set_end_time)),
      ...(rehearsals.data ?? []).map((r) => (!r.start_time ? interval(r.rehearsal_date, '00:00', '00:00') : r.end_time ? interval(r.rehearsal_date, r.start_time, r.end_time) : { from: new Date(`${r.rehearsal_date}T${time(r.start_time)}`), to: new Date(new Date(`${r.rehearsal_date}T${time(r.start_time)}`).getTime() + 3 * 3600_000) })),
    ]
    const dayBefore = (date: string) => format(addDays(new Date(`${date}T00:00`), -1), 'yyyy-MM-dd') // a night shift runs on
    const choices = datesBetween(start, end)
      .filter((date) => {
        const weekend = [0, 6].includes(new Date(`${date}T00:00`).getDay())
        return days === 'all' || (days === 'weekend') === weekend
      })
      .map((date): Choice => {
        const slotsFor = (people: typeof needed) => freeSlots(interval(date, from, to), [
          ...planned,
          ...people.flatMap((m) => [...(calendars.get(m.google_calendar_id ?? '') ?? []), ...rulesOn(dayBefore(date), rules.get(m.id) ?? []), ...rulesOn(date, rules.get(m.id) ?? [])]),
        ], Number(minutes))
        const slots = slotsFor(needed)
        if (slots.length || needed.length < 2) return { date, slots }
        // Nobody else in the way: say who it depends on
        const alone = needed.filter((m) => slotsFor(needed.filter((x) => x !== m)).length)
        return alone.length === 1 ? { date, slots: [], missing: alone[0].name } : { date, slots: [] }
      })
    setFound({ choices: choices.filter((c) => c.slots.length), almost: choices.filter((c) => c.missing), notes })
  })

  return (
    <Section title="Find a day to rehearse">
      <p className="mb-4 text-sm text-bear-muted">Looks at everyone's calendar, their weekly times and what is planned already. You see who can, not why somebody can't.</p>
      <fieldset className="mb-4">
        <legend className="mb-2 text-sm text-bear-muted">Who has to be there?</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {members.map((m) => (
            <label key={m.id} className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={!without.has(m.id)} onChange={() => {
              const next = new Set(without)
              if (!next.delete(m.id)) next.add(m.id)
              setWithout(next)
              setFound(null)
            }} /> {m.name}</label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
        <Select label="Look ahead" value={weeks} onChange={change(setWeeks)}>
          <option value="2">2 weeks</option><option value="4">4 weeks</option><option value="8">8 weeks</option>
        </Select>
        <Select label="At least" value={minutes} onChange={change(setMinutes)}>
          {[60, 90, 120, 150, 180, 240].map((m) => <option key={m} value={m}>{m / 60} {m === 60 ? 'hour' : 'hours'}</option>)}
        </Select>
        <Select label="Days" value={days} onChange={change(setDays)}>
          <option value="all">Any day</option><option value="week">Monday to Friday</option><option value="weekend">Weekend</option>
        </Select>
        <Field label="Not before" type="time" required value={from} onChange={change(setFrom)} />
        <Field label="Done by" type="time" required value={to} onChange={change(setTo)} />
        <button className="btn-primary" disabled={busy || !needed.length || !from || !to || gigs.isPending || rehearsals.isPending || weekly.isPending} onClick={search}><CalendarSearch size={16} aria-hidden /> {busy ? 'Looking…' : 'Find days'}</button>
      </div>
      {found && (
        <div className="mt-5" aria-live="polite">
          {found.notes.map((n) => <p key={n} className="mb-2 text-sm text-bear-gold">{n}</p>)}
          {found.choices.length === 0 && <Empty>No day works for everyone. Try a shorter rehearsal, more weeks, or leave someone out.</Empty>}
          <ul className="divide-y divide-bear-border">
            {found.choices.map((c) => c.slots.map((s) => (
              <li key={s.from.toISOString()} className="flex items-center justify-between gap-3 py-3">
                <span><span className="font-medium">{shortDate(c.date)}</span><span className="block text-sm text-bear-muted">Free {format(s.from, 'HH:mm')} – {format(s.to, 'HH:mm')}</span></span>
                <button className="btn-plain" onClick={() => {
                  const start = format(s.from, 'HH:mm')
                  onPlan(c.date, start, format(new Date(s.from.getTime() + Number(minutes) * 60_000), 'HH:mm'))
                }}>Plan</button>
              </li>
            )))}
          </ul>
          {found.almost.length > 0 && (
            <details className="mt-4 text-sm" open={!found.choices.length}>
              <summary className="cursor-pointer text-bear-muted">Days when only one person can't</summary>
              <ul className="mt-2 grid gap-1">
                {found.almost.map((c) => <li key={c.date}><span className="font-medium">{shortDate(c.date)}</span> <span className="text-bear-muted">{c.missing} can't</span></li>)}
              </ul>
            </details>
          )}
        </div>
      )}
    </Section>
  )
}
