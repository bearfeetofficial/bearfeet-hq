import type { Gig, GigPayout, Member } from '../lib/types'
import { calculateGigPayouts } from './payouts'

export type PayoutRow = Omit<GigPayout, 'id'>

export function emptyPayoutRow(gigId: string, memberId: string): PayoutRow {
  return {
    gig_id: gigId,
    member_id: memberId,
    is_playing: true,
    carpool_with_member_id: null,
    round_trip_km: 0,
    km_manually_overridden: false,
    travel_compensation: 0,
    equal_pot_share: 0,
    total_payout: 0,
    is_paid: false,
  }
}

type Money = Pick<Gig, 'gross_fee' | 'km_rate' | 'band_cut_pct' | 'extra_expenses'>

/** Runs the calculator over database rows and returns them with fresh amounts, in member order. */
export function payoutRows(gig: Money, payouts: PayoutRow[], members: Member[]) {
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? ''
  const sorted = [...payouts].sort((a, b) => nameOf(a.member_id).localeCompare(nameOf(b.member_id)))
  const totals = calculateGigPayouts(
    gig.gross_fee,
    gig.km_rate,
    gig.band_cut_pct,
    gig.extra_expenses,
    sorted.map((p) => ({
      memberId: p.member_id,
      name: nameOf(p.member_id),
      isPlaying: p.is_playing,
      carpoolWithMemberId: p.carpool_with_member_id,
      roundTripKm: p.round_trip_km,
    })),
  )
  const rows: PayoutRow[] = sorted.map((p, i) => ({
    gig_id: p.gig_id,
    member_id: p.member_id,
    is_playing: p.is_playing,
    carpool_with_member_id: p.carpool_with_member_id,
    round_trip_km: p.round_trip_km,
    km_manually_overridden: p.km_manually_overridden,
    is_paid: p.is_paid,
    travel_compensation: totals.results[i].travelCompensation,
    equal_pot_share: totals.results[i].equalPotShare,
    total_payout: totals.results[i].totalPayout,
  }))
  return { ...totals, rows }
}
