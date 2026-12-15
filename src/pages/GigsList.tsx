import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Doubles } from '../components/Doubles'
import { Badge, Empty, Field, Loading, PageHeader, RowLink, Section } from '../components/ui'
import { useMe } from '../lib/auth'
import { useRows, useRun, useSettings } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { BandGig, Gig } from '../lib/types'
import { shortDate, time, today } from '../utils/format'

const PAST_STEP = 10

export default function GigsList() {
  const me = useMe()
  const gigs = useRows<BandGig>(me.is_admin ? 'gigs' : 'band_gigs', {}, 'gig_date')
  const settings = useSettings()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [adding, setAdding] = useState(false)
  const [venue, setVenue] = useState('')
  const [date, setDate] = useState('')
  const [shown, setShown] = useState(PAST_STEP)
  if (gigs.isPending) return <Loading />

  const create = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const gig = await db.insert<Gig>('gigs', {
        title: venue, venue_name: venue, gig_date: date,
        km_rate: settings!.default_km_rate, band_cut_pct: settings!.default_band_cut_pct,
      })
      navigate(`/gigs/${gig.id}`)
    })
  }
  const all = gigs.data ?? []
  const upcoming = all.filter((g) => g.gig_date >= today() && g.status === 'confirmed')
  const past = all.filter((g) => !upcoming.includes(g)).reverse()
  const list = (items: BandGig[]) => (
    <div className="grid gap-2">
      {items.map((g) => (
        <RowLink key={g.id} to={`/gigs/${g.id}`} title={g.title}
          subtitle={[shortDate(g.gig_date), time(g.set_start_time), g.venue_name !== g.title && g.venue_name].filter(Boolean).join(' · ')}>
          {g.status !== 'confirmed' && <Badge tone={g.status === 'cancelled' ? 'red' : 'grey'}>{g.status === 'cancelled' ? 'Cancelled' : 'Completed'}</Badge>}
        </RowLink>
      ))}
    </div>
  )
  return (
    <>
      <PageHeader title="Gigs">
        {me.is_admin && <button className="btn-plain" onClick={() => setAdding(!adding)}><Plus size={18} aria-hidden /> Add gig</button>}
      </PageHeader>
      {adding && (
        <Section title="New gig">
          <form onSubmit={create} className="grid items-end gap-4 sm:grid-cols-[1fr_auto_auto]">
            <Field label="Venue" required value={venue} onChange={setVenue} />
            <Field label="Date" type="date" required value={date} onChange={setDate} />
            <button className="btn-primary" disabled={busy || !settings}>Add</button>
          </form>
        </Section>
      )}
      {me.is_admin && <Doubles gigs={all as Gig[]} />}
      {upcoming.length ? list(upcoming) : <Empty>No upcoming gigs.{me.is_admin && ' Confirm a request or add one yourself.'}</Empty>}
      {past.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 font-semibold">Past and cancelled</h2>
          {list(past.slice(0, shown))}
          {past.length > shown && (
            <button className="btn-plain mt-3" onClick={() => setShown(shown + PAST_STEP * 3)}>
              Show older gigs ({past.length - shown} more)
            </button>
          )}
        </>
      )}
    </>
  )
}
