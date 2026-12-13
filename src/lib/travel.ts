import { callFunction, db } from './supabase'
import { payoutRows } from '../utils/payoutRows'
import type { Gig, GigPayout, Member } from './types'

interface Point {
  lat: number
  lng: number
}

function routing<T>(body: Record<string, unknown>): Promise<T> {
  return callFunction<T>('routing', body, 'The route service is not available')
}

export interface Place extends Point {
  label: string
  /** False when the name of the place differs from what was asked */
  sure: boolean
}

/** With `near`, places around that point come first. */
export function geocode(address: string, near?: Point): Promise<Place | null> {
  return routing<Place | null>({ action: 'geocode', address, near })
}

/**
 * Looks up the round trip for everyone playing and saves the new payouts.
 * Distances typed in by hand are left alone. Returns the place it calculated to, and what needs attention.
 */
export async function fillTravel(gigId: string): Promise<{ place: string | null; problems: string[] }> {
  const [[gig], payouts, members] = await Promise.all([
    db.list<Gig>('gigs', { id: gigId }),
    db.list<GigPayout>('gig_payouts', { gig_id: gigId }),
    db.list<Member>('members', {}, 'name'),
  ])
  const address = gig.venue_address?.trim() || (gig.venue_name === 'Venue to be confirmed' ? '' : gig.venue_name?.trim())
  if (!address) return { place: null, problems: ['Add a venue address to calculate the kilometers.'] }

  const problems: string[] = []
  const drivers = new Set(payouts.filter((p) => p.is_playing && !p.carpool_with_member_id && !p.km_manually_overridden).map((p) => p.member_id))
  const homes = new Map<string, Point>()
  await Promise.all(
    members.map(async (m) => {
      if (m.home_lat != null && m.home_lng != null) return homes.set(m.id, { lat: m.home_lat, lng: m.home_lng })
      if (!drivers.has(m.id)) return
      if (!m.home_address) return problems.push(`${m.name} has no home address yet.`)
      try {
        // Saved while the map lookup wasn't available
        const home = await geocode(m.home_address)
        if (!home) return problems.push(`Could not find the home address of ${m.name} on the map.`)
        await db.update<Member>('members', m.id, { home_lat: home.lat, home_lng: home.lng })
        homes.set(m.id, home)
      } catch (e) {
        problems.push(`${m.name}: ${(e as Error).message}`)
      }
    }),
  )

  // Always looked up again, so a wrong place doesn't stay
  const spots = [...homes.values()]
  const middle = (of: (p: Point) => number) => spots.reduce((sum, p) => sum + of(p), 0) / spots.length
  const venue = await geocode(address, spots.length ? { lat: middle((p) => p.lat), lng: middle((p) => p.lng) } : undefined)
  if (!venue) return { place: null, problems: [...problems, `Could not find "${address}" on the map. Add the street and town.`] }
  if (!venue.sure) problems.unshift(`Please check: for "${address}" the map found "${venue.label}". If that's wrong, fill in the street and town as the venue address and calculate again.`)
  await db.update<Gig>('gigs', gigId, { venue_lat: venue.lat, venue_lng: venue.lng })

  const updated = await Promise.all(
    payouts.map(async (p) => {
      const home = drivers.has(p.member_id) && homes.get(p.member_id)
      if (!home) return p
      try {
        const { km } = await routing<{ km: number }>({ action: 'distance', from: home, to: { lat: venue.lat, lng: venue.lng } })
        return { ...p, round_trip_km: Math.round(km * 2 * 10) / 10 }
      } catch (e) {
        problems.push(`${members.find((m) => m.id === p.member_id)?.name}: ${(e as Error).message}`)
        return p
      }
    }),
  )
  await db.upsert<GigPayout>('gig_payouts', payoutRows(gig, updated, members).rows, 'gig_id,member_id')
  return { place: venue.label, problems }
}
