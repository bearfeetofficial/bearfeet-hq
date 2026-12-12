import type { Booker, Gig } from '../lib/types'

export interface BookerHistory {
  played: Gig[] // latest first
  upcoming: Gig[]
  averageFee: number | null
  /** Last time you played for them or got in touch, whichever is later. */
  lastContact: string | null
}

export function bookerHistory(booker: Booker, gigs: Gig[], today: string): BookerHistory {
  const own = gigs.filter((g) => g.booker_id === booker.id && g.status !== 'cancelled').sort((a, b) => b.gig_date.localeCompare(a.gig_date))
  const played = own.filter((g) => g.gig_date < today)
  const fees = own.map((g) => g.gross_fee).filter((f) => f > 0)
  return {
    played,
    upcoming: own.filter((g) => g.gig_date >= today).reverse(),
    averageFee: fees.length ? fees.reduce((a, b) => a + b, 0) / fees.length : null,
    lastContact: [played[0]?.gig_date, booker.last_contacted_at].filter((d): d is string => Boolean(d)).sort().at(-1) ?? null,
  }
}

/** Who to contact first when you need gigs: earlier clients you haven't heard longest, without a gig planned. */
export function worthContacting(bookers: Booker[], gigs: Gig[], today: string): Booker[] {
  return bookers
    .map((booker) => ({ booker, history: bookerHistory(booker, gigs, today) }))
    .filter(({ booker, history }) => !booker.no_contact && history.played.length > 0 && history.upcoming.length === 0)
    .sort((a, b) => (a.history.lastContact ?? '').localeCompare(b.history.lastContact ?? ''))
    .map(({ booker }) => booker)
}
