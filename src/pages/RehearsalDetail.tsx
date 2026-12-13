import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SetlistPicker, SetlistSongs } from '../components/SetlistPicker'
import { Badge, Empty, Field, Loading, MapLink, PageHeader, Section, Select, TextArea, type Tone } from '../components/ui'
import { useMe } from '../lib/auth'
import { useMembers, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Attendance, Rehearsal } from '../lib/types'
import { longDate, timeRange } from '../utils/format'

export default function RehearsalDetail() {
  const { id } = useParams()
  const me = useMe()
  const rehearsals = useRows<Rehearsal>('rehearsals', { id: id! })
  if (rehearsals.isPending) return <Loading />
  const rehearsal = rehearsals.data?.[0]
  if (!rehearsal) return <Empty>This rehearsal doesn't exist (anymore).</Empty>
  return me.is_admin ? <Editor key={id} rehearsal={rehearsal} /> : <View rehearsal={rehearsal} />
}

function View({ rehearsal: r }: { rehearsal: Rehearsal }) {
  return (
    <>
      <PageHeader title={r.title} back={{ to: '/rehearsals', label: 'Rehearsals' }} />
      <div className="-mt-3 mb-5 text-bear-muted">
        <p>{longDate(r.rehearsal_date)}, {timeRange(r.start_time, r.end_time)}</p>
        <p>{r.location_name}</p>
        <MapLink address={r.location_address} />
      </div>
      <Attendances rehearsalId={r.id} />
      {r.rehearsal_plan && <Section title="Plan"><p className="whitespace-pre-wrap">{r.rehearsal_plan}</p></Section>}
      {r.setlist_id && <Section title="Songs"><SetlistSongs id={r.setlist_id} /></Section>}
    </>
  )
}

const ATTENDANCE: Record<Attendance['status'], { label: string; tone: Tone }> = {
  attending: { label: 'Attending', tone: 'green' },
  late: { label: 'Late', tone: 'amber' },
  absent: { label: 'Absent', tone: 'red' },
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
  const me = useMe()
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
            {me.is_admin || m.id === me.id ? <Select label={`Attendance of ${m.name}`} hideLabel disabled={busy || attendance.isPending} value={statusOf(m.id)?.status ?? ''}
              onChange={(status) => run(() => db.upsert<Attendance>('rehearsal_attendance', [{ rehearsal_id: rehearsalId, member_id: m.id, status: status as Attendance['status'] }], 'rehearsal_id,member_id'))}>
              <option value="" disabled>No answer yet</option>
              {Object.entries(ATTENDANCE).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </Select> : <Answer status={statusOf(m.id)?.status} />}
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Answer({ status }: { status?: Attendance['status'] }) {
  return <span><Badge tone={status ? ATTENDANCE[status].tone : 'grey'}>{status ? ATTENDANCE[status].label : 'No answer yet'}</Badge></span>
}
