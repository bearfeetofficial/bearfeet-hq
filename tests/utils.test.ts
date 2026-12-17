import { describe, expect, it } from 'vitest'
import { calculateGigPayouts, type PlayerPayoutInput } from '../src/utils/payouts'
import { parseInquiry } from '../src/utils/inquiryParser'
import { detectLanguage } from '../src/utils/language'
import { judgeLineup } from '../src/utils/lineup'
import { replyText, standardText } from '../src/utils/messageTemplates'
import { bookerHistory, notPlayedYet, worthContacting } from '../src/utils/bookers'
import { cleanContacts, contactsFromTable, inParts } from '../src/utils/contacts'
import { conversation } from '../src/utils/conversation'
import { nextStep, suggestedReply } from '../src/utils/nextStep'
import { googlePreview, numbers, parseSongs, webLink, withSongs } from '../src/utils/setlist'
import { maybeGigRequest } from '../src/utils/gigWords'
import { cleanExtraction, openDates } from '../src/utils/extraction'
import { checkDates, checkText } from '../src/utils/openDates'
import { interval } from '../src/utils/availability'
import type { Booker, Gig, Inquiry, Member, Rsvp, RsvpResponse, SetlistItem, Song } from '../src/lib/types'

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

describe('lineup', () => {
  const judge = (answers: Record<string, RsvpResponse>, min = 2) =>
    judgeLineup(
      Object.entries(answers).map(([member_id, response]) => ({ member_id, response }) as Rsvp),
      Object.keys(answers).map((id) => ({ id, name: id, is_essential: id === 'Eva', is_substitute: id === 'Sub' }) as Member),
      min,
    ).verdict
  it.each<[string, Record<string, RsvpResponse>, number]>([
    ['complete', { Eva: 'available', Bob: 'available', Cas: 'available' }, 2],
    ['impossible', { Eva: 'unavailable', Bob: 'pending', Cas: 'available' }, 2],
    ['waiting', { Eva: 'available', Bob: 'pending', Cas: 'unavailable' }, 2],
    ['reduced', { Eva: 'available', Bob: 'unavailable', Cas: 'available' }, 2],
    ['too_few', { Eva: 'available', Bob: 'unavailable', Cas: 'available' }, 3],
    ['complete', { Eva: 'available', Bob: 'unavailable', Cas: 'available', Sub: 'available' }, 3],
    ['unsure', { Eva: 'tentative', Bob: 'available', Cas: 'available' }, 2],
  ])('%s: %j', (verdict, answers, min) => expect(judge(answers, min)).toBe(verdict))
})

describe('replies', () => {
  it.each([
    ['Beste, wij zoeken een band voor ons feest op 5 juni. Kunnen jullie komen?', 'nl'],
    ['Hi, would you be free to play at our wedding on June 5th?', 'en'],
    ['Bonjour, nous cherchons un groupe pour notre mariage. Merci !', 'fr'],
    [null, 'nl'],
  ])('%s', (text, language) => expect(detectLanguage(text)).toBe(language))

  it('writes Dutch dates and leaves out an email address as name', () => {
    const inquiry = { sender_name: 'r@x.be', proposed_date: '2027-06-12', start_time: '20:00', end_time: null, venue_name: 'De Zaal', offered_fee: null } as Inquiry
    const text = replyText('accept', inquiry, 'Bearfeet', 'nl')
    expect(text).toMatch(/^Dag,\n/)
    expect(text).toContain('zaterdag 12 juni 2027 in De Zaal (20:00)')
    expect(text).toContain('budget')
  })

  it("fills in the band's own wedding email", () => {
    const inquiry = { sender_name: 'Lotte Claes', proposed_date: '2027-06-12' } as Inquiry
    expect(standardText('Dag {name},\nOp {date} kost het €$& {name}', inquiry, 'nl')).toBe('Dag Lotte,\nOp zaterdag 12 juni 2027 kost het €$& Lotte')
    expect(standardText('Dag {name},', { ...inquiry, sender_name: 'r@x.be' }, 'nl')).toBe('Dag,')
  })
})

