import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarSearch, ChevronLeft, ChevronRight, Download, EyeOff, Plus } from 'lucide-react'
import { Link, NavLink } from 'react-router-dom'
import { Doubles } from '../components/Doubles'
import { RehearsalDoubles } from '../components/RehearsalDoubles'
import { FreeDays } from '../components/FreeDays'
import { NewGig } from '../components/NewGig'
import { NewRehearsal } from '../components/NewRehearsal'
import { Badge, Category, Empty, Loading, PageHeader, RowLink, Section } from '../components/ui'
import { useMe } from '../lib/auth'
import { busyTimes, eventId, listEvents } from '../lib/bandCalendar'
import { useCalendar } from '../lib/calendar'
import { mailbox } from '../lib/gmailApi'
import { markScanned, type ScannedEmail } from '../lib/inquiries'
import { connectCalendar, connectGoogle, hasCalendar, isConnected, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useRows, useRun } from '../lib/hooks'
import type { BandGig, Gig, GigPayout, Inquiry, MemberBusy, Rehearsal } from '../lib/types'
import { interval, overlaps, rulesOn } from '../utils/availability'
import { KINDS, looksLikeCreation, looksLikeRehearsal, myGig, rehearsalKind, type Kind } from '../utils/events'
import { longDate, shortDate, timeRange, today } from '../utils/format'
import { isOpen } from '../utils/openDates'

export type Tab = 'all' | 'gigs' | 'rehearsals'
type View = 'list' | 'month'
const TABS: [Tab, string, string][] = [['all', '/calendar', 'All'], ['gigs', '/gigs', 'Gigs'], ['rehearsals', '/rehearsals', 'Rehearsals']]
const SHOWS: Record<Tab, Kind[]> = {
  all: ['Gig', 'Rehearsal', 'Creation day', 'Request', 'In Google'],
  gigs: ['Gig', 'Request'],
  rehearsals: ['Rehearsal', 'Creation day'],
}

interface Item { key: string; date: string; kind: Kind; title: string; place: string; hours: string; start: string; end?: string | null; to?: string; badge?: { label: string; tone: 'grey' | 'red' }; past: boolean }

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const RECONNECT = 'The connection with Google has ended. Click Show my busy times again.'
const PAST_STEP = 10
const stored = <T extends string>(key: string, fallback: T, allowed: T[]) => {
  const v = localStorage.getItem(key) as T | null
  return v && allowed.includes(v) ? v : fallback
}

