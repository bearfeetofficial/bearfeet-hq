import type { Booker, BookerKind, Gig } from '../lib/types'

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

/** People who need a band once, for their wedding or own party, are no use for finding new gigs. */
export const isOneOff = (kind: BookerKind | string | null | undefined) => kind === 'wedding' || kind === 'private'
const mayAsk = (b: Booker) => !b.no_contact && !isOneOff(b.kind)

/** Places you haven't played yet, those you never contacted first. */
export function notPlayedYet(bookers: Booker[], gigs: Gig[]): Booker[] {
  const booked = new Set(gigs.filter((g) => g.status !== 'cancelled').map((g) => g.booker_id))
  return bookers.filter((b) => mayAsk(b) && !booked.has(b.id)).sort((a, b) => (a.last_contacted_at ?? '').localeCompare(b.last_contacted_at ?? ''))
}

/** Who to contact first when you need gigs: earlier clients you haven't heard longest, without a gig planned. */
export function worthContacting(bookers: Booker[], gigs: Gig[], today: string): Booker[] {
  return bookers
    .map((booker) => ({ booker, history: bookerHistory(booker, gigs, today) }))
    .filter(({ booker, history }) => mayAsk(booker) && history.played.length > 0 && history.upcoming.length === 0)
    .sort((a, b) => (a.history.lastContact ?? '').localeCompare(b.history.lastContact ?? ''))
    .map(({ booker }) => booker)
}
