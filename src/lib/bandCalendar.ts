import { addDays, addYears, format, parseISO } from 'date-fns'
import type { Interval } from '../utils/availability'
import { time, today } from '../utils/format'
import { sameGig } from '../utils/sameGig'
import { mailbox } from './gmailApi'
import { googleFetch, GoogleError } from './googleAuth'
import { db } from './supabase'
import type { Gig, Rehearsal } from './types'

const EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const ZONE = 'Europe/Brussels'

interface When { date?: string; dateTime?: string; timeZone?: string }
interface GoogleEvent {
  id: string
  summary?: string
  description?: string
  location?: string
  start: When
  end: When
  recurringEventId?: string
  extendedProperties?: { private?: Record<string, string> }
}

export interface BandEvent {
  id: string
  title: string
  date: string
  start: string | null
  end: string | null
  location: string | null
  description: string | null
  repeats: boolean
  /** What the app wrote when it made this event. Null: somebody made it in Google. */
  made: string | null
}

const toEvent = (e: GoogleEvent): BandEvent => ({
  id: e.id, title: e.summary ?? '', date: (e.start.date ?? e.start.dateTime ?? '').slice(0, 10),
  // The time as it is on the wall there, whatever the offset
  start: e.start.dateTime?.slice(11, 16) ?? null, end: e.end.dateTime?.slice(11, 16) ?? null,
  location: e.location ?? null, description: e.description ?? null, repeats: Boolean(e.recurringEventId), made: e.extendedProperties?.private?.bearfeet ?? null,
})

/** Everything in the calendar between two dates, the last one included. */
export async function listEvents(from: string, until: string): Promise<BandEvent[]> {
  const events: BandEvent[] = []
  let pageToken: string | undefined
  do {
    const params = new URLSearchParams({
      timeMin: parseISO(from).toISOString(), timeMax: addDays(parseISO(until), 1).toISOString(),
      singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', ...(pageToken && { pageToken }),
    })
    const page = await googleFetch<{ items?: GoogleEvent[]; nextPageToken?: string }>(`${EVENTS}?${params}`)
    events.push(...(page.items ?? []).map(toEvent))
    pageToken = page.nextPageToken
  } while (pageToken)
  return events
}

/** Google wants lowercase letters up to v and digits: an id without its dashes fits, and can never be added twice. */
export const eventId = (id: string) => id.replaceAll('-', '')

const nextDay = (date: string) => format(addDays(parseISO(date), 1), 'yyyy-MM-dd')
const plusHours = (date: string, start: string, hours: number) => format(new Date(parseISO(`${date}T${start}`).getTime() + hours * 3600_000), "yyyy-MM-dd'T'HH:mm:ss")

function when(date: string, start: string | null, end: string | null, hours: number): { start: When; end: When } {
  if (!start) return { start: { date }, end: { date: nextDay(date) } }
  const from = start.slice(0, 5)
  const to = end?.slice(0, 5)
  return {
    start: { dateTime: `${date}T${from}:00`, timeZone: ZONE },
    end: { dateTime: to ? `${to > from ? date : nextDay(date)}T${to}:00` : plusHours(date, from, hours), timeZone: ZONE },
  }
}

const link = (path: string) => `${window.location.origin}${window.location.pathname}#${path}`

/** No fee or contact in here: calendars get shared. */
export function gigEvent(g: Gig) {
  const arrival = [g.load_in_time, g.soundcheck_time, g.doors_time, g.set_start_time].filter((t): t is string => Boolean(t)).sort()[0] ?? null
  const times = ([['Load-in', g.load_in_time], ['Soundcheck', g.soundcheck_time], ['Doors', g.doors_time], ['We play', g.set_start_time], ['Until', g.set_end_time]] as const)
    .flatMap(([label, t]) => (t ? [`${label}: ${time(t)}`] : []))
  // Without an end: two hours from when we play, not from the load-in
  const end = g.set_end_time ?? (g.set_start_time && arrival !== g.set_start_time ? plusHours(g.gig_date, time(g.set_start_time), 2).slice(11, 16) : null)
  return {
    summary: `Gig: ${g.title}`, location: g.venue_address ? (g.venue_address.includes(g.venue_name) ? g.venue_address : `${g.venue_name}, ${g.venue_address}`) : g.venue_name,
    description: [...times, link(`/gigs/${g.id}`)].join('\n'), ...when(g.gig_date, arrival, end, 2),
  }
}

