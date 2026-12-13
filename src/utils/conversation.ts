import type { Inquiry } from '../lib/types'
import { today } from './format'

export type Conversation = { state: 'replied' | 'unanswered' | 'waiting'; since: string }

/** Whose turn it is in the emails about a request. Null: unknown, or nothing left to answer. */
export function conversation(i: Pick<Inquiry, 'last_sent_at' | 'last_received_at' | 'settled_at'>): Conversation | null {
  const at = (t: string | null) => (t ? Date.parse(t) : 0)
  const [sent, received] = [at(i.last_sent_at), at(i.last_received_at)]
  if (received > sent) return at(i.settled_at) >= received ? null : { state: sent ? 'replied' : 'unanswered', since: i.last_received_at! }
  return sent ? { state: 'waiting', since: i.last_sent_at! } : null
}

/** Requests with a new answer from the organizer, for gigs still to come. */
export const withReply = (inquiries: Inquiry[]) =>
  inquiries.filter((i) => i.status !== 'archived' && i.proposed_date >= today() && conversation(i)?.state === 'replied')
