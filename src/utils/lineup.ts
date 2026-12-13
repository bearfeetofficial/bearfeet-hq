import type { Inquiry, Member, Rsvp } from '../lib/types'

export type Verdict = 'waiting' | 'impossible' | 'too_few' | 'unsure' | 'reduced' | 'complete'

export interface Lineup {
  verdict: Verdict
  available: number
  /** Why, in one sentence for the booking manager. */
  text: string
}

/** Can the band play, given the answers so far? Essential members can't be replaced. */
export function judgeLineup(rsvps: Rsvp[], members: Member[], minPlayers: number): Lineup {
  const answers = rsvps.flatMap((r) => {
    const member = members.find((m) => m.id === r.member_id)
    return member ? [{ member, response: r.response }] : []
  })
  const who = (response: Rsvp['response'], filter: (m: Member) => boolean = () => true) =>
    answers.filter((a) => a.response === response && filter(a.member)).map((a) => a.member.name)
  const available = who('available').length
  const result = (verdict: Verdict, text: string): Lineup => ({ verdict, available, text })

  const missing = who('unavailable', (m) => m.is_essential)
  if (missing.length) return result('impossible', `Not possible: ${missing.join(' and ')} can't play.`)

  const pending = who('pending')
  if (pending.length) return result('waiting', `Waiting for ${pending.join(', ')}.`)

  const maybe = who('tentative')
  if (available + maybe.length < minPlayers) {
    return result('too_few', `Only ${available + maybe.length} can play, and you need at least ${minPlayers}. Ask a substitute?`)
  }
  if (maybe.length) return result('unsure', `${maybe.join(' and ')} said maybe. Check with them before you reply.`)

  const regulars = answers.filter((a) => !a.member.is_substitute).length
  if (available < regulars) return result('reduced', `You can play with ${available} instead of ${regulars}.`)
  const subs = who('available', (m) => m.is_substitute)
  return result('complete', subs.length ? `Full lineup, with ${subs.join(' and ')} as substitute.` : 'Everyone can play.')
}

/** A wedding is played by the few who were asked, so the usual minimum doesn't apply. */
export function minimumFor(inquiry: Pick<Inquiry, 'gig_type'>, rsvps: Rsvp[], members: Member[], minPlayers: number): number {
  if (inquiry.gig_type !== 'wedding') return minPlayers
  return Math.min(minPlayers, rsvps.filter((r) => !members.some((m) => m.id === r.member_id && m.is_substitute)).length)
}
