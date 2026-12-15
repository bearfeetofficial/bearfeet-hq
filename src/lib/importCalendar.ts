import type { Extracted } from '../utils/extraction'
import { today } from '../utils/format'
import { fillGaps, matchGig } from '../utils/sameGig'
import { eventId, listEvents, type BandEvent } from './bandCalendar'
import { readMessage } from './extract'
import { markScanned, scannedThreads } from './inquiries'
import { db } from './supabase'
import type { BandSettings, Booker, Gig, Rehearsal } from './types'
import { looksLikeCreation, looksLikeRehearsal, REHEARSAL_TITLES } from '../utils/events'

/** How many events one click gives to the AI. */
export const EVENTS_AT_ONCE = 20

export interface EventGig { event: BandEvent; agreed: boolean; fields: Extracted }
/** A band event that is not a gig. `sure`: ticked to start with. */
export interface EventRehearsal { event: BandEvent; kind: Rehearsal['kind']; sure: boolean }

const eventText = (e: BandEvent) => [`Event: ${e.title}`, `Date: ${e.date}`, e.start ? `Hours: ${e.start} - ${e.end}` : 'All day', e.location && `Location: ${e.location}`, e.description && `Description:\n${e.description.replace(/<[^>]+>/g, ' ')}`].filter(Boolean).join('\n')

/**
 * Reads the events that the app doesn't know. Gigs go past the AI, {@link EVENTS_AT_ONCE} at a time.
 * Everything else in the band calendar is a rehearsal or creation day: events that repeat or say so in their title
 * don't go to the AI at all.
 */
