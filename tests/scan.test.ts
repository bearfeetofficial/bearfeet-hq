import { beforeEach, expect, it, vi } from 'vitest'
import { BATCH } from '../src/lib/gmailApi'
import { scanInbox, syncReplies } from '../src/lib/inquiries'
import { addPastGig, findKinds, pastQuery, scanPastGigs, worthAdding, type PastGig } from '../src/lib/pastGigs'
import type { BandSettings, Booker, Inquiry } from '../src/lib/types'

const fake = vi.hoisted(() => ({ googleFetch: vi.fn(), callFunction: vi.fn(), list: vi.fn(), upsert: vi.fn(), insert: vi.fn(), update: vi.fn(), rpc: vi.fn() }))
vi.mock('../src/lib/googleAuth', () => ({ googleFetch: fake.googleFetch, GoogleError: Error }))
vi.mock('../src/lib/supabase', () => ({ callFunction: fake.callFunction, db: { list: fake.list, upsert: fake.upsert, insert: fake.insert, update: fake.update, rpc: fake.rpc } }))

const b64 = (s: string) => Buffer.from(s).toString('base64url')
const message = (thread: string, text: string, labelIds: string[] = ['INBOX']) => ({
  id: `${thread}-m`, threadId: thread, internalDate: String(Date.UTC(2026, 11, 1)), labelIds,
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Web Form <noreply@site.test>' }, { name: 'Subject', value: thread }], body: { data: b64(text) } },
})
let inbox: string[]

beforeEach(() => {
  vi.resetAllMocks()
  fake.list.mockResolvedValue([{ gmail_thread_id: 'done' }])
  fake.googleFetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/profile')) return { emailAddress: 'band@x.be' }
    const thread = url.match(/threads\/([^?]+)/)?.[1]
    if (thread) return { messages: [message(thread, 'my own mail', ['SENT']), message(thread, `${thread}: optreden on 5 June 2027 for €500`)] }
    const start = Number(new URL(url).searchParams.get('pageToken') ?? 0)
    return { messages: inbox.slice(start, start + 10).map((threadId) => ({ threadId })), ...(start + 10 < inbox.length && { nextPageToken: String(start + 10) }) }
  })
  fake.callFunction.mockImplementation(async (_: string, m: { subject: string }) => ({
    is_gig_request: m.subject.startsWith('gig'), gig_type: 'wedding', organizer_email: 'sofie@x.be', fee: null, date: '2027-06-05',
  }))
})

it('keeps gig requests, remembers the rest, and skips what was seen before', async () => {
  inbox = ['gig1', 'news1', 'done', 'added', 'gig2', 'gig1']
  const r = await scanInbox('q', ['added'], 'Bearfeet')
  expect(r.requests.map((c) => c.gmail_thread_id)).toEqual(['gig1', 'gig2'])
  // The address from the form wins over noreply, and "no price" wins over a rough guess
  expect(r.requests[0]).toMatchObject({ gig_type: 'wedding', gmail_account: 'band@x.be', sender_email: 'sofie@x.be', proposed_date: '2027-06-05', offered_fee: null, raw_snippet: 'gig1: optreden on 5 June 2027 for €500' })
  expect(r).toMatchObject({ more: false, aiError: null })
  expect(r.skipped.map((c) => c.gmail_thread_id)).toEqual(['news1'])
  expect(fake.upsert).toHaveBeenCalledWith('scanned_emails', [{ gmail_thread_id: 'news1', scan: 'inbox' }], 'gmail_thread_id,scan')
})

it('reads one batch at a time, also past pages that were seen before', async () => {
  const seen = Array.from({ length: 30 }, (_, i) => `seen${i}`)
  inbox = [...seen, ...Array.from({ length: BATCH + 5 }, (_, i) => `gig${i}`)]
  const r = await scanInbox('q', seen, 'Bearfeet')
  expect(r.requests).toHaveLength(BATCH)
  expect(r.more).toBe(true)
  expect(fake.callFunction).toHaveBeenCalledTimes(BATCH)
})

