import { useState } from 'react'
import { X } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { Comments } from '../components/Comments'
import { SetlistPicker, SetlistSongs } from '../components/SetlistPicker'
import { Badge, Category, Empty, Field, Loading, MapLink, PageHeader, Section, Select, TextArea, type Tone } from '../components/ui'
import { useMe } from '../lib/auth'
import { useMembers, useRows, useRun } from '../lib/hooks'
import { markScanned } from '../lib/inquiries'
import { db } from '../lib/supabase'
import type { Attendance, Member, Rehearsal } from '../lib/types'
import { KINDS, rehearsalKind } from '../utils/events'
import { longDate, timeRange } from '../utils/format'

/** A rehearsal or creation day: when, where, who comes, what for, and what people say about it. */
export default function RehearsalDetail() {
  const { id } = useParams()
  const me = useMe()
  const rehearsals = useRows<Rehearsal>('rehearsals', { id: id! })
  const members = useMembers()
  if (rehearsals.isPending || members.isPending) return <Loading />
  const r = rehearsals.data?.[0]
  if (!r) return <Empty>This rehearsal was deleted, or you're not on its list.</Empty>
  const all = members.data ?? []
  const kind = rehearsalKind(r)
  const back = { to: '/rehearsals', label: 'Rehearsals' }
  const nameOf = (id: string) => all.find((m) => m.id === id)?.name ?? '?'
  // The people on its list, or else the whole band
  const invited = all.filter((m) => (r.only_for ? r.only_for.includes(m.id) : m.is_active && !m.is_substitute))
  return (
    <>
      <PageHeader title={r.title} back={back}><Badge tone={KINDS[kind].tone}>{kind}</Badge></PageHeader>
      <div className="card mb-5 space-y-1">
        <p className="font-medium">{longDate(r.rehearsal_date)} · {r.start_time ? timeRange(r.start_time, r.end_time) : 'All day'}</p>
        {r.location_name && <p>{r.location_name}</p>}
        <MapLink address={r.location_address} />
        {r.only_for && <p className="text-sm text-bear-muted">Only {r.only_for.length === 1 ? `${nameOf(r.only_for[0])} sees` : `${r.only_for.map(nameOf).join(', ').replace(/, ([^,]*)$/, ' and $1')} see`} this.</p>}
      </div>
      <Attendances rehearsal={r} invited={invited} members={all} />
      {r.rehearsal_plan && <Section title="Goal"><p className="whitespace-pre-wrap">{r.rehearsal_plan}</p></Section>}
      {r.setlist_id && <Section title="Songs"><SetlistSongs id={r.setlist_id} /></Section>}
      <Comments rehearsalId={r.id} />
      {me.is_admin && <Editor key={`${r.id}-${JSON.stringify(r)}`} rehearsal={r} invited={invited.map((m) => m.id)} />}
    </>
  )
}

const ATTENDANCE: Record<Attendance['status'], { label: string; tone: Tone }> = {
  attending: { label: 'Coming', tone: 'green' },
  late: { label: 'Late', tone: 'amber' },
  absent: { label: 'Not coming', tone: 'red' },
}

