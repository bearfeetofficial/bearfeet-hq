import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarCheck, CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CalendarTabs } from '../components/CalendarTabs'
import { Badge, Loading, PageHeader, RowLink, Section } from '../components/ui'
import { useMe } from '../lib/auth'
import { busyTimes, eventId, listEvents } from '../lib/bandCalendar'
import { useCalendar } from '../lib/calendar'
import { mailbox } from '../lib/gmailApi'
import { connectCalendar, connectGoogle, hasCalendar, isConnected, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { BandGig, BandSettings, Gig, Inquiry, MemberBusy, Rehearsal } from '../lib/types'
import { interval, overlaps, rulesOn } from '../utils/availability'
import { longDate, timeRange, today } from '../utils/format'

const KINDS = {
  Gig: { dot: 'bg-bear-amber', tone: 'amber' },
  Rehearsal: { dot: 'bg-bear-blue', tone: 'blue' },
  Request: { dot: 'bg-bear-green', tone: 'green' },
  'In Google': { dot: 'bg-bear-muted', tone: 'grey' },
} as const
interface Item { key: string; date: string; kind: keyof typeof KINDS; title: string; subtitle: string; start: string; to?: string }

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const RECONNECT = 'The connection with Google has ended. Click Show my busy times again.'

export default function CalendarPage() {
  const me = useMe()
  const link = useCalendar()
  const [month, setMonth] = useState(() => iso(startOfMonth(new Date())))
  const [day, setDay] = useState(today())
  const [google, setGoogle] = useState(() => me.is_admin && isConnected())
  const { run, busy } = useRun()
  const weekly = useRows<MemberBusy>('member_busy', { member_id: me.id }).data?.[0]?.times ?? []
  const gigs = useRows<BandGig>(me.is_admin ? 'gigs' : 'band_gigs', {}, 'gig_date')
  const rehearsals = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date')
  const inquiries = useRows<Inquiry>('gig_inquiries', {}, 'proposed_date') // empty unless you are an admin

  const first = startOfWeek(parseISO(month), { weekStartsOn: 1 })
  const last = endOfWeek(endOfMonth(parseISO(month)), { weekStartsOn: 1 })
  const [from, until] = [iso(first), iso(last)]
  const ids = me.google_calendar_id ? [me.google_calendar_id] : [] // never someone else's: that is private
  const guard = (connected: boolean) => {
    if (!connected) throw new Error(RECONNECT) // a popup without a click would be blocked
  }
  const taken = useQuery({
    queryKey: ['busy', from, ids], enabled: google && ids.length > 0, retry: false,
    queryFn: () => {
      guard(isConnected())
      return busyTimes(ids, from, until)
    },
  })
  const events = useQuery({
    queryKey: ['band-events', from], enabled: google && Boolean(link.account) && hasCalendar(), retry: false,
    queryFn: async () => {
      guard(hasCalendar())
      return (await mailbox()).toLowerCase() === link.account!.toLowerCase() ? listEvents(from, until) : []
    },
  })
  useEffect(() => {
    if (me.is_admin && isGoogleConfigured) preloadGoogle().catch(() => {}) // reported when a button is used
  }, [me.is_admin])
  if (gigs.isPending || rehearsals.isPending || inquiries.isPending) return <Loading />

  const known = new Set((gigs.data ?? []).flatMap((g) => [eventId(g.id), (g as Partial<Gig>).calendar_event_id ?? '']))
  const items: Item[] = [
    ...(gigs.data ?? []).filter((g) => g.status !== 'cancelled').map((g) => ({
      key: g.id, date: g.gig_date, kind: 'Gig' as const, title: g.title, subtitle: [timeRange(g.set_start_time, g.set_end_time), g.venue_name !== g.title && g.venue_name].filter(Boolean).join(' · '), start: g.set_start_time ?? '', to: `/gigs/${g.id}`,
    })),
    ...(rehearsals.data ?? []).map((r) => ({
      key: r.id, date: r.rehearsal_date, kind: 'Rehearsal' as const, title: r.title, subtitle: `${timeRange(r.start_time, r.end_time)} · ${r.location_name}`, start: r.start_time, to: `/rehearsals/${r.id}`,
    })),
    ...(inquiries.data ?? []).filter((i) => ['new', 'polling', 'ready_to_reply'].includes(i.status)).map((i) => ({
      key: i.id, date: i.proposed_date, kind: 'Request' as const, title: i.venue_name ?? i.subject ?? i.sender_name, subtitle: [timeRange(i.start_time, i.end_time), 'Not confirmed yet'].filter(Boolean).join(' · '), start: i.start_time ?? '', to: `/inquiries/${i.id}`,
    })),
    ...(events.data ?? []).filter((e) => !e.made && !known.has(e.id)).map((e) => ({
      key: e.id, date: e.date, kind: 'In Google' as const, title: e.title || 'No title', subtitle: [timeRange(e.start, e.end), e.location].filter(Boolean).join(' · '), start: e.start ?? '',
    })),
  ].sort((a, b) => a.start.localeCompare(b.start))

  const busyOn = (date: string) => {
    const whole = interval(date, '00:00', '00:00')
    return [
      ...(taken.data?.get(me.google_calendar_id ?? '') ?? []).filter((b) => overlaps(b, whole)).map((b) => ({ ...b, weekly: false })),
      ...rulesOn(date, weekly).map((b) => ({ ...b, weekly: true })),
    ].map((b) => ({ ...b, hours: b.from <= whole.from && b.to >= whole.to ? 'all day' : `${format(b.from < whole.from ? whole.from : b.from, 'HH:mm')} – ${format(b.to > whole.to ? whole.to : b.to, 'HH:mm')}` }))
  }
  const go = (to: Date) => {
    setMonth(iso(startOfMonth(to)))
    setDay(isSameMonth(to, new Date()) ? today() : iso(startOfMonth(to)))
  }
  const unshared = Boolean(taken.data && ids.some((id) => !taken.data.get(id)))
  const dayItems = items.filter((i) => i.date === day)
  const dayBusy = busyOn(day)

  return (
    <>
      <PageHeader title="Calendar">
        {me.is_admin && isGoogleConfigured && !google && (ids.length > 0 || link.account) && (
          <button className="btn-plain" disabled={busy} onClick={() => run(async () => {
            await (link.account ? connectCalendar() : connectGoogle())
            setGoogle(true)
          })}><CalendarClock size={18} aria-hidden /> {ids.length ? 'Show my busy times' : 'Show the Google calendar'}</button>
        )}
      </PageHeader>
      <CalendarTabs />
      <div className="mb-3 flex items-center justify-between gap-2">
        <button className="btn-plain" aria-label="Previous month" onClick={() => go(addMonths(parseISO(month), -1))}><ChevronLeft size={18} aria-hidden /></button>
        <h2 className="font-semibold" aria-live="polite">{format(parseISO(month), 'MMMM yyyy')}</h2>
        <button className="btn-plain" aria-label="Next month" onClick={() => go(addMonths(parseISO(month), 1))}><ChevronRight size={18} aria-hidden /></button>
      </div>
      <div className="mb-2 grid grid-cols-7 text-center text-xs text-bear-muted" aria-hidden>
        {eachDayOfInterval({ start: first, end: addDays(first, 6) }).map((d) => <span key={d.getDay()}>{format(d, 'EEE')}</span>)}
      </div>
      <div className="mb-3 grid grid-cols-7 gap-1">
        {eachDayOfInterval({ start: first, end: last }).map((d) => {
          const date = iso(d)
          const here = items.filter((i) => i.date === date)
          const taken = busyOn(date).some((b) => !b.weekly)
          return (
            <button key={date} onClick={() => setDay(date)} aria-pressed={day === date}
              aria-label={[longDate(date), ...here.map((i) => `${i.kind}: ${i.title}`), taken && 'You have something'].filter(Boolean).join('. ')}
              className={`flex min-h-14 min-w-0 flex-col gap-1 rounded-lg border p-1 text-left text-xs md:min-h-24 ${day === date ? 'border-bear-amber' : 'border-bear-border'} ${isSameMonth(d, parseISO(month)) ? 'bg-bear-bg2' : 'opacity-40'}`}>
              <span className={date === today() ? 'font-bold text-bear-amber' : ''}>{d.getDate()}</span>
              <span className="flex flex-wrap gap-1 md:grid md:w-full">
                {here.map((i) => (
                  <span key={i.key} className="flex min-w-0 items-center gap-1">
                    <span className={`size-2 shrink-0 rounded-full ${KINDS[i.kind].dot}`} />
                    <span className="hidden truncate md:block">{i.title}</span>
                  </span>
                ))}
              </span>
              {taken && <span className="mt-auto truncate rounded bg-bear-bg4 px-1 text-[10px] text-bear-muted">You</span>}
            </button>
          )
        })}
      </div>
      <p className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-bear-muted">
        {(Object.keys(KINDS) as (keyof typeof KINDS)[]).filter((k) => k === 'Gig' || k === 'Rehearsal' || items.some((i) => i.kind === k)).map((k) => (
          <span key={k} className="flex items-center gap-1.5"><span className={`size-2 rounded-full ${KINDS[k].dot}`} /> {k}</span>
        ))}
        {google && ids.length > 0 && <span>You: something in your own calendar. Only you see this.</span>}
      </p>

      <Section title={longDate(day)}>
        <div className="grid gap-2">
          {dayItems.map((i) => i.to
            ? <RowLink key={i.key} to={i.to} title={i.title} subtitle={i.subtitle}><Badge tone={KINDS[i.kind].tone}>{i.kind}</Badge></RowLink>
            : <div key={i.key} className="card flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate font-medium">{i.title}</p><p className="mt-0.5 text-sm text-bear-muted">{i.subtitle}</p></div><Badge tone="grey">{i.kind}</Badge></div>)}
          {dayItems.length === 0 && <p className="text-sm text-bear-muted">No gig, rehearsal or request.</p>}
        </div>
        {dayBusy.length > 0 && (
          <ul className="mt-4 grid gap-1 text-sm">
            {dayBusy.map((b, i) => <li key={i}><span className="font-medium">You</span> <span className="text-bear-muted">are busy {b.hours}</span></li>)}
          </ul>
        )}
        {[taken.error, events.error].map((e, i) => e && <p key={i} className="mt-3 text-sm text-bear-amber" role="alert">{e.message} {e.message === RECONNECT && <button className="link" onClick={() => setGoogle(false)}>OK</button>}</p>)}
        {unshared && <p className="mt-3 text-sm text-bear-amber">No access to your own calendar. Share it with the Gmail address you connect here.</p>}
      </Section>
      {me.is_admin && isGoogleConfigured && <BandCalendar />}
    </>
  )
}

function BandCalendar() {
  const { account, busy: syncing, syncedAt, problem, sync } = useCalendar()
  const { run, busy } = useRun()
  const [asking, setAsking] = useState<string | null>(null)
  const prepare = () => run(async () => {
    await connectCalendar()
    setAsking(await mailbox())
  })
  const turn = (calendar_account: string | null, message: string) => run(() => db.update<BandSettings>('band_settings', 1, { calendar_account }), message)
  return (
    <Section title="Band calendar in Google">
      {account ? (
        <>
          <p className="mb-3 text-sm text-bear-muted">
            Confirmed gigs and rehearsals go to the calendar of <span className="text-bear-text">{account}</span>, and follow changes while you are connected with Google.
            {' '}Change those in the app, not in Google. Events you made in Google yourself are never changed.
          </p>
          <p className="mb-3 text-sm" aria-live="polite">{syncing ? 'Updating…' : problem ? <span className="text-bear-amber">{problem}</span> : syncedAt ? `Up to date since ${format(syncedAt, 'HH:mm')}` : 'Not updated since you opened the app.'}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={syncing} onClick={sync}><CalendarCheck size={16} aria-hidden /> Update now</button>
            <Link className="btn-plain" to="/calendar/import">Take over gigs from Google</Link>
            <button className="btn-plain" disabled={busy} onClick={() => window.confirm('Stop updating Google Calendar? What is in there stays.') && turn(null, 'Stopped')}>Stop</button>
          </div>
        </>
      ) : asking ? (
        <>
          <p className="mb-3 text-sm">Put all confirmed gigs and rehearsals from today on in the main calendar of <span className="font-semibold">{asking}</span>? Everyone who can see that calendar will see them. Fees and contacts are left out.</p>
          <p className="mb-3 text-sm text-bear-muted">Already have gigs in there? Take them over first, so the app knows they are the same.</p>
          <div className="flex flex-wrap gap-2">
            <Link className="btn-plain" to="/calendar/import">First take over gigs</Link>
            <button className="btn-primary" disabled={busy} onClick={() => turn(asking, 'Band calendar linked')}>Yes, link this calendar</button>
            <button className="btn-plain" onClick={() => setAsking(null)}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm text-bear-muted">Put confirmed gigs and rehearsals in the band's Google Calendar by itself, and take over the gigs that are in there now. Choose the band's Gmail account in Google's window.</p>
          <button className="btn-primary" disabled={busy} onClick={prepare}><CalendarCheck size={16} aria-hidden /> Link the band calendar</button>
        </>
      )}
    </Section>
  )
}
