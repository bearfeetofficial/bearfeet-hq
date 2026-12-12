import { useEffect, useState } from 'react'
import { CalendarSearch, Copy, Mail } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNavigate, useParams } from 'react-router-dom'
import { InquiryBadge } from '../components/inquiry'
import { InquiryForm } from '../components/InquiryForm'
import { Badge, Empty, Loading, MapLink, PageHeader, Section, TextArea, type Tone } from '../components/ui'
import { useMe } from '../lib/auth'
import { saveReplyDraft } from '../lib/gmailApi'
import { isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useMembers, useRows, useRun, useSettings } from '../lib/hooks'
import { updateCalendars } from '../lib/inquiries'
import { db } from '../lib/supabase'
import { fillTravel } from '../lib/travel'
import type { CalendarStatus, Inquiry, Rsvp, RsvpResponse } from '../lib/types'
import { euro, longDate, timeRange } from '../utils/format'
import { pollMailto, pollMessage, replyText } from '../utils/messageTemplates'

const CALENDAR: Record<CalendarStatus, { label: string; tone: Tone }> = {
  free: { label: 'Calendar free', tone: 'green' },
  busy: { label: 'Calendar busy', tone: 'red' },
  unknown: { label: 'Calendar unknown', tone: 'grey' },
}
const RESPONSE: Record<RsvpResponse, { label: string; tone: Tone }> = {
  available: { label: 'Available', tone: 'green' },
  unavailable: { label: 'Unavailable', tone: 'red' },
  tentative: { label: 'Maybe', tone: 'amber' },
  pending: { label: 'No answer yet', tone: 'grey' },
}

export default function InquiryDetail() {
  const { id } = useParams()
  const me = useMe()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const inquiries = useRows<Inquiry>('gig_inquiries', { id: id! })
  const rsvps = useRows<Rsvp>('inquiry_rsvps', { inquiry_id: id! })
  const members = useMembers()
  const [editing, setEditing] = useState(false)
  const [showPoll, setShowPoll] = useState(false) // when the browser refuses to copy
  const canGoogle = me.is_admin && isGoogleConfigured

  useEffect(() => {
    if (canGoogle) preloadGoogle().catch(() => {})
  }, [canGoogle])

  if (inquiries.isPending || rsvps.isPending || members.isPending) return <Loading />
  const inquiry = inquiries.data?.[0]
  if (!inquiry || !rsvps.data || !members.data) return <Empty>This request doesn't exist (anymore).</Empty>

  const band = members.data
  const polled = rsvps.data
  const nameOf = (r: Rsvp) => band.find((m) => m.id === r.member_id)?.name ?? '?'
  const isOpen = ['new', 'polling', 'ready_to_reply'].includes(inquiry.status)
  const setStatus = (status: Inquiry['status'], message?: string) => run(() => db.update<Inquiry>('gig_inquiries', inquiry.id, { status }), message)
  const markPolling = () => (inquiry.status === 'new' ? setStatus('polling') : undefined)

  async function copyPoll() {
    try {
      await navigator.clipboard.writeText(pollMessage(inquiry!, polled, band))
      toast.success('Copied. Paste it in your band chat.')
    } catch {
      setShowPoll(true)
    }
    await markPolling()
  }

  const confirmGig = () =>
    run(async () => {
      const gigId = await db.rpc<string>('confirm_inquiry', { p_inquiry_id: inquiry.id })
      // The gig exists now; missing kilometers can still be filled in on its page
      const problems = await fillTravel(gigId).catch((e: Error) => [e.message])
      problems.forEach((p) => toast(p, { icon: '🚗', duration: 6000 }))
      navigate(`/gigs/${gigId}`)
    }, 'Gig confirmed')

  return (
    <>
      <PageHeader title={inquiry.venue_name ?? inquiry.subject ?? inquiry.sender_name} back={{ to: '/inquiries', label: 'Gig requests' }}>
        <InquiryBadge status={inquiry.status} />
      </PageHeader>

      <Section title="Request" action={!editing && <button className="link text-sm" onClick={() => setEditing(true)}>Edit</button>}>
        {editing ? (
          <InquiryForm initial={inquiry} submitLabel="Save" busy={busy} onCancel={() => setEditing(false)}
            onSubmit={async (d) => {
              if (await run(() => db.update<Inquiry>('gig_inquiries', inquiry.id, d), 'Saved')) setEditing(false)
            }} />
        ) : (
          <div className="grid gap-1 text-sm">
            <p className="text-base font-medium">{[longDate(inquiry.proposed_date), timeRange(inquiry.start_time, inquiry.end_time)].filter(Boolean).join(', ')}</p>
            <MapLink address={inquiry.venue_address} />
            <p>{inquiry.offered_fee != null ? euro(inquiry.offered_fee) : 'No fee mentioned'}</p>
            <p className="text-bear-muted">{inquiry.sender_name} · <a className="link" href={`mailto:${inquiry.sender_email}`}>{inquiry.sender_email}</a></p>
            {inquiry.raw_snippet && (
              <details className="mt-2">
                <summary className="text-bear-muted">Original email</summary>
                <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap">{inquiry.raw_snippet}</p>
              </details>
            )}
          </div>
        )}
      </Section>

      <Section title="Who can play?" action={isOpen && canGoogle && (
        <button className="btn-plain" disabled={busy} onClick={() => run(() => updateCalendars(inquiry, band), 'Calendars checked')}>
          <CalendarSearch size={16} aria-hidden /> Check calendars
        </button>
      )}>
        <ul className="divide-y divide-bear-border">
          {[...polled].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <p>{nameOf(r)}</p>
                {r.comment && <p className="text-sm text-bear-muted">{r.comment}</p>}
              </div>
              <div className="flex gap-2">
                <Badge tone={CALENDAR[r.calendar_status].tone}>{CALENDAR[r.calendar_status].label}</Badge>
                <Badge tone={RESPONSE[r.response].tone}>{RESPONSE[r.response].label}</Badge>
              </div>
            </li>
          ))}
        </ul>
        {isOpen && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={copyPoll}><Copy size={16} aria-hidden /> Copy WhatsApp poll</button>
            <a className="btn-plain" href={pollMailto(inquiry, polled, band)} onClick={markPolling}><Mail size={16} aria-hidden /> Open band email</a>
          </div>
        )}
        {showPoll && (
          <div className="mt-4">
            <TextArea label="Your browser blocked copying. Select this text and copy it yourself:" rows={10} value={pollMessage(inquiry, polled, band)} onChange={() => {}} />
          </div>
        )}
      </Section>

      {me.is_admin && inquiry.status !== 'archived' && (
        <ReplySection key={`${inquiry.id}-${inquiry.status}`} inquiry={inquiry} rsvps={polled} />
      )}

      {isOpen ? (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy} onClick={confirmGig}>Confirm gig</button>
          <button className="btn-danger" disabled={busy} onClick={() => setStatus('declined', 'Marked as declined')}>Mark as declined</button>
          <button className="btn-plain" disabled={busy} onClick={() => setStatus('archived', 'Archived')}>Archive</button>
        </div>
      ) : (
        inquiry.status !== 'accepted' && (
          <button className="btn-plain" disabled={busy} onClick={() => setStatus(polled.some((r) => r.response === 'pending') ? 'polling' : 'ready_to_reply', 'Reopened')}>Reopen request</button>
        )
      )}
    </>
  )
}

