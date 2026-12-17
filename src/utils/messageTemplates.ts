import type { Booker, Gig, Inquiry, Member, Rsvp } from '../lib/types'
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

const LOCALE = { nl: 'nl-BE', en: 'en-GB', fr: 'fr-BE' } as const

/** The dates we offer an open request, as people write them: "Wednesday 3 March or Friday 5 March". */
export function offeredText(inquiry: Pick<Inquiry, 'offered_dates'>, language: Language): string {
  const days = (inquiry.offered_dates ?? []).map((d) => new Intl.DateTimeFormat(LOCALE[language], { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${d}T12:00`)))
  const or = { nl: 'of', en: 'or', fr: 'ou' }[language]
  return days.length < 2 ? days.join('') : `${days.slice(0, -1).join(', ')} ${or} ${days.at(-1)}`
}

/** For a venue that asked which dates suit us. */
function openReply(kind: 'info' | 'accept' | 'decline', inquiry: Inquiry, bandName: string, language: Language): string {
  const name = inquiry.sender_name.includes('@') ? '' : ` ${inquiry.sender_name.split(' ')[0]}`
  const dates = offeredText(inquiry, language)
  const fee = inquiry.offered_fee != null ? euro(inquiry.offered_fee) : null
  const text = {
    nl: {
      hello: `Dag${name},`,
      offer: [
        `Bedankt voor je bericht! ${bandName} komt graag bij jullie spelen.`,
        dates ? `Deze data passen voor ons: ${dates}. Laat gerust weten welke datum jullie het best uitkomt.` : 'We bekijken welke data voor ons passen en laten je zo snel mogelijk iets weten.',
        ...(fee ? [] : ['Kan je ons ook laten weten welk budget jullie voorzien?']),
      ],
      decline: [`Bedankt om aan ${bandName} te denken! Jammer genoeg past geen van die data voor ons.`, 'We spelen graag een andere keer, dus laat gerust iets weten als er nieuwe data vrijkomen.'],
      bye: 'Vriendelijke groeten,',
    },
    en: {
      hello: `Hi${name},`,
      offer: [
        `Thank you for your message! ${bandName} would love to come and play.`,
        dates ? `These dates work for us: ${dates}. Just let us know which one suits you best.` : 'We are checking which dates work for us and will get back to you as soon as we can.',
        ...(fee ? [] : ['Could you also let us know what budget you have in mind?']),
      ],
      decline: [`Thank you for thinking of ${bandName}! Unfortunately none of those dates work for us.`, 'We would love to play another time, so feel free to get in touch when new dates open up.'],
      bye: 'Best regards,',
    },
    fr: {
      hello: `Bonjour${name},`,
      offer: [
        `Merci pour votre message ! ${bandName} viendra jouer chez vous avec plaisir.`,
        dates ? `Ces dates nous conviennent : ${dates}. N'hésitez pas à nous dire laquelle vous arrange le mieux.` : 'Nous regardons quelles dates nous conviennent et revenons vers vous dès que possible.',
        ...(fee ? [] : ['Pourriez-vous aussi nous indiquer le budget que vous prévoyez ?']),
      ],
      decline: [`Merci d'avoir pensé à ${bandName} ! Malheureusement, aucune de ces dates ne nous convient.`, "Nous jouerons avec plaisir une autre fois : n'hésitez pas à nous recontacter quand de nouvelles dates se libèrent."],
      bye: 'Bien à vous,',
    },
  }[language]
  return [text.hello, ...(kind === 'decline' ? text.decline : text.offer), `${text.bye}\n${bandName}`].join('\n\n')
}

