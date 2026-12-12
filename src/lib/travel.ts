import { db, supabase } from './supabase'
import { payoutRows } from '../utils/payoutRows'
import type { Gig, GigPayout, Member } from './types'

interface Point {
  lat: number
  lng: number
}

async function routing<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('routing', { body })
  if (error) {
    const response = (error as { context?: unknown }).context
    const detail = response instanceof Response ? await response.json().catch(() => null) : null
    throw new Error(detail?.error ?? 'The route service is not available')
  }
  return data as T
}

export function geocode(address: string): Promise<Point | null> {
  return routing<Point | null>({ action: 'geocode', address })
}

/**
 * Looks up the round trip for everyone playing and saves the new payouts.
 * Distances typed in by hand are left alone. Returns what could not be filled in.
 */
export async function fillTravel(gigId: string): Promise<string[]> {
  const [[gig], payouts, members] = await Promise.all([
    db.list<Gig>('gigs', { id: gigId }),
    db.list<GigPayout>('gig_payouts', { gig_id: gigId }),
    db.list<Member>('members', {}, 'name'),
  ])
  let venue: Point | null = gig.venue_lat != null && gig.venue_lng != null ? { lat: gig.venue_lat, lng: gig.venue_lng } : null
  if (!venue) {
    if (!gig.venue_address) return ['Add a venue address to calculate the kilometers.']
    venue = await geocode(gig.venue_address)
    if (!venue) return [`Could not find "${gig.venue_address}" on the map.`]
    await db.update<Gig>('gigs', gigId, { venue_lat: venue.lat, venue_lng: venue.lng })
  }

  const problems: string[] = []
  const updated = await Promise.all(
    payouts.map(async (p) => {
      const m = members.find((x) => x.id === p.member_id)
      if (!m || !p.is_playing || p.carpool_with_member_id || p.km_manually_overridden) return p
      if (m.home_lat == null || m.home_lng == null) {
        problems.push(`${m.name} has no home address on the map yet.`)
        return p
      }
      try {
        const { km } = await routing<{ km: number }>({ action: 'distance', from: { lat: m.home_lat, lng: m.home_lng }, to: venue })
        return { ...p, round_trip_km: Math.round(km * 2 * 10) / 10 }
      } catch (e) {
        problems.push(`${m.name}: ${(e as Error).message}`)
        return p
      }
    }),
  )
  await db.upsert<GigPayout>('gig_payouts', payoutRows(gig, updated, members).rows, 'gig_id,member_id')
  return problems
}