function ReplySection({ inquiry, rsvps }: { inquiry: Inquiry; rsvps: Rsvp[] }) {
  const bandName = useSettings()?.band_name ?? ''
  const { run, busy } = useRun()
  const waiting = rsvps.filter((r) => r.response === 'pending').length
  const [kind, setKind] = useState<'accept' | 'decline'>(
    inquiry.status === 'declined' || (inquiry.status !== 'accepted' && rsvps.some((r) => r.response === 'unavailable')) ? 'decline' : 'accept',
  )
  const [edited, setEdited] = useState<string | null>(null)
  const text = edited ?? replyText(kind, inquiry, bandName)

  const choose = (k: typeof kind) => {
    setKind(k)
    setEdited(null)
  }
  const createDraft = () =>
    run(async () => {
      const reply_draft_id = await saveReplyDraft(inquiry, text)
      await db.update<Inquiry>('gig_inquiries', inquiry.id, { reply_draft_id })
    }, 'Draft is ready in Gmail')

  const tab = (k: typeof kind, label: string) => (
    <button className={`btn ${kind === k ? 'bg-bear-bg4' : 'text-bear-muted'}`} aria-pressed={kind === k} onClick={() => choose(k)}>{label}</button>
  )
  return (
    <Section title="Reply to the organizer" action={<div className="flex">{tab('accept', 'Accept')}{tab('decline', 'Decline')}</div>}>
      {waiting > 0 && ['new', 'polling'].includes(inquiry.status) && (
        <p className="mb-3 text-sm text-bear-amber">Still waiting for {waiting} answer{waiting > 1 ? 's' : ''}.</p>
      )}
      <TextArea label="Message" rows={11} value={text} onChange={setEdited} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={busy || !isGoogleConfigured} onClick={createDraft}>
          {inquiry.reply_draft_id ? 'Update Gmail draft' : 'Create reply draft'}
        </button>
        <p className="text-sm text-bear-muted">
          {isGoogleConfigured ? 'Nothing is sent: you check and send it in Gmail.' : 'Set up Google to create drafts (see the README).'}
        </p>
      </div>
    </Section>
  )
}
