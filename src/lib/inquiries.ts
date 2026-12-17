import { checkCalendars, gigWindow } from './calendarApi'
import { readMessage } from './extract'
import { BATCH, findInquiries, lastMessages, mailbox, type InquiryCandidate } from './gmailApi'
import { db } from './supabase'
import type { Inquiry, Member, Rsvp } from './types'
import { conversation } from '../utils/conversation'
import { today } from '../utils/format'

/** Looks up everyone's calendar for this request and stores free/busy per member. */
export async function updateCalendars(inquiry: Inquiry, members: Member[]) {
  const rsvps = await db.list<Rsvp>('inquiry_rsvps', { inquiry_id: inquiry.id })
  const calendarOf = (r: Rsvp) => members.find((m) => m.id === r.member_id)?.google_calendar_id
  const ids = [...new Set(rsvps.map(calendarOf).filter((id): id is string => Boolean(id)))]
  const statuses = await checkCalendars(ids, gigWindow(inquiry.proposed_date, inquiry.start_time, inquiry.end_time))
  await Promise.all(
    rsvps.map((r) => db.update<Rsvp>('inquiry_rsvps', r.id, { calendar_status: statuses.get(calendarOf(r) ?? '') ?? 'unknown' })),
  )
}

/** Looks up who wrote last about each request, and returns the ones with a new reply. */
export async function syncReplies(inquiries: Inquiry[]): Promise<Inquiry[]> {
  const account = await mailbox()
  const followed = inquiries.filter((i) => i.gmail_thread_id && i.status !== 'archived' && i.proposed_date >= today() && (i.gmail_account ?? account) === account)
  const same = (a: string | null, b: string | null) => (a ? Date.parse(a) : 0) === (b ? Date.parse(b) : 0)
  const news: Inquiry[] = []
  for (let n = 0; n < followed.length; n += BATCH) {
    await Promise.all(followed.slice(n, n + BATCH).map(async (i) => {
      const last = await lastMessages(i.gmail_thread_id!)
      if (!last || (same(last.sent, i.last_sent_at) && same(last.received, i.last_received_at))) return
      const updated = await db.update<Inquiry>('gig_inquiries', i.id, { last_sent_at: last.sent, last_received_at: last.received })
      if (!same(last.received, i.last_received_at) && conversation(updated)?.state === 'replied') news.push(updated)
    }))
  }
  return news
}

export type Scan = 'inbox' | 'past' | 'calendar' | 'calendar_skip'
export type ScannedEmail = { gmail_thread_id: string; scan: Scan }

/** Remembers emails that are dealt with, so the next scan skips them. */
export function markScanned(threadIds: string[], scan: Scan = 'inbox') {
  return threadIds.length
    ? db.upsert<ScannedEmail>('scanned_emails', threadIds.map((gmail_thread_id) => ({ gmail_thread_id, scan })), 'gmail_thread_id,scan')
    : Promise.resolve(null)
}

export const scannedThreads = async (scan: Scan) => (await db.list<ScannedEmail>('scanned_emails', { scan })).map((s) => s.gmail_thread_id)

export interface ScanResult {
  requests: InquiryCandidate[]
  skipped: InquiryCandidate[] // doesn't look like a gig request
  more: boolean
  aiError: string | null
}

/** The details according to the AI, and whether it thinks this is a gig request. */
export async function readCandidate(c: InquiryCandidate): Promise<{ isRequest: boolean; filled: InquiryCandidate }> {
  const { isRequest, fields } = await readMessage({ text: c.raw_snippet!, sent_on: c.sent_on, from: `${c.sender_name} <${c.sender_email}>`, subject: c.subject ?? '' })
  return { isRequest, filled: { ...c, proposed_date: null, open_dates: null, start_time: null, end_time: null, offered_fee: null, ...fields } }
}

/** Reads the next batch of emails and keeps the gig requests, with the details filled in by the AI. */
export async function scanInbox(query: string, skip: string[], bandName: string): Promise<ScanResult> {
  const { candidates, unlikely, more } = await findInquiries(query, new Set([...skip, ...(await scannedThreads('inbox'))]), bandName)
  const result: ScanResult = { requests: [], skipped: unlikely, more, aiError: null }
  const queue = [...candidates.entries()]
  const found: [number, InquiryCandidate][] = []

  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [index, c] = next
      // Once the AI fails, the rest keeps what the simple rules found instead of failing 20 times
      if (!result.aiError && c.raw_snippet) {
        try {
          const read = await readCandidate(c)
          if (read.isRequest) found.push([index, read.filled])
          else result.skipped.push(c)
          continue
        } catch (e) {
          result.aiError = (e as Error).message
        }
      }
      found.push([index, c])
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  await markScanned(result.skipped.map((c) => c.gmail_thread_id!))
  result.requests = found.sort(([a], [b]) => a - b).map(([, c]) => c)
  return result
}
