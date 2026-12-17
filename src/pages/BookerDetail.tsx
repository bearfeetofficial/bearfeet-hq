import { useState } from 'react'
import { Copy, Mail, Phone } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNavigate, useParams } from 'react-router-dom'
import { BookerEmails } from '../components/BookerEmails'
import { InquiryBadge, KindBadge } from '../components/inquiry'
import { Badge, Empty, Field, Loading, PageHeader, RowLink, Section, Select, TextArea } from '../components/ui'
import { useRows, useRun, useSettings } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { Booker, Gig, Inquiry, InquiryMessage } from '../lib/types'
import { bookerHistory } from '../utils/bookers'
import { BOOKER_KINDS, euro, shortDate, today } from '../utils/format'
import { detectLanguage, type Language } from '../utils/language'
import { contactAgainText } from '../utils/messageTemplates'
import { requestWhen } from '../utils/openDates'

export default function BookerDetail() {
  const { id } = useParams()
  const bookers = useRows<Booker>('bookers', { id: id! })
  const gigs = useRows<Gig>('gigs', { booker_id: id! }, 'gig_date')
  const inquiries = useRows<Inquiry>('gig_inquiries', { booker_id: id! }, 'proposed_date')
  const messages = useRows<InquiryMessage>('inquiry_messages') // empty unless you are an admin
  const settings = useSettings()
  if (bookers.isPending || messages.isPending || gigs.isPending || inquiries.isPending || !settings) return <Loading />
  const booker = bookers.data?.[0]
  if (!booker || !gigs.data || !inquiries.data) return <Empty>This booker doesn't exist (anymore).</Empty>

  const history = bookerHistory(booker, gigs.data, today())
  const lastMessage = inquiries.data.flatMap((i) => messages.data?.find((m) => m.inquiry_id === i.id)?.body ?? []).at(-1)
  const total = history.played.reduce((sum, g) => sum + g.gross_fee, 0)
  const otherRequests = inquiries.data.filter((i) => i.status !== 'accepted').reverse()
  const gigRows = (items: Gig[]) => items.map((g) => (
    <RowLink key={g.id} to={`/gigs/${g.id}`} title={g.title} subtitle={[shortDate(g.gig_date), g.gross_fee > 0 && euro(g.gross_fee)].filter(Boolean).join(' · ')} />
  ))
  return (
    <>
      <PageHeader title={booker.name} back={{ to: '/bookers', label: 'Bookers' }}>
        <KindBadge kind={booker.kind} />
        {booker.no_contact && <Badge tone="grey">Don't contact</Badge>}
      </PageHeader>
      <dl className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 [&_dd]:mt-1 [&_dd]:font-semibold [&_dt]:text-sm [&_dt]:text-bear-muted">
        <div className="card"><dt>Gigs played</dt><dd>{history.played.length}</dd></div>
        <div className="card"><dt>Last contact</dt><dd>{history.lastContact ? shortDate(history.lastContact) : 'Not yet'}</dd></div>
        <div className="card"><dt>Average fee</dt><dd>{history.averageFee ? euro(history.averageFee) : 'Unknown'}</dd></div>
        <div className="card"><dt>Total played</dt><dd>{euro(total)}</dd></div>
      </dl>
      {!booker.no_contact && (
        <ContactAgain booker={booker} bandName={settings.band_name} lastGig={history.played[0]} knowsUs={gigs.data.length + inquiries.data.length > 0}
          detected={detectLanguage(lastMessage ?? null)} />
      )}
      <Section title="History">
        <div className="grid gap-2">
          {gigRows(history.upcoming)}
          {gigRows(history.played)}
          {otherRequests.map((i) => (
            <RowLink key={i.id} to={`/inquiries/${i.id}`} title={i.venue_name ?? i.subject ?? 'Gig request'} subtitle={requestWhen(i)}>
              <InquiryBadge status={i.status} />
            </RowLink>
          ))}
          {history.upcoming.length + history.played.length + otherRequests.length === 0 && <p className="text-sm text-bear-muted">Nothing yet.</p>}
        </div>
      </Section>
      {booker.email && <BookerEmails key={booker.email} email={booker.email} />}
      <Profile key={booker.id} booker={booker} />
    </>
  )
}

function ContactAgain({ booker, bandName, lastGig, knowsUs, detected }: { booker: Booker; bandName: string; lastGig?: Gig; knowsUs: boolean; detected: Language }) {
  const { run, busy } = useRun()
  const [language, setLanguage] = useState<Language>(detected)
  const [edited, setEdited] = useState<string | null>(null)
  const message = contactAgainText(booker, bandName, language, lastGig, knowsUs)
  const text = edited ?? message.body
  return (
    <Section title={knowsUs ? 'Contact again' : 'Get in touch'} action={booker.last_contacted_at && <span className="text-sm text-bear-muted">Last marked {shortDate(booker.last_contacted_at)}</span>}>
      <div className="mb-4 max-w-40">
        <Select label="Language" value={language} onChange={(v) => {
          setLanguage(v as Language)
          setEdited(null)
        }}>
          <option value="nl">Dutch</option>
          <option value="en">English</option>
          <option value="fr">French</option>
        </Select>
      </div>
      <TextArea label="Message" rows={9} value={text} onChange={setEdited} />
      <div className="mt-3 flex flex-wrap gap-2">
        {booker.email && <a className="btn-primary" href={`mailto:${encodeURIComponent(booker.email)}?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(text)}`}><Mail size={16} aria-hidden /> Open in email</a>}
        {booker.phone && <a className="btn-plain" href={`tel:${booker.phone.split('/')[0].replace(/[^+\d]/g, '')}`}><Phone size={16} aria-hidden /> Call</a>}
        <button className="btn-plain" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success('Copied'), () => toast.error('Your browser blocked copying. Select the text and copy it yourself.'))}><Copy size={16} aria-hidden /> Copy</button>
        <button className="btn-plain" disabled={busy} onClick={() => run(() => db.update<Booker>('bookers', booker.id, { last_contacted_at: today() }), 'Marked as contacted today')}>Mark as contacted</button>
      </div>
    </Section>
  )
}

