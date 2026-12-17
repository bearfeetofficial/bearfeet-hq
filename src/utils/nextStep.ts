import type { Inquiry, Member, Rsvp } from '../lib/types'
import { conversation } from './conversation'
import { today } from './format'
import { judgeLineup, minimumFor } from './lineup'
import { isOpen } from './openDates'

/** What the booking manager should do next for a request. */
export interface NextStep {
  step: 'answer' | 'tell' | 'first' | 'remind'
  text: string
}

const DAYS_BEFORE_REMINDER = 3
const at = (t: string | null | undefined) => (t ? Date.parse(t) : 0)

export function nextStep(inquiry: Inquiry, allRsvps: Rsvp[], members: Member[], minPlayers: number, now = Date.now()): NextStep | null {
  if (inquiry.status === 'archived' || inquiry.proposed_date < today()) return null
  const talk = conversation(inquiry)
  if (talk?.state === 'replied') return { step: 'answer', text: 'They replied' }
  // No date yet, so nobody to ask: offer dates, and wait until they pick one
  if (isOpen(inquiry)) {
    const waiting = ['new', 'polling', 'ready_to_reply'].includes(inquiry.status) && !inquiry.last_sent_at && !inquiry.settled_at
    return waiting ? { step: 'first', text: 'Offer them dates' } : null
  }

  const rsvps = allRsvps.filter((r) => r.inquiry_id === inquiry.id)
  const open = ['new', 'polling', 'ready_to_reply'].includes(inquiry.status)
  const lineup = judgeLineup(rsvps, members, minimumFor(inquiry, rsvps, members, minPlayers))

  if (lineup.verdict !== 'waiting' && rsvps.length) {
    // Everyone answered (or it can't happen), and the organizer hasn't heard from you since
    const answered = Math.max(...rsvps.map((r) => at(r.responded_at)))
    const told = at(inquiry.last_sent_at) >= answered || at(inquiry.settled_at) >= answered
    const known = open || inquiry.last_sent_at !== null || inquiry.last_received_at !== null
    if (told || !known) return null
    const no = inquiry.status === 'declined' || ['impossible', 'too_few'].includes(lineup.verdict)
    return { step: 'tell', text: no ? "Tell them it won't work" : lineup.verdict === 'unsure' ? 'Check the maybes, then tell them' : 'Tell them the band can play' }
  }
  if (!open) return null
  if (inquiry.status === 'new' && !inquiry.last_sent_at && !inquiry.settled_at) return { step: 'first', text: 'Send a first reply' }
  if (now - at(inquiry.created_at) < DAYS_BEFORE_REMINDER * 86_400_000) return null
  return { step: 'remind', text: lineup.text.replace(/\.$/, '') }
}

export type ReplyKind = 'info' | 'accept' | 'decline' | 'answer'

/** The kind of email that fits where a request stands. */
export function suggestedReply(inquiry: Inquiry, step: NextStep | null, verdict: string): ReplyKind {
  if (step?.step === 'answer') return 'answer'
  if (inquiry.status === 'declined') return 'decline'
  if (isOpen(inquiry)) return 'info' // offer dates
  if (inquiry.status === 'accepted') return 'accept'
  if (verdict === 'waiting' || (inquiry.gig_type === 'wedding' && !inquiry.last_sent_at)) return 'info'
  return ['impossible', 'too_few'].includes(verdict) ? 'decline' : 'accept'
}
