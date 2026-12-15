import type { Gig } from '../lib/types'
import type { Extracted } from './extraction'

// Words that say nothing about which gig it is
const COMMON = new Set('optreden optredens concert concerten gig gigs bearfeet band live muziek music show festival feest party trouw trouwfeest huwelijk wedding cafe bar zaal met and van het een the voor bij aan op unknown venue straat'.split(' '))
const words = (...texts: (string | null | undefined)[]) =>
  new Set(texts.join(' ').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !COMMON.has(w)))

type Known = Pick<Gig, 'gig_date' | 'title' | 'venue_name' | 'venue_address' | 'contact_name' | 'status'>

/** Same day, and a name in common: the place, the town or the person. */
export function sameGig(gig: Known, event: { date: string; title: string; location?: string | null }): boolean {
  if (gig.status === 'cancelled' || gig.gig_date !== event.date) return false
  const known = words(gig.title, gig.venue_name, gig.venue_address, gig.contact_name)
  return [...words(event.title, event.location)].some((w) => known.has(w))
}

/** The gig an event is probably about. Two gigs on one day are rare, so another name on the same day still counts. */
export function matchGig<G extends Known>(gigs: G[], event: { date: string; title: string; location?: string | null }): G | undefined {
  const day = gigs.filter((g) => g.gig_date === event.date && g.status !== 'cancelled')
  return day.find((g) => sameGig(g, event)) ?? (day.length === 1 ? day[0] : undefined)
}

/** What an event can add to a gig: only what isn't filled in yet. */
export function fillGaps(gig: Gig, f: Extracted): Partial<Gig> {
  const found: Partial<Gig> = {
    set_start_time: f.start_time, set_end_time: f.end_time, venue_address: f.venue_address,
    contact_name: f.sender_name, contact_email: f.sender_email, contact_phone: f.sender_phone, gross_fee: f.offered_fee ?? undefined, logistics_notes: f.notes,
  }
  const changes = Object.fromEntries(Object.entries(found).filter(([k, v]) => v && !gig[k as keyof Gig])) as Partial<Gig>
  if (f.venue_name && /^(venue unknown)?$/i.test(gig.venue_name.trim())) changes.venue_name = f.venue_name
  return changes
}

type Dated = Pick<Gig, 'id' | 'gig_date' | 'status'>

/** Gigs on the same day, two by two: usually one gig that got in twice. */
export function doubles<G extends Dated>(gigs: G[]): [G, G][] {
  const live = gigs.filter((g) => g.status !== 'cancelled').sort((a, b) => a.gig_date.localeCompare(b.gig_date))
  return live.flatMap((a, i) => live.slice(i + 1).filter((b) => b.gig_date === a.gig_date).map((b): [G, G] => [a, b]))
}

const PLACEHOLDER = /^(venue unknown|venue to be confirmed)?$/i
const TAKEN = ['inquiry_id', 'booker_id', 'load_in_time', 'soundcheck_time', 'doors_time', 'set_start_time', 'set_end_time', 'contact_name', 'contact_phone', 'contact_email', 'setlist_id', 'calendar_event_id', 'extra_expenses_note'] as const

/** How much of a gig is filled in, to pick the one to keep. */
export const filledIn = (g: Gig) => [...TAKEN, 'venue_address', 'logistics_notes', 'gross_fee'].filter((k) => g[k as keyof Gig]).length

/** What the gig that stays takes over from the other: only what it doesn't have yet. Notes are put together. */
export function mergeFields(keep: Gig, other: Gig): Partial<Gig> {
  const changes: Partial<Gig> = {}
  const take = <K extends keyof Gig>(k: K) => { if (!keep[k] && other[k]) changes[k] = other[k] }
  TAKEN.forEach(take)
  if (!keep.venue_address?.trim() && other.venue_address) Object.assign(changes, { venue_address: other.venue_address, venue_lat: other.venue_lat, venue_lng: other.venue_lng })
  if (PLACEHOLDER.test(keep.venue_name.trim()) && !PLACEHOLDER.test(other.venue_name.trim())) changes.venue_name = other.venue_name
  if (!keep.gross_fee && other.gross_fee) changes.gross_fee = other.gross_fee
  if (!keep.extra_expenses && other.extra_expenses) changes.extra_expenses = other.extra_expenses
  const notes = [keep.logistics_notes, other.logistics_notes].map((n) => n?.trim()).filter((n): n is string => Boolean(n))
  if (notes.length === 2 && !notes[0].includes(notes[1])) changes.logistics_notes = `${notes[0]}\n\n${notes[1]}`
  else if (!notes[0] && notes[1]) changes.logistics_notes = notes[1]
  return changes
}
