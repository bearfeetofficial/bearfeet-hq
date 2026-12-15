import { useState } from 'react'
import { FileUp, LogOut, Moon, Plus, Sun, SunMoon } from 'lucide-react'
import toast from 'react-hot-toast'
import { AppVersion } from '../components/AppVersion'
import { BandCalendar } from '../components/BandCalendar'
import { BusyTimes } from '../components/BusyTimes'
import { Badge, Category, Field, Loading, NumberField, PageHeader, Section, TextArea } from '../components/ui'
import { useMe } from '../lib/auth'
import { useColors, useMembers, useRows, useRun, useSettings } from '../lib/hooks'
import { db, supabase } from '../lib/supabase'
import { isGoogleConfigured } from '../lib/googleAuth'
import { geocode } from '../lib/travel'
import { setTheme, themeChoice, type ThemeChoice } from '../lib/theme'
import { COLOR_LABELS, DEFAULT_COLORS, tint, type ColorKind, type Colors } from '../utils/colors'
import type { BusyTime } from '../utils/availability'
import type { BandSettings, Member, MemberBusy, WeddingFile } from '../lib/types'

export default function Settings() {
  const me = useMe()
  const members = useMembers()
  const settings = useSettings()
  const [open, setOpen] = useState<string | null>(null) // member id, or 'new'
  if (members.isPending || (me.is_admin && !settings)) return <Loading />
  const close = () => setOpen(null)
  return (
    <>
      <PageHeader title="Settings">
        <button className="btn-plain" onClick={() => supabase.auth.signOut()}><LogOut size={16} aria-hidden /> Log out</button>
      </PageHeader>
      <Category title="You" hint="Busy times, light or dark, password">
        <BusyForm />
        <Section title="Light or dark"><ThemeSwitch /></Section>
        <PasswordForm />
      </Category>
      <Category title="Band" hint={me.is_admin ? 'Members, band name, travel and pot' : 'Members and your own details'}>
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
                    {m.is_essential && <Badge tone="red">Essential</Badge>}
                    {m.is_substitute && <Badge tone="blue">Substitute</Badge>}
                    {m.plays_weddings && <Badge tone="grey">Weddings</Badge>}
                    {!m.is_active && <Badge tone="grey">Inactive</Badge>}
                  </p>
                  <p className="truncate text-sm text-bear-muted">{[m.role, m.email].filter(Boolean).join(' · ')}</p>
                  {!m.home_address && <p className="text-sm text-bear-gold">No home address, so no automatic kilometers</p>}
                </div>
                {(me.is_admin || m.id === me.id) && open !== m.id && <button className="link text-sm" onClick={() => setOpen(m.id)} aria-label={`Edit ${m.name}`}>Edit</button>}
              </div>
              {open === m.id && <MemberForm member={m} onDone={close} />}
            </li>
          ))}
        </ul>
      </Section>
      {settings && <BandForm settings={settings} />}
      </Category>
      {me.is_admin && settings && (
        <Category title="Emails and replies" hint="Which emails, AI facts, standard replies">
          <ReplyForm settings={settings} />
          <WeddingFileForm />
        </Category>
      )}
      {me.is_admin && isGoogleConfigured && (
        <Category title="Band calendar in Google" hint="Put gigs and rehearsals in the band's Google Calendar">
          <BandCalendar />
        </Category>
      )}
      {me.is_admin && (
        <Category title="Songs" hint="Colors for songs and setlists">
          <ColorForm />
        </Category>
      )}
      <AppVersion />
    </>
  )
}