function Profile({ booker }: { booker: Booker }) {
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [b, setB] = useState(booker)
  const set = (key: keyof Booker) => (value: string) => setB({ ...b, [key]: value || null })
  return (
    <Section title="Profile">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
        e.preventDefault()
        const { name, phone, organization, website, address, notes, no_contact, kind } = b
        const email = b.email?.trim().toLowerCase() || null
        run(() => db.update<Booker>('bookers', booker.id, { name, email, phone, organization, website, address, notes, no_contact, kind }), 'Saved')
      }}>
        <Field label="Name" required value={b.name} onChange={(v) => setB({ ...b, name: v })} />
        <Field label="Organization" value={b.organization} onChange={set('organization')} />
        <Field label="Email" type="email" value={b.email} onChange={set('email')} />
        <Field label="Phone" type="tel" value={b.phone} onChange={set('phone')} />
        <Field label="Website" value={b.website} onChange={set('website')} />
        <Field label="Address" value={b.address} onChange={set('address')} />
        <Select label="Kind of gig" value={b.kind ?? ''} onChange={set('kind')}>
          <option value="">Not sorted yet</option>
          {Object.entries(BOOKER_KINDS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </Select>
        <div className="sm:col-span-2">
          <TextArea label="Notes" value={b.notes} onChange={set('notes')} placeholder="Nice people, pays on time, wants a band every summer…" />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="size-5 accent-bear-amber" checked={b.no_contact} onChange={(e) => setB({ ...b, no_contact: e.target.checked })} /> Don't contact this person again
        </label>
        <div className="flex justify-between sm:col-span-2">
          <button className="btn-primary" disabled={busy}>Save</button>
          <button type="button" className="btn-danger" disabled={busy} onClick={async () => {
            if (window.confirm(`Delete the profile of ${booker.name}? Their gigs and requests stay.`) && (await run(() => db.remove('bookers', booker.id), 'Booker deleted'))) navigate('/bookers')
          }}>Delete booker</button>
        </div>
      </form>
    </Section>
  )
}
