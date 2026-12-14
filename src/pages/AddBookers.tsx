import { useEffect, useState } from 'react'
import { FileUp, MailSearch } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import { GmailLink, KindBadge } from '../components/inquiry'
import { Badge, Empty, Field, Loading, PageHeader, Section, Select, TextArea } from '../components/ui'
import { useMe } from '../lib/auth'
import { readContacts } from '../lib/extract'
import { isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useRows, useRun, useSettings } from '../lib/hooks'
import { markScanned } from '../lib/inquiries'
import { addPastGig, becomesGig, scanPastGigs, worthAdding, type PastGig } from '../lib/pastGigs'
import { db } from '../lib/supabase'
import type { Gig } from '../lib/types'
import { contactsFromTable, type Contact } from '../utils/contacts'
import { BOOKER_KINDS, euro, shortDate, today } from '../utils/format'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export default function AddBookers() {
  const me = useMe()
  return (
    <>
      <PageHeader title="Add bookers" back={{ to: '/bookers', label: 'Bookers' }} />
      <ImportList />
      {me.is_admin && <PastGigs />}
    </>
  )
}

function ImportList() {
  const me = useMe()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const [text, setText] = useState('')
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [off, setOff] = useState<Set<Contact>>(new Set())
  const [kind, setKind] = useState('')

  const read = () =>
    run(async () => {
      const table = contactsFromTable(text)
      if (!table && !me.is_admin) throw new Error('This is not a table with column names. Ask an admin to import it with AI.')
      const found = table ?? (await readContacts(text))
      if (!found.length) throw new Error('No contacts found in this text')
      setOff(new Set())
      setContacts(found)
    })

  const openFile = async (file?: File) => {
    if (!file) return
    if (!/\.(csv|tsv|txt)$/i.test(file.name)) return void toast.error('Only .csv or .txt files work here. For Excel or Word, open the file, select everything, copy it and paste it here.', { duration: 8000 })
    const bytes = await file.arrayBuffer()
    try {
      setText(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      setText(new TextDecoder('windows-1252').decode(bytes)) // how Excel often saves accents
    }
  }

  const chosen = contacts?.filter((c) => !off.has(c)) ?? []
  const save = () =>
    run(async () => {
      const added = await db.rpc<number>('import_bookers', { p_contacts: chosen.map((c) => ({ ...c, kind: kind || null })) })
      const known = chosen.length - added
      toast.success([`${plural(added, 'booker')} added`, known > 0 && `${known} already known`].filter(Boolean).join(', '))
      navigate('/bookers')
    })

  return (
    <Section title="Import a contact list">
      {!contacts ? (
        <>
          <p className="mb-4 text-sm text-bear-muted">Copy your list from Excel, Google Sheets, Word or an email and paste it here. Any layout works. You can check everything before it is saved.</p>
          <TextArea label="Your list" rows={8} value={text} onChange={setText} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy || !text.trim()} onClick={read}>{busy ? 'Reading…' : 'Read the list'}</button>
            <label className="btn-plain cursor-pointer focus-within:ring-2 focus-within:ring-bear-amber">
              <FileUp size={16} aria-hidden /> Open a CSV file
              <input type="file" accept=".csv,.tsv,.txt" className="sr-only" onChange={(e) => {
                openFile(e.target.files?.[0])
                e.target.value = ''
              }} />
            </label>
          </div>
        </>
      ) : (
        <>
          <p className="mb-4 text-sm text-bear-muted">{plural(contacts.length, 'contact')} found. Untick the ones you don't want. Bookers you already have keep their details.</p>
          <div className="mb-4 max-w-72">
            <Select label="Kind of gig for this whole list" value={kind} onChange={setKind}>
              <option value="">Don't fill in</option>
              {Object.entries(BOOKER_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </Select>
            <p className="mt-1 text-sm text-bear-muted">Also fills it in for bookers you already have without a kind.</p>
          </div>
          <ul className="max-h-[28rem] divide-y divide-bear-border overflow-y-auto">
            {contacts.map((c, i) => (
              <li key={i}>
                <Tick checked={!off.has(c)} onChange={() => setOff(toggled(off, c))} title={[c.name, c.organization].filter(Boolean).join(' · ') || c.email!}
                  lines={[[c.email, c.phone, c.website].filter(Boolean).join(' · '), c.address, c.notes]} />
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy || !chosen.length} onClick={save}>Add {plural(chosen.length, 'booker')}</button>
            <button className="btn-plain" disabled={busy} onClick={() => setContacts(null)}>Back</button>
          </div>
        </>
      )}
    </Section>
  )
}

const DATES = 'past-gigs-dates'
function savedDates(): { from: string; until: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(DATES) ?? '')
    return { from: String(saved.from ?? ''), until: String(saved.until ?? '') }
  } catch {
    return { from: `${Number(today().slice(0, 4)) - 5}${today().slice(4, 8)}01`, until: '' }
  }
}

function PastGigs() {
  const settings = useSettings()
  const gigs = useRows<Gig>('gigs', {}, 'gig_date')
  const { run, busy } = useRun()
  const [{ from, until }, setDates] = useState(savedDates)
  const [found, setFound] = useState<PastGig[]>([])
  const [on, setOn] = useState<Set<PastGig>>(new Set())
  const [more, setMore] = useState(false)

  useEffect(() => {
    if (isGoogleConfigured) preloadGoogle().catch(() => {}) // reported when the button is used
  }, [])

  if (gigs.isPending || !settings) return <Loading />
  if (!isGoogleConfigured) return <Section title="Find past gigs in your email"><Empty>This works once Gmail is connected.</Empty></Section>

  // Several conversations can be about the same evening
  const isDouble = (p: PastGig, list: PastGig[]) =>
    becomesGig(p) && ((gigs.data ?? []).some((g) => g.gig_date === p.fields.proposed_date && g.status !== 'cancelled') || list.some((x) => x !== p && becomesGig(x) && x.fields.proposed_date === p.fields.proposed_date))

  const changeDates = (dates: { from: string; until: string }) => {
    setDates(dates)
    setMore(false)
    localStorage.setItem(DATES, JSON.stringify(dates))
  }
  const backwards = Boolean(from && until && from > until)

  const scan = () =>
    run(async () => {
      const result = await scanPastGigs(from, until, found.map((p) => p.thread_id))
      const all = [...found]
      const ticked = new Set(on)
      for (const p of result.found) {
        if (worthAdding(p) && !isDouble(p, all)) ticked.add(p)
        all.push(p)
      }
      setFound(all)
      setOn(ticked)
      setMore(result.more)
      if (result.aiError) toast.error(`The AI stopped early. ${result.aiError}`, { duration: 8000 })
      toast([result.found.length ? `${plural(result.found.length, 'conversation')} about gigs found` : 'No new gigs found in this part', result.more && 'there are more emails to scan'].filter(Boolean).join(', '))
    })

  const add = () =>
    run(async () => {
      for (const p of found.filter((x) => on.has(x))) {
        await addPastGig(p, settings)
        // One by one, so that a failure halfway doesn't add the first ones twice
        setFound((f) => f.filter((x) => x !== p))
        setOn((s) => new Set([...s].filter((x) => x !== p)))
      }
    }, 'Added to your gigs and bookers')

  const dismiss = () =>
    run(async () => {
      const rest = found.filter((p) => !on.has(p))
      await markScanned(rest.map((p) => p.thread_id), 'past')
      setFound(found.filter((p) => on.has(p)))
    })

  return (
    <Section title="Find past gigs in your email">
      <p className="mb-4 text-sm text-bear-muted">The AI reads old conversations you took part in, 20 at a time, and lists the gigs, what kind they were and who booked them. Nothing is saved until you add it. New requests don't come from here: use Check my email under Requests for those.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-40" label="From" type="date" disabled={busy} value={from} onChange={(v) => changeDates({ from: v, until })} />
        <Field className="w-40" label="Until" type="date" disabled={busy} value={until} onChange={(v) => changeDates({ from, until: v })} />
        <button className="btn-primary" disabled={busy || backwards} onClick={scan}><MailSearch size={16} aria-hidden /> {busy ? 'Working…' : more ? 'Scan the next 20' : 'Scan old emails'}</button>
      </div>
      <p className="mt-2 text-sm text-bear-muted">
        {backwards ? 'The first date is after the second one.'
          : 'This is when the emails were sent, newest first. Leave a date empty for no limit. You can stop and come back any time: what you added or chose never to show again is skipped. Results you did nothing with come back.'}
      </p>
      {found.length > 0 && <p className="mt-2 text-sm text-bear-muted">Already ticked: gigs that were agreed, and people whose gig did not happen but who may ask again. Weddings and private parties that did not happen are not.</p>}
      {found.length > 0 && (
        <>
          <ul className="mt-5 divide-y divide-bear-border">
            {found.map((p) => (
              <li key={p.thread_id}>
                <Tick checked={on.has(p)} onChange={() => setOn(toggled(on, p))}
                  title={[p.fields.venue_name ?? p.fields.organization ?? p.fields.event_type ?? p.subject, p.fields.proposed_date && shortDate(p.fields.proposed_date)].filter(Boolean).join(' · ')}
                  lines={[[p.name, p.email].join(' · '), [p.fields.offered_fee && euro(p.fields.offered_fee), p.fields.venue_address].filter(Boolean).join(' · ')]}>
                  <span className="mt-2 flex flex-wrap gap-1">
                  <KindBadge kind={p.fields.occasion} />
                  {isDouble(p, found) ? <Badge tone="amber">Same date twice</Badge>
                    : becomesGig(p) ? <Badge tone="green">Gig and booker</Badge>
                    : <Badge tone="grey">{p.agreed ? 'No date, booker only' : (p.fields.proposed_date ?? '') >= today() ? 'Not agreed yet, booker only' : 'Did not happen, booker only'}</Badge>}
                  </span>
                </Tick>
                <details className="mb-3 ml-8 text-sm">
                  <summary className="text-bear-muted">Read the emails</summary>
                  <p className="mt-2 max-h-72 overflow-y-auto break-words whitespace-pre-wrap">{p.text}</p>
                </details>
                <div className="mb-3 ml-8"><GmailLink threadId={p.thread_id} account={p.account} /></div>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy || !on.size} onClick={add}>Add {on.size} selected</button>
            {on.size < found.length && <button className="btn-plain" disabled={busy} onClick={dismiss}>Never show the {found.length - on.size} others again</button>}
          </div>
        </>
      )}
    </Section>
  )
}

function toggled<T>(set: Set<T>, item: T): Set<T> {
  const next = new Set(set)
  if (!next.delete(item)) next.add(item)
  return next
}

function Tick({ checked, onChange, title, lines, children }: { checked: boolean; onChange: () => void; title: string; lines: (string | null)[]; children?: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-3">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-bear-amber" checked={checked} onChange={onChange} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium break-words">{title}</span>
        {lines.filter(Boolean).map((l, i) => <span key={i} className="block text-sm break-words whitespace-pre-wrap text-bear-muted">{l}</span>)}
        {children}
      </span>
    </label>
  )
}
