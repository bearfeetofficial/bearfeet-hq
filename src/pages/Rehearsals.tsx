import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Empty, Field, Loading, PageHeader, RowLink, Section } from '../components/ui'
import { useMe } from '../lib/auth'
import { useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Rehearsal } from '../lib/types'
import { shortDate, timeRange, today } from '../utils/format'

export default function Rehearsals() {
  const rehearsals = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date')
  const me = useMe()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Partial<Rehearsal>>({})
  if (rehearsals.isPending) return <Loading />
  const all = rehearsals.data ?? []
  const last = all.at(-1)

  // Bands rehearse in the same place at the same time: start from last time
  const open = () => {
    setDraft({ start_time: last?.start_time ?? '20:00', end_time: last?.end_time ?? null, location_name: last?.location_name ?? '', location_address: last?.location_address ?? null })
    setAdding(!adding)
  }
  const create = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => navigate(`/rehearsals/${(await db.insert<Rehearsal>('rehearsals', draft)).id}`))
  }
  const list = (items: Rehearsal[]) => (
    <div className="grid gap-2">
      {items.map((r) => <RowLink key={r.id} to={`/rehearsals/${r.id}`} title={r.title} subtitle={`${shortDate(r.rehearsal_date)} · ${timeRange(r.start_time, r.end_time)} · ${r.location_name}`} />)}
    </div>
  )
  const upcoming = all.filter((r) => r.rehearsal_date >= today())
  const past = all.filter((r) => r.rehearsal_date < today()).reverse()
  return (
    <>
      <PageHeader title="Rehearsals">
        {me.is_admin && <button className="btn-plain" onClick={open}><Plus size={18} aria-hidden /> Plan rehearsal</button>}
      </PageHeader>
      {adding && (
        <Section title="New rehearsal">
          <form onSubmit={create} className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" type="date" required value={draft.rehearsal_date ?? ''} onChange={(v) => setDraft({ ...draft, rehearsal_date: v })} />
            <Field label="Location" required value={draft.location_name ?? ''} onChange={(v) => setDraft({ ...draft, location_name: v })} />
            <Field label="Starts" type="time" required value={draft.start_time ?? ''} onChange={(v) => setDraft({ ...draft, start_time: v })} />
            <Field label="Ends" type="time" value={draft.end_time ?? ''} onChange={(v) => setDraft({ ...draft, end_time: v || null })} />
            <div><button className="btn-primary" disabled={busy}>Plan rehearsal</button></div>
          </form>
        </Section>
      )}
      {upcoming.length ? list(upcoming) : <Empty>No rehearsals planned.</Empty>}
      {past.length > 0 && <><h2 className="mt-8 mb-3 font-semibold">Past</h2>{list(past)}</>}
    </>
  )
}
