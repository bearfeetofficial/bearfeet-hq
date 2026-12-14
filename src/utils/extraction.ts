import type { Inquiry } from '../lib/types'

/** What the form can be filled with. Empty fields are left out, so they never erase anything. */
export type Extracted = Partial<
  Pick<
    Inquiry,
    | 'sender_name' | 'sender_email' | 'sender_phone' | 'organization' | 'proposed_date' | 'start_time' | 'end_time'
    | 'venue_name' | 'venue_address' | 'offered_fee' | 'gig_type' | 'event_type' | 'occasion' | 'audience_size' | 'gig_size' | 'bring_pa' | 'notes'
  >
>

/** What an old conversation led to. */
export type Outcome = 'agreed' | 'not_agreed' | 'not_a_gig'

const text = (v: unknown) => (typeof v === 'string' && v.trim() && !/^(null|unknown|n\/a)$/i.test(v.trim()) ? v.trim() : undefined)
const matching = (v: unknown, pattern: RegExp) => (typeof v === 'string' && pattern.test(v) ? v : undefined)
const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)

function realDate(v: unknown) {
  const date = matching(v, /^\d{4}-\d{2}-\d{2}$/)
  return date && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date) ? date : undefined
}

/** The AI's answer is a guess from outside text: keep only values the database accepts. */
export function cleanExtraction(raw: Record<string, unknown>): { isRequest: boolean; outcome: Outcome; fields: Extracted } {
  const size = amount(raw.audience_size)
  const all: Extracted = {
    sender_name: text(raw.organizer_name),
    sender_email: matching(text(raw.organizer_email), /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/),
    sender_phone: text(raw.phone),
    organization: text(raw.organization),
    proposed_date: realDate(raw.date),
    start_time: matching(raw.start_time, /^([01]\d|2[0-3]):[0-5]\d$/),
    end_time: matching(raw.end_time, /^([01]\d|2[0-3]):[0-5]\d$/),
    venue_name: text(raw.venue_name),
    venue_address: text(raw.venue_address),
    offered_fee: amount(raw.fee),
    gig_type: matching(raw.gig_type, /^(wedding|event)$/) as Inquiry['gig_type'] | undefined,
    event_type: text(raw.event_type),
    occasion: matching(raw.occasion, /^(wedding|private|company|public)$/) as Inquiry['occasion'] | undefined,
    audience_size: size && Math.round(size),
    gig_size: matching(raw.gig_size, /^(small|medium|large)$/) as Inquiry['gig_size'] | undefined,
    bring_pa: raw.pa === 'band' ? true : raw.pa === 'venue' ? false : undefined,
    notes: text(raw.details),
  }
  return {
    isRequest: raw.is_gig_request === true,
    outcome: (matching(raw.outcome, /^(agreed|not_agreed)$/) as Outcome | undefined) ?? 'not_a_gig',
    fields: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Extracted,
  }
}
