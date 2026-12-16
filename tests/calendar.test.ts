import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gigEvent, syncCalendar } from '../src/lib/bandCalendar'
import { readCalendar, takeOver, takeOverRehearsal } from '../src/lib/importCalendar'
import type { BandSettings, Gig, Rehearsal } from '../src/lib/types'
import { datesBetween, freeSlots, interval, rulesOn } from '../src/utils/availability'
import { mergeRehearsalFields, myGig, rehearsalDoubles } from '../src/utils/events'
import { doubles, fillGaps, filledIn, matchGig, mergeFields, sameGig } from '../src/utils/sameGig'

const fake = vi.hoisted(() => ({ googleFetch: vi.fn(), callFunction: vi.fn(), list: vi.fn(), upsert: vi.fn(), insert: vi.fn(), update: vi.fn(), rpc: vi.fn(), Failure: class extends Error { status = 409 } }))
vi.mock('../src/lib/googleAuth', () => ({ googleFetch: fake.googleFetch, GoogleError: fake.Failure }))
vi.mock('../src/lib/supabase', () => ({ callFunction: fake.callFunction, db: { list: fake.list, upsert: fake.upsert, insert: fake.insert, update: fake.update, rpc: fake.rpc } }))
vi.stubGlobal('window', { location: { origin: 'https://x.test', pathname: '/hq/' } })

const gig = (id: string, extra: Partial<Gig> = {}) =>
  ({ id, title: 'De Zaal', venue_name: 'De Zaal', venue_address: null, gig_date: '2999-06-12', status: 'confirmed', load_in_time: null, soundcheck_time: null, doors_time: null, set_start_time: '20:00:00', set_end_time: null, contact_name: null, gross_fee: 0, calendar_event_id: null, booker_id: null, ...extra }) as Gig
const event = (id: string, summary: string, date: string, made?: string) =>
  ({ id, summary, start: { dateTime: `${date}T20:00:00+02:00` }, end: { dateTime: `${date}T23:00:00+02:00` }, ...(made && { extendedProperties: { private: { bearfeet: made } } }) })

