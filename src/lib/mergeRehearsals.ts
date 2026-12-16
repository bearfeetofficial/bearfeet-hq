import { mergeRehearsalFields } from '../utils/events'
import { markScanned } from './inquiries'
import { db } from './supabase'
import type { Attendance, Rehearsal } from './types'

/**
 * Puts two rehearsals or creation days together: `keep` stays and gets what it was missing, `other` is deleted.
 * Answers of people who only answered on `other` and all comments move over.
 * The Google event of `other` is not shown as new again.
 */
export async function mergeRehearsals(keep: Rehearsal, other: Rehearsal): Promise<void> {
  const changes = mergeRehearsalFields(keep, other)
  if (Object.keys(changes).length) await db.update<Rehearsal>('rehearsals', keep.id, changes)
  const [mine, theirs] = await Promise.all([
    db.list<Attendance>('rehearsal_attendance', { rehearsal_id: keep.id }),
    db.list<Attendance>('rehearsal_attendance', { rehearsal_id: other.id }),
  ])
  const there = new Set(mine.map((a) => a.member_id))
  const moved = theirs.filter((a) => !there.has(a.member_id))
  if (moved.length) await db.many<Attendance>('rehearsal_attendance', moved.map((a) => a.id), { rehearsal_id: keep.id })
  await db.rpc('move_comments', { p_from: other.id, p_to: keep.id })
  if (other.calendar_event_id && changes.calendar_event_id !== other.calendar_event_id) await markScanned([other.calendar_event_id], 'calendar_skip')
  await db.remove('rehearsals', other.id)
}
