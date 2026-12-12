import { useEffect, useState } from 'react'
import { CalendarSearch, Copy, Mail, Sparkles } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { InquiryBadge } from '../components/inquiry'
import { InquiryForm } from '../components/InquiryForm'
import { Badge, Empty, Field, Loading, MapLink, PageHeader, Section, Select, TextArea, type Tone } from '../components/ui'
import { useMe } from '../lib/auth'
import { saveReplyDraft } from '../lib/gmailApi'
import { isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useMembers, useRows, useRun, useSettings } from '../lib/hooks'
import { updateCalendars } from '../lib/inquiries'
import { callFunction, db } from '../lib/supabase'
import { fillTravel } from '../lib/travel'
import type { CalendarStatus, Inquiry, Rsvp, RsvpResponse } from '../lib/types'
import { euro, longDate, timeRange } from '../utils/format'
import { detectLanguage, type Language } from '../utils/language'
import { judgeLineup, type Lineup, type Verdict } from '../utils/lineup'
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

const VERDICT: Record<Verdict, string> = {
  waiting: 'text-bear-muted', impossible: 'text-bear-red', too_few: 'text-bear-red',
  unsure: 'text-bear-amber', reduced: 'text-bear-amber', complete: 'text-bear-green',
}

export default function InquiryDetail() {
  const { id } = useParams()
  const me = useMe()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const inquiries = useRows<Inquiry>('gig_inquiries', { id: id! })
  const rsvps = useRows<Rsvp>('inquiry_rsvps', { inquiry_id: id! })
  const members = useMembers()
  const settings = useSettings()
  const [editing, setEditing] = useState(false)
  const [shownPoll, setShownPoll] = useState('') // when the browser refuses to copy
  const canGoogle = me.is_admin && isGoogleConfigured

  useEffect(() => {
    if (canGoogle) preloadGoogle().catch(() => {})
  }, [canGoogle])

  if (inquiries.isPending || rsvps.isPending || members.isPending || !settings) return <Loading />
  const inquiry = inquiries.data?.[0]
  if (!inquiry || !rsvps.data || !members.data) return <Empty>This request doesn't exist (anymore).</Empty>

  const band = members.data
  const polled = rsvps.data
  const isSub = (r: Rsvp) => band.some((m) => m.id === r.member_id && m.is_substitute)
  const isEssential = (r: Rsvp) => band.some((m) => m.id === r.member_id && m.is_essential)
  const regulars = polled.filter((r) => !isSub(r))
  const lineup = judgeLineup(polled, band, settings.min_players ?? 1)
  const freeSubs = band.filter((m) => m.is_active && m.is_substitute && !polled.some((r) => r.member_id === m.id))
  const nameOf = (r: Rsvp) => band.find((m) => m.id === r.member_id)?.name ?? '?'
  const isOpen = ['new', 'polling', 'ready_to_reply'].includes(inquiry.status)
  const setStatus = (status: Inquiry['status'], message?: string) => run(() => db.update<Inquiry>('gig_inquiries', inquiry.id, { status }), message)
  const markPolling = () => (inquiry.status === 'new' ? setStatus('polling') : undefined)

  async function copyPoll(to: Rsvp[]) {
    const message = pollMessage(inquiry!, to, band)
    try {
      await navigator.clipboard.writeText(message)
      toast.success(to === regulars ? 'Copied. Paste it in your band chat.' : `Copied. Send it to ${nameOf(to[0])}.`)
    } catch {
      setShownPoll(message)
    }
    await markPolling()
  }

  const askSubstitute = (member_id: string) =>
    run(async () => {
      await db.insert<Rsvp>('inquiry_rsvps', { inquiry_id: inquiry.id, member_id })
      if (inquiry.status !== 'polling' && lineup.verdict !== 'impossible') await db.update<Inquiry>('gig_inquiries', inquiry.id, { status: 'polling' })
    }, 'Added. Now copy their link and send it to them.')

  const confirmGig = () => {
    if (!['complete', 'reduced'].includes(lineup.verdict) && !window.confirm(`${lineup.text}\n\nConfirm the gig anyway?`)) return
    return run(async () => {
      const gigId = await db.rpc<string>('confirm_inquiry', { p_inquiry_id: inquiry.id })
      // The gig exists now; missing kilometers can still be filled in on its page
      const problems = await fillTravel(gigId).catch((e: Error) => [e.message])
      problems.forEach((p) => toast(p, { icon: '🚗', duration: 6000 }))
      navigate(`/gigs/${gigId}`)
    }, 'Gig confirmed')
  }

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
            <p className="text-bear-muted">{inquiry.sender_name} · <a className="link" href={`mailto:${inquiry.sender_email}`}>{inquiry.sender_email}</a>{inquiry.sender_phone && <> · <a className="link" href={`tel:${inquiry.sender_phone}`}>{inquiry.sender_phone}</a></>}</p>
            {inquiry.organization && <p className="text-bear-muted">{inquiry.organization}</p>}
            {inquiry.booker_id && <p><Link className="link" to={`/bookers/${inquiry.booker_id}`}>Booker profile and history</Link></p>}
            <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
              {inquiry.event_type && <Badge tone="blue">{inquiry.event_type}</Badge>}
              {inquiry.gig_size && <Badge tone="grey">{{ small: 'Small gig', medium: 'Medium gig', large: 'Large gig' }[inquiry.gig_size]}</Badge>}
              {inquiry.audience_size != null && <Badge tone="grey">{inquiry.audience_size} people</Badge>}
              {inquiry.bring_pa != null && <Badge tone={inquiry.bring_pa ? 'amber' : 'green'}>{inquiry.bring_pa ? 'Bring our PA' : 'PA is there'}</Badge>}
            </div>
            {inquiry.notes && <p className="mt-2 whitespace-pre-wrap">{inquiry.notes}</p>}
            {inquiry.raw_snippet && (
              <details className="mt-2">
                <summary className="text-bear-muted">Original message</summary>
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
        <p role="status" className={`mb-3 font-medium ${VERDICT[lineup.verdict]}`}>{lineup.text}</p>
        <ul className="divide-y divide-bear-border">
          {[...polled].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <p className="flex flex-wrap items-center gap-2">
                  {nameOf(r)}
                  {isEssential(r) && <Badge tone="grey">Essential</Badge>}
                  {isSub(r) && <Badge tone="blue">Substitute</Badge>}
                </p>
                {r.comment && <p className="text-sm text-bear-muted">{r.comment}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isOpen && isSub(r) && <button className="link text-sm" onClick={() => copyPoll([r])}>Copy link</button>}
                <Badge tone={CALENDAR[r.calendar_status].tone}>{CALENDAR[r.calendar_status].label}</Badge>
                <Badge tone={RESPONSE[r.response].tone}>{RESPONSE[r.response].label}</Badge>
              </div>
            </li>
          ))}
        </ul>
        {isOpen && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => copyPoll(regulars)}><Copy size={16} aria-hidden /> Copy WhatsApp poll</button>
            <a className="btn-plain" href={pollMailto(inquiry, regulars, band)} onClick={markPolling}><Mail size={16} aria-hidden /> Open band email</a>
          </div>
        )}
        {isOpen && freeSubs.length > 0 && (
          <div className="mt-4 max-w-xs">
            <Select label="Ask a substitute" value="" disabled={busy} onChange={askSubstitute}>
              <option value="" disabled>Choose…</option>
              {freeSubs.map((m) => <option key={m.id} value={m.id}>{[m.name, m.role].filter(Boolean).join(', ')}</option>)}
            </Select>
          </div>
        )}
        {shownPoll && (
          <div className="mt-4">
            <TextArea label="Your browser blocked copying. Select this text and copy it yourself:" rows={10} value={shownPoll} onChange={() => {}} />
          </div>
        )}
      </Section>

      {me.is_admin && inquiry.status !== 'archived' && (
        <ReplySection key={`${inquiry.id}-${inquiry.status}`} inquiry={inquiry} lineup={lineup} bandName={settings.band_name} />
      )}

      {isOpen ? (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || lineup.verdict === 'impossible'} onClick={confirmGig}>Confirm gig</button>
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

function ReplySection({ inquiry, lineup, bandName }: { inquiry: Inquiry; lineup: Lineup; bandName: string }) {
  const { run, busy } = useRun()
  const [chosenKind, setKind] = useState<'accept' | 'decline' | null>(null)
  const [chosenLanguage, setLanguage] = useState<Language | null>(null)
  const language = chosenLanguage ?? detectLanguage(inquiry.raw_snippet)
  const [note, setNote] = useState('')
  const [edited, setEdited] = useState<string | null>(null)
  const [writing, setWriting] = useState(false)
  const kind = chosenKind ?? (inquiry.status === 'declined' || (inquiry.status !== 'accepted' && ['impossible', 'too_few'].includes(lineup.verdict)) ? 'decline' : 'accept')
  const text = edited ?? replyText(kind, inquiry, bandName, language)

  const writeWithAi = async () => {
    setWriting(true)
    await run(async () => {
      const reply = await callFunction<{ text: string }>('reply', { inquiry_id: inquiry.id, kind, language, note }, 'AI replies are not set up yet (see the README)')
      setKind(kind) // keep it fixed: this text belongs to it
      setEdited(reply.text)
    }, 'Written. Check it before you use it.')
    setWriting(false)
  }
  const createDraft = () =>
    run(async () => {
      const reply_draft_id = await saveReplyDraft(inquiry, text)
      await db.update<Inquiry>('gig_inquiries', inquiry.id, { reply_draft_id })
    }, 'Draft is ready in Gmail')

  const tab = (k: typeof kind, label: string) => (
    <button className={`btn ${kind === k ? 'bg-bear-bg4' : 'text-bear-muted'}`} aria-pressed={kind === k} disabled={writing} onClick={() => {
      setKind(k)
      setEdited(null)
    }}>{label}</button>
  )
  return (
    <Section title="Reply to the organizer" action={<div className="flex">{tab('accept', 'Accept')}{tab('decline', 'Decline')}</div>}>
      {['new', 'polling', 'ready_to_reply'].includes(inquiry.status) && !['complete', 'reduced'].includes(lineup.verdict) && (
        <p className={`mb-3 text-sm ${VERDICT[lineup.verdict]}`}>{lineup.text}</p>
      )}
      <div className="mb-4 grid items-end gap-3 sm:grid-cols-[9rem_1fr_auto]">
        <Select label="Language" value={language} disabled={writing} onChange={(v) => {
          setLanguage(v as Language)
          setEdited(null)
        }}>
          <option value="nl">Dutch</option>
          <option value="en">English</option>
          <option value="fr">French</option>
        </Select>
        <Field label="Anything to mention? (optional)" placeholder="e.g. we can bring our own PA" value={note} onChange={setNote} />
        <button className="btn-primary" disabled={busy} onClick={writeWithAi}><Sparkles size={16} aria-hidden /> {writing ? 'Writing…' : 'Write with AI'}</button>
      </div>
      <TextArea label="Message" rows={14} value={text} onChange={setEdited} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button className="btn-plain" disabled={busy || !isGoogleConfigured} onClick={createDraft}>
          {inquiry.reply_draft_id ? 'Update Gmail draft' : 'Create Gmail draft'}
        </button>
        <p className="text-sm text-bear-muted">
          {isGoogleConfigured ? 'Nothing is sent: you check and send it in Gmail.' : 'Set up Google to create drafts (see the README). Until then, copy the text into your email.'}
        </p>
      </div>
    </Section>
  )
}
