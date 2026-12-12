import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SetlistPicker } from '../components/SetlistPicker'
import { Empty, Field, Loading, MapLink, PageHeader, Section, Select, TextArea } from '../components/ui'
import { useMembers, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Attendance, Rehearsal } from '../lib/types'
import { longDate, timeRange } from '../utils/format'

export default function RehearsalDetail() {
  const { id } = useParams()
  const rehearsals = useRows<Rehearsal>('rehearsals', { id: id! })
  if (rehearsals.isPending) return <Loading />
  const rehearsal = rehearsals.data?.[0]
  if (!rehearsal) return <Empty>This rehearsal doesn't exist (anymore).</Empty>
  return <Editor key={id} rehearsal={rehearsal} />
}

function Editor({ rehearsal }: { rehearsal: Rehearsal }) {
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [r, setR] = useState(rehearsal)
  const set = (key: keyof Rehearsal) => (value: string) => setR({ ...r, [key]: value })
  const setOptional = (key: keyof Rehearsal) => (value: string) => setR({ ...r, [key]: value || null })
  const save = () => {
    const { id, ...changes } = r
    return db.update<Rehearsal>('rehearsals', id, changes)
  }
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      run(save, 'Rehearsal saved')
    }}>
      <PageHeader title={rehearsal.title} back={{ to: '/rehearsals', label: 'Rehearsals' }}>
        <button className="btn-primary" disabled={busy}>Save</button>
      </PageHeader>
      <div className="-mt-3 mb-5 text-bear-muted">
        <p>{longDate(rehearsal.rehearsal_date)}, {timeRange(rehearsal.start_time, rehearsal.end_time)}</p>
        <MapLink address={rehearsal.location_address} />
      </div>
      <Attendances rehearsalId={rehearsal.id} />
      <Section title="Plan">
        <TextArea label="What are we working on?" rows={6} value={r.rehearsal_plan} onChange={setOptional('rehearsal_plan')} placeholder={'1. Run the new opener\n2. Harmonies in the second chorus'} />
      </Section>
      <Section title="Songs">
        <SetlistPicker value={r.setlist_id} onChange={(setlist_id) => setR({ ...r, setlist_id })} />
      </Section>
      <Section title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" required value={r.title} onChange={set('title')} />
          <Field label="Date" type="date" required value={r.rehearsal_date} onChange={set('rehearsal_date')} />
          <Field label="Starts" type="time" required value={r.start_time} onChange={set('start_time')} />
          <Field label="Ends" type="time" value={r.end_time} onChange={setOptional('end_time')} />
          <Field label="Location" required value={r.location_name} onChange={set('location_name')} />
          <Field label="Address" value={r.location_address} onChange={setOptional('location_address')} />
        </div>
      </Section>
      <div className="flex justify-between">
        <button className="btn-primary" disabled={busy}>Save</button>
        <button type="button" className="btn-danger" disabled={busy} onClick={async () => {
          if (window.confirm(`Delete this rehearsal? This can't be undone.`) && (await run(() => db.remove('rehearsals', r.id), 'Rehearsal deleted'))) navigate('/rehearsals')
        }}>Delete rehearsal</button>
      </div>
    </form>
  )
}

/** Saved right away, so ticking "absent" doesn't depend on the Save button. */
function Attendances({ rehearsalId }: { rehearsalId: string }) {
  const { run, busy } = useRun()
  const members = useMembers().data ?? []
  const attendance = useRows<Attendance>('rehearsal_attendance', { rehearsal_id: rehearsalId })
  const statusOf = (memberId: string) => attendance.data?.find((a) => a.member_id === memberId)
  return (
    <Section title="Who's coming?">
      <ul className="grid gap-3">
        {members.filter((m) => (m.is_active && !m.is_substitute) || statusOf(m.id)).map((m) => (
          <li key={m.id} className="grid grid-cols-[1fr_10rem] items-center gap-3">
            <span>{m.name}</span>
            <Select label={`Attendance of ${m.name}`} hideLabel disabled={busy || attendance.isPending} value={statusOf(m.id)?.status ?? ''}
              onChange={(status) => run(() => db.upsert<Attendance>('rehearsal_attendance', [{ rehearsal_id: rehearsalId, member_id: m.id, status: status as Attendance['status'] }], 'rehearsal_id,member_id'))}>
              <option value="" disabled>No answer yet</option>
              <option value="attending">Attending</option>
              <option value="late">Late</option>
              <option value="absent">Absent</option>
            </Select>
          </li>
        ))}
      </ul>
    </Section>
  )
}