function Editor({ rehearsal, invited }: { rehearsal: Rehearsal; invited: string[] }) {
  const me = useMe()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [r, setR] = useState(rehearsal)
  const set = (changes: Partial<Rehearsal>) => setR({ ...r, ...changes })
  return (
    <Category title="Change" hint="Time, place, goal, songs">
      <form className="py-4" onSubmit={(e) => {
        e.preventDefault()
        // The list is changed under Who's coming. A creation day needs one: the people on it now, you included.
        const { id, only_for, ...changes } = r
        run(() => db.update<Rehearsal>('rehearsals', id, { ...changes, ...(only_for !== rehearsal.only_for && { only_for }) }), 'Saved')
      }}>
        <div className="mb-4 flex gap-1" role="group" aria-label="What kind">
          {(['rehearsal', 'creation'] as const).map((kind) => (
            <button key={kind} type="button" aria-pressed={r.kind === kind} className={`btn ${r.kind === kind ? 'bg-bear-bg4' : 'text-bear-muted'}`}
              onClick={() => set({ kind, only_for: kind === 'creation' && !rehearsal.only_for?.includes(me.id) ? [...new Set([me.id, ...(rehearsal.only_for ?? invited)])] : rehearsal.only_for })}>
              {kind === 'rehearsal' ? 'Rehearsal' : 'Creation day'}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" required value={r.title} onChange={(title) => set({ title })} />
          <Field label="Date" type="date" required value={r.rehearsal_date} onChange={(rehearsal_date) => set({ rehearsal_date })} />
          <Field label="Starts" type="time" hint="Empty: all day" value={r.start_time} onChange={(v) => set({ start_time: v || null })} />
          <Field label="Ends" type="time" value={r.end_time} onChange={(v) => set({ end_time: v || null })} />
          <Field label="Location" value={r.location_name} onChange={(location_name) => set({ location_name })} />
          <Field label="Address" value={r.location_address} onChange={(v) => set({ location_address: v || null })} />
        </div>
        <div className="mt-4">
          <TextArea label="Goal: what are we working on?" rows={5} value={r.rehearsal_plan} onChange={(v) => set({ rehearsal_plan: v || null })} placeholder={'1. Run the new opener\n2. Harmonies in the second chorus'} />
        </div>
        <div className="mt-4"><SetlistPicker value={r.setlist_id} onChange={(setlist_id) => set({ setlist_id })} /></div>
        <div className="mt-5 flex justify-between gap-2">
          <button className="btn-primary" disabled={busy}>Save</button>
          <button type="button" className="btn-danger" disabled={busy} onClick={async () => {
            if (window.confirm(`Delete this ${r.kind === 'creation' ? 'creation day' : 'rehearsal'}? This can't be undone.`) && (await run(async () => {
              if (r.calendar_event_id) await markScanned([r.calendar_event_id], 'calendar_skip') // Google keeps it; don't offer it again
              await db.remove('rehearsals', r.id)
            }, 'Deleted'))) navigate('/rehearsals')
          }}>Delete</button>
        </div>
      </form>
    </Category>
  )
}

/** Saved right away, so ticking "not coming" doesn't depend on a Save button. Admins also change who is on the list. */
function Attendances({ rehearsal: r, invited, members }: { rehearsal: Rehearsal; invited: Member[]; members: Member[] }) {
  const me = useMe()
  const { run, busy } = useRun()
  const attendance = useRows<Attendance>('rehearsal_attendance', { rehearsal_id: r.id })
  const statusOf = (memberId: string) => attendance.data?.find((a) => a.member_id === memberId)
  const coming = invited.filter((m) => statusOf(m.id) && statusOf(m.id)!.status !== 'absent').length
  const others = members.filter((m) => !invited.includes(m) && (m.is_active || m.is_substitute))
  const setList = (ids: string[], message: string) => run(() => db.update<Rehearsal>('rehearsals', r.id, { only_for: ids }), message)
  // Off the list means not seeing it. You can't take yourself off a creation day: it would be gone for you.
  const canRemove = (m: Member) => me.is_admin && invited.length > 1 && !(r.kind === 'creation' && m.id === me.id)
  return (
    <Section title="Who's coming?" action={<span className="text-sm text-bear-muted">{coming} of {invited.length}</span>}>
      <ul className="divide-y divide-bear-border">
        {invited.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2 py-2">
            <span className="min-w-0 truncate">{m.name}</span>
            <span className="flex shrink-0 items-center gap-1">
              {me.is_admin || m.id === me.id ? (
                <div className="w-36">
                  <Select label={`Is ${m.name} coming?`} hideLabel disabled={busy || attendance.isPending} value={statusOf(m.id)?.status ?? ''}
                    onChange={(status) => run(() => db.upsert<Attendance>('rehearsal_attendance', [{ rehearsal_id: r.id, member_id: m.id, status: status as Attendance['status'] }], 'rehearsal_id,member_id'))}>
                    <option value="" disabled>No answer</option>
                    {Object.entries(ATTENDANCE).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </div>
              ) : <Badge tone={statusOf(m.id) ? ATTENDANCE[statusOf(m.id)!.status].tone : 'grey'}>{statusOf(m.id) ? ATTENDANCE[statusOf(m.id)!.status].label : 'No answer'}</Badge>}
              {canRemove(m) && (
                <button className="grid size-10 place-items-center rounded-lg text-bear-muted hover:bg-bear-bg3 hover:text-bear-red" disabled={busy} aria-label={`Take ${m.name} off the list`}
                  onClick={() => window.confirm(`Take ${m.name} off the list? ${m.name} then doesn't see this ${r.kind === 'creation' ? 'creation day' : 'rehearsal'} anymore.`)
                    && setList(invited.filter((x) => x !== m).map((x) => x.id), `${m.name} is off the list`)}>
                  <X size={16} aria-hidden />
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {me.is_admin && others.length > 0 && (
        <div className="mt-3 max-w-xs">
          <Select label="Add someone" value="" disabled={busy} onChange={(id) => setList([...invited.map((m) => m.id), id], 'Added')}>
            <option value="" disabled>Choose…</option>
            {others.map((m) => <option key={m.id} value={m.id}>{[m.name, m.is_substitute && 'substitute'].filter(Boolean).join(', ')}</option>)}
          </Select>
        </div>
      )}
      {me.is_admin && <p className="mt-3 text-xs text-bear-muted">Set the answer yourself for someone who told you another way. Only the people on this list see it in their calendar.</p>}
    </Section>
  )
}
