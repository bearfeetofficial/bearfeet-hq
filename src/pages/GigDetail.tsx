import { useState } from 'react'
import { Route as RouteIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Comments } from '../components/Comments'
import { SetlistPicker } from '../components/SetlistPicker'
import { Category, Empty, Field, Loading, MapLink, NumberField, PageHeader, Section, Select, TextArea } from '../components/ui'
import { useMembers, useRows, useRun } from '../lib/hooks'
import { markScanned } from '../lib/inquiries'
import { db } from '../lib/supabase'
import { fillTravel } from '../lib/travel'
import type { Gig, GigPayout, Member, Setlist } from '../lib/types'
import { euro, longDate, mapUrl, MOVE_BACK, time, timeRange } from '../utils/format'
import { emptyPayoutRow, payoutRows, type PayoutRow } from '../utils/payoutRows'

export default function GigDetail() {
  const { id } = useParams()
  const gigs = useRows<Gig>('gigs', { id: id! })
  const payouts = useRows<GigPayout>('gig_payouts', { gig_id: id! })
  const members = useMembers()
  const [version, setVersion] = useState(0) // bump to reload the form from the database
  if (gigs.isPending || payouts.isPending || members.isPending) return <Loading />
  const gig = gigs.data?.[0]
  if (!gig || !payouts.data || !members.data) return <Empty>This gig doesn't exist (anymore).</Empty>
  return <GigEditor key={`${id}-${version}`} gig={gig} payouts={payouts.data} members={members.data} reload={() => setVersion((v) => v + 1)} />
}

