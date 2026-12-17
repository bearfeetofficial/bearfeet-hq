import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Doubles } from '../components/Doubles'
import { CheckEmailButton } from '../components/inquiry'
import { Badge, Empty, Loading, PageHeader, RowLink, type Tone } from '../components/ui'
import { useMe } from '../lib/auth'
import { useMembers, useRows, useSettings } from '../lib/hooks'
import { useMailbox } from '../lib/mailbox'
import { db } from '../lib/supabase'
import { KINDS, myGig, rehearsalKind, type Kind } from '../utils/events'
import type { BandGig, Gig, GigPayout, Inquiry, MyRequest, Rehearsal, Rsvp, RsvpResponse } from '../lib/types'
import { shortDate, time, today } from '../utils/format'
import { nextStep } from '../utils/nextStep'
import { requestWhen } from '../utils/openDates'

const ANSWER: Record<RsvpResponse, { label: string; tone: Tone }> = {
  pending: { label: 'Answer', tone: 'amber' },
  available: { label: 'You said yes', tone: 'green' },
  tentative: { label: 'You said maybe', tone: 'grey' },
  unavailable: { label: 'You said no', tone: 'grey' },
}

export default function Dashboard() {
  const me = useMe()
  const { found } = useMailbox()
  const gigs = useRows<BandGig>(me.is_admin ? 'gigs' : 'band_gigs', {}, 'gig_date')
  const lineups = useRows<GigPayout>('gig_payouts', {}, undefined, 'gig_id,member_id,is_playing')
  const asked = useQuery({ queryKey: ['my_requests'], queryFn: () => db.rpc<MyRequest[]>('my_requests') })
  const rehearsals = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date')
  const inquiries = useRows<Inquiry>('gig_inquiries', {}, 'proposed_date')
  const rsvps = useRows<Rsvp>('inquiry_rsvps')
  const members = useMembers()
  const settings = useSettings()
  if (gigs.isPending || lineups.isPending || rehearsals.isPending || inquiries.isPending || rsvps.isPending || members.isPending || asked.isPending || (me.is_admin && !settings)) return <Loading />

  const upcoming = [
    ...(gigs.data ?? []).filter((g) => g.status === 'confirmed' && myGig(g.id, lineups.data ?? [], me)).map((g) => ({
      id: g.id, to: `/gigs/${g.id}`, date: g.gig_date, start: g.load_in_time ?? g.set_start_time, title: g.title, place: g.venue_name, kind: 'Gig' as Kind,
    })),
    ...(rehearsals.data ?? []).map((r) => ({
      id: r.id, to: `/rehearsals/${r.id}`, date: r.rehearsal_date, start: r.start_time, title: r.title, place: r.location_name, kind: rehearsalKind(r),
    })),
  ]
    .filter((e) => e.date >= today())
    .sort((a, b) => `${a.date}${a.start ?? ''}`.localeCompare(`${b.date}${b.start ?? ''}`))

  // Admins change their answer on the request itself
  const toAnswer = (asked.data ?? []).filter((r) => r.response === 'pending' || !me.is_admin)
  const todo = me.is_admin
    ? (inquiries.data ?? []).flatMap((i) => {
        const next = nextStep(i, rsvps.data ?? [], members.data ?? [], settings?.min_players ?? 1)
        return next ? [{ i, next }] : []
      })
    : []

  return (
    <>
      <PageHeader title={`Hi ${me.name}`}><CheckEmailButton /></PageHeader>
      {found.length + todo.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-semibold">To do for requests</h2>
          <div className="grid gap-2">
            {found.length > 0 && (
              <RowLink to="/inquiries" title={found.length === 1 ? '1 new gig request' : `${found.length} new gig requests`} subtitle="Check the details and add them">
                <Badge tone="amber">New</Badge>
              </RowLink>
            )}
            {todo.map(({ i, next }) => (
              <RowLink key={i.id} to={`/inquiries/${i.id}`} title={i.venue_name ?? i.subject ?? i.sender_name} subtitle={<>{i.sender_name} · {requestWhen(i)}<span className="block text-bear-text">{next.text}</span></>}>
                <Badge tone={next.step === 'remind' ? 'grey' : 'green'}>{next.step === 'remind' ? 'Remind' : 'Email'}</Badge>
              </RowLink>
            ))}
          </div>
        </section>
      )}
      {toAnswer.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-semibold">Can you play?</h2>
          <div className="grid gap-2">
            {toAnswer.map((r) => (
              <RowLink key={r.token} to={`/rsvp/${r.token}`} title={r.venue_name ?? 'Venue to be confirmed'} subtitle={shortDate(r.proposed_date)}>
                <Badge tone={ANSWER[r.response].tone}>{ANSWER[r.response].label}</Badge>
              </RowLink>
            ))}
          </div>
        </section>
      )}
      {me.is_admin && <Doubles gigs={(gigs.data ?? []) as Gig[]} />}
      <section>
        <h2 className="mb-3 font-semibold">Coming up</h2>
        {upcoming.length === 0 && (
          <Empty>Nothing planned yet.{me.is_admin && <> <Link className="link" to="/rehearsals">Plan a rehearsal</Link></>}</Empty>
        )}
        <div className="grid gap-2">
          {upcoming.map((e) => (
            <RowLink key={e.id} to={e.to} title={e.title} subtitle={[shortDate(e.date), time(e.start), e.place !== e.title && e.place].filter(Boolean).join(' · ')}>
              <Badge tone={KINDS[e.kind].tone}>{e.kind}</Badge>
            </RowLink>
          ))}
        </div>
      </section>
    </>
  )
}