/** The standard reply, for when the AI isn't set up or isn't wanted. */
export function replyText(kind: 'info' | 'accept' | 'decline', inquiry: Inquiry, bandName: string, language: Language): string {
  if (inquiry.open_dates?.length) return openReply(kind, inquiry, bandName, language)
  const name = inquiry.sender_name.includes('@') ? '' : ` ${inquiry.sender_name.split(' ')[0]}`
  const when = new Intl.DateTimeFormat({ nl: 'nl-BE', en: 'en-GB', fr: 'fr-BE' }[language], { dateStyle: 'full' }).format(new Date(`${inquiry.proposed_date}T12:00`))
  const time = timeRange(inquiry.start_time, inquiry.end_time)
  const hours = time && ` (${time})`
  const venue = inquiry.venue_name
  const fee = inquiry.offered_fee != null ? euro(inquiry.offered_fee) : null
  const text = {
    nl: {
      hello: `Dag${name},`,
      info: [
        `Bedankt voor je aanvraag voor ${when}!`,
        'We vragen nu na wie van de band er die dag bij kan zijn. Zodra we dat weten, laten we je iets weten.',
        ...(fee ? [] : ['Kan je ons intussen laten weten welk budget je in gedachten hebt?']),
      ],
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
      info: [
        `Thank you for your request for ${when}!`,
        'We are checking who in the band is available that day, and will get back to you as soon as we know.',
        ...(fee ? [] : ['In the meantime, could you let us know what budget you have in mind?']),
      ],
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
      info: [
        `Merci pour votre demande pour le ${when} !`,
        'Nous vérifions qui du groupe est disponible ce jour-là et revenons vers vous dès que possible.',
        ...(fee ? [] : ['En attendant, pourriez-vous nous indiquer le budget que vous avez en tête ?']),
      ],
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

/** The band's own standard email, with the name and date filled in. */
export function standardText(template: string, inquiry: Inquiry, language: Language): string {
  const name = inquiry.sender_name.includes('@') ? '' : inquiry.sender_name.split(' ')[0]
  const date = inquiry.open_dates?.length ? offeredText(inquiry, language) : new Intl.DateTimeFormat(LOCALE[language], { dateStyle: 'full' }).format(new Date(`${inquiry.proposed_date}T12:00`))
  return template.replace(/ ?\{name\}/gi, (m) => name && (m.startsWith(' ') ? ` ${name}` : name)).replace(/\{date\}/gi, () => date)
}

/** A friendly note to an earlier client or a new place, for when there are few gigs. */
export function contactAgainText(booker: Booker, bandName: string, language: Language, lastGig?: Gig, knowsUs = true): { subject: string; body: string } {
  // A venue's name is no way to greet someone
  const name = booker.name.includes('@') || booker.name === booker.organization ? '' : ` ${booker.name.split(' ')[0]}`
  const month = lastGig && new Intl.DateTimeFormat({ nl: 'nl-BE', en: 'en-GB', fr: 'fr-BE' }[language], { month: 'long', year: 'numeric' }).format(new Date(`${lastGig.gig_date}T12:00`))
  const { subject, lines } = {
    nl: {
      subject: month ? `Nog eens een optreden van ${bandName}?` : `Een optreden van ${bandName}?`,
      lines: [
        `Dag${name},`,
        month ? `We denken nog graag terug aan ons optreden bij jullie in ${month}.` : knowsUs ? 'Een tijdje geleden hadden we contact over een optreden.' : `Wij zijn ${bandName}, een liveband.`,
        `We zijn onze agenda aan het invullen en zouden met ${bandName} graag ${month ? 'nog eens' : 'eens'} komen spelen. Staat er binnenkort iets op de planning waar livemuziek bij past?`,
        'Laat gerust iets weten, dan bekijken we samen wat er kan.',
        `Vriendelijke groeten,\n${bandName}`,
      ],
    },
    en: {
      subject: `${bandName} at your next event?`,
      lines: [
        `Hi${name},`,
        month ? `We still have great memories of playing for you in ${month}.` : knowsUs ? 'We were in touch a while ago about a gig.' : `We are ${bandName}, a live band.`,
        `We are filling our calendar and would love to come and play with ${bandName}. Do you have anything coming up that could use live music?`,
        'Just let us know and we will work something out together.',
        `Best regards,\n${bandName}`,
      ],
    },
    fr: {
      subject: `${bandName} à votre prochain événement ?`,
      lines: [
        `Bonjour${name},`,
        month ? `Nous gardons un très bon souvenir de notre concert chez vous en ${month}.` : knowsUs ? 'Nous avions été en contact il y a quelque temps pour un concert.' : `Nous sommes ${bandName}, un groupe de musique live.`,
        `Nous préparons notre agenda et ${bandName} jouerait avec plaisir chez vous. Avez-vous bientôt un événement qui se prête à de la musique live ?`,
        "N'hésitez pas à nous écrire, nous regarderons ensemble ce qui est possible.",
        `Bien à vous,\n${bandName}`,
      ],
    },
  }[language]
  return { subject, body: lines.join('\n\n') }
}
