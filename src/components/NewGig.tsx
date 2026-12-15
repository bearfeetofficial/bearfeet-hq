import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRun, useSettings } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Gig } from '../lib/types'
import { Field, Section } from './ui'

export function NewGig() {
  const settings = useSettings()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [venue, setVenue] = useState('')
  const [date, setDate] = useState('')
  return (
    <Section title="New gig">
      <form className="grid items-end gap-4 sm:grid-cols-[1fr_auto_auto]" onSubmit={(e) => {
        e.preventDefault()
        run(async () => {
          const gig = await db.insert<Gig>('gigs', {
            title: venue, venue_name: venue, gig_date: date,
            km_rate: settings!.default_km_rate, band_cut_pct: settings!.default_band_cut_pct,
          })
          navigate(`/gigs/${gig.id}`)
        })
      }}>
        <Field label="Venue" required value={venue} onChange={setVenue} />
        <Field label="Date" type="date" required value={date} onChange={setDate} />
        <button className="btn-primary" disabled={busy || !settings}>Add</button>
      </form>
    </Section>
  )
}
