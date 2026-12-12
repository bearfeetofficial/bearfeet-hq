import { useEffect, useState } from 'react'
import { MailSearch, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import { InquiryBadge } from '../components/inquiry'
import { InquiryForm, type InquiryDraft } from '../components/InquiryForm'
import { Empty, Loading, PageHeader, RowLink, Section } from '../components/ui'
import { useMe } from '../lib/auth'
import { findInquiries, type InquiryCandidate } from '../lib/gmailApi'
import { isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useMembers, useRows, useRun, useSettings } from '../lib/hooks'
import { updateCalendars } from '../lib/inquiries'
import { db } from '../lib/supabase'
import type { Inquiry } from '../lib/types'
import { euro, shortDate, timeRange } from '../utils/format'

export default function Inquiries() {
  const me = useMe()
  const navigate = useNavigate()
  const members = useMembers().data ?? []
  const settings = useSettings()
  const inquiries = useRows<Inquiry>('gig_inquiries', {}, 'proposed_date')
  const { run, busy } = useRun()
  const [adding, setAdding] = useState(false)
  const [found, setFound] = useState<InquiryCandidate[]>([])
  const canSync = me.is_admin && isGoogleConfigured

  useEffect(() => {
    if (canSync) preloadGoogle().catch(() => {}) // reported when the button is used
  }, [canSync])

  if (inquiries.isPending) return <Loading />
  const all = inquiries.data ?? []
  const open = all.filter((i) => ['new', 'polling', 'ready_to_reply'].includes(i.status))
  const closed = all.filter((i) => !open.includes(i)).reverse()

  const sync = () =>
    run(async () => {
      const known = new Set(all.flatMap((i) => i.gmail_thread_id ?? []))
      const candidates = await findInquiries(settings!.gmail_query, known)
      setFound(candidates)
      toast(candidates.length ? `${candidates.length} new request${candidates.length > 1 ? 's' : ''} to review` : 'No new gig requests found')
    })

  const add = (draft: InquiryDraft & { proposed_date: string }, email?: InquiryCandidate) =>
    run(async () => {
      const inquiry = await db.insert<Inquiry>('gig_inquiries', {
        ...draft,
        ...(email && { gmail_thread_id: email.gmail_thread_id, gmail_message_id: email.gmail_message_id, raw_snippet: email.raw_snippet }),
      })
      if (!email) return navigate(`/inquiries/${inquiry.id}`)
      setFound((f) => f.filter((c) => c !== email))
      // The request is saved at this point; a calendar hiccup shouldn't look like a failed import
      await updateCalendars(inquiry, members).catch((e: Error) => toast.error(`Added, but the calendar check failed. ${e.message}`))
    }, 'Request added')

  const list = (items: Inquiry[]) => (
    <div className="grid gap-2">
      {items.map((i) => (
        <RowLink key={i.id} to={`/inquiries/${i.id}`} title={i.venue_name ?? i.subject ?? i.sender_name}
          subtitle={[shortDate(i.proposed_date), timeRange(i.start_time, i.end_time), i.offered_fee != null && euro(i.offered_fee)].filter(Boolean).join(' · ')}>
          <InquiryBadge status={i.status} />
        </RowLink>
      ))}
    </div>
  )

  return (
    <>
      <PageHeader title="Gig requests">
        {canSync && <button className="btn-primary" disabled={busy || !settings} onClick={sync}><MailSearch size={18} aria-hidden /> Sync gig requests</button>}
        <button className="btn-plain" onClick={() => setAdding(true)}><Plus size={18} aria-hidden /> Add by hand</button>
      </PageHeader>
      {me.is_admin && !isGoogleConfigured && (
        <p className="mb-5 text-sm text-bear-muted">Gmail sync is off until a Google client ID is set up (see the README).</p>
      )}
      {adding && (
        <Section title="New request">
          <InquiryForm submitLabel="Add request" busy={busy} onSubmit={(d) => add(d)} onCancel={() => setAdding(false)} />
        </Section>
      )}
      {found.map((c) => (
        <Section key={c.gmail_message_id} title="From your inbox: check the details">
          <details className="mb-4 text-sm">
            <summary className="text-bear-muted">Read the email</summary>
            <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap">{c.raw_snippet}</p>
          </details>
          <InquiryForm initial={c} submitLabel="Add request" busy={busy} onSubmit={(d) => add(d, c)}
            cancelLabel="Skip" onCancel={() => setFound(found.filter((x) => x !== c))} />
        </Section>
      ))}
      {open.length ? list(open) : <Empty>No open requests.</Empty>}
      {closed.length > 0 && (
        <details className="mt-8">
          <summary className="mb-3 text-bear-muted">Closed requests ({closed.length})</summary>
          {list(closed)}
        </details>
      )}
    </>
  )
}