it('falls back to simple rules when the AI is unavailable, without hiding any email', async () => {
  inbox = Array.from({ length: 12 }, (_, i) => `news${i}`)
  fake.callFunction.mockRejectedValue(new Error('No credit'))
  const r = await scanInbox('q', [], 'Bearfeet')
  expect(r).toMatchObject({ skipped: [], aiError: 'No credit' })
  expect(r.requests).toHaveLength(12)
  expect(r.requests[0]).toMatchObject({ offered_fee: 500, proposed_date: '2027-06-05' })
  expect(fake.callFunction.mock.calls.length).toBeLessThanOrEqual(4)
  expect(fake.upsert).not.toHaveBeenCalled()
})

it('finds past gigs in whole conversations and turns them into a gig and a booker', async () => {
  inbox = ['gig', 'declined', 'news']
  fake.googleFetch.mockImplementation(async (url: string) => {
    const thread = url.match(/threads\/([^?]+)/)?.[1]
    if (url.endsWith('/profile')) return { emailAddress: 'band@x.be' }
    if (!thread) return { messages: inbox.map((threadId) => ({ threadId })) }
    return { messages: [message(thread, 'Komen jullie spelen?'), message(thread, 'Graag!\n> Komen jullie spelen?', ['SENT']), message(thread, 'concept', ['DRAFT'])] }
  })
  fake.callFunction.mockImplementation(async (_: string, m: { subject: string }) => ({
    outcome: { gig: 'agreed', declined: 'not_agreed' }[m.subject] ?? 'not_a_gig', organizer_name: 'Sofie', date: '2024-06-05', fee: 500, venue_name: 'De Zaal', organization: 'VZW',
  }))
  const r = await scanPastGigs('2020-01-01', '2024-12-31', [])
  expect(r.found.map((p) => [p.thread_id, p.agreed, p.name, p.email])).toEqual([['gig', true, 'Sofie', 'noreply@site.test'], ['declined', false, 'Sofie', 'noreply@site.test']])
  // Each message once, without quotes or drafts
  expect(r.found[0].text).toBe('--- 2026-12-01, Web Form <noreply@site.test>:\nKomen jullie spelen?\n\n--- 2026-12-01, the band:\nGraag!')
  expect(fake.upsert).toHaveBeenCalledWith('scanned_emails', [{ gmail_thread_id: 'news', scan: 'past' }], 'gmail_thread_id,scan')

  const settings = { default_km_rate: 0.3, default_band_cut_pct: 0 } as BandSettings
  await addPastGig(r.found[0], settings)
  expect(fake.rpc).toHaveBeenCalledWith('import_bookers', { p_contacts: [expect.objectContaining({ name: 'Sofie', organization: 'VZW' })] })
  expect(fake.insert).toHaveBeenCalledWith('gigs', expect.objectContaining({ title: 'De Zaal', gig_date: '2024-06-05', gross_fee: 500, status: 'completed' }))
  await addPastGig(r.found[1], settings)
  expect(fake.rpc).toHaveBeenCalledTimes(2)
  expect(fake.insert).toHaveBeenCalledTimes(1)
})

it('keeps unread conversations for later when the AI stops', async () => {
  inbox = ['gig1', 'gig2']
  fake.callFunction.mockRejectedValue(new Error('No credit'))
  expect(await scanPastGigs('', '', [])).toMatchObject({ found: [], other: 0, more: true, aiError: 'No credit' })
  expect(fake.upsert).not.toHaveBeenCalled()
})

it('gives only possible requests to the AI, and shows the rest', async () => {
  inbox = Array.from({ length: 130 }, (_, i) => `mail${i}`)
  fake.googleFetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/profile')) return { emailAddress: 'band@x.be' }
    const thread = url.match(/threads\/([^?]+)/)?.[1]
    if (thread) return { messages: [message(thread, thread === 'mail70' ? 'Zoeken een optreedn' : 'Je pakje is onderweg')] }
    return { messages: inbox.map((threadId) => ({ threadId })) }
  })
  fake.callFunction.mockResolvedValue({ is_gig_request: true })
  const r = await scanInbox('q', [], 'Bearfeet')
  expect(fake.callFunction).toHaveBeenCalledTimes(1)
  expect(r.requests.map((c) => c.gmail_thread_id)).toEqual(['mail70'])
  expect(r.skipped).toHaveLength(99)
  expect(r.more).toBe(true)
})

