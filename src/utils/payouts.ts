export interface PlayerPayoutInput {
  memberId: string
  name: string
  isPlaying: boolean
  carpoolWithMemberId: string | null
  roundTripKm: number
}

export interface PlayerPayoutResult extends PlayerPayoutInput {
  effectiveKm: number
  travelCompensation: number
  equalPotShare: number
  totalPayout: number
}

export interface GigPayouts {
  bandCutAmount: number
  totalTravel: number
  remainingPot: number
  results: PlayerPayoutResult[]
  warnings: string[]
}

/**
 * Travel is paid first, the rest of the fee is split equally.
 * Works in whole cents; cents that don't divide evenly go to the first players
 * in the list, so the payouts always add up to exactly the money there is.
 */
export function calculateGigPayouts(
  grossFee: number,
  kmRate: number,
  bandCutPct: number,
  extraExpenses: number,
  players: PlayerPayoutInput[],
): GigPayouts {
  const bandCut = toCents((grossFee * bandCutPct) / 100)

  // Members carpooling with someone else claim 0 km; the driver claims the route.
  const travel = players.map((p) => {
    const effectiveKm = p.isPlaying && !p.carpoolWithMemberId ? p.roundTripKm : 0
    return { effectiveKm, cents: toCents(effectiveKm * kmRate) }
  })
  const totalTravel = travel.reduce((sum, t) => sum + t.cents, 0)
  const pot = toCents(grossFee) - bandCut - toCents(extraExpenses) - totalTravel

  const playerCount = players.filter((p) => p.isPlaying).length
  const base = playerCount ? Math.floor(pot / playerCount) : 0
  let leftover = playerCount ? pot - base * playerCount : 0

  const results = players.map((p, i): PlayerPayoutResult => {
    let share = 0
    if (p.isPlaying) {
      share = base
      if (leftover > 0) {
        share += 1
        leftover -= 1
      }
    }
    return {
      ...p,
      effectiveKm: travel[i].effectiveKm,
      travelCompensation: travel[i].cents / 100,
      equalPotShare: share / 100,
      totalPayout: (share + travel[i].cents) / 100,
    }
  })

  return {
    bandCutAmount: bandCut / 100,
    totalTravel: totalTravel / 100,
    remainingPot: pot / 100,
    results,
    warnings: findProblems(players, pot),
  }
}

function findProblems(players: PlayerPayoutInput[], pot: number): string[] {
  const warnings: string[] = []
  if (pot < 0) warnings.push('Travel and expenses cost more than the fee, so the pot is negative.')
  for (const p of players) {
    if (!p.isPlaying || !p.carpoolWithMemberId) continue
    const driver = players.find((d) => d.memberId === p.carpoolWithMemberId)
    if (!driver?.isPlaying) {
      warnings.push(`${p.name} rides with ${driver?.name ?? 'someone'} who isn't playing, so nobody is paid for that trip.`)
    } else if (driver.carpoolWithMemberId) {
      warnings.push(`${p.name} rides with ${driver.name}, who is also marked as a passenger.`)
    }
  }
  return warnings
}

// toFixed first, so 1.005 * 100 = 100.49999999999999 still rounds to 101
function toCents(amount: number): number {
  return Math.round(Number((amount * 100).toFixed(6)))
}