describe('bookers', () => {
  const booker = (id: string, extra: Partial<Booker> = {}) => ({ id, name: id, last_contacted_at: null, no_contact: false, ...extra }) as Booker
  const gig = (booker_id: string, gig_date: string, gross_fee = 0, status = 'confirmed') => ({ booker_id, gig_date, gross_fee, status }) as Gig
  const now = '2026-12-12'

  it('sums up the history, without cancelled gigs or unknown fees', () => {
    const h = bookerHistory(booker('a'), [gig('a', '2025-01-01', 600), gig('a', '2026-01-01', 800), gig('a', '2026-05-01', 0), gig('a', '2026-06-01', 5000, 'cancelled'), gig('b', '2026-07-01', 1)], now)
    expect(h.played.map((g) => g.gig_date)).toEqual(['2026-05-01', '2026-01-01', '2025-01-01'])
    expect(h).toMatchObject({ averageFee: 700, lastContact: '2026-05-01', upcoming: [] })
  })

  it('suggests earlier clients, longest ago first', () => {
    const bookers = [booker('recent'), booker('old'), booker('called', { last_contacted_at: '2026-12-01' }), booker('planned'), booker('never'), booker('stop', { no_contact: true }), booker('couple', { kind: 'wedding' })]
    const gigs = [gig('recent', '2026-09-01'), gig('old', '2024-09-01'), gig('called', '2023-01-01'), gig('planned', '2023-01-01'), gig('planned', '2027-01-01'), gig('stop', '2023-01-01'), gig('couple', '2023-01-01')]
    expect(worthContacting(bookers, gigs, now).map((b) => b.id)).toEqual(['old', 'recent', 'called'])
  })
})

it('lists places without a gig, never contacted first', () => {
  const b = (id: string, last_contacted_at: string | null = null, no_contact = false) => ({ id, last_contacted_at, no_contact }) as Booker
  const gigs = [{ booker_id: 'played', status: 'completed' }, { booker_id: 'cancelled', status: 'cancelled' }] as Gig[]
  expect(notPlayedYet([b('called', '2026-01-01'), b('played'), b('cancelled'), b('stop', null, true), { ...b('couple'), kind: 'wedding' }, { ...b('birthday'), kind: 'private' }], gigs).map((x) => x.id)).toEqual(['cancelled', 'called'])
})

describe('contact lists', () => {
  it('reads a Dutch spreadsheet and keeps unknown columns', () => {
    const [a, b, ...rest] = contactsFromTable('Naam zaal\tContactpersoon\tE-mail\tGSM\tStad\tCapaciteit\nDe Roma\tAn Peeters\tAn@Roma.be\t0470 1\tAntwerpen\t300\nCafé X\t\t\t\tGent\t\n\t\t\t\t\t')!
    expect(a).toEqual({ name: 'An Peeters', organization: 'De Roma', email: 'an@roma.be', phone: '0470 1', address: 'Antwerpen', website: null, notes: 'Capaciteit: 300' })
    expect(b).toMatchObject({ name: null, organization: 'Café X', email: null, address: 'Gent' })
    expect(rest).toEqual([])
  })

  it('reads CSV with quotes, and a Google Contacts export', () => {
    expect(contactsFromTable('Organisatie;Email;Opmerkingen\r\n"Zaal; Noord";a@x.be;"zegt ""bel""\nin mei"')).toMatchObject([{ organization: 'Zaal; Noord', email: 'a@x.be', notes: 'zegt "bel"\nin mei' }])
    const google = contactsFromTable('First Name,Last Name,Organization Name,Notes,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value\nAn,Maes,Cultuur,,* Work,an@x.be,Mobile,0470')!
    expect(google).toEqual([{ name: 'An Maes', organization: 'Cultuur', email: 'an@x.be', phone: '0470', website: null, address: null, notes: null }])
  })

  it('leaves anything else to the AI', () => {
    expect(contactsFromTable('De Roma, An, an@roma.be\nCafé X, Jan, jan@x.be')).toBeNull()
    expect(contactsFromTable('Festivals:\n- Dranouter, info@x.be')).toBeNull()
  })

  it('drops addresses and numbers the AI made up, and doubles', () => {
    const source = 'An an@roma.be 0470/12 34 56, Jan'
    const found = cleanContacts([{ name: 'An', email: 'AN@roma.be', phone: '+32 470 12 34 56' }, { name: 'An', email: 'an@roma.be' }, { name: 'Jan', email: 'jan@roma.be', phone: '0499 99 99 99' }, null, {}], source)
    expect(found).toMatchObject([{ name: 'An', email: 'an@roma.be', phone: '+32 470 12 34 56' }, { name: 'Jan', email: null, phone: null }])
    expect(cleanContacts('nope', source)).toEqual([])
  })

  it('cuts long lists between lines without losing any', () => {
    const list = Array.from({ length: 300 }, (_, i) => `Zaal ${i}, info${i}@example.test`).join('\n')
    const parts = inParts(list)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.join('').trim()).toBe(list)
  })
})