describe('free days', () => {
  const work = [{ days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' }]
  const hours = (date: string, busy = rulesOn(date, work), minutes = 120) => freeSlots(interval(date, '10:00', '22:30'), busy, minutes).map((s) => [s.from.getHours(), s.to.getHours()])
  it('keeps the part of the day nobody is busy', () => {
    expect(hours('2026-12-16')).toEqual([[17, 22]]) // a Wednesday
    expect(hours('2026-12-19')).toEqual([[10, 22]]) // a Saturday
    expect(hours('2026-12-16', [...rulesOn('2026-12-16', work), interval('2026-12-16', '19:00', '21:00')])).toEqual([[17, 19]])
    expect(hours('2026-12-16', [interval('2026-12-16', '00:00', '00:00')])).toEqual([])
    expect(hours('2026-12-19', [interval('2026-12-19', '12:00', '20:00'), interval('2026-12-19', '13:00', '14:00')])).toEqual([[10, 12], [20, 22]])
  })
  it('lets a night run on into the next day', () => {
    const [night] = rulesOn('2026-12-18', [{ days: [5], from: '22:00', to: '12:00' }])
    expect(hours('2026-12-19', [night])).toEqual([[12, 22]])
    expect(datesBetween('2026-12-30', '2027-01-02')).toHaveLength(4)
  })
})

describe('same gig', () => {
  it('needs the same day and a name in common', () => {
    expect(sameGig(gig('a'), { date: '2999-06-12', title: 'Optreden Zaal De Schuur' })).toBe(false)
    expect(sameGig(gig('a', { venue_name: 'De Schuur' }), { date: '2999-06-12', title: 'SCHUUR!' })).toBe(true)
    expect(sameGig(gig('a', { venue_name: 'De Schuur' }), { date: '2999-06-13', title: 'Schuur' })).toBe(false)
  })
  it('takes the only gig of that day when the names differ, but does not guess between two', () => {
    expect(matchGig([gig('a')], { date: '2999-06-12', title: 'Trouw Lien' })?.id).toBe('a')
    expect(matchGig([gig('a'), gig('b')], { date: '2999-06-12', title: 'Trouw Lien' })).toBeUndefined()
    expect(matchGig([gig('a', { status: 'cancelled' })], { date: '2999-06-12', title: 'Zaal' })).toBeUndefined()
  })
  it('only fills in what is empty', () => {
    expect(fillGaps(gig('a', { contact_name: 'An' }), { sender_name: 'Bo', sender_phone: '0470', offered_fee: 500, start_time: '21:00' })).toEqual({ contact_phone: '0470', gross_fee: 500 })
  })
})

describe('band calendar', () => {
  let events: unknown[]
  let gigs: Gig[]
  let rehearsals: Rehearsal[]
  const writes = () => fake.googleFetch.mock.calls.filter(([, o]) => o?.method).map(([url, o]) => [o.method, decodeURIComponent(url.split('/events')[1]), o.body?.id])
  beforeEach(() => {
    vi.resetAllMocks()
    events = []
    gigs = []
    rehearsals = []
    fake.list.mockImplementation(async (t: string) => ({ gigs, rehearsals, scanned_emails: [], bookers: [{ id: 'b1', organization: null }] })[t])
    fake.googleFetch.mockImplementation(async (url: string, o?: { method?: string }) => (url.endsWith('/profile') ? { emailAddress: 'Band@x.be' } : o?.method ? {} : { items: events }))
  })

  it('adds, changes and removes only what it made itself', async () => {
    gigs = [gig('aa-1'), gig('bb', { status: 'cancelled' }), gig('cc', { gig_date: '2020-01-01' })]
    rehearsals = [{ id: 'dd', title: 'Rehearsal', rehearsal_date: '2999-01-01', start_time: '22:00:00', end_time: '00:30:00', location_name: 'Shed', location_address: null, rehearsal_plan: null, setlist_id: null }]
    events = [event('bb', 'Gig: old', '2999-06-12', 'v1-x'), event('own', 'Dentist', '2999-06-12')]
    expect(await syncCalendar('band@x.be')).toEqual({ changed: 3 })
    expect(writes()).toEqual([['POST', '', 'aa1'], ['POST', '', 'dd'], ['DELETE', '/bb', undefined]])
    const [first, second] = fake.googleFetch.mock.calls.filter(([, o]) => o?.method === 'POST').map(([, o]) => o.body)
    expect(first).toMatchObject({ summary: 'Gig: De Zaal', start: { dateTime: '2999-06-12T20:00:00' }, end: { dateTime: '2999-06-12T22:00:00' } })
    expect(second.end.dateTime).toBe('2999-01-02T00:30:00')

    // Nothing changed: nothing to do. A new time: one change.
    events = [event('aa1', 'Gig', '2999-06-12', first.extendedProperties.private.bearfeet), event('dd', 'R', '2999-01-01', second.extendedProperties.private.bearfeet)]
    fake.googleFetch.mockClear()
    expect(await syncCalendar('band@x.be')).toEqual({ changed: 0 })
    gigs = [gig('aa-1', { set_start_time: '21:00:00' })]
    await syncCalendar('band@x.be')
    expect(writes()).toEqual([['PUT', '/aa1', 'aa1'], ])
  })

  it('links an event that is there already instead of adding a second one', async () => {
    gigs = [gig('aa', { venue_name: 'De Schuur' })]
    events = [event('own', 'Schuur 20u', '2999-06-12')]
    await syncCalendar('band@x.be')
    expect(fake.update).toHaveBeenCalledWith('gigs', 'aa', { calendar_event_id: 'own' })
    expect(writes()).toEqual([])
  })

  it('restores an event that was deleted in Google, and leaves another account alone', async () => {
    gigs = [gig('aa')]
    fake.googleFetch.mockImplementation(async (url: string, o?: { method?: string }) => {
      if (o?.method === 'POST') throw new fake.Failure('exists')
      return url.endsWith('/profile') ? { emailAddress: 'band@x.be' } : { items: [] }
    })
    await syncCalendar('band@x.be')
    expect(writes().map(([m]) => m)).toEqual(['POST', 'PUT'])
    fake.googleFetch.mockClear()
    expect(await syncCalendar('other@x.be')).toBeNull()
    expect(writes()).toEqual([])
  })

  it('leaves the fee and contact out of the calendar', () => {
    const text = JSON.stringify(gigEvent(gig('aa', { gross_fee: 777, contact_name: 'Secret', contact_phone: '0470', load_in_time: '17:00:00' })))
    expect(text).not.toMatch(/777|Secret|0470/)
    expect(text).toContain('T17:00:00')
    expect(text).toContain('T22:00:00')
  })

  it('reads gigs with their contact, without made-up details, and adds them to a gig you have', async () => {
    events = [{ ...event('e1', 'Schuur', '2999-06-12'), description: 'An 0470 11 22 33' }, event('e2', 'Verjaardag', '2999-06-13'), event('aa', 'Gig', '2999-06-14', 'v1-x'), { ...event('e3', 'Repetitie', '2999-06-15'), recurringEventId: 'r' }]
    fake.callFunction.mockImplementation(async (_: string, m: { text: string }) => ({ outcome: m.text.includes('Schuur') ? 'agreed' : 'not_a_gig', organizer_name: 'An', organizer_email: 'fake@x.be', phone: '+32 470 11 22 33', fee: 500, date: '2020-01-01' }))
    const { found } = await readCalendar('2999-06-01', '2999-07-01', [])
    expect(fake.callFunction).toHaveBeenCalledTimes(2)
    expect(found).toHaveLength(1)
    expect(found[0].fields).toMatchObject({ sender_name: 'An', sender_phone: '+32 470 11 22 33', proposed_date: '2999-06-12' })
    expect(found[0].fields.sender_email).toBeUndefined()
    expect(fake.upsert).toHaveBeenCalledWith('scanned_emails', [{ gmail_thread_id: 'e2', scan: 'calendar' }], 'gmail_thread_id,scan')
    await takeOver(found[0], gig('aa', { gross_fee: 900 }), {} as BandSettings)
    expect(fake.update).toHaveBeenCalledWith('gigs', 'aa', { contact_name: 'An', contact_phone: '+32 470 11 22 33', calendar_event_id: 'e1', booker_id: 'b1' })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it('makes rehearsals and creation days of the rest, without the AI for what repeats or says so', async () => {
    events = [
      event('e1', 'Schuur', '2999-06-12'), event('e2', 'Repetitie', '2999-06-13'), { ...event('e3', 'Oefenen', '2999-06-14'), recurringEventId: 'r' },
      { id: 'e4', summary: 'Creatiedag', start: { date: '2999-06-16' }, end: { date: '2999-06-17' }, description: 'Nieuw<br>nummer' }, event('e5', 'Iets', '2999-06-18'), event('e6', 'Iets anders', '2999-06-12'),
    ]
    gigs = [gig('g1', { gig_date: '2999-06-12', calendar_event_id: 'e1' })]
    fake.callFunction.mockResolvedValue({ outcome: 'not_a_gig' })
    const { found, rehearsals: practice } = await readCalendar('2999-06-01', '2999-07-01', [])
    expect(found).toEqual([])
    expect(fake.callFunction).toHaveBeenCalledTimes(2) // e5 and e6 only
    expect(practice.map((r) => [r.event.id, r.kind, r.sure])).toEqual([['e6', 'rehearsal', false], ['e2', 'rehearsal', true], ['e3', 'rehearsal', true], ['e4', 'creation', true], ['e5', 'rehearsal', true]])
    await takeOverRehearsal(practice[3], ['m1'])
    expect(fake.insert).toHaveBeenCalledWith('rehearsals', { title: 'Creatiedag', kind: 'creation', only_for: ['m1'], rehearsal_date: '2999-06-16', start_time: null, end_time: null, location_name: '', rehearsal_plan: 'Nieuw\nnummer', calendar_event_id: 'e4' })
  })

  it('keeps creation days and rehearsals from Google out of the band calendar', async () => {
    const r = (id: string, extra: Partial<Rehearsal>) => ({ id, title: 'R', kind: 'rehearsal', only_for: null, rehearsal_date: '2999-01-01', start_time: '20:00', end_time: null, location_name: 'Shed', location_address: null, setlist_id: null, rehearsal_plan: null, calendar_event_id: null, ...extra }) as Rehearsal
    rehearsals = [r('11111111-1', {}), r('22222222-2', { kind: 'creation', only_for: ['m1'] }), r('33333333-3', { calendar_event_id: 'g' })]
    await syncCalendar('band@x.be')
    expect(writes()).toEqual([['POST', '', '111111111']])
  })
})

describe('gigs that got in twice', () => {
  const gig = (id: string, extra: Partial<Gig> = {}): Gig => ({
    id, inquiry_id: null, booker_id: null, title: id, gig_date: '2027-03-12', load_in_time: null, soundcheck_time: null, doors_time: null,
    set_start_time: null, set_end_time: null, venue_name: id, venue_address: null, venue_lat: null, venue_lng: null, contact_name: null,
    contact_phone: null, contact_email: null, gross_fee: 0, km_rate: 0.33, band_cut_pct: 0, extra_expenses: 0, extra_expenses_note: null,
    setlist_id: null, logistics_notes: null, calendar_event_id: null, status: 'confirmed', ...extra,
  })

  it('finds gigs on the same day, whatever their names', () => {
    const pairs = doubles([gig('Het Bedrijf'), gig('CC het Bedrijf'), gig('Other day', { gig_date: '2027-03-13' }), gig('Gone', { status: 'cancelled' })])
    expect(pairs.map(([a, b]) => [a.id, b.id])).toEqual([['Het Bedrijf', 'CC het Bedrijf']])
    expect(doubles([gig('a'), gig('b'), gig('c')])).toHaveLength(3)
  })

  it('fills in only what the gig that stays is missing', () => {
    const keep = gig('keep', { set_start_time: '20:00', contact_name: 'An', gross_fee: 600, logistics_notes: 'Parking at the back', calendar_event_id: 'g1' })
    const other = gig('other', { set_start_time: '21:00', contact_phone: '0470', venue_address: 'Kerkstraat 1', venue_lat: 51, venue_lng: 3.7, gross_fee: 500, inquiry_id: 'i1', logistics_notes: 'Bring lights', calendar_event_id: 'g2' })
    expect(mergeFields(keep, other)).toEqual({ contact_phone: '0470', venue_address: 'Kerkstraat 1', venue_lat: 51, venue_lng: 3.7, inquiry_id: 'i1', logistics_notes: 'Parking at the back\n\nBring lights' })
    expect(mergeFields(gig('x', { venue_name: 'Venue unknown' }), gig('y', { venue_name: 'De Zaal' })).venue_name).toBe('De Zaal')
    expect(mergeFields(gig('x', { logistics_notes: 'Same' }), gig('y', { logistics_notes: 'Same' }))).toEqual({})
    expect(filledIn(other)).toBeGreaterThan(filledIn(gig('bare')))
  })
})

describe('whose calendar a gig is in', () => {
  const lineup = [{ gig_id: 'g1', member_id: 'a', is_playing: true }, { gig_id: 'g1', member_id: 'b', is_playing: false }]
  it('shows a gig to those who play, to everyone while nobody is on it, and always to admins', () => {
    expect(myGig('g1', lineup, { id: 'a', is_admin: false })).toBe(true)
    expect(myGig('g1', lineup, { id: 'b', is_admin: false })).toBe(false)
    expect(myGig('g1', lineup, { id: 'b', is_admin: true })).toBe(true)
    expect(myGig('g2', lineup, { id: 'b', is_admin: false })).toBe(true)
  })
})

describe('double rehearsals and creation days', () => {
  const r = (x: Partial<Rehearsal>): Rehearsal => ({ id: 'r', title: 'Creation day', kind: 'creation', only_for: ['a'], rehearsal_date: '2027-01-10', start_time: null, end_time: null, calendar_event_id: null, location_name: '', location_address: null, setlist_id: null, rehearsal_plan: null, ...x })

  it('finds two of the same kind on one day', () => {
    const list = [r({ id: '1' }), r({ id: '2', title: 'Creatie dag' }), r({ id: '3', kind: 'rehearsal', only_for: null }), r({ id: '4', rehearsal_date: '2027-01-11' })]
    expect(rehearsalDoubles(list).map(([a, b]) => a.id + b.id)).toEqual(['12'])
  })

  it('keeps what one has, puts both lists and goals together', () => {
    const keep = r({ id: '1', only_for: ['a'], rehearsal_plan: 'Write', calendar_event_id: 'g1' })
    const other = r({ id: '2', only_for: ['b', 'a'], start_time: '10:00', end_time: '17:00', location_name: 'Studio', rehearsal_plan: 'Record', calendar_event_id: 'g2' })
    expect(mergeRehearsalFields(keep, other)).toEqual({ start_time: '10:00', end_time: '17:00', location_name: 'Studio', only_for: ['a', 'b'], rehearsal_plan: 'Write\n\nRecord' })
    expect(mergeRehearsalFields(other, keep)).toEqual({ rehearsal_plan: 'Record\n\nWrite' })
    expect(mergeRehearsalFields(r({ only_for: ['a'] }), r({ rehearsal_plan: 'Record' }))).toEqual({ rehearsal_plan: 'Record' })
  })

  it('leaves a rehearsal for the whole band when one of the two was', () => {
    const band = r({ kind: 'rehearsal', only_for: null })
    expect(mergeRehearsalFields(r({ kind: 'rehearsal', only_for: ['a'] }), band)).toEqual({ only_for: null })
    expect(mergeRehearsalFields(band, r({ kind: 'rehearsal', only_for: ['a'] }))).toEqual({})
  })
})