/** Gigs, rehearsals, creation days and requests in one place, as a list or a month. */
export default function CalendarPage({ tab }: { tab: Tab }) {
  const me = useMe()
  const link = useCalendar()
  const [view, setView] = useState<View>(() => stored('calendar-view', 'month', ['list', 'month']))
  const [mine, setMine] = useState(() => localStorage.getItem('calendar-mine') === 'on')
  const [month, setMonth] = useState(() => iso(startOfMonth(new Date())))
  const [day, setDay] = useState(today())
  const [adding, setAdding] = useState<'gig' | 'rehearsal' | null>(null)
  const [finding, setFinding] = useState(false)
  const [found, setFound] = useState<Partial<Rehearsal> | null>(null)
  const [shown, setShown] = useState(PAST_STEP)
  const [google, setGoogle] = useState(() => me.is_admin && isConnected())
  const { run, busy } = useRun()
  const weekly = useRows<MemberBusy>('member_busy', { member_id: me.id }).data?.[0]?.times ?? []
  const gigs = useRows<BandGig>(me.is_admin ? 'gigs' : 'band_gigs', {}, 'gig_date')
  const lineups = useRows<GigPayout>('gig_payouts', {}, undefined, 'gig_id,member_id,is_playing')
  const rehearsals = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date')
  const skipped = useRows<ScannedEmail>('scanned_emails', { scan: 'calendar_skip' }) // empty unless you are an admin
  const inquiries = useRows<Inquiry>('gig_inquiries', {}, 'proposed_date') // empty unless you are an admin

  const first = startOfWeek(parseISO(month), { weekStartsOn: 1 })
  const last = endOfWeek(endOfMonth(parseISO(month)), { weekStartsOn: 1 })
  // The month on screen, or the coming year in the list
  const [from, until] = view === 'month' ? [iso(first), iso(last)] : [today(), iso(addDays(new Date(), 365))]
  const ids = me.google_calendar_id ? [me.google_calendar_id] : [] // never someone else's: that is private
  const guard = (connected: boolean) => {
    if (!connected) throw new Error(RECONNECT) // a popup without a click would be blocked
  }
  const taken = useQuery({
    queryKey: ['busy', from, until, ids], enabled: mine && google && ids.length > 0, retry: false,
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
  if (gigs.isPending || rehearsals.isPending || inquiries.isPending || lineups.isPending) return <Loading />

  const known = new Set([
    ...(gigs.data ?? []).flatMap((g) => [eventId(g.id), (g as Partial<Gig>).calendar_event_id ?? '']),
    ...(rehearsals.data ?? []).flatMap((r) => [eventId(r.id), r.calendar_event_id ?? '']),
    ...(skipped.data ?? []).map((s) => s.gmail_thread_id), // never show again
  ])
  const now = today()
  const items: Item[] = [
    ...(gigs.data ?? []).filter((g) => myGig(g.id, lineups.data ?? [], me)).map((g) => ({
      key: g.id, date: g.gig_date, kind: 'Gig' as const, title: g.title, place: g.venue_name !== g.title ? g.venue_name : '', hours: timeRange(g.set_start_time, g.set_end_time),
      start: g.set_start_time ?? '', end: g.set_end_time, to: `/gigs/${g.id}`, past: g.gig_date < now || g.status !== 'confirmed',
      badge: g.status === 'cancelled' ? { label: 'Cancelled', tone: 'red' as const } : g.status === 'completed' ? { label: 'Completed', tone: 'grey' as const } : undefined,
    })),
    ...(rehearsals.data ?? []).map((r) => ({
      key: r.id, date: r.rehearsal_date, kind: rehearsalKind(r), title: r.title, place: r.location_name, hours: r.start_time ? timeRange(r.start_time, r.end_time) : 'All day',
      start: r.start_time ?? '', end: r.end_time, to: `/rehearsals/${r.id}`, past: r.rehearsal_date < now,
    })),
    // An open request is on the dates we offered, if any
    ...(inquiries.data ?? []).filter((i) => ['new', 'polling', 'ready_to_reply'].includes(i.status)).flatMap((i) => (isOpen(i) ? i.offered_dates ?? [] : [i.proposed_date]).filter((d) => d >= now).map((date) => ({
      key: `${i.id}-${date}`, date, kind: 'Request' as const, title: i.venue_name ?? i.subject ?? i.sender_name, place: isOpen(i) ? 'One of the dates we offered' : 'Not confirmed yet',
      hours: timeRange(i.start_time, i.end_time), start: i.start_time ?? '', to: `/inquiries/${i.id}`, past: false,
    }))),
    ...(events.data ?? []).filter((e) => !e.made && !known.has(e.id)).map((e) => ({
      key: e.id, date: e.date, kind: 'In Google' as const, title: e.title || 'No title', place: e.location ?? '', hours: e.start ? timeRange(e.start, e.end) : 'All day', start: e.start ?? '', to: '/calendar/import', past: e.date < now,
      badge: looksLikeCreation(e.title) ? { label: 'Creation day?', tone: 'grey' as const } : looksLikeRehearsal(e.title) ? { label: 'Rehearsal?', tone: 'grey' as const } : undefined,
    })),
  ].filter((i) => SHOWS[tab].includes(i.kind)).sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`))

  const outside = items.filter((i) => i.kind === 'In Google' && !i.past).length
  /** Only ever your own: when you are busy, never someone else. Weekly times only count where they get in the way. */
  const busyOn = (date: string, during?: Item): string[] => {
    if (!mine) return []
    const whole = interval(date, '00:00', '00:00')
    const span = during?.start ? interval(date, during.start.slice(0, 5), (during.end ?? format(new Date(`${date}T${during.start.slice(0, 5)}`).getTime() + 3 * 3600_000, 'HH:mm')).slice(0, 5)) : whole
    return [
      ...(taken.data?.get(me.google_calendar_id ?? '') ?? []),
      ...(during ? rulesOn(date, weekly) : []),
    ].filter((b) => overlaps(b, span))
      .map((b) => (b.from <= whole.from && b.to >= whole.to ? 'all day' : `${format(b.from < whole.from ? whole.from : b.from, 'HH:mm')} – ${format(b.to > whole.to ? whole.to : b.to, 'HH:mm')}`))
  }
  const weeklyOn = (date: string) => (mine ? rulesOn(date, weekly).map((b) => `${format(b.from, 'HH:mm')} – ${format(b.to, 'HH:mm')}`) : [])
  const toggleMine = () => {
    const on = !mine
    setMine(on)
    localStorage.setItem('calendar-mine', on ? 'on' : 'off')
    if (on && me.is_admin && isGoogleConfigured && ids.length && !google) run(async () => {
      await (link.account ? connectCalendar() : connectGoogle())
      setGoogle(true)
    })
  }
  const choose = (v: View) => {
    setView(v)
    localStorage.setItem('calendar-view', v)
  }
  const add = (what: 'gig' | 'rehearsal') => {
    setAdding(adding === what ? null : what)
    setFound(null)
    setFinding(false)
  }
  const unshared = Boolean(mine && taken.data && ids.some((id) => !taken.data.get(id)))

  return (
    <>
      <PageHeader title="Calendar">
        {me.is_admin && tab !== 'rehearsals' && <button className="btn-plain" aria-expanded={adding === 'gig'} onClick={() => add('gig')}><Plus size={18} aria-hidden /> Gig</button>}
        {me.is_admin && tab !== 'gigs' && <button className="btn-plain" aria-expanded={adding === 'rehearsal'} onClick={() => add('rehearsal')}><Plus size={18} aria-hidden /> Rehearsal</button>}
      </PageHeader>

      <nav className="mb-3 flex gap-1" aria-label="What to show">
        {TABS.map(([key, to, label]) => (
          <NavLink key={key} to={to} end className={({ isActive }) => `btn ${isActive ? 'bg-bear-bg4' : 'text-bear-muted'}`}>{label}</NavLink>
        ))}
      </nav>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-lg border border-bear-border p-0.5" role="group" aria-label="View">
          {(['list', 'month'] as const).map((v) => (
            <button key={v} aria-pressed={view === v} className={`rounded-md px-3 py-1.5 text-sm ${view === v ? 'bg-bear-bg4' : 'text-bear-muted'}`} onClick={() => choose(v)}>{v === 'list' ? 'List' : 'Month'}</button>
          ))}
        </div>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="size-5 accent-bear-amber" checked={mine} disabled={busy} onChange={toggleMine} /> Show when I'm busy
        </label>
      </div>
      {mine && <p className="-mt-3 mb-4 text-xs text-bear-muted">Only you see this. {weekly.length === 0 && !ids.length && <>Add the times you can't rehearse under <Link className="link" to="/settings">Settings</Link>.</>}</p>}
      {[taken.error, events.error].map((e, i) => e && <p key={i} className="mb-4 text-sm text-bear-gold" role="alert">{e.message} {e.message === RECONNECT && <button className="link" onClick={() => setGoogle(false)}>OK</button>}</p>)}
      {unshared && <p className="mb-4 text-sm text-bear-gold">No access to your own calendar. Share it with the Gmail address you connect here.</p>}

      {me.is_admin && adding === 'gig' && <NewGig />}
      {me.is_admin && adding === 'rehearsal' && (
        <>
          <NewRehearsal key={JSON.stringify(found)} found={found ?? undefined} />
          {!finding && <p className="-mt-2 mb-5"><button className="link text-sm" onClick={() => setFinding(true)}><CalendarSearch size={14} className="mr-1 inline" aria-hidden />Find a day when everybody can</button></p>}
          {finding && <FreeDays onPlan={(rehearsal_date, start_time, end_time) => {
            setFound({ rehearsal_date, start_time, end_time })
            setFinding(false)
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }} />}
        </>
      )}
      {me.is_admin && tab !== 'rehearsals' && <Doubles gigs={(gigs.data ?? []) as Gig[]} />}
      {me.is_admin && tab !== 'gigs' && <RehearsalDoubles rehearsals={rehearsals.data ?? []} />}

      {me.is_admin && outside > 0 && (
        <p className="mb-4 rounded-xl border border-bear-border p-3 text-sm">
          {outside === 1 ? '1 entry' : `${outside} entries`} in the band's Google Calendar {outside === 1 ? "isn't" : "aren't"} in the app yet, so only you see {outside === 1 ? 'it' : 'them'} here.{' '}
          <Link className="link" to="/calendar/import">Take {outside === 1 ? 'it' : 'them'} over</Link>
        </p>
      )}
      {view === 'list' ? (
        <ListView items={items} tab={tab} busyOn={busyOn} shown={shown} more={() => setShown(shown + PAST_STEP * 3)} />
      ) : (
        <MonthView items={items} tab={tab} month={month} day={day} first={first} last={last} busyOn={busyOn} weeklyOn={weeklyOn}
          go={(to) => {
            setMonth(iso(startOfMonth(to)))
            setDay(isSameMonth(to, new Date()) ? today() : iso(startOfMonth(to)))
          }} setDay={setDay} />
      )}

      {me.is_admin && link.account && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-sm text-bear-muted">
          {!google && (
            <button className="link" disabled={busy} onClick={() => run(async () => {
              await connectCalendar()
              setGoogle(true)
            })}>Show what else is in the band's Google Calendar</button>
          )}
          <Link className="link inline-flex items-center gap-1" to="/calendar/import"><Download size={14} aria-hidden /> Take over from Google</Link>
        </p>
      )}
    </>
  )
}

function Row({ item, busy, showKind }: { item: Item; busy: string[]; showKind: boolean }) {
  const subtitle = (
    <>
      {[shortDate(item.date), item.hours, item.place].filter(Boolean).join(' · ')}
      {busy.length > 0 && <span className="block text-bear-gold">You're busy {busy.join(', ')}</span>}
    </>
  )
  const badges = (
    <span className="flex shrink-0 flex-col items-end gap-1">
      {showKind && <Badge tone={KINDS[item.kind].tone}>{item.kind}</Badge>}
      {item.badge && <Badge tone={item.badge.tone}>{item.badge.label}</Badge>}
    </span>
  )
  if (item.kind === 'In Google') return <GoogleRow item={item} subtitle={subtitle} badges={badges} />
  return item.to
    ? <RowLink to={item.to} title={item.title} subtitle={subtitle}>{badges}</RowLink>
    : <div className="card flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate font-medium">{item.title}</p><p className="mt-0.5 text-sm text-bear-muted">{subtitle}</p></div>{badges}</div>
}

/** Something in the band's Google Calendar that isn't in the app: take it over, or hide it here. Google keeps it either way. */
function GoogleRow({ item, subtitle, badges }: { item: Item; subtitle: ReactNode; badges: ReactNode }) {
  const { run, busy } = useRun()
  return (
    <div className="card">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0"><p className="truncate font-medium">{item.title}</p><p className="mt-0.5 text-sm text-bear-muted">{subtitle}</p></div>
        {badges}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-sm">
        <Link className="link inline-flex items-center gap-1" to="/calendar/import"><Download size={14} aria-hidden /> Take over</Link>
        <button className="link inline-flex items-center gap-1" disabled={busy} onClick={() => run(() => markScanned([item.key], 'calendar_skip'), 'Hidden in the app. It stays in Google.')}>
          <EyeOff size={14} aria-hidden /> Hide
        </button>
      </div>
    </div>
  )
}

function ListView({ items, tab, busyOn, shown, more }: { items: Item[]; tab: Tab; busyOn: (date: string, during?: Item) => string[]; shown: number; more: () => void }) {
  const coming = items.filter((i) => !i.past)
  const past = items.filter((i) => i.past).reverse()
  const months = [...new Set(coming.map((i) => i.date.slice(0, 7)))]
  const nothing = { all: 'Nothing planned yet.', gigs: 'No upcoming gigs.', rehearsals: 'No rehearsals planned.' }[tab]
  return (
    <>
      {months.length === 0 && <Empty>{nothing}</Empty>}
      {months.map((m) => (
        <section key={m} className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-bear-muted">{format(parseISO(`${m}-01`), 'MMMM yyyy')}</h2>
          <div className="grid gap-2">
            {coming.filter((i) => i.date.startsWith(m)).map((i) => <Row key={i.key} item={i} busy={busyOn(i.date, i)} showKind={tab === 'all' || i.kind !== SHOWS[tab][0]} />)}
          </div>
        </section>
      ))}
      {past.length > 0 && (
        <div className="mt-8">
          <Category title={tab === 'gigs' ? 'Past and cancelled' : 'Past'} hint={`${past.length} ${past.length === 1 ? 'event' : 'events'}`}>
            <div className="grid gap-2 py-4">
              {past.slice(0, shown).map((i) => <Row key={i.key} item={i} busy={[]} showKind={tab === 'all' || i.kind !== SHOWS[tab][0]} />)}
              {past.length > shown && <button className="btn-plain mt-1 justify-self-start" onClick={more}>Show older ({past.length - shown} more)</button>}
            </div>
          </Category>
        </div>
      )}
    </>
  )
}

function MonthView({ items, tab, month, day, first, last, busyOn, weeklyOn, go, setDay }: {
  items: Item[]; tab: Tab; month: string; day: string; first: Date; last: Date; busyOn: (date: string, during?: Item) => string[]; weeklyOn: (date: string) => string[]
  go: (to: Date) => void; setDay: (d: string) => void
}) {
  const dayItems = items.filter((i) => i.date === day)
  const dayBusy = [...busyOn(day), ...weeklyOn(day)]
  return (
    <>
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
          const here = items.filter((i) => i.date === date && i.badge?.label !== 'Cancelled')
          const busy = busyOn(date).length > 0
          return (
            <button key={date} onClick={() => setDay(date)} aria-pressed={day === date}
              aria-label={[longDate(date), ...here.map((i) => `${i.kind}: ${i.title}`), busy && 'You are busy'].filter(Boolean).join('. ')}
              className={`flex min-h-14 min-w-0 flex-col gap-1 rounded-lg border p-1 text-left text-xs md:min-h-24 ${day === date ? 'border-bear-amber' : 'border-bear-border'} ${isSameMonth(d, parseISO(month)) ? 'bg-bear-bg2' : 'opacity-40'}`}>
              <span className={date === today() ? 'font-bold text-bear-gold' : ''}>{d.getDate()}</span>
              <span className="flex flex-wrap gap-1 md:grid md:w-full">
                {here.map((i) => (
                  <span key={i.key} className="flex min-w-0 items-center gap-1">
                    <span className={`size-2 shrink-0 rounded-full ${KINDS[i.kind].dot}`} />
                    <span className="hidden truncate md:block">{i.title}</span>
                  </span>
                ))}
              </span>
              {busy && <span className="mt-auto truncate rounded bg-bear-bg4 px-1 text-[10px] text-bear-muted">You</span>}
            </button>
          )
        })}
      </div>
      <p className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-bear-muted">
        {SHOWS[tab].filter((k) => k === SHOWS[tab][0] || items.some((i) => i.kind === k)).map((k) => (
          <span key={k} className="flex items-center gap-1.5"><span className={`size-2 rounded-full ${KINDS[k].dot}`} /> {k}</span>
        ))}
      </p>
      <Section title={longDate(day)}>
        <div className="grid gap-2">
          {dayItems.map((i) => <Row key={i.key} item={i} busy={busyOn(i.date, i)} showKind />)}
          {dayItems.length === 0 && <p className="text-sm text-bear-muted">Nothing on this day.</p>}
        </div>
        {dayBusy.length > 0 && <p className="mt-4 text-sm"><span className="font-medium">You</span> <span className="text-bear-muted">are busy {dayBusy.join(', ')}</span></p>}
      </Section>
    </>
  )
}