describe('AI extraction', () => {
  it('keeps good values and drops what the database would refuse', () => {
    expect(cleanExtraction({
      is_gig_request: true, organizer_name: ' Sofie ', organizer_email: 'not an address', phone: 'unknown', date: '2027-02-31', start_time: '8pm', end_time: '22:30',
      fee: 750.5, audience_size: 79.6, gig_size: 'unknown', pa: 'venue', details: null, venue_name: 42,
    })).toEqual({ isRequest: true, outcome: 'not_a_gig', fields: { sender_name: 'Sofie', end_time: '22:30', offered_fee: 750.5, audience_size: 80, bring_pa: false } })
    expect(cleanExtraction({}).isRequest).toBe(false)
  })
})

describe('possible gig requests', () => {
  it.each([
    'Wij zoeken livemuziek voor onze opening', 'We are looking for live music for our opening', 'Is een optreedn mogelijk in juni?', 'Wat kost een optrden?',
    'Wij geven een tuinfeest', 'Voor ons huwlijk zoeken we nog iemand', 'Zijn jullie vrij en beschikbaar op 5 juni?', 'Hallo Bearfeet, kunnen jullie op 5 juni?',
    'Nous cherchons des musiciens pour une soirée', 'Vous êtes disponibles pour notre mariage ?', 'Pour notre maraige en juin', 'Our weding is in June', 'Verjaardagfeestje op zaterdag', 'Kunnen jullie komen spelen?',
  ])('sees: %s', (text) => expect(maybeGigRequest(text, 'Bearfeet')).toBe(true))

  it.each([
    'Uw pakket is onderweg en wordt morgen geleverd', 'Trouwens, dit bericht is vertrouwelijk', 'Eventueel bellen we je morgen', 'Your invoice for December is attached',
    'Het concept van de factuur', 'Votre facture est prête', 'Bekijk https://shop.test/festival',
  ])('leaves out: %s', (text) => expect(maybeGigRequest(text, 'Bearfeet')).toBe(false))
})

it('knows whose turn it is in a conversation', () => {
  const c = (last_sent_at: string | null, last_received_at: string | null, settled_at: string | null = null) => conversation({ last_sent_at, last_received_at, settled_at })?.state
  const [a, b] = ['2026-12-01T10:00:00Z', '2026-12-02T10:00:00+00:00']
  expect([c(null, null), c(null, a), c(b, a), c(a, b), c(a, b, b), c(a, b, a)]).toEqual([undefined, 'unanswered', 'waiting', 'replied', undefined, 'replied'])
})