function GigEditor({ gig, payouts, members, reload }: { gig: Gig; payouts: GigPayout[]; members: Member[]; reload: () => void }) {
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const setlists = useRows<Setlist>('setlists', {}, 'title').data ?? []
  const [g, setG] = useState(gig)
  const [players, setPlayers] = useState<PayoutRow[]>(() => [
    ...payouts,
    ...members.filter((m) => m.is_active && !m.is_substitute && !payouts.some((p) => p.member_id === m.id)).map((m) => emptyPayoutRow(gig.id, m.id)),
  ])
  const money = payoutRows(g, players, members)
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? '?'
  // Anyone not on the list yet: a substitute, or someone who is no longer active
  const otherSubs = members.filter((m) => !players.some((p) => p.member_id === m.id))

  const set = (key: keyof Gig) => (value: string) => setG({ ...g, [key]: value || null })
  const setPlayer = (memberId: string, changes: Partial<PayoutRow>) =>
    setPlayers(players.map((p) => (p.member_id === memberId ? { ...p, ...changes } : p)))

  async function save() {
    // A new address makes the old map position wrong; it is looked up again with the kilometers
    const moved = g.venue_address !== gig.venue_address
    const { id, ...changes } = g
    await db.update<Gig>('gigs', id, { ...changes, ...(moved && { venue_lat: null, venue_lng: null }) })
    await db.upsert<GigPayout>('gig_payouts', money.rows, 'gig_id,member_id')
  }
  async function calculateKm() {
    const ok = await run(async () => {
      await save()
      const { place, problems } = await fillTravel(g.id)
      problems.forEach((p) => toast(p, { icon: '🚗', duration: 12000 }))
      if (place && !problems.length) toast.success(`Kilometers calculated to ${place}`, { duration: 6000 })
    })
    if (ok) reload()
  }
  const playing = money.rows.filter((p) => p.is_playing)
  const unpaid = playing.filter((p) => !p.is_paid).length
  const payoutHint = [euro(g.gross_fee), `${playing.length} playing`, g.status === 'completed' && unpaid > 0 && `${unpaid} not paid`].filter(Boolean).join(' · ')
  const timesHint = [g.load_in_time && `Load-in ${time(g.load_in_time)}`, g.soundcheck_time && `Soundcheck ${time(g.soundcheck_time)}`, g.doors_time && `Doors ${time(g.doors_time)}`,
    (g.set_start_time || g.set_end_time) && `Set ${timeRange(g.set_start_time, g.set_end_time)}`].filter(Boolean).join(' · ')
  const times: [keyof Gig, string][] = [
    ['load_in_time', 'Load-in'], ['soundcheck_time', 'Soundcheck'], ['doors_time', 'Doors'], ['set_start_time', 'Set starts'], ['set_end_time', 'Set ends'],
  ]

  return (
    <>
    <form onSubmit={(e) => {
      e.preventDefault()
      run(save, 'Gig saved')
    }}>
      <PageHeader title={gig.title} back={{ to: '/gigs', label: 'Gigs' }}>
        <button className="btn-primary" disabled={busy}>Save</button>
      </PageHeader>
      <div className="card mb-5 space-y-1">
        <p className="font-medium">{longDate(g.gig_date)}{timeRange(g.set_start_time, g.set_end_time) && ` · ${timeRange(g.set_start_time, g.set_end_time)}`}</p>
        <p>{g.venue_name}</p>
        <MapLink address={gig.venue_address} />
        {(g.contact_name || g.contact_phone || g.contact_email) && (
          <p className="flex flex-wrap gap-x-3 text-sm">
            {g.contact_name && <span>{g.contact_name}</span>}
            {g.contact_phone && <a className="link" href={`tel:${g.contact_phone}`}>{g.contact_phone}</a>}
            {g.contact_email && <a className="link break-all" href={`mailto:${g.contact_email}`}>{g.contact_email}</a>}
          </p>
        )}
        {gig.booker_id && <p><Link className="link text-sm" to={`/bookers/${gig.booker_id}`}>Booker profile and history</Link></p>}
      </div>

      <Section title="Who's playing?" action={<span className="text-sm text-bear-muted">{playing.length} playing</span>}>
        <ul className="divide-y divide-bear-border">
          {money.rows.map((p) => (
            <li key={p.member_id}>
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" className="size-5 accent-bear-amber" checked={p.is_playing} onChange={(e) => setPlayer(p.member_id, { is_playing: e.target.checked })} />
                <span className={p.is_playing ? '' : 'text-bear-muted'}>{nameOf(p.member_id)}{!p.is_playing && ' (not playing)'}</span>
              </label>
            </li>
          ))}
        </ul>
        {otherSubs.length > 0 && (
          <div className="mt-3 max-w-xs">
            <Select label="Add someone" value="" onChange={(memberId) => setPlayers([...players, emptyPayoutRow(g.id, memberId)])}>
              <option value="" disabled>Choose…</option>
              {otherSubs.map((m) => <option key={m.id} value={m.id}>{[m.name, m.role, m.is_substitute && 'substitute'].filter(Boolean).join(', ')}</option>)}
            </Select>
          </div>
        )}
        <p className="mt-3 text-xs text-bear-muted">Save to keep changes. Bandmates only see the gig in their calendar when they're playing.</p>
      </Section>

      <Category title="Times" hint={timesHint || 'Not filled in yet'}>
      <Section title="Timings">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {times.map(([key, label]) => <Field key={key} label={label} type="time" value={g[key] as string | null} onChange={set(key)} />)}
        </div>
      </Section>
      </Category>

      <Category title="Details" hint="Title, date, status, venue, contact, logistics">
      <Section title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" required value={g.title} onChange={(v) => setG({ ...g, title: v })} />
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date" type="date" required value={g.gig_date} onChange={(v) => setG({ ...g, gig_date: v })} />
            <Select label="Status" value={g.status} onChange={(v) => setG({ ...g, status: v as Gig['status'] })}>
              <option value="confirmed">Confirmed</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
          <Field label="Venue" required value={g.venue_name} onChange={(v) => setG({ ...g, venue_name: v })} />
          <Field label="Venue address" value={g.venue_address} onChange={set('venue_address')} />
          <Field label="Contact" value={g.contact_name} onChange={set('contact_name')} />
          <Field label="Contact phone" type="tel" value={g.contact_phone} onChange={set('contact_phone')} />
          <Field label="Contact email" type="email" value={g.contact_email} onChange={set('contact_email')} />
        </div>
        <div className="mt-4">
          <TextArea label="Logistics" value={g.logistics_notes} onChange={set('logistics_notes')} placeholder="Parking, PA, food, who brings what…" />
        </div>
      </Section>
      </Category>

      <Category title="Setlist" hint={setlists.find((l) => l.id === g.setlist_id)?.title ?? 'No setlist yet'}>
      <Section title="Setlist">
        <SetlistPicker value={g.setlist_id} onChange={(setlist_id) => setG({ ...g, setlist_id })} />
      </Section>
      </Category>

      <Category title="Payout" hint={payoutHint}>
      <Section title="Payout" action={
        <button type="button" className="btn-plain" disabled={busy} onClick={calculateKm}><RouteIcon size={16} aria-hidden /> Calculate km</button>
      }>
        {gig.venue_lat != null && gig.venue_lng != null && (
          <p className="-mt-2 mb-4 text-sm"><a className="link" href={mapUrl(`${gig.venue_lat},${gig.venue_lng}`)} target="_blank" rel="noreferrer">See the place used for the kilometers</a></p>
        )}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <NumberField label="Fee (€)" value={g.gross_fee} empty={0} onNumber={(gross_fee) => setG({ ...g, gross_fee })} />
          <NumberField label="Per km (€)" value={g.km_rate} empty={0} onNumber={(km_rate) => setG({ ...g, km_rate })} />
          <NumberField label="Band pot (%)" max="100" value={g.band_cut_pct} empty={0} onNumber={(band_cut_pct) => setG({ ...g, band_cut_pct })} />
          <NumberField label="Expenses (€)" value={g.extra_expenses} empty={0} onNumber={(extra_expenses) => setG({ ...g, extra_expenses })} />
        </div>
        {g.extra_expenses > 0 && (
          <div className="mt-4"><Field label="What were the expenses for?" value={g.extra_expenses_note} onChange={set('extra_expenses_note')} /></div>
        )}

        <ul className="my-5 divide-y divide-bear-border border-y border-bear-border">
          {money.rows.filter((p) => p.is_playing).map((p) => {
            const name = nameOf(p.member_id)
            return (
              <li key={p.member_id} className="py-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-h-10 items-center font-medium">{name}</span>
                  {p.is_playing && (
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">{euro(p.total_payout)}</p>
                      <p className="text-xs text-bear-muted tabular-nums">{euro(p.equal_pot_share)} + {euro(p.travel_compensation)} travel</p>
                    </div>
                  )}
                </div>
                {p.is_playing && (
                  <div className="mt-2 grid grid-cols-2 items-end gap-3 sm:grid-cols-[8rem_1fr_auto]">
                    {p.carpool_with_member_id ? (
                      <p className="self-center text-sm text-bear-muted">No km, gets a ride</p>
                    ) : (
                      <NumberField label={p.km_manually_overridden ? 'Round trip km (by hand)' : 'Round trip km'} value={p.round_trip_km} empty={0}
                        onNumber={(round_trip_km) => setPlayer(p.member_id, { round_trip_km, km_manually_overridden: true })} />
                    )}
                    <Select label="Travels" value={p.carpool_with_member_id ?? ''} onChange={(v) => setPlayer(p.member_id, { carpool_with_member_id: v || null })}>
                      <option value="">Drives</option>
                      {money.rows.filter((o) => o.member_id !== p.member_id && (o.is_playing || o.member_id === p.carpool_with_member_id)).map((o) => (
                        <option key={o.member_id} value={o.member_id}>Rides with {nameOf(o.member_id)}</option>
                      ))}
                    </Select>
                    <div className="col-span-2 flex min-h-10 items-center gap-4 text-sm sm:col-span-1">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="size-5 accent-bear-green" checked={p.is_paid} onChange={(e) => setPlayer(p.member_id, { is_paid: e.target.checked })} /> Paid
                      </label>
                      {p.km_manually_overridden && !p.carpool_with_member_id && (
                        <button type="button" className="link" onClick={() => setPlayer(p.member_id, { km_manually_overridden: false })}>Use route km</button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>

        {money.warnings.map((w) => <p key={w} role="alert" className="mb-3 text-sm text-bear-gold">{w}</p>)}
        <dl className="ml-auto grid max-w-xs grid-cols-2 gap-y-1 text-sm tabular-nums [&_dd]:text-right [&_dt]:text-bear-muted">
          <dt>Fee</dt><dd>{euro(g.gross_fee)}</dd>
          {money.bandCutAmount > 0 && <><dt>Band pot</dt><dd>−{euro(money.bandCutAmount)}</dd></>}
          {g.extra_expenses > 0 && <><dt>Expenses</dt><dd>−{euro(g.extra_expenses)}</dd></>}
          <dt>Travel</dt><dd>−{euro(money.totalTravel)}</dd>
          <dt>Left to split</dt><dd className="font-semibold">{euro(money.remainingPot)}</dd>
        </dl>
      </Section>
      </Category>

      <div className="flex flex-wrap justify-between gap-2">
        <button className="btn-primary" disabled={busy}>Save</button>
        {gig.inquiry_id && (
          <button type="button" className="btn-plain sm:ml-auto" disabled={busy} onClick={async () => {
            if (window.confirm(MOVE_BACK) && (await run(() => db.rpc('reopen_inquiry', { p_inquiry_id: gig.inquiry_id }), 'Moved back to requests'))) navigate(`/inquiries/${gig.inquiry_id}`)
          }}>Move back to requests</button>
        )}
        <button type="button" className="btn-danger" disabled={busy} onClick={async () => {
          if (window.confirm(`Delete "${gig.title}" and its payouts? This can't be undone.`) && (await run(async () => {
            if (gig.calendar_event_id) await markScanned([gig.calendar_event_id], 'calendar_skip') // came from Google: Google keeps it, don't offer it again
            await db.remove('gigs', gig.id)
          }, 'Gig deleted'))) navigate('/gigs')
        }}>Delete gig</button>
      </div>
    </form>
    <div className="mt-8"><Comments gigId={gig.id} /></div>
    </>
  )
}
