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
