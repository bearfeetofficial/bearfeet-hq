import { checkCalendars, gigWindow } from './calendarApi'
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
