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
