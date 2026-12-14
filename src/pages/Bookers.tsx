import { useEffect, useState } from 'react'
import { Plus, Sparkles } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { KindBadge } from '../components/inquiry'
import { Badge, Empty, Loading, PageHeader, RowLink, Select } from '../components/ui'
import { connectGoogle, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useRows, useRun } from '../lib/hooks'
import { findKinds, KINDS_AT_ONCE } from '../lib/pastGigs'
import type { Booker, Gig } from '../lib/types'
import { bookerHistory, isOneOff, notPlayedYet, worthContacting } from '../utils/bookers'
import { BOOKER_KINDS, euro, shortDate, today } from '../utils/format'

export default function Bookers() {
  const bookers = useRows<Booker>('bookers', {}, 'name')
  const gigs = useRows<Gig>('gigs', {}, 'gig_date')
  const [view, setView] = useState<'all' | 'contact' | 'new'>('all')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [tried, setTried] = useState<string[]>([]) // asked already, also when the emails didn't tell
  const { run, busy } = useRun()
  useEffect(() => {
    if (isGoogleConfigured) preloadGoogle().catch(() => {}) // reported when the button is used
  }, [])
  if (bookers.isPending || gigs.isPending) return <Loading />
  if (!bookers.data || !gigs.data) return <Empty>The bookers could not be loaded.</Empty>

  const allGigs = gigs.data
  const list = view === 'all' ? bookers.data : view === 'new' ? notPlayedYet(bookers.data, allGigs) : worthContacting(bookers.data, allGigs, today())
  const shown = list.filter((b) => (!kind || (b.kind ?? 'none') === kind) && [b.name, b.organization, b.email, b.address, b.notes].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const unsorted = isGoogleConfigured ? bookers.data.filter((b) => b.email && !b.kind && !tried.includes(b.id)) : []
  const sortOut = () =>
    run(async () => {
      await connectGoogle()
      const batch = unsorted.slice(0, KINDS_AT_ONCE)
      const { sorted, aiError } = await findKinds(batch)
      if (aiError) throw new Error(`${sorted} sorted, then it stopped. ${aiError}`)
      setTried([...tried, ...batch.map((b) => b.id)])
      toast.success(`${sorted} of ${batch.length} sorted${sorted < batch.length ? ". The emails don't tell for the others." : ''}`)
    })
  const tab = (v: typeof view, label: string) => (
    <button className={`btn ${view === v ? 'bg-bear-bg4' : 'text-bear-muted'}`} aria-pressed={view === v} onClick={() => {
      setView(v)
      if (v !== 'all' && isOneOff(kind)) setKind('')
    }}>{label}</button>
  )
  return (
    <>
      <PageHeader title="Bookers"><Link className="btn-plain" to="/bookers/add"><Plus size={18} aria-hidden /> Add bookers</Link></PageHeader>
      <div className="mb-4 flex flex-wrap gap-1">{tab('all', 'All')}{tab('contact', 'Contact again')}{tab('new', 'Not played yet')}</div>
      {view === 'contact' && <p className="mb-4 text-sm text-bear-muted">You played for them before and have nothing planned now. Longest ago first. Weddings and private parties are left out.</p>}
      {view === 'new' && <p className="mb-4 text-sm text-bear-muted">No gig with them so far. The ones you never contacted come first. Weddings and private parties are left out.</p>}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Select label="Kind of gig" value={kind} onChange={setKind}>
            <option value="">All kinds</option>
            {Object.entries(BOOKER_KINDS).filter(([k]) => view === 'all' || !isOneOff(k)).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            <option value="none">Not sorted yet</option>
          </Select>
        </div>
        {unsorted.length > 0 && <button className="btn-plain" disabled={busy} onClick={sortOut}><Sparkles size={16} aria-hidden /> {busy ? 'Reading emails…' : `Find the kind for ${Math.min(unsorted.length, KINDS_AT_ONCE)} bookers`}</button>}
      </div>
      {unsorted.length > 0 && <p className="mb-4 text-sm text-bear-muted">{unsorted.length} {unsorted.length === 1 ? 'booker has' : 'bookers have'} no kind yet. The button lets the AI read your latest emails with them.</p>}
      <input className="input mb-4" type="search" aria-label="Search bookers" placeholder="Search name, organization or notes" value={search} onChange={(e) => setSearch(e.target.value)} />
      {shown.length === 0 && (
        <Empty>
          {search || kind ? 'Nobody found.' : view === 'contact' ? 'Nobody to contact yet. People appear here after you have played for them.' : view === 'new' ? 'Nobody here. Import your contact list with Add bookers.' : 'No bookers yet. They are added by themselves from gig requests, and you can import a list with Add bookers.'}
        </Empty>
      )}
      <div className="grid gap-2">
        {shown.map((b) => {
          const h = bookerHistory(b, allGigs, today())
          return (
            <RowLink key={b.id} to={`/bookers/${b.id}`} title={[...new Set([b.name, b.organization])].filter(Boolean).join(' · ')}
              subtitle={[
                h.played.length ? `${h.played.length} gig${h.played.length > 1 ? 's' : ''}, last ${shortDate(h.played[0].gig_date)}` : 'No gigs played yet',
                h.played.length === 0 && b.last_contacted_at && `contacted ${shortDate(b.last_contacted_at)}`,
                h.played.length === 0 && b.address,
                h.averageFee && `average ${euro(h.averageFee)}`,
              ].filter(Boolean).join(' · ')}>
              <KindBadge kind={b.kind} />
              {b.no_contact ? <Badge tone="grey">Don't contact</Badge> : h.upcoming.length > 0 && <Badge tone="green">Gig planned</Badge>}
            </RowLink>
          )
        })}
      </div>
    </>
  )
}
