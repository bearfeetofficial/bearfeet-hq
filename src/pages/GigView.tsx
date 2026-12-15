import { useParams } from 'react-router-dom'
import { Comments } from '../components/Comments'
import { SetlistSongs } from '../components/SetlistPicker'
import { Badge, Empty, Loading, MapLink, PageHeader, Section } from '../components/ui'
import { useMembers, useRows } from '../lib/hooks'
import type { BandGig, GigPayout } from '../lib/types'
import { euro, longDate, time } from '../utils/format'

/** A gig as band members see it. The contact is only known while the gig is active. */
export default function GigView() {
  const { id } = useParams()
  const gigs = useRows<BandGig>('band_gigs', { id: id! })
  const payouts = useRows<GigPayout>('gig_payouts', { gig_id: id! })
  const members = useMembers()
  if (gigs.isPending || payouts.isPending || members.isPending) return <Loading />
  const gig = gigs.data?.[0]
  if (!gig) return <Empty>This gig doesn't exist (anymore).</Empty>
  const times = ([
    ['Load-in', gig.load_in_time], ['Soundcheck', gig.soundcheck_time], ['Doors', gig.doors_time], ['Set starts', gig.set_start_time], ['Set ends', gig.set_end_time],
  ] as const).filter(([, t]) => t)
  const playing = (payouts.data ?? []).filter((p) => p.is_playing)
    .map((p) => ({ ...p, name: members.data?.find((m) => m.id === p.member_id)?.name ?? '?' })).sort((a, b) => a.name.localeCompare(b.name))
  const hasContact = gig.contact_name || gig.contact_phone || gig.contact_email

  return (
    <>
      <PageHeader title={gig.title} back={{ to: '/gigs', label: 'Gigs' }}>
        {gig.status !== 'confirmed' && <Badge tone={gig.status === 'cancelled' ? 'red' : 'grey'}>{gig.status === 'cancelled' ? 'Cancelled' : 'Completed'}</Badge>}
      </PageHeader>
      <div className="-mt-3 mb-5 text-bear-muted">
        <p>{longDate(gig.gig_date)}</p>
        {gig.venue_name !== gig.title && <p>{gig.venue_name}</p>}
        <MapLink address={gig.venue_address} />
      </div>
      {times.length > 0 && (
        <Section title="Timings">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            {times.map(([label, t]) => <div key={label}><dt className="text-sm text-bear-muted">{label}</dt><dd className="font-medium tabular-nums">{time(t)}</dd></div>)}
          </dl>
        </Section>
      )}
      {hasContact && (
        <Section title="Contact for this gig">
          <div className="grid gap-2">
            {gig.contact_name && <p>{gig.contact_name}</p>}
            {gig.contact_phone && <p><a className="link" href={`tel:${gig.contact_phone}`}>{gig.contact_phone}</a></p>}
            {gig.contact_email && <p><a className="link break-all" href={`mailto:${gig.contact_email}`}>{gig.contact_email}</a></p>}
          </div>
        </Section>
      )}
      {gig.logistics_notes && <Section title="Logistics"><p className="whitespace-pre-wrap">{gig.logistics_notes}</p></Section>}
      {gig.setlist_id && <Section title="Setlist"><SetlistSongs id={gig.setlist_id} /></Section>}
      <Section title="Who's playing" action={<span className="text-sm text-bear-muted">Fee {euro(gig.gross_fee)}</span>}>
        {playing.length ? (
          <ul className="divide-y divide-bear-border">
            {playing.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                <span>{p.name}</span>
                {p.total_payout > 0 && (
                  <span className="flex items-center gap-3">
                    {p.is_paid && <Badge tone="green">Paid</Badge>}
                    <span className="text-right tabular-nums">{euro(p.total_payout)}{p.travel_compensation > 0 && <span className="block text-xs text-bear-muted">of which {euro(p.travel_compensation)} travel</span>}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="text-bear-muted">Not filled in yet.</p>}
      </Section>
      <Comments gigId={gig.id} />
    </>
  )
}