export function rehearsalEvent(r: Rehearsal) {
  return {
    summary: r.title, location: [r.location_name, r.location_address].filter(Boolean).join(', '),
    description: [r.rehearsal_plan, link(`/rehearsals/${r.id}`)].filter(Boolean).join('\n\n'), ...when(r.rehearsal_date, r.start_time, r.end_time, 2),
  }
}

/** Short text that changes when the event should. Google keeps at most 1024 characters of it. */
function fingerprint(body: object): string {
  let h = 5381
  for (const c of JSON.stringify(body)) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0
  return `v1-${h.toString(36)}`
}

/**
 * Makes the calendar follow the app, for everything from today on. It only ever changes or removes events it made itself.
 * Returns null when another Google account is connected than the one with the band calendar.
 */
export async function syncCalendar(account: string): Promise<{ changed: number } | null> {
  if ((await mailbox()).toLowerCase() !== account.toLowerCase()) return null
  const [gigs, rehearsals] = await Promise.all([db.list<Gig>('gigs'), db.list<Rehearsal>('rehearsals')])
  const events = await listEvents(today(), format(addYears(new Date(), 2), 'yyyy-MM-dd'))
  const ours = new Map(events.filter((e) => e.made).map((e) => [e.id, e]))
  const others = events.filter((e) => !e.made)
  const wanted = new Map<string, object>()
  for (const g of gigs) {
    if (g.gig_date < today() || g.status === 'cancelled' || g.calendar_event_id) continue
    const same = ours.has(eventId(g.id)) ? undefined : others.find((e) => sameGig(g, e) && !gigs.some((x) => x.calendar_event_id === e.id))
    if (same) await db.update<Gig>('gigs', g.id, { calendar_event_id: same.id })
    else wanted.set(eventId(g.id), gigEvent(g))
  }
  // Creation days stay out: the calendar gets shared. Rehearsals that came from Google are there already.
  for (const r of rehearsals) if (r.rehearsal_date >= today() && !r.only_for && !r.calendar_event_id) wanted.set(eventId(r.id), rehearsalEvent(r))

  let changed = 0
  for (const [id, event] of wanted) {
    const made = fingerprint(event)
    if (ours.get(id)?.made === made) continue
    const body = { ...event, id, status: 'confirmed', extendedProperties: { private: { bearfeet: made } } }
    const replace = () => googleFetch(`${EVENTS}/${id}`, { method: 'PUT', body })
    if (ours.has(id)) await replace()
    else {
      await googleFetch(EVENTS, { method: 'POST', body }).catch((e: unknown) => {
        // The id was used before: deleted in Google, or the gig came from a date in the past
        if (e instanceof GoogleError && e.status === 409) return replace()
        throw e
      })
    }
    changed++
  }
  for (const id of ours.keys()) {
    if (wanted.has(id)) continue
    await googleFetch(`${EVENTS}/${id}`, { method: 'DELETE' })
    changed++
  }
  return { changed }
}

/** Busy times per calendar. Null: not shared with the connected account. */
export async function busyTimes(calendarIds: string[], from: string, until: string): Promise<Map<string, Interval[] | null>> {
  const result = new Map<string, Interval[] | null>()
  if (!calendarIds.length) return result
  const res = await googleFetch<{ calendars: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }> }>('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST',
    body: { timeMin: parseISO(from).toISOString(), timeMax: addDays(parseISO(until), 1).toISOString(), items: calendarIds.map((id) => ({ id })) },
  })
  for (const id of calendarIds) {
    const c = res.calendars[id]
    result.set(id, !c || c.errors?.length ? null : (c.busy ?? []).map((b) => ({ from: new Date(b.start), to: new Date(b.end) })))
  }
  return result
}
