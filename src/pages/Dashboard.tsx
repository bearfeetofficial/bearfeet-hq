import { Link } from 'react-router-dom'
import { CheckEmailButton } from '../components/inquiry'
import { Badge, Empty, Loading, PageHeader, RowLink } from '../components/ui'
import { useMe } from '../lib/auth'
import { useMembers, useRows, useSettings } from '../lib/hooks'
import { useMailbox } from '../lib/mailbox'
import type { Gig, Inquiry, Rehearsal, Rsvp } from '../lib/types'
import { shortDate, time, today } from '../utils/format'
import { nextStep } from '../utils/nextStep'

export default function Dashboard() {
  const me = useMe()
  const { found } = useMailbox()
  const gigs = useRows<Gig>('gigs', {}, 'gig_date')
  const rehearsals = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date')
  const inquiries = useRows<Inquiry>('gig_inquiries', {}, 'proposed_date')
  const rsvps = useRows<Rsvp>('inquiry_rsvps')
  const members = useMembers()
  const settings = useSettings()
  if (gigs.isPending || rehearsals.isPending || inquiries.isPending || rsvps.isPending || members.isPending || !settings) return <Loading />

  const upcoming = [
    ...(gigs.data ?? []).filter((g) => g.status === 'confirmed').map((g) => ({
      id: g.id, to: `/gigs/${g.id}`, date: g.gig_date, start: g.load_in_time ?? g.set_start_time, title: g.title, place: g.venue_name, kind: 'Gig' as const,
    })),
    ...(rehearsals.data ?? []).map((r) => ({
      id: r.id, to: `/rehearsals/${r.id}`, date: r.rehearsal_date, start: r.start_time, title: r.title, place: r.location_name, kind: 'Rehearsal' as const,
    })),
  ]
    .filter((e) => e.date >= today())
    .sort((a, b) => `${a.date}${a.start ?? ''}`.localeCompare(`${b.date}${b.start ?? ''}`))

  const open = (inquiries.data ?? []).filter((i) => ['new', 'polling', 'ready_to_reply'].includes(i.status))
  const toAnswer = open.flatMap((i) => {
    const mine = rsvps.data?.find((r) => r.inquiry_id === i.id && r.member_id === me.id && r.response === 'pending')
    return mine ? [{ ...i, token: mine.rsvp_token }] : []
  })
  const todo = me.is_admin
    ? (inquiries.data ?? []).flatMap((i) => {
        const next = nextStep(i, rsvps.data ?? [], members.data ?? [], settings.min_players ?? 1)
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
              <RowLink key={i.id} to={`/inquiries/${i.id}`} title={i.venue_name ?? i.subject ?? i.sender_name} subtitle={<>{i.sender_name} · {shortDate(i.proposed_date)}<span className="block text-bear-text">{next.text}</span></>}>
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
            {toAnswer.map((i) => (
              <RowLink key={i.id} to={`/rsvp/${i.token}`} title={i.venue_name ?? i.subject ?? i.sender_name} subtitle={shortDate(i.proposed_date)}>
                <Badge tone="amber">Answer</Badge>
              </RowLink>
            ))}
          </div>
        </section>
      )}
      <section>
        <h2 className="mb-3 font-semibold">Coming up</h2>
        {upcoming.length === 0 && (
          <Empty>Nothing planned yet. <Link className="link" to="/rehearsals">Plan a rehearsal</Link></Empty>
        )}
        <div className="grid gap-2">
          {upcoming.map((e) => (
            <RowLink key={e.id} to={e.to} title={e.title} subtitle={[shortDate(e.date), time(e.start), e.place !== e.title && e.place].filter(Boolean).join(' · ')}>
              <Badge tone={e.kind === 'Gig' ? 'amber' : 'blue'}>{e.kind}</Badge>
            </RowLink>
          ))}
        </div>
      </section>
    </>
  )
}
