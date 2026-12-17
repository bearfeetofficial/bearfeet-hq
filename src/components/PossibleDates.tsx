import { useState } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { CalendarSearch } from 'lucide-react'
import { busyTimes } from '../lib/bandCalendar'
import { gigWindow } from '../lib/calendarApi'
import { connectGoogle, isGoogleConfigured } from '../lib/googleAuth'
import { useRows, useRun } from '../lib/hooks'
import { updateCalendars } from '../lib/inquiries'
import { db } from '../lib/supabase'
import type { Gig, Inquiry, Member, MemberBusy } from '../lib/types'
import type { Interval } from '../utils/availability'
import { shortDate } from '../utils/format'
import { checkDates, checkText, comingDates } from '../utils/openDates'
import { Section, Select } from './ui'

const DAYS_PER_LOOKUP = 56 // Google answers for a limited period at a time

/** Busy times for a long stretch, a few weeks at a time. */
async function busyFor(ids: string[], first: string, last: string) {
  const all = new Map<string, Interval[] | null>()
  for (let from = first; from <= last; from = format(addDays(parseISO(from), DAYS_PER_LOOKUP), 'yyyy-MM-dd')) {
    const until = [format(addDays(parseISO(from), DAYS_PER_LOOKUP - 1), 'yyyy-MM-dd'), last].sort()[0]
    for (const [id, busy] of await busyTimes(ids, from, until)) {
      const before = all.get(id)
      all.set(id, busy === null || before === null ? null : [...(before ?? []), ...busy])
    }
  }
  return all
}

/**
 * For a venue that asks which dates suit us: who can play on each date, which dates to offer, and which one they chose.
 * Says who can't, never why: that is private.
 */
export function PossibleDates({ inquiry, band }: { inquiry: Inquiry; band: Member[] }) {
  const { run, busy } = useRun()
  const gigs = useRows<Gig>('gigs', {}, 'gig_date')
  const weekly = useRows<MemberBusy>('member_busy')
  const [calendars, setCalendars] = useState<Map<string, Interval[] | null> | null>(null)
  const people = band.filter((m) => m.is_active && !m.is_substitute)
  const dates = comingDates(inquiry)
  const passed = (inquiry.open_dates ?? []).length - dates.length
  const offered = (inquiry.offered_dates ?? []).filter((d) => dates.includes(d))
  const rules = new Map((weekly.data ?? []).map((w) => [w.member_id, w.times]))
  const checks = checkDates(
    dates,
    (d) => gigWindow(d, inquiry.start_time, inquiry.end_time),
    people.map((m) => ({ name: m.name, weekly: rules.get(m.id) ?? [], calendar: calendars ? (m.google_calendar_id ? calendars.get(m.google_calendar_id) ?? null : null) : undefined })),
    gigs.data ?? [],
  )
  const good = checks.filter((c) => checkText(c).good).map((c) => c.date)
  const unshared = calendars ? people.filter((m) => !m.google_calendar_id || !calendars.get(m.google_calendar_id)).map((m) => m.name) : []

  const offer = (next: string[]) => run(() => db.update<Inquiry>('gig_inquiries', inquiry.id, { offered_dates: next.length ? [...new Set(next)].sort() : null }))
  const check = () => run(async () => {
    await connectGoogle()
    const ids = people.flatMap((m) => m.google_calendar_id ?? [])
    setCalendars(ids.length ? await busyFor(ids, dates[0], dates.at(-1)!) : new Map())
  }, 'Calendars checked')
  const chosen = (date: string) => {
    if (!window.confirm(`Did they choose ${shortDate(date)}? It becomes a request for that date, and you ask the band who can play.`)) return
    run(async () => {
      const updated = await db.update<Inquiry>('gig_inquiries', inquiry.id, { proposed_date: date, open_dates: null, offered_dates: null })
      await updateCalendars(updated, band).catch(() => {}) // only while Google is connected; "Check calendars" does it later
    }, 'Now ask the band who can play')
  }

  return (
    <Section title="Which dates can we offer?" action={isGoogleConfigured && dates.length > 0 && (
      <button className="btn-plain" disabled={busy} onClick={check}><CalendarSearch size={16} aria-hidden /> Check calendars</button>
    )}>
      <p className="mb-3 text-sm text-bear-muted">
        They asked which dates suit us. Tick the dates to offer: the reply below names them.
        {!calendars && ' Weekly busy times and gigs count already. "Check calendars" adds everyone\'s Google Calendar.'}
      </p>
      {unshared.length > 0 && <p className="mb-3 text-sm text-bear-gold">No calendar to check for {unshared.join(', ')}: only their weekly busy times count.</p>}
      {dates.length === 0 ? <p className="text-sm">All the possible dates have passed.</p> : (
        <>
          <ul className="divide-y divide-bear-border">
            {checks.map((c) => {
              const { text, good: ok } = checkText(c)
              return (
                <li key={c.date}>
                  <label className="flex cursor-pointer items-start gap-3 py-2.5">
                    <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-bear-amber" disabled={busy} checked={offered.includes(c.date)}
                      onChange={(e) => offer(e.target.checked ? [...offered, c.date] : offered.filter((d) => d !== c.date))} />
                    <span>
                      <span className="font-medium">{shortDate(c.date)}</span>
                      <span className={`block text-sm ${ok ? (c.unsure.length ? 'text-bear-muted' : 'text-bear-green') : 'text-bear-red'}`}>{text}</span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {good.length > 0 && good.join() !== offered.join() && (
              <button className="btn-plain" disabled={busy} onClick={() => offer(good)}>Tick the {good.length} {good.length === 1 ? 'date' : 'dates'} that work</button>
            )}
            {offered.length > 0 && <button className="btn-plain" disabled={busy} onClick={() => offer([])}>Untick all</button>}
          </div>
          <div className="mt-5 max-w-xs">
            <Select label="They chose a date?" value="" disabled={busy} onChange={chosen}>
              <option value="" disabled>Choose the date…</option>
              {[...offered, ...dates.filter((d) => !offered.includes(d))].map((d) => <option key={d} value={d}>{shortDate(d)}{offered.includes(d) ? ' (offered)' : ''}</option>)}
            </Select>
          </div>
        </>
      )}
      {passed > 0 && <p className="mt-3 text-sm text-bear-muted">{passed} {passed === 1 ? 'date has' : 'dates have'} passed.</p>}
    </Section>
  )
}
