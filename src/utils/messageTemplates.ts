import type { Inquiry, Member, Rsvp } from '../lib/types'
import { euro, longDate, timeRange } from './format'

export function rsvpUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}#/rsvp/${token}`
}

export function pollMessage(inquiry: Inquiry, rsvps: Rsvp[], members: Member[]): string {
  const when = timeRange(inquiry.start_time, inquiry.end_time)
  const links = rsvps
    .map((r) => ({ name: members.find((m) => m.id === r.member_id)?.name ?? '?', url: rsvpUrl(r.rsvp_token) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return [
    '🎸 New gig request!',
    '',
    `📅 ${longDate(inquiry.proposed_date)}${when ? `, ${when}` : ''}`,
    `📍 ${[inquiry.venue_name, inquiry.venue_address].filter(Boolean).join(', ') || 'Venue to be confirmed'}`,
    `💶 ${inquiry.offered_fee != null ? euro(inquiry.offered_fee) : 'Fee to be discussed'}`,
    '',
    'Can you make it? Tap your own link:',
    ...links.map((l) => `\n${l.name}: ${l.url}`),
  ].join('\n')
}

export function pollMailto(inquiry: Inquiry, rsvps: Rsvp[], members: Member[]): string {
  const to = members.filter((m) => rsvps.some((r) => r.member_id === m.id)).map((m) => encodeURIComponent(m.email))
  const subject = `Gig request: ${longDate(inquiry.proposed_date)}`
  return `mailto:${to.join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(pollMessage(inquiry, rsvps, members))}`
}

export function replyText(kind: 'accept' | 'decline', inquiry: Inquiry, bandName: string): string {
  const firstName = inquiry.sender_name.includes('@') ? '' : ` ${inquiry.sender_name.split(' ')[0]}`
  const when = longDate(inquiry.proposed_date)
  const time = timeRange(inquiry.start_time, inquiry.end_time)
  const where = inquiry.venue_name ? ` at ${inquiry.venue_name}` : ''
  const lines =
    kind === 'accept'
      ? [
          `Thank you for your request! We are happy to confirm that ${bandName} is available to play on ${when}${where}${time ? ` (${time})` : ''}.`,
          inquiry.offered_fee != null ? `As discussed, the fee is ${euro(inquiry.offered_fee)}.` : 'Could you let us know what budget you have in mind?',
          'Could you send us the practical details: load-in, soundcheck and set times, the PA and the parking situation?',
        ]
      : [
          `Thank you for thinking of ${bandName}! Unfortunately we are not available on ${when}.`,
          'We would love to play for you another time, so feel free to get in touch about other dates.',
        ]
  return [`Hi${firstName},`, ...lines, `Best regards,\n${bandName}`].join('\n\n')
}
