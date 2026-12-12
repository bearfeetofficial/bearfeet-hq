import { beforeEach, expect, it, vi } from 'vitest'
import { BATCH } from '../src/lib/gmailApi'
import { scanInbox } from '../src/lib/inquiries'

const fake = vi.hoisted(() => ({ googleFetch: vi.fn(), callFunction: vi.fn(), list: vi.fn(), upsert: vi.fn() }))
vi.mock('../src/lib/googleAuth', () => ({ googleFetch: fake.googleFetch, GoogleError: Error }))
vi.mock('../src/lib/supabase', () => ({ callFunction: fake.callFunction, db: { list: fake.list, upsert: fake.upsert } }))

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
    const thread = url.match(/threads\/([^?]+)/)?.[1]
    if (thread) return { messages: [message(thread, 'my own mail', ['SENT']), message(thread, `${thread} on 5 June 2027 for €500`)] }
    const start = Number(new URL(url).searchParams.get('pageToken') ?? 0)
    return { messages: inbox.slice(start, start + 10).map((threadId) => ({ threadId })), ...(start + 10 < inbox.length && { nextPageToken: String(start + 10) }) }
  })
  fake.callFunction.mockImplementation(async (_: string, m: { subject: string }) => ({
    is_gig_request: m.subject.startsWith('gig'), organizer_email: 'sofie@x.be', fee: null, date: '2027-06-05',
  }))
})

it('keeps gig requests, remembers the rest, and skips what was seen before', async () => {
  inbox = ['gig1', 'news1', 'done', 'added', 'gig2', 'gig1']
  const r = await scanInbox('q', ['added'])
  expect(r.requests.map((c) => c.gmail_thread_id)).toEqual(['gig1', 'gig2'])
  // The address from the form wins over noreply, and "no price" wins over a rough guess
  expect(r.requests[0]).toMatchObject({ sender_email: 'sofie@x.be', proposed_date: '2027-06-05', offered_fee: null, raw_snippet: 'gig1 on 5 June 2027 for €500' })
  expect(r).toMatchObject({ other: 1, more: false, aiError: null })
  expect(fake.upsert).toHaveBeenCalledWith('scanned_emails', [{ gmail_thread_id: 'news1' }], 'gmail_thread_id')
})

it('reads one batch at a time, also past pages that were seen before', async () => {
  const seen = Array.from({ length: 30 }, (_, i) => `seen${i}`)
  inbox = [...seen, ...Array.from({ length: BATCH + 5 }, (_, i) => `gig${i}`)]
  const r = await scanInbox('q', seen)
  expect(r.requests).toHaveLength(BATCH)
  expect(r.more).toBe(true)
  expect(fake.callFunction).toHaveBeenCalledTimes(BATCH)
})

it('falls back to simple rules when the AI is unavailable, without hiding any email', async () => {
  inbox = Array.from({ length: 12 }, (_, i) => `news${i}`)
  fake.callFunction.mockRejectedValue(new Error('No credit'))
  const r = await scanInbox('q', [])
  expect(r).toMatchObject({ other: 0, aiError: 'No credit' })
  expect(r.requests).toHaveLength(12)
  expect(r.requests[0]).toMatchObject({ offered_fee: 500, proposed_date: '2027-06-05' })
  expect(fake.callFunction.mock.calls.length).toBeLessThanOrEqual(4)
  expect(fake.upsert).not.toHaveBeenCalled()
})
