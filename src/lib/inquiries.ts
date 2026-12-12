import { checkCalendars, gigWindow } from './calendarApi'
import { readMessage } from './extract'
import { findInquiries, type InquiryCandidate } from './gmailApi'
import { db } from './supabase'
import type { Inquiry, Member, Rsvp } from './types'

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

/** Remembers emails that are dealt with, so the next scan skips them. */
export function markScanned(threadIds: string[]) {
  return threadIds.length
    ? db.upsert<{ gmail_thread_id: string }>('scanned_emails', threadIds.map((gmail_thread_id) => ({ gmail_thread_id })), 'gmail_thread_id')
    : Promise.resolve(null)
}

export interface ScanResult {
  requests: InquiryCandidate[]
  other: number // read, but not about a gig
  more: boolean
  aiError: string | null
}

/** Reads the next batch of emails and keeps the gig requests, with the details filled in by the AI. */
export async function scanInbox(query: string, skip: string[]): Promise<ScanResult> {
  const scanned = await db.list<{ gmail_thread_id: string }>('scanned_emails')
  const { candidates, more } = await findInquiries(query, new Set([...skip, ...scanned.map((s) => s.gmail_thread_id)]))
  const result: ScanResult = { requests: [], other: 0, more, aiError: null }
  const unrelated: string[] = []
  const queue = [...candidates.entries()]
  const found: [number, InquiryCandidate][] = []

  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [index, c] = next
      // Once the AI fails, the rest keeps what the simple rules found instead of failing 20 times
      if (!result.aiError && c.raw_snippet) {
        try {
          const read = await readMessage({ text: c.raw_snippet, sent_on: c.sent_on, from: `${c.sender_name} <${c.sender_email}>`, subject: c.subject ?? '' })
          if (read.isRequest) found.push([index, { ...c, proposed_date: null, start_time: null, end_time: null, offered_fee: null, ...read.fields }])
          else unrelated.push(c.gmail_thread_id!)
          continue
        } catch (e) {
          result.aiError = (e as Error).message
        }
      }
      found.push([index, c])
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  await markScanned(unrelated)
  result.other = unrelated.length
  result.requests = found.sort(([a], [b]) => a - b).map(([, c]) => c)
  return result
}