describe('next step for a request', () => {
  const now = Date.parse('2026-12-13T12:00:00Z')
  const people = ['Ann', 'Bob'].map((name) => ({ id: name, name, is_essential: name === 'Ann', is_substitute: false })) as Member[]
  const inquiry = (extra: Partial<Inquiry> = {}) =>
    ({ id: 'i', status: 'polling', proposed_date: '2999-01-01', created_at: '2026-12-12T12:00:00Z', last_sent_at: '2026-12-12T13:00:00Z', last_received_at: '2026-12-12T11:00:00Z', settled_at: null, gig_type: null, ...extra }) as Inquiry
  const rsvps = (a: RsvpResponse, b: RsvpResponse) =>
    [['Ann', a], ['Bob', b]].map(([member_id, response]) => ({ inquiry_id: 'i', member_id, response, responded_at: response === 'pending' ? null : '2026-12-13T10:00:00Z' })) as Rsvp[]
  const step = (i: Inquiry, r: Rsvp[]) => nextStep(i, r, people, 2, now)

  it('follows the request from the first email to the answer', () => {
    expect(step(inquiry({ status: 'new', last_sent_at: null }), rsvps('pending', 'pending'))?.step).toBe('first')
    expect(step(inquiry(), rsvps('available', 'pending'))).toBeNull()
    expect(step(inquiry({ created_at: '2026-12-09T12:00:00Z' }), rsvps('available', 'pending'))).toEqual({ step: 'remind', text: 'Waiting for Bob' })
    expect(step(inquiry(), rsvps('available', 'available'))).toEqual({ step: 'tell', text: 'Tell them the band can play' })
    expect(step(inquiry(), rsvps('unavailable', 'pending'))?.text).toBe("Tell them it won't work")
    expect(step(inquiry({ last_sent_at: '2026-12-13T11:00:00Z' }), rsvps('available', 'available'))).toBeNull()
    expect(step(inquiry({ settled_at: '2026-12-13T11:00:00Z' }), rsvps('available', 'available'))).toBeNull()
    expect(step(inquiry({ last_received_at: '2026-12-13T11:30:00Z' }), rsvps('pending', 'pending'))?.step).toBe('answer')
  })

  it('also reminds you when the gig was confirmed before they heard, but not for gigs without emails', () => {
    expect(step(inquiry({ status: 'accepted' }), rsvps('available', 'available'))?.step).toBe('tell')
    expect(step(inquiry({ status: 'accepted', last_sent_at: null, last_received_at: null }), rsvps('available', 'available'))).toBeNull()
    expect(step(inquiry({ status: 'archived' }), rsvps('available', 'available'))).toBeNull()
    expect(step(inquiry({ proposed_date: '2020-01-01' }), rsvps('available', 'available'))).toBeNull()
  })

  it('suggests the email that fits', () => {
    expect(suggestedReply(inquiry(), { step: 'answer', text: '' }, 'waiting')).toBe('answer')
    expect(suggestedReply(inquiry(), null, 'waiting')).toBe('info')
    expect(suggestedReply(inquiry(), null, 'reduced')).toBe('accept')
    expect(suggestedReply(inquiry(), null, 'too_few')).toBe('decline')
    expect(suggestedReply(inquiry({ gig_type: 'wedding', last_sent_at: null }), null, 'complete')).toBe('info')
  })
})