it('sees who wrote last about each request', async () => {
  const at = (day: number) => new Date(Date.UTC(2026, 11, day)).toISOString()
  const msg = (day: number, ...labelIds: string[]) => ({ internalDate: String(Date.parse(at(day))), labelIds })
  const threads: Record<string, unknown[]> = {
    replied: [msg(1, 'INBOX'), msg(2, 'SENT'), msg(3, 'INBOX')],
    waiting: [msg(1, 'INBOX'), msg(2, 'SENT'), msg(4, 'DRAFT', 'SENT')],
    same: [msg(1, 'INBOX')],
  }
  fake.googleFetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/profile')) return { emailAddress: 'band@x.be' }
    const t = url.match(/threads\/([^?]+)/)![1]
    if (!threads[t]) throw Object.assign(new Error('Not found'), { status: 404 })
    return { messages: threads[t] }
  })
  const inquiry = (id: string, extra: Partial<Inquiry> = {}) =>
    ({ id, gmail_thread_id: id, gmail_account: null, status: 'polling', proposed_date: '2999-01-01', last_sent_at: null, last_received_at: null, settled_at: null, ...extra }) as Inquiry
  const all = [
    inquiry('replied'), inquiry('waiting'), inquiry('same', { last_received_at: '2026-12-01T00:00:00+00:00' }), inquiry('deleted'),
    inquiry('other', { gmail_account: 'else@x.be' }), inquiry('old', { proposed_date: '2020-01-01' }), inquiry('gone', { status: 'archived' }), inquiry('hand', { gmail_thread_id: null }),
  ]
  fake.update.mockImplementation(async (_: string, id: string, changes: object) => ({ ...all.find((i) => i.id === id), ...changes }))
  expect((await syncReplies(all)).map((i) => i.id)).toEqual(['replied'])
  expect(fake.update.mock.calls).toEqual([
    ['gig_inquiries', 'replied', { last_sent_at: at(2), last_received_at: at(3) }],
    ['gig_inquiries', 'waiting', { last_sent_at: at(2), last_received_at: at(1) }],
  ])
  expect(fake.googleFetch).toHaveBeenCalledTimes(5) // the mailbox and four conversations
})

it('sorts out bookers by their latest conversation, and leaves the unclear ones', async () => {
  inbox = ['gig1', 'gig2']
  const bookers = ['wed', 'vague'].map((id) => ({ id, email: `${id}@x.be` })) as Booker[]
  fake.callFunction.mockResolvedValueOnce({ outcome: 'agreed', occasion: 'wedding' }).mockResolvedValueOnce({ outcome: 'not_a_gig', occasion: 'unknown' })
  expect(await findKinds(bookers)).toEqual({ sorted: 1, aiError: null })
  expect(fake.callFunction).toHaveBeenCalledTimes(2)
  expect(fake.update.mock.calls).toEqual([['bookers', expect.any(String), { kind: 'wedding' }]])
  expect(fake.googleFetch.mock.calls.map(([u]) => new URL(u).searchParams.get('q')).filter(Boolean)).toEqual(['"wed@x.be"', '"vague@x.be"'])
})

it('searches between two dates, both included, or without a limit', () => {
  expect(pastQuery('2023-01-01', '2023-12-31')).toMatch(/} after:2023\/01\/01 before:2024\/01\/01$/)
  expect(pastQuery('', '')).toMatch(/}$/)
})

it('suggests people whose gig did not happen, except for weddings and private parties', () => {
  const p = (agreed: boolean, occasion?: string) => worthAdding({ agreed, fields: { occasion } } as PastGig)
  expect([p(false, 'public'), p(false, 'company'), p(false), p(false, 'wedding'), p(false, 'private'), p(true, 'wedding')]).toEqual([true, true, true, false, false, true])
})
