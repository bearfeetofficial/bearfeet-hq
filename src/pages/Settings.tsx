import { useState } from 'react'
import { LogOut, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import { Badge, Field, Loading, NumberField, PageHeader, Section } from '../components/ui'
import { useMe } from '../lib/auth'
import { useMembers, useRun, useSettings } from '../lib/hooks'
import { db, supabase } from '../lib/supabase'
import { geocode } from '../lib/travel'
import type { BandSettings, Member } from '../lib/types'

export default function Settings() {
  const me = useMe()
  const members = useMembers()
  const settings = useSettings()
  const [open, setOpen] = useState<string | null>(null) // member id, or 'new'
  if (members.isPending || !settings) return <Loading />
  const close = () => setOpen(null)
  return (
    <>
      <PageHeader title="Settings">
        <button className="btn-plain" onClick={() => supabase.auth.signOut()}><LogOut size={16} aria-hidden /> Log out</button>
      </PageHeader>
      <Section title="Band members" action={me.is_admin && <button className="btn-plain" onClick={() => setOpen('new')}><Plus size={16} aria-hidden /> Add member</button>}>
        {open === 'new' && <MemberForm onDone={close} />}
        <ul className="divide-y divide-bear-border">
          {members.data?.map((m) => (
            <li key={m.id} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className={m.is_active ? '' : 'text-bear-muted'}>{m.name}</span>
                    {m.is_admin && <Badge tone="amber">Admin</Badge>}
                    {!m.is_active && <Badge tone="grey">Inactive</Badge>}
                  </p>
                  <p className="truncate text-sm text-bear-muted">{[m.role, m.email].filter(Boolean).join(' · ')}</p>
                  {!m.home_address && <p className="text-sm text-bear-amber">No home address, so no automatic kilometers</p>}
                </div>
                {(me.is_admin || m.id === me.id) && open !== m.id && <button className="link text-sm" onClick={() => setOpen(m.id)} aria-label={`Edit ${m.name}`}>Edit</button>}
              </div>
              {open === m.id && <MemberForm member={m} onDone={close} />}
            </li>
          ))}
        </ul>
      </Section>
      {me.is_admin && <BandForm settings={settings} />}
      <PasswordForm />
    </>
  )
}

function MemberForm({ member, onDone }: { member?: Member; onDone: () => void }) {
  const me = useMe()
  const { run, busy } = useRun()
  const [m, setM] = useState<Partial<Member>>(member ?? { name: '', email: '', is_admin: false, is_active: true })
  const set = (key: keyof Member) => (value: string) => setM({ ...m, [key]: value || null })

  const save = () =>
    run(async () => {
      const changes: Partial<Member> = {
        name: m.name, role: m.role, home_address: m.home_address, google_calendar_id: m.google_calendar_id, iban: m.iban,
        ...(me.is_admin && { email: m.email?.trim().toLowerCase(), is_admin: m.is_admin, is_active: m.is_active }),
      }
      if (m.home_address !== member?.home_address || (m.home_address && m.home_lat == null)) {
        let spot = null
        if (m.home_address) {
          try {
            spot = await geocode(m.home_address)
            if (!spot) toast.error('Saved, but this address was not found on the map.')
          } catch (e) {
            toast.error(`Saved, but without a map position. ${(e as Error).message}`)
          }
        }
        changes.home_lat = spot?.lat ?? null
        changes.home_lng = spot?.lng ?? null
      }
      await (member ? db.update<Member>('members', member.id, changes) : db.insert<Member>('members', changes))
    }, 'Member saved')

  return (
    <form className="my-3 grid gap-4 rounded-lg bg-bear-bg p-4 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault()
      if (await save()) onDone()
    }}>
      <Field label="Name" required value={m.name ?? ''} onChange={(v) => setM({ ...m, name: v })} />
      <Field label="Email (used to log in)" type="email" required disabled={!me.is_admin} value={m.email ?? ''} onChange={(v) => setM({ ...m, email: v })} />
      <Field label="Plays" placeholder="Vocals / acoustic guitar" value={m.role ?? ''} onChange={set('role')} />
      <Field label="Home address" hint="Used to calculate travel" value={m.home_address ?? ''} onChange={set('home_address')} />
      <Field label="Google Calendar ID" placeholder="name@gmail.com" hint="Usually the Gmail address. Must be shared with the booking manager." value={m.google_calendar_id ?? ''} onChange={set('google_calendar_id')} />
      <Field label="IBAN" value={m.iban ?? ''} onChange={set('iban')} />
      {me.is_admin && member?.id !== me.id && (
        <div className="flex gap-6 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={m.is_admin} onChange={(e) => setM({ ...m, is_admin: e.target.checked })} /> Admin</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={m.is_active} onChange={(e) => setM({ ...m, is_active: e.target.checked })} /> Active in the band</label>
        </div>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>Save</button>
        <button type="button" className="btn-plain" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

function BandForm({ settings }: { settings: BandSettings }) {
  const { run, busy } = useRun()
  const [s, setS] = useState(settings)
  return (
    <Section title="Band defaults">
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => {
        e.preventDefault()
        const { band_name, default_km_rate, default_band_cut_pct, gmail_query } = s
        run(() => db.update<BandSettings>('band_settings', 1, { band_name, default_km_rate, default_band_cut_pct, gmail_query }), 'Saved')
      }}>
        <Field label="Band name" required value={s.band_name} onChange={(v) => setS({ ...s, band_name: v })} />
        <NumberField label="Travel per km (€)" value={s.default_km_rate} empty={0} onNumber={(v) => setS({ ...s, default_km_rate: v })} />
        <NumberField label="Band pot (%)" max="100" value={s.default_band_cut_pct} empty={0} onNumber={(v) => setS({ ...s, default_band_cut_pct: v })} />
        <Field label="Gmail search for gig requests" required className="sm:col-span-3" hint='Works like the Gmail search box, e.g. "subject:(gig OR booking OR optreden) is:unread"'
          value={s.gmail_query} onChange={(v) => setS({ ...s, gmail_query: v })} />
        <p className="text-sm text-bear-muted sm:col-span-3">New rates apply to new gigs. Existing gigs keep their own.</p>
        <div><button className="btn-primary" disabled={busy}>Save</button></div>
      </form>
    </Section>
  )
}

function PasswordForm() {
  const { run, busy } = useRun()
  const [password, setPassword] = useState('')
  return (
    <Section title="Your password">
      <form className="flex items-end gap-2" onSubmit={async (e) => {
        e.preventDefault()
        const ok = await run(async () => {
          const { error } = await supabase.auth.updateUser({ password })
          if (error) throw error
        }, 'Password saved')
        if (ok) setPassword('')
      }}>
        <Field label="New password (optional, login links keep working)" type="password" required autoComplete="new-password" className="flex-1" value={password} onChange={setPassword} />
        <button className="btn-plain" disabled={busy}>Set</button>
      </form>
    </Section>
  )
}
