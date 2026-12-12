import { useState } from 'react'
import { Badge, Empty, Loading, PageHeader, RowLink } from '../components/ui'
import { useRows } from '../lib/hooks'
import type { Booker, Gig } from '../lib/types'
import { bookerHistory, worthContacting } from '../utils/bookers'
import { euro, shortDate, today } from '../utils/format'

export default function Bookers() {
  const bookers = useRows<Booker>('bookers', {}, 'name')
  const gigs = useRows<Gig>('gigs', {}, 'gig_date')
  const [view, setView] = useState<'all' | 'contact'>('all')
  const [search, setSearch] = useState('')
  if (bookers.isPending || gigs.isPending) return <Loading />
  if (!bookers.data || !gigs.data) return <Empty>The bookers could not be loaded.</Empty>

  const allGigs = gigs.data
  const list = view === 'all' ? bookers.data : worthContacting(bookers.data, allGigs, today())
  const shown = list.filter((b) => [b.name, b.organization, b.email, b.notes].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const tab = (v: typeof view, label: string) => (
    <button className={`btn ${view === v ? 'bg-bear-bg4' : 'text-bear-muted'}`} aria-pressed={view === v} onClick={() => setView(v)}>{label}</button>
  )
  return (
    <>
      <PageHeader title="Bookers">{tab('all', 'All')}{tab('contact', 'Contact again')}</PageHeader>
      {view === 'contact' && <p className="mb-4 text-sm text-bear-muted">You played for them before and have nothing planned now. Longest ago first.</p>}
      <input className="input mb-4" type="search" aria-label="Search bookers" placeholder="Search name, organization or notes" value={search} onChange={(e) => setSearch(e.target.value)} />
      {shown.length === 0 && (
        <Empty>
          {search ? 'Nobody found.' : view === 'contact' ? 'Nobody to contact yet. People appear here after you have played for them.' : 'No bookers yet. They are added by themselves from gig requests, and from gigs with a contact email.'}
        </Empty>
      )}
      <div className="grid gap-2">
        {shown.map((b) => {
          const h = bookerHistory(b, allGigs, today())
          return (
            <RowLink key={b.id} to={`/bookers/${b.id}`} title={[b.name, b.organization].filter(Boolean).join(' · ')}
              subtitle={[
                h.played.length ? `${h.played.length} gig${h.played.length > 1 ? 's' : ''}, last ${shortDate(h.played[0].gig_date)}` : 'No gigs played yet',
                h.averageFee && `average ${euro(h.averageFee)}`,
              ].filter(Boolean).join(' · ')}>
              {b.no_contact ? <Badge tone="grey">Don't contact</Badge> : h.upcoming.length > 0 && <Badge tone="green">Gig planned</Badge>}
            </RowLink>
          )
        })}
      </div>
    </>
  )
}