function MemberForm({ member, onDone }: { member?: Member; onDone: () => void }) {
  const me = useMe()
  const { run, busy } = useRun()
  const [m, setM] = useState<Partial<Member>>(member ?? { name: '', email: '', is_admin: false, is_active: true, is_essential: false, is_substitute: false, plays_weddings: false })
  const set = (key: keyof Member) => (value: string) => setM({ ...m, [key]: value || null })

  const save = () =>
    run(async () => {
      const changes: Partial<Member> = {
        name: m.name, role: m.role, home_address: m.home_address, google_calendar_id: m.google_calendar_id, iban: m.iban,
        ...(me.is_admin && { email: m.email?.trim().toLowerCase(), is_admin: m.is_admin, is_active: m.is_active, is_essential: m.is_essential, is_substitute: m.is_substitute, plays_weddings: m.plays_weddings }),
      }
      if (m.home_address !== member?.home_address || (m.home_address && m.home_lat == null)) {
        let spot = null
        if (m.home_address) {
          try {
            spot = await geocode(m.home_address)
            if (!spot) toast.error('Saved, but this address was not found on the map.')
            else if (!spot.sure) toast(`Please check: the map found "${spot.label}" for this address.`, { icon: '🚗', duration: 12000 })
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
      <Field label="Google Calendar ID" placeholder="name@gmail.com" hint="Usually the Gmail address. Must be shared with the band's Gmail account: choose to share only free/busy, and it can't see what you are doing." value={m.google_calendar_id ?? ''} onChange={set('google_calendar_id')} />
      <Field label="IBAN" value={m.iban ?? ''} onChange={set('iban')} />
      {me.is_admin && member?.id !== me.id && (
        <div className="flex gap-6 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={m.is_admin} disabled={m.is_substitute} onChange={(e) => setM({ ...m, is_admin: e.target.checked })} /> Admin</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={m.is_active} onChange={(e) => setM({ ...m, is_active: e.target.checked })} /> Active in the band</label>
        </div>
      )}
      {me.is_admin && (
        <div className="grid gap-3 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={m.is_essential} onChange={(e) => setM({ ...m, is_essential: e.target.checked, is_substitute: false })} /> Essential: no gig without this person</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={m.plays_weddings} disabled={m.is_substitute} onChange={(e) => setM({ ...m, plays_weddings: e.target.checked })} /> Plays wedding ceremonies: only the people with this tick are asked for those</label>
          {member?.id !== me.id && (
            <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-bear-amber" checked={m.is_substitute} onChange={(e) => setM({ ...m, is_substitute: e.target.checked, is_essential: false, plays_weddings: false, ...(e.target.checked && { is_admin: false }) })} /> Substitute: only asked when needed, can't log in</label>
          )}
        </div>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>Save</button>
        <button type="button" className="btn-plain" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

function BusyForm() {
  const me = useMe()
  const rows = useRows<MemberBusy>('member_busy', { member_id: me.id })
  const { run, busy } = useRun()
  const [changed, setChanged] = useState<BusyTime[] | null>(null)
  if (rows.isPending) return null
  const times = changed ?? rows.data?.[0]?.times ?? []
  return (
    <Section title="When you can't rehearse">
      <form onSubmit={async (e) => {
        e.preventDefault()
        if (await run(() => db.upsert<MemberBusy>('member_busy', [{ member_id: me.id, times: times.filter((t) => t.days.length) }], 'member_id'), 'Saved')) setChanged(null)
      }}>
        <p className="mb-4 text-sm text-bear-muted">Times that come back every week, such as work. The app uses them to find a day to rehearse. It tells the admin only whether you can, never why not.</p>
        <BusyTimes value={times} onChange={setChanged} />
        {changed && <button className="btn-primary mt-3" disabled={busy}>Save</button>}
      </form>
    </Section>
  )
}

function BandForm({ settings }: { settings: BandSettings }) {
  const { run, busy } = useRun()
  const [s, setS] = useState(settings)
  return (
    <Section title="Band defaults">
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => {
        e.preventDefault()
        const { band_name, default_km_rate, default_band_cut_pct, min_players } = s
        run(() => db.update<BandSettings>('band_settings', 1, { band_name, default_km_rate, default_band_cut_pct, min_players }), 'Saved')
      }}>
        <Field label="Band name" required value={s.band_name} onChange={(v) => setS({ ...s, band_name: v })} />
        <NumberField label="Travel per km (€)" value={s.default_km_rate} empty={0} onNumber={(v) => setS({ ...s, default_km_rate: v })} />
        <NumberField label="Band pot (%)" max="100" value={s.default_band_cut_pct} empty={0} onNumber={(v) => setS({ ...s, default_band_cut_pct: v })} />
        <NumberField label="Fewest players for a gig" step="1" min="1" value={s.min_players} empty={1} onNumber={(v) => setS({ ...s, min_players: v })} />
        <p className="text-sm text-bear-muted sm:col-span-3">New rates apply to new gigs. Existing gigs keep their own.</p>
        <div><button className="btn-primary" disabled={busy}>Save</button></div>
      </form>
    </Section>
  )
}

function ReplyForm({ settings }: { settings: BandSettings }) {
  const { run, busy } = useRun()
  const [s, setS] = useState(settings)
  return (
    <Section title="Emails and replies">
      <form className="grid gap-4" onSubmit={(e) => {
        e.preventDefault()
        const { gmail_query, reply_notes, wedding_reply, event_reply } = s
        run(() => db.update<BandSettings>('band_settings', 1, { gmail_query, reply_notes, wedding_reply, event_reply }), 'Saved')
      }}>
        <Field label="Which emails to look through" required hint="Works like the Gmail search box. The app picks out possible gig requests in your browser, and only those go to the AI."
          value={s.gmail_query} onChange={(v) => setS({ ...s, gmail_query: v })} />
        <div>
          <TextArea label="What the AI may tell organizers about the band" rows={5} value={s.reply_notes} onChange={(v) => setS({ ...s, reply_notes: v || null })}
            placeholder={'Acoustic folk, 2 sets of 45 minutes.\nWe bring our own PA for up to 100 people.\nWe need parking close to the entrance and a warm meal.'} />
          <p className="mt-1 text-xs text-bear-muted">The AI only uses facts from here, the request and the email.</p>
        </div>
        <TextArea label="Your standard first reply to wedding requests" rows={10} value={s.wedding_reply} onChange={(v) => setS({ ...s, wedding_reply: v || null })}
          placeholder={'Dag {name},\n\nProficiat met jullie trouwplannen! …'} />
        <div>
          <TextArea label="Your standard first reply to other requests" rows={10} value={s.event_reply} onChange={(v) => setS({ ...s, event_reply: v || null })}
            placeholder={'Dag {name},\n\nBedankt voor je aanvraag! We vragen na wie er op {date} kan spelen …'} />
          <p className="mt-1 text-xs text-bear-muted">In both: write {'{name}'} and {'{date}'} where their name and the date belong.</p>
        </div>
        <div><button className="btn-primary" disabled={busy}>Save</button></div>
      </form>
    </Section>
  )
}

function WeddingFileForm() {
  const { run, busy } = useRun()
  const files = useRows<WeddingFile>('wedding_file', {}, undefined, 'id,name')
  const name = files.data?.[0]?.name
  const save = (file?: File) => file && run(async () => {
    if (file.size > 2_000_000) throw new Error('This file is too big. Keep it under 2 MB, for example as a PDF.')
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error('This file could not be read'))
      reader.readAsDataURL(file)
    })
    await db.upsert<WeddingFile>('wedding_file', [{ id: 1, name: file.name, mime: file.type || 'application/octet-stream', data: url.slice(url.indexOf(',') + 1) }], 'id')
  }, 'Song list saved')
  return (
    <Section title="Song list for weddings">
      <p className="mb-4 text-sm text-bear-muted">{name ? <>Goes with your wedding replies: <span className="text-bear-text">{name}</span></> : 'Add a file, such as a PDF, to attach it to your wedding replies.'}</p>
      <div className="flex flex-wrap gap-2">
        <label className="btn-plain cursor-pointer focus-within:ring-2 focus-within:ring-bear-amber">
          <FileUp size={16} aria-hidden /> {name ? 'Replace' : 'Choose a file'}
          <input type="file" className="sr-only" disabled={busy} onChange={(e) => {
            save(e.target.files?.[0])
            e.target.value = ''
          }} />
        </label>
        {name && <button className="btn-plain" disabled={busy} onClick={() => run(() => db.remove('wedding_file', '1'), 'Removed')}>Remove</button>}
      </div>
    </Section>
  )
}

function ColorForm() {
  const saved = useColors()
  const { run, busy } = useRun()
  const [changes, setChanges] = useState<Partial<Colors>>({})
  const colors = { ...saved, ...changes }
  const kinds = Object.keys(COLOR_LABELS) as ColorKind[]
  return (
    <Section title="Colors for songs and setlists">
      <form onSubmit={async (e) => {
        e.preventDefault()
        if (await run(() => db.upsert('song_colors', kinds.map((kind) => ({ kind, color: colors[kind] })), 'kind'), 'Colors saved')) setChanges({})
      }}>
        <div className="grid gap-2 sm:grid-cols-3">
          {kinds.map((kind) => (
            <label key={kind} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm" style={tint(colors[kind])}>
              {COLOR_LABELS[kind]}
              <input type="color" className="h-9 w-12 shrink-0 cursor-pointer rounded bg-transparent" value={colors[kind]} onChange={(e) => setChanges({ ...changes, [kind]: e.target.value })} />
            </label>
          ))}
        </div>
        <p className="mt-3 text-sm text-bear-muted">Notes are the lines in a setlist that aren't songs. Everyone in the band sees these colors.</p>
        <div className="mt-3 flex gap-2">
          <button className="btn-primary" disabled={busy || kinds.every((k) => colors[k] === saved[k])}>Save</button>
          {kinds.some((k) => colors[k] !== DEFAULT_COLORS[k]) && <button type="button" className="btn-plain" onClick={() => setChanges(DEFAULT_COLORS)}>Standard colors</button>}
        </div>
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

function ThemeSwitch() {
  const [choice, setChoice] = useState(themeChoice)
  const pick = (c: ThemeChoice) => {
    setTheme(c)
    setChoice(c)
  }
  const options: [ThemeChoice, string, typeof Sun][] = [['auto', 'Automatic', SunMoon], ['light', 'Light', Sun], ['dark', 'Dark', Moon]]
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Light or dark">
        {options.map(([c, label, Icon]) => (
          <button key={c} type="button" aria-pressed={choice === c} onClick={() => pick(c)}
            className={choice === c ? 'btn-primary' : 'btn-plain'}>
            <Icon size={16} aria-hidden /> {label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-bear-muted">Automatic follows your phone or computer. This is only for this device.</p>
    </>
  )
}