export async function readCalendar(from: string, until: string, skip: string[]): Promise<{ found: EventGig[]; rehearsals: EventRehearsal[]; more: boolean; aiError: string | null }> {
  const [events, gigs, rehearsals, seen, skipped] = await Promise.all([
    listEvents(from, until), db.list<Gig>('gigs'), db.list<Rehearsal>('rehearsals'), scannedThreads('calendar'), scannedThreads('calendar_skip'),
  ])
  const known = new Set([...skip, ...skipped, ...gigs.flatMap((g) => [eventId(g.id), g.calendar_event_id ?? '']), ...rehearsals.flatMap((r) => [eventId(r.id), r.calendar_event_id ?? ''])])
  const gigDays = new Set(gigs.filter((g) => g.status !== 'cancelled').map((g) => g.gig_date))
  const looked = new Set(seen)
  const fresh = events.filter((e) => !e.made && e.title.trim() && !known.has(e.id))
  const kindOf = (e: BandEvent) => (looksLikeCreation(e.title) ? 'creation' as const : 'rehearsal' as const)
  const result: EventRehearsal[] = []
  const toAi: BandEvent[] = []
  for (const e of fresh) {
    if (e.repeats || looksLikeRehearsal(e.title)) result.push({ event: e, kind: kindOf(e), sure: true })
    // Read before: not a gig, or a gig that was left out then. On a gig's day it is most likely that gig.
    else if (looked.has(e.id)) result.push({ event: e, kind: kindOf(e), sure: false })
    else toAi.push(e)
  }
  const batch = toAi.slice(0, EVENTS_AT_ONCE)
  const queue = [...batch]
  const found = new Map<string, EventGig>()
  const other: string[] = []
  let aiError: string | null = null
  const worker = async () => {
    for (let e = queue.shift(); e && !aiError; e = queue.shift()) {
      try {
        const text = eventText(e)
        const { outcome, fields } = await readMessage({ kind: 'calendar', text, sent_on: e.date })
        if (outcome === 'not_a_gig') {
          other.push(e.id)
          result.push({ event: e, kind: kindOf(e), sure: !gigDays.has(e.date) })
          continue
        }
        // Only contact details that are really in the event
        if (fields.sender_email && !text.toLowerCase().includes(fields.sender_email.toLowerCase())) delete fields.sender_email
        if (fields.sender_phone && !text.replace(/\D/g, '').includes(fields.sender_phone.replace(/\D/g, '').slice(-6))) delete fields.sender_phone
        found.set(e.id, { event: e, agreed: outcome === 'agreed', fields: { ...fields, proposed_date: e.date } })
      } catch (err) {
        aiError = (err as Error).message // the rest stays unread, for the next click
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  await markScanned(other, 'calendar')
  result.sort((a, b) => `${a.event.date}${a.event.start ?? ''}`.localeCompare(`${b.event.date}${b.event.start ?? ''}`))
  return { found: batch.flatMap((e) => found.get(e.id) ?? []), rehearsals: result, more: toAi.length > batch.length || aiError !== null, aiError }
}

/** Makes a rehearsal or creation day of a Google event. The event stays in Google as it is. */
export function takeOverRehearsal({ event: e, kind }: EventRehearsal, onlyFor: string[]) {
  return db.insert<Rehearsal>('rehearsals', {
    title: e.title.trim() || REHEARSAL_TITLES[kind], kind, only_for: kind === 'creation' ? onlyFor : null,
    rehearsal_date: e.date, start_time: e.start, end_time: e.start ? e.end : null, location_name: e.location ?? '',
    rehearsal_plan: e.description?.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').trim().slice(0, 2000) || null, calendar_event_id: e.id,
  })
}

const matchOf = (e: EventGig) => ({ date: e.event.date, title: [e.event.title, e.fields.venue_name, e.fields.organization, e.fields.sender_name].filter(Boolean).join(' '), location: e.event.location })
export const matchFor = (gigs: Gig[], e: EventGig) => matchGig(gigs, matchOf(e))

/** Adds the event to a gig the app has, or makes a new one. Returns the gig, or null when only the contact was kept. */
export async function takeOver(e: EventGig, into: Gig | null, settings: BandSettings): Promise<Gig | null> {
  const f = e.fields
  let gig: Gig | null = null
  let booker_id: string | null = null
  if (f.sender_email || f.sender_name || f.organization) {
    await db.rpc('import_bookers', { p_contacts: [{ name: f.sender_name, email: f.sender_email, phone: f.sender_phone, organization: f.organization, kind: f.occasion }] })
    const name = f.sender_name ?? f.organization ?? f.sender_email!
    const same = await db.list<Booker>('bookers', f.sender_email ? { email: f.sender_email.toLowerCase() } : { name })
    booker_id = (same.find((b) => !f.organization || b.organization === f.organization) ?? same[0])?.id ?? null
  }
  if (into) {
    gig = await db.update<Gig>('gigs', into.id, { ...fillGaps(into, f), ...(!into.calendar_event_id && { calendar_event_id: e.event.id }), ...(!into.booker_id && booker_id && { booker_id }) })
  } else if (e.agreed) {
    const venue = f.venue_name ?? e.event.location ?? f.organization
    gig = await db.insert<Gig>('gigs', {
      title: f.venue_name ?? e.event.title, gig_date: e.event.date, set_start_time: f.start_time ?? null, set_end_time: f.end_time ?? null,
      venue_name: venue ?? 'Venue unknown', venue_address: f.venue_address ?? e.event.location,
      contact_name: f.sender_name ?? null, contact_email: f.sender_email ?? null, contact_phone: f.sender_phone ?? null,
      gross_fee: f.offered_fee ?? 0, km_rate: settings.default_km_rate, band_cut_pct: settings.default_band_cut_pct,
      logistics_notes: [f.event_type, f.notes].filter(Boolean).join('\n') || null, status: e.event.date < today() ? 'completed' : 'confirmed',
      calendar_event_id: e.event.id, ...(booker_id && { booker_id }),
    })
  }
  // Only the contact kept: an option or a cancelled gig, so no rehearsal either
  await markScanned([e.event.id], gig ? 'calendar' : 'calendar_skip')
  return gig
}
