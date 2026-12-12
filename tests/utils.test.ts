import { describe, expect, it } from 'vitest'
import { calculateGigPayouts, type PlayerPayoutInput } from '../src/utils/payouts'
import { parseInquiry } from '../src/utils/inquiryParser'

const p = (id: string, km = 0, extra: Partial<PlayerPayoutInput> = {}): PlayerPayoutInput => ({
  memberId: id, name: id, isPlaying: true, carpoolWithMemberId: null, roundTripKm: km, ...extra,
})

describe('payouts', () => {
  it('pays travel, band cut and expenses first, then splits equally', () => {
    const r = calculateGigPayouts(600, 0.33, 10, 40, [p('a', 100), p('b', 50), p('c', 80, { carpoolWithMemberId: 'a' }), p('d', 99, { isPlaying: false })])
    expect(r).toMatchObject({ bandCutAmount: 60, totalTravel: 49.5, remainingPot: 450.5, warnings: [] })
    expect(r.results.map((x) => x.travelCompensation)).toEqual([33, 16.5, 0, 0])
    expect(r.results.map((x) => x.equalPotShare)).toEqual([150.17, 150.17, 150.16, 0])
    expect(r.results[3].totalPayout).toBe(0)
  })

  it.each([[100, 3], [0.01, 4], [-10, 3], [999.99, 7]])('hands out every cent of %s between %s', (fee, n) => {
    const r = calculateGigPayouts(fee, 0.33, 0, 0, Array.from({ length: n }, (_, i) => p(String(i))))
    expect(r.results.reduce((s, x) => s + Math.round(x.totalPayout * 100), 0)).toBe(Math.round(fee * 100))
  })

  it('warns about a negative pot and carpools nobody is paid for', () => {
    const r = calculateGigPayouts(10, 0.33, 0, 0, [
      p('a', 100), p('b', 0, { carpoolWithMemberId: 'x' }), p('x', 0, { isPlaying: false }), p('c', 0, { carpoolWithMemberId: 'b' }),
    ])
    expect(r.warnings).toHaveLength(3)
  })

  it('handles an empty lineup', () => {
    expect(calculateGigPayouts(100, 0.33, 0, 0, []).remainingPot).toBe(100)
  })
})

describe('inquiry parser', () => {
  const today = new Date(2026, 11, 12)
  it.each([
    ['Can you play on June 12th, 2027 from 8pm to 10:30 pm for €1,200?', '2027-06-12', '20:00', '22:30', 1200],
    ['Wij zoeken een band op zaterdag 5 juni om 20u30. Budget: 750 euro', '2027-06-05', '20:30', null, 750],
    ['Concert le 1er août 2027 à 21h, cachet 1.500,50 EUR', '2027-08-01', '21:00', null, 1500.5],
    ['Datum: 24/12/2026, 19:00 - 21:00', '2026-12-24', '19:00', '21:00', null],
    ['Are you free 12 December?', '2026-12-12', null, null, null],
    ['Are you free 11 December?', '2027-12-11', null, null, null],
    ['On 3 March 2025 you played here. Again on 2027-03-06?', '2027-03-06', null, null, null],
    ['We love your music, 31/02/2027', null, null, null, null],
  ])('%s', (text, date, startTime, endTime, fee) => {
    expect(parseInquiry(text, today)).toEqual({ date, startTime, endTime, fee })
  })
})
