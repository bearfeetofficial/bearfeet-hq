import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMe } from '../lib/auth'
import { useMembers, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Rehearsal } from '../lib/types'
import { REHEARSAL_TITLES as TITLES } from '../utils/events'
import { Field, Section } from './ui'
import { WhoFor } from './WhoFor'

/** Plans a rehearsal or a creation day. A found free day comes in through `found`. */
export function NewRehearsal({ found }: { found?: Partial<Rehearsal> }) {
  const me = useMe()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const all = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date').data ?? []
  const members = useMembers().data ?? []
  // Bands rehearse in the same place at the same time: start from last time
  const from = (kind: Rehearsal['kind']): Partial<Rehearsal> => {
    const last = all.filter((r) => r.kind === kind).at(-1)
    return {
      kind, title: TITLES[kind], start_time: last ? last.start_time : '20:00', end_time: last?.end_time ?? null,
      location_name: last?.location_name ?? '', location_address: last?.location_address ?? null,
      only_for: kind === 'creation' ? last?.only_for ?? [me.id] : null,
    }
  }
  const [draft, setDraft] = useState<Partial<Rehearsal>>(() => ({ ...from(found?.kind ?? 'rehearsal'), ...found }))
  const set = (changes: Partial<Rehearsal>) => setDraft({ ...draft, ...changes })
  return (
    <Section title={draft.kind === 'creation' ? 'New creation day' : 'New rehearsal'}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
        e.preventDefault()
        run(async () => navigate(`/rehearsals/${(await db.insert<Rehearsal>('rehearsals', draft)).id}`))
      }}>
        <div className="flex gap-1 sm:col-span-2" role="group" aria-label="What kind">
          {(['rehearsal', 'creation'] as const).map((kind) => (
            <button key={kind} type="button" aria-pressed={draft.kind === kind} className={`btn ${draft.kind === kind ? 'bg-bear-bg4' : 'text-bear-muted'}`}
              onClick={() => setDraft({ ...from(kind), rehearsal_date: draft.rehearsal_date, ...(found?.start_time && { start_time: found.start_time, end_time: found.end_time }) })}>
              {kind === 'rehearsal' ? 'Rehearsal' : 'Creation day'}
            </button>
          ))}
        </div>
        {draft.kind === 'creation' && (
          <div className="sm:col-span-2"><WhoFor members={members} value={draft.only_for ?? [me.id]} onChange={(only_for) => set({ only_for })} /></div>
        )}
        <Field label="Title" required value={draft.title ?? ''} onChange={(title) => set({ title })} />
        <Field label="Date" type="date" required value={draft.rehearsal_date ?? ''} onChange={(rehearsal_date) => set({ rehearsal_date })} />
        <Field label="Starts" type="time" hint="Empty: all day" value={draft.start_time ?? ''} onChange={(v) => set({ start_time: v || null })} />
        <Field label="Ends" type="time" value={draft.end_time ?? ''} onChange={(v) => set({ end_time: v || null })} />
        <Field label="Location" value={draft.location_name ?? ''} onChange={(location_name) => set({ location_name })} />
        <div className="self-end"><button className="btn-primary" disabled={busy}>{draft.kind === 'creation' ? 'Plan creation day' : 'Plan rehearsal'}</button></div>
      </form>
    </Section>
  )
}
