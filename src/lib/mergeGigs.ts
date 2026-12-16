import { mergeFields } from '../utils/sameGig'
import { payoutRows } from '../utils/payoutRows'
import { markScanned } from './inquiries'
import { db } from './supabase'
import type { Gig, GigPayout, Member } from './types'

/**
 * Puts two gigs together: `keep` stays and gets what it was missing, `other` is deleted.
 * Members who were only on `other` move over, and the payouts are calculated again.
 */
export async function mergeGigs(keep: Gig, other: Gig): Promise<Gig> {
  const changes = mergeFields(keep, other)
  if (changes.inquiry_id) await db.update<Gig>('gigs', other.id, { inquiry_id: null }) // one gig per request
  const merged = Object.keys(changes).length ? await db.update<Gig>('gigs', keep.id, changes) : keep
  const [mine, theirs, members] = await Promise.all([
    db.list<GigPayout>('gig_payouts', { gig_id: keep.id }),
    db.list<GigPayout>('gig_payouts', { gig_id: other.id }),
    db.list<Member>('members'),
  ])
  const there = new Set(mine.map((p) => p.member_id))
  const moved = theirs.filter((p) => !there.has(p.member_id))
  if (moved.length) await db.many<GigPayout>('gig_payouts', moved.map((p) => p.id), { gig_id: keep.id })
  await db.rpc('move_comments', { p_from: other.id, p_to: keep.id })
  if (other.calendar_event_id && changes.calendar_event_id !== other.calendar_event_id) await markScanned([other.calendar_event_id], 'calendar_skip') // not shown as new again
  await db.remove('gigs', other.id)
  const all = [...mine, ...moved.map((p) => ({ ...p, gig_id: keep.id }))]
  if (all.length) await db.upsert<GigPayout>('gig_payouts', payoutRows(merged, all, members).rows, 'gig_id,member_id')
  return merged
}
