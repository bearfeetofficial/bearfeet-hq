import type { Rehearsal } from '../lib/types'

/** Everything that happens on a date, and how the calendar shows it. */
export const KINDS = {
  Gig: { dot: 'bg-bear-amber', tone: 'amber' },
  Rehearsal: { dot: 'bg-bear-blue', tone: 'blue' },
  'Creation day': { dot: 'bg-bear-purple', tone: 'purple' },
  Request: { dot: 'bg-bear-green', tone: 'green' },
  'In Google': { dot: 'bg-bear-muted', tone: 'grey' },
} as const
export type Kind = keyof typeof KINDS

export const rehearsalKind = (r: Pick<Rehearsal, 'kind'>): Kind => (r.kind === 'creation' ? 'Creation day' : 'Rehearsal')

/** Google events with these words in the title are creation days: writing, recording and producing. */
export const looksLikeCreation = (title: string) => /creati|creëer|songwrit|schrijfdag/i.test(title)
/** And these are rehearsals, without asking the AI. */
export const looksLikeRehearsal = (title: string) => looksLikeCreation(title) || /repeti|rehears|répét|oefen/i.test(title)

export const REHEARSAL_TITLES = { rehearsal: 'Band Rehearsal', creation: 'Creation day' } as const

/**
 * Bandmates see a gig in their calendar when they play. A gig without a lineup yet is for everyone.
 * Admins see every gig.
 */
export function myGig(gigId: string, payouts: { gig_id: string; member_id: string; is_playing: boolean }[], me: { id: string; is_admin: boolean }) {
  if (me.is_admin) return true
  const playing = payouts.filter((p) => p.gig_id === gigId && p.is_playing)
  return playing.length === 0 || playing.some((p) => p.member_id === me.id)
}

type Merging = Pick<Rehearsal, 'id' | 'kind' | 'only_for' | 'rehearsal_date' | 'start_time' | 'end_time' | 'location_name' | 'location_address' | 'setlist_id' | 'rehearsal_plan' | 'calendar_event_id'>

/** Rehearsals or creation days of the same kind on the same day: most likely put in twice. */
export function rehearsalDoubles<R extends Merging>(rehearsals: R[]): [R, R][] {
  const sorted = [...rehearsals].sort((a, b) => a.rehearsal_date.localeCompare(b.rehearsal_date))
  return sorted.flatMap((a, i) => sorted.slice(i + 1).filter((b) => b.rehearsal_date === a.rehearsal_date && b.kind === a.kind).map((b): [R, R] => [a, b]))
}

/** How much is filled in, to pick the one to keep. */
export const rehearsalFilledIn = (r: Merging) => [r.start_time, r.location_name, r.location_address, r.setlist_id, r.rehearsal_plan, r.calendar_event_id].filter(Boolean).length

/** What the one that stays takes over from the other: what it doesn't have yet, everyone from both lists, and both goals. */
export function mergeRehearsalFields(keep: Merging, other: Merging): Partial<Rehearsal> {
  const changes: Partial<Rehearsal> = {}
  if (!keep.start_time && other.start_time) Object.assign(changes, { start_time: other.start_time, end_time: other.end_time })
  else if (keep.start_time && !keep.end_time && other.end_time && other.start_time === keep.start_time) changes.end_time = other.end_time
  if (!keep.location_name.trim() && other.location_name.trim()) changes.location_name = other.location_name
  for (const k of ['location_address', 'setlist_id', 'calendar_event_id'] as const) if (!keep[k] && other[k]) changes[k] = other[k]
  const [mine, theirs] = [keep.rehearsal_plan?.trim(), other.rehearsal_plan?.trim()]
  if (mine && theirs && mine !== theirs) changes.rehearsal_plan = `${mine}\n\n${theirs}`.slice(0, 2000)
  else if (!mine && theirs) changes.rehearsal_plan = theirs
  // A whole-band rehearsal stays for the whole band; otherwise both lists together
  const everyone = keep.only_for === null || (keep.kind === 'rehearsal' && other.only_for === null)
  if (!everyone) {
    const list = [...new Set([...keep.only_for!, ...(other.only_for ?? [])])]
    if (list.length !== keep.only_for!.length) changes.only_for = list
  } else if (keep.only_for !== null) changes.only_for = null
  return changes
}