describe('songs', () => {
  it('reads a pasted list', () => {
    expect(parseSongs('1. Jolene - Dolly Parton\n\n- Twenty-One\n9 to 5 – Dolly Parton')).toEqual([
      { title: 'Jolene', artist: 'Dolly Parton' }, { title: 'Twenty-One', artist: null }, { title: '9 to 5', artist: 'Dolly Parton' },
    ])
  })

  it('shows the library version, keeps lines without a song, and numbers only songs', () => {
    const items = [{ song_id: 's', song_title: 'Old', bpm: 90 }, { song_id: null, song_title: 'Break' }, { song_id: 's', song_title: 'Old' }] as SetlistItem[]
    const lines = withSongs(items, [{ id: 's', title: 'New', bpm: 100 } as Song])
    expect(lines.map((l) => l.song_title)).toEqual(['New', 'Break', 'New'])
    expect(lines[0].bpm).toBe(100)
    expect(numbers(lines)).toEqual([1, null, 2])
  })

  it('embeds only Google files, and links only to the web', () => {
    expect(googlePreview('https://drive.google.com/file/d/a-B_1/view?usp=sharing')).toBe('https://drive.google.com/file/d/a-B_1/preview')
    expect(googlePreview('https://drive.google.com/open?usp=x&id=abc')).toBe('https://drive.google.com/file/d/abc/preview')
    expect(googlePreview('https://docs.google.com/document/d/abc/edit#heading=1')).toBe('https://docs.google.com/document/d/abc/preview')
    expect(googlePreview('https://drive.google.com.evil.test/file/d/abc')).toBeNull()
    expect(webLink('javascript:alert(1)')).toBeNull()
    expect(webLink('https://x.test/a.mp3')).toBe('https://x.test/a.mp3')
  })
})

describe('open requests', () => {
  it('turn listed dates, or weekdays in a period, into possible dates from the email on', () => {
    expect(openDates({ possible_dates: ['2027-03-05', '2027-03-03', 'nonsense', '2027-01-01', '2027-03-03'] }, '2027-02-01')).toEqual(['2027-03-03', '2027-03-05'])
    expect(openDates({ weekdays: ['wednesday', 'Friday'], period_from: '2027-03-01', period_until: '2027-03-14' }, '2027-02-01')).toEqual(['2027-03-03', '2027-03-05', '2027-03-10', '2027-03-12'])
    // No period: three months from the email
    const three = openDates({ weekdays: ['saturday'] }, '2027-02-01')!
    expect([three[0], three.at(-1), three.length]).toEqual(['2027-02-06', '2027-05-01', 13])
    expect(openDates({ possible_dates: ['2027-03-05'] }, '2027-02-01')).toBeUndefined()
    expect(cleanExtraction({ is_gig_request: true, date: null, weekdays: ['friday'], period_from: '2027-03-01', period_until: '2027-03-31' }, '2027-02-01').fields)
      .toEqual({ open_dates: ['2027-03-05', '2027-03-12', '2027-03-19', '2027-03-26'], proposed_date: '2027-03-26' })
  })

  it('say who can not on each date, never why', () => {
    const window = (d: string) => interval(d, '20:00', '23:00')
    const people = [
      { name: 'Ann', weekly: [{ days: [3], from: '19:00', to: '22:00' }] },
      { name: 'Bob', weekly: [], calendar: [interval('2027-03-05', '18:00', '21:00')] },
      { name: 'Cas', weekly: [] },
    ]
    const checks = checkDates(['2027-03-03', '2027-03-05', '2027-03-06', '2027-03-07'], window, people, [{ gig_date: '2027-03-07', title: 'Fest', status: 'confirmed' }])
    expect(checks.map((c) => checkText(c).text)).toEqual(["Ann can't", "Bob can't", 'Nobody busy as far as we know. Not known for Cas', 'Gig already: Fest'])
  })

  it('get a reply that offers the dates', () => {
    const i = { sender_name: 'Pub De Kroon', open_dates: ['2027-03-03', '2027-03-05'], offered_dates: ['2027-03-03', '2027-03-05'], offered_fee: 300, proposed_date: '2027-03-05', start_time: null, end_time: null, venue_name: null } as unknown as Inquiry
    expect(replyText('info', i, 'Bearfeet', 'en')).toContain('These dates work for us: Wednesday 3 March or Friday 5 March.')
    expect(standardText('Hi {name}, about {date}', i, 'nl')).toBe('Hi Pub, about woensdag 3 maart of vrijdag 5 maart')
    expect(suggestedReply(i, null, 'waiting')).toBe('info')
  })
})
