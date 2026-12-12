import type { Inquiry, Member, Rsvp } from '../lib/types'
import { euro, longDate, timeRange } from './format'
import type { Language } from './language'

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

/** The standard reply, for when the AI isn't set up or isn't wanted. */
export function replyText(kind: 'accept' | 'decline', inquiry: Inquiry, bandName: string, language: Language): string {
  const name = inquiry.sender_name.includes('@') ? '' : ` ${inquiry.sender_name.split(' ')[0]}`
  const when = new Intl.DateTimeFormat({ nl: 'nl-BE', en: 'en-GB', fr: 'fr-BE' }[language], { dateStyle: 'full' }).format(new Date(`${inquiry.proposed_date}T12:00`))
  const time = timeRange(inquiry.start_time, inquiry.end_time)
  const hours = time && ` (${time})`
  const venue = inquiry.venue_name
  const fee = inquiry.offered_fee != null ? euro(inquiry.offered_fee) : null
  const text = {
    nl: {
      hello: `Dag${name},`,
      accept: [
        `Bedankt voor je aanvraag! We bevestigen met plezier dat ${bandName} kan spelen op ${when}${venue ? ` in ${venue}` : ''}${hours}.`,
        fee ? `Zoals afgesproken bedraagt de gage ${fee}.` : 'Kan je ons laten weten welk budget je in gedachten hebt?',
        'Kan je ons ook de praktische info bezorgen: aankomst, soundcheck, speeltijden, geluidsinstallatie en parking?',
      ],
      decline: [
        `Bedankt om aan ${bandName} te denken! Jammer genoeg kunnen we niet op ${when}.`,
        'We spelen graag een andere keer, dus laat gerust iets weten als je nog andere data hebt.',
      ],
      bye: 'Vriendelijke groeten,',
    },
    en: {
      hello: `Hi${name},`,
      accept: [
        `Thank you for your request! We are happy to confirm that ${bandName} is available to play on ${when}${venue ? ` at ${venue}` : ''}${hours}.`,
        fee ? `As discussed, the fee is ${fee}.` : 'Could you let us know what budget you have in mind?',
        'Could you send us the practical details: load-in, soundcheck and set times, the PA and the parking situation?',
      ],
      decline: [
        `Thank you for thinking of ${bandName}! Unfortunately we are not available on ${when}.`,
        'We would love to play for you another time, so feel free to get in touch about other dates.',
      ],
      bye: 'Best regards,',
    },
    fr: {
      hello: `Bonjour${name},`,
      accept: [
        `Merci pour votre demande ! Nous avons le plaisir de vous confirmer que ${bandName} peut jouer le ${when}${venue ? ` (${venue})` : ''}${hours}.`,
        fee ? `Comme convenu, le cachet est de ${fee}.` : 'Pourriez-vous nous indiquer le budget que vous avez en tête ?',
        "Pourriez-vous aussi nous envoyer les infos pratiques : heure d'arrivée, soundcheck, horaires, sonorisation et parking ?",
      ],
      decline: [
        `Merci d'avoir pensé à ${bandName} ! Malheureusement, nous ne sommes pas disponibles le ${when}.`,
        "Nous jouerons avec plaisir une autre fois : n'hésitez pas à nous proposer d'autres dates.",
      ],
      bye: 'Bien à vous,',
    },
  }[language]
  return [text.hello, ...text[kind], `${text.bye}\n${bandName}`].join('\n\n')
}
