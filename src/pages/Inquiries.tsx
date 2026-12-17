import { useState } from 'react'
import { Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import { CheckEmailButton, ConversationBadge, GigTypeBadge, GmailLink, InquiryBadge } from '../components/inquiry'
import { InquiryForm, type InquiryDraft } from '../components/InquiryForm'
import { Empty, Loading, PageHeader, RowLink, Section } from '../components/ui'
import { useMe } from '../lib/auth'
import type { InquiryCandidate } from '../lib/gmailApi'
import { isGoogleConfigured } from '../lib/googleAuth'
import { useMembers, useRows, useRun } from '../lib/hooks'
import { markScanned, readCandidate, updateCalendars } from '../lib/inquiries'
import { useMailbox } from '../lib/mailbox'
import { db } from '../lib/supabase'
import type { Inquiry } from '../lib/types'
import { euro, shortDate, time, timeRange } from '../utils/format'
import { requestWhen } from '../utils/openDates'

export default function Inquiries() {
  const me = useMe()
  const navigate = useNavigate()
  const members = useMembers().data ?? []
  const inquiries = useRows<Inquiry>('gig_inquiries', {}, 'proposed_date')
  const { run, busy } = useRun()
  const [adding, setAdding] = useState(false)
  const { found, skipped, checkedAt, move } = useMailbox()

  if (inquiries.isPending) return <Loading />
  const all = inquiries.data ?? []
  const open = all.filter((i) => ['new', 'polling', 'ready_to_reply'].includes(i.status))
  const closed = all.filter((i) => !open.includes(i)).reverse()

  const add = (draft: InquiryDraft & { proposed_date: string }, email?: InquiryCandidate) =>
    run(async () => {
      const inquiry = await db.insert<Inquiry>('gig_inquiries', {
        ...draft,
        ...(email && { gmail_thread_id: email.gmail_thread_id, gmail_message_id: email.gmail_message_id, gmail_account: email.gmail_account }),
      })
      if (!email) return navigate(`/inquiries/${inquiry.id}`)
      if (inquiry.open_dates) return move(email) // no date yet to check calendars for
      move(email)
      // The request is saved at this point; a calendar hiccup shouldn't look like a failed import
      await updateCalendars(inquiry, members).catch((e: Error) => toast.error(`Added, but the calendar check failed. ${e.message}`))
    }, 'Request added')

  const rescue = (c: InquiryCandidate) =>
    run(async () => {
      const filled = await readCandidate(c).then((r) => r.filled).catch((e: Error) => {
        toast.error(`Fill in the details yourself. ${e.message}`)
        return c
      })
      move(c, filled)
    })

  const skipEmail = (c: InquiryCandidate) =>
    run(async () => {
      await markScanned([c.gmail_thread_id!])
      move(c)
    })

  const list = (items: Inquiry[]) => (
    <div className="grid gap-2">
      {items.map((i) => (
        <RowLink key={i.id} to={`/inquiries/${i.id}`} title={i.venue_name ?? i.subject ?? i.sender_name}
          subtitle={[requestWhen(i), timeRange(i.start_time, i.end_time), i.offered_fee != null && euro(i.offered_fee)].filter(Boolean).join(' · ')}>
          <div className="flex flex-wrap justify-end gap-2"><GigTypeBadge type={i.gig_type} />{me.is_admin && <ConversationBadge inquiry={i} />}<InquiryBadge status={i.status} /></div>
        </RowLink>
      ))}
    </div>
  )

  return (
    <>
      <PageHeader title="Gig requests">
        <CheckEmailButton />
        <button className="btn-plain" onClick={() => setAdding(true)}><Plus size={18} aria-hidden /> Add by hand</button>
      </PageHeader>
      {me.is_admin && !isGoogleConfigured && (
        <p className="mb-5 text-sm text-bear-muted">Gmail sync is off until a Google client ID is set up (see the README).</p>
      )}
      {checkedAt && <p className="mb-5 text-sm text-bear-muted">Email checked at {time(checkedAt.toTimeString())}</p>}
      {adding && (
        <Section title="New request">
          <InquiryForm submitLabel="Add request" busy={busy} onSubmit={(d) => add(d)} onCancel={() => setAdding(false)} />
        </Section>
      )}
      {found.map((c) => (
        <Section key={c.gmail_message_id} title="From your inbox: check the details" action={<GmailLink threadId={c.gmail_thread_id!} account={c.gmail_account} />}>
          <details className="mb-4 text-sm">
            <summary className="text-bear-muted">Read the email</summary>
            <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap">{c.raw_snippet}</p>
          </details>
          <InquiryForm initial={c} submitLabel="Add request" busy={busy} onSubmit={(d) => add(d, c)}
            showEmail={false} cancelLabel="Not a gig request" onCancel={() => skipEmail(c)} />
        </Section>
      ))}
      {skipped.length > 0 && (
        <details className="card mb-5">
          <summary className="text-bear-muted">Skipped emails ({skipped.length}): anything missed?</summary>
          <p className="mt-3 text-sm text-bear-muted">These don't look like gig requests. The list disappears when you close or refresh the app, and later scans won't show them again.</p>
          <ul className="mt-2 divide-y divide-bear-border">
            {skipped.map((c) => (
              <li key={c.gmail_message_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="break-words">{c.subject ?? '(no subject)'}</p>
                  <p className="text-sm break-words text-bear-muted">{c.sender_name} · {shortDate(c.sent_on)}</p>
                </div>
                <GmailLink threadId={c.gmail_thread_id!} account={c.gmail_account} />
                <button className="link text-sm" disabled={busy} onClick={() => rescue(c)}>It is a gig request</button>
              </li>
            ))}
          </ul>
        </details>
      )}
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
