import { useEffect, useState } from 'react'
import { CalendarSearch, Copy, Mail, Sparkles } from 'lucide-react'
import toast from 'react-hot-toast'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ConversationBadge, GigTypeBadge, GmailLink, InquiryBadge } from '../components/inquiry'
import { InquiryForm } from '../components/InquiryForm'
import { PossibleDates } from '../components/PossibleDates'
import { Badge, Category, Empty, Field, Loading, MapLink, PageHeader, Section, Select, TextArea, type Tone } from '../components/ui'
import { useMe } from '../lib/auth'
import { readConversation, saveReplyDraft } from '../lib/gmailApi'
import { connectCalendar, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { useMembers, useRows, useRun, useSettings } from '../lib/hooks'
import { updateCalendars } from '../lib/inquiries'
import { callFunction, db } from '../lib/supabase'
import { fillTravel } from '../lib/travel'
import type { BandSettings, CalendarStatus, Inquiry, Gig, InquiryMessage, Rsvp, RsvpResponse, WeddingFile } from '../lib/types'
import { euro, longDate, MOVE_BACK, timeRange } from '../utils/format'
import { detectLanguage, type Language } from '../utils/language'
import { judgeLineup, minimumFor, type Lineup, type Verdict } from '../utils/lineup'
import { pollMailto, pollMessage, replyText, standardText } from '../utils/messageTemplates'
import { nextStep, suggestedReply, type NextStep, type ReplyKind } from '../utils/nextStep'
import { isOpen as openRequest, requestWhen } from '../utils/openDates'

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
  unsure: 'text-bear-gold', reduced: 'text-bear-gold', complete: 'text-bear-green',
}

export default function InquiryDetail() {
  const { id } = useParams()
  const me = useMe()
  const navigate = useNavigate()
  const { run, busy } = useRun()
  const inquiries = useRows<Inquiry>('gig_inquiries', { id: id! })
  const rsvps = useRows<Rsvp>('inquiry_rsvps', { inquiry_id: id! })
  const messages = useRows<InquiryMessage>('inquiry_messages', { inquiry_id: id! }) // empty unless you are an admin
  const gigs = useRows<Gig>('gigs', { inquiry_id: id! })
  const members = useMembers()
  const settings = useSettings()
  const [editing, setEditing] = useState(false)
  const [shownPoll, setShownPoll] = useState('') // when the browser refuses to copy
  const canGoogle = me.is_admin && isGoogleConfigured

  useEffect(() => {
    if (canGoogle) preloadGoogle().catch(() => {})
  }, [canGoogle])

  if (inquiries.isPending || rsvps.isPending || messages.isPending || members.isPending || !settings) return <Loading />
  const inquiry = inquiries.data?.[0]
  if (!inquiry || !rsvps.data || !members.data) return <Empty>This request doesn't exist (anymore).</Empty>

  const original = messages.data?.[0]?.body ?? null
  const band = members.data
  const polled = rsvps.data
  const isSub = (r: Rsvp) => band.some((m) => m.id === r.member_id && m.is_substitute)
  const isEssential = (r: Rsvp) => band.some((m) => m.id === r.member_id && m.is_essential)
  const regulars = polled.filter((r) => !isSub(r))
  const lineup = judgeLineup(polled, band, minimumFor(inquiry, polled, band, settings.min_players ?? 1))
  const step = me.is_admin ? nextStep(inquiry, polled, band, settings.min_players ?? 1) : null
  const notAsked = band.filter((m) => m.is_active && !polled.some((r) => r.member_id === m.id))
  const nameOf = (r: Rsvp) => band.find((m) => m.id === r.member_id)?.name ?? '?'
  const isOpen = ['new', 'polling', 'ready_to_reply'].includes(inquiry.status)
  const open = openRequest(inquiry)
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

  const askExtra = (member_id: string) =>
    run(async () => {
      await db.insert<Rsvp>('inquiry_rsvps', { inquiry_id: inquiry.id, member_id })
      if (inquiry.status !== 'polling' && lineup.verdict !== 'impossible') await db.update<Inquiry>('gig_inquiries', inquiry.id, { status: 'polling' })
    }, 'Added. Now copy their link and send it to them.')

  const confirmGig = () => {
    if (!['complete', 'reduced'].includes(lineup.verdict) && !window.confirm(`${lineup.text}\n\nConfirm the gig anyway?`)) return
    return run(async () => {
      // Right after the click, or the popup is blocked. Without Google the gig is still confirmed.
      if (canGoogle && settings.calendar_account) await connectCalendar().catch(() => toast('Confirmed without Google Calendar. Update it later from the Calendar page.', { icon: '📅' }))
      const gigId = await db.rpc<string>('confirm_inquiry', { p_inquiry_id: inquiry.id })
      // The gig exists now; missing kilometers can still be filled in on its page
      const { problems } = await fillTravel(gigId).catch((e: Error) => ({ problems: [e.message] }))
      problems.forEach((p) => toast(p, { icon: '🚗', duration: 12000 }))
      navigate(`/gigs/${gigId}`)
    }, 'Gig confirmed')
  }

  return (
    <>
      <PageHeader title={inquiry.venue_name ?? inquiry.subject ?? inquiry.sender_name} back={{ to: '/inquiries', label: 'Gig requests' }}>
        <InquiryBadge status={inquiry.status} />
      </PageHeader>

      {step && (
        <p className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bear-amber/40 p-4">
          <span><span className="text-bear-muted">Next: </span><span className="font-medium">{step.text}</span></span>
          {step.step !== 'remind' && (
            <button className="link text-sm" disabled={busy} onClick={() => run(() => db.update<Inquiry>('gig_inquiries', inquiry.id, { settled_at: new Date().toISOString() }))}>No email needed</button>
          )}
        </p>
      )}

      <Section title="Request" action={!editing && <button className="link text-sm" onClick={() => setEditing(true)}>Edit</button>}>
        {editing ? (
          <InquiryForm initial={{ ...inquiry, raw_snippet: original }} showEmail={me.is_admin} submitLabel="Save" busy={busy} onCancel={() => setEditing(false)}
            onSubmit={async (d) => {
              // Offered dates stay only while they are still possible
              const offered_dates = d.open_dates ? (inquiry.offered_dates ?? []).filter((x) => d.open_dates!.includes(x)) : []
              if (await run(() => db.update<Inquiry>('gig_inquiries', inquiry.id, { ...d, offered_dates: offered_dates.length ? offered_dates : null }), 'Saved')) setEditing(false)
            }} />
        ) : (
          <div className="grid gap-1 text-sm">
            <p className="text-base font-medium">{[open ? `Open request: ${requestWhen(inquiry)}` : longDate(inquiry.proposed_date), timeRange(inquiry.start_time, inquiry.end_time)].filter(Boolean).join(', ')}</p>
            <MapLink address={inquiry.venue_address} />
            <p>{inquiry.offered_fee != null ? euro(inquiry.offered_fee) : 'No fee mentioned'}</p>
            <p className="text-bear-muted">{inquiry.sender_name} · <a className="link" href={`mailto:${inquiry.sender_email}`}>{inquiry.sender_email}</a>{inquiry.sender_phone && <> · <a className="link" href={`tel:${inquiry.sender_phone}`}>{inquiry.sender_phone}</a></>}</p>
            {inquiry.organization && <p className="text-bear-muted">{inquiry.organization}</p>}
            {inquiry.booker_id && <p><Link className="link" to={`/bookers/${inquiry.booker_id}`}>Booker profile and history</Link></p>}
            <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
              <GigTypeBadge type={inquiry.gig_type} />
              {inquiry.event_type && <Badge tone="blue">{inquiry.event_type}</Badge>}
              {inquiry.gig_size && <Badge tone="grey">{{ small: 'Small gig', medium: 'Medium gig', large: 'Large gig' }[inquiry.gig_size]}</Badge>}
              {inquiry.audience_size != null && <Badge tone="grey">{inquiry.audience_size} people</Badge>}
              {inquiry.bring_pa != null && <Badge tone={inquiry.bring_pa ? 'amber' : 'green'}>{inquiry.bring_pa ? 'Bring our PA' : 'PA is there'}</Badge>}
            </div>
            {inquiry.notes && <p className="mt-2 whitespace-pre-wrap">{inquiry.notes}</p>}
            {me.is_admin && inquiry.gmail_thread_id && (
              <p className="mt-2 flex flex-wrap items-center gap-3">
                <GmailLink threadId={inquiry.gmail_thread_id} account={inquiry.gmail_account} />
                <ConversationBadge inquiry={inquiry} />
              </p>
            )}
            {original && (
              <details className="mt-2">
                <summary className="text-bear-muted">Original message</summary>
                <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap">{original}</p>
              </details>
            )}
          </div>
        )}
      </Section>

      {open && <PossibleDates inquiry={inquiry} band={band} />}
      {!open && <Section title="Who can play?" action={isOpen && canGoogle && (
        <button className="btn-plain" disabled={busy} onClick={() => run(() => updateCalendars(inquiry, band), 'Calendars checked')}>
          <CalendarSearch size={16} aria-hidden /> Check calendars
        </button>
      )}>
        <p role="status" className={`mb-3 font-medium ${VERDICT[lineup.verdict]}`}>{lineup.text}</p>
        <ul className="divide-y divide-bear-border">
          {[...polled].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {nameOf(r)}
                  {isEssential(r) && <Badge tone="grey">Essential</Badge>}
                  {isSub(r) && <Badge tone="blue">Substitute</Badge>}
                  {r.calendar_status !== 'unknown' && <Badge tone={CALENDAR[r.calendar_status].tone}>{CALENDAR[r.calendar_status].label}</Badge>}
                </p>
                {r.comment && <p className="text-sm text-bear-muted">{r.comment}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {isOpen && r.response === 'pending' && (
                  <button className="grid size-10 place-items-center rounded-lg text-bear-gold hover:bg-bear-bg3" onClick={() => copyPoll([r])} aria-label={`Copy link for ${nameOf(r)}`} title="Copy their link">
                    <Copy size={16} aria-hidden />
                  </button>
                )}
                {isOpen && (me.is_admin || r.member_id === me.id) ? (
                  <div className="w-36">
                    <Select label={`Answer of ${nameOf(r)}`} hideLabel value={r.response} disabled={busy}
                      onChange={(p_response) => run(() => db.rpc('submit_rsvp_by_token', { p_token: r.rsvp_token, p_response, p_comment: r.comment }))}>
                      {r.response === 'pending' && <option value="pending" disabled>No answer</option>}
                      <option value="available">Available</option>
                      <option value="tentative">Maybe</option>
                      <option value="unavailable">Unavailable</option>
                    </Select>
                  </div>
                ) : <Badge tone={RESPONSE[r.response].tone}>{RESPONSE[r.response].label}</Badge>}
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
        {isOpen && notAsked.length > 0 && (
          <div className="mt-4 max-w-xs">
            <Select label="Ask someone else" value="" disabled={busy} onChange={askExtra}>
              <option value="" disabled>Choose…</option>
              {notAsked.map((m) => <option key={m.id} value={m.id}>{[m.name, m.role, m.is_substitute && 'substitute'].filter(Boolean).join(', ')}</option>)}
            </Select>
          </div>
        )}
        {shownPoll && (
          <div className="mt-4">
            <TextArea label="Your browser blocked copying. Select this text and copy it yourself:" rows={10} value={shownPoll} onChange={() => {}} />
          </div>
        )}
      </Section>}

      {me.is_admin && inquiry.status !== 'archived' && (
        <ReplySection key={`${inquiry.id}-${inquiry.status}-${inquiry.gig_type}`} step={step} inquiry={inquiry} original={original} lineup={lineup} settings={settings} />
      )}

      {isOpen ? (
        <div className="flex flex-wrap gap-2">
          {open
            ? <p className="w-full text-sm text-bear-muted">Once they choose a date, you ask the band and confirm the gig.</p>
            : <button className="btn-primary" disabled={busy || lineup.verdict === 'impossible'} onClick={confirmGig}>Confirm gig</button>}
          <button className="btn-danger" disabled={busy} onClick={() => setStatus('declined', 'Marked as declined')}>Mark as declined</button>
          <button className="btn-plain" disabled={busy} onClick={() => setStatus('archived', 'Archived')}>Archive</button>
        </div>
      ) : (
        inquiry.status === 'accepted' ? (
          <div className="flex flex-wrap items-center gap-4">
            {gigs.data?.[0] && <Link className="link" to={`/gigs/${gigs.data[0].id}`}>Go to the gig</Link>}
            <button className="btn-plain" disabled={busy} onClick={() => {
              if (!gigs.data?.[0] || window.confirm(MOVE_BACK)) run(() => db.rpc('reopen_inquiry', { p_inquiry_id: inquiry.id }), 'Moved back to requests')
            }}>Move back to requests</button>
          </div>
        ) : (
          <button className="btn-plain" disabled={busy} onClick={() => setStatus(polled.some((r) => r.response === 'pending') ? 'polling' : 'ready_to_reply', 'Reopened')}>Reopen request</button>
        )
      )}
    </>
  )
}

function ReplySection({ inquiry, original, lineup, settings, step }: { step: NextStep | null; inquiry: Inquiry; original: string | null; lineup: Lineup; settings: BandSettings }) {
  const { run, busy } = useRun()
  const [chosenKind, setKind] = useState<ReplyKind | null>(null)
  const [chosenLanguage, setLanguage] = useState<Language | null>(null)
  const language = chosenLanguage ?? detectLanguage(original)
  const [note, setNote] = useState('')
  const [edited, setEdited] = useState<string | null>(null)
  const [writing, setWriting] = useState(false)
  const files = useRows<WeddingFile>('wedding_file', {}, undefined, 'id,name')
  const [attach, setAttach] = useState(!inquiry.last_sent_at)
  const kind = chosenKind ?? suggestedReply(inquiry, step, lineup.verdict)
  const wedding = inquiry.gig_type === 'wedding'
  const open = openRequest(inquiry)
  const ownReply = kind === 'info' ? (wedding ? settings.wedding_reply : settings.event_reply) : null
  const fileName = wedding && kind === 'info' ? files.data?.[0]?.name : undefined
  const text = edited ?? (kind === 'answer' ? '' : ownReply ? standardText(ownReply, inquiry, language) : replyText(kind, inquiry, settings.band_name, language))

  const writeWithAi = async () => {
    setWriting(true)
    await run(async () => {
      // The AI needs the emails since the first one, which are only in Gmail
      let thread: string | undefined
      if (inquiry.gmail_thread_id && (inquiry.last_sent_at || kind === 'answer')) {
        try {
          thread = await readConversation(inquiry.gmail_thread_id)
        } catch (e) {
          if (kind === 'answer') throw e
          toast.error(`Written without the later emails. ${(e as Error).message}`)
        }
      }
      const reply = await callFunction<{ text: string }>('reply', { inquiry_id: inquiry.id, kind, language, note, thread, attachment: attach ? fileName : undefined }, 'AI replies are not set up yet (see the README)')
      setKind(kind) // keep it fixed: this text belongs to it
      setEdited(reply.text)
    }, 'Written. Check it before you use it.')
    setWriting(false)
  }
  const createDraft = () =>
    run(async () => {
      const [file] = fileName && attach ? await db.list<WeddingFile>('wedding_file') : []
      const reply_draft_id = await saveReplyDraft(inquiry, text, file)
      await db.update<Inquiry>('gig_inquiries', inquiry.id, { reply_draft_id })
    }, 'Draft is ready in Gmail')

  const tab = (k: typeof kind, label: string) => (
    <button className={`btn ${kind === k ? 'bg-bear-bg4' : 'text-bear-muted'}`} aria-pressed={kind === k} disabled={writing} onClick={() => {
      setKind(k)
      setEdited(null)
    }}>{label}</button>
  )
  const KINDS: Record<ReplyKind, string> = { info: open ? 'Offer dates' : 'First reply', accept: 'We can play', decline: "We can't", answer: 'Answer them' }
  return (
    <Category title="Reply to the organizer" open={!!step && step.step !== 'remind'}
      hint={inquiry.reply_draft_id ? 'A draft is waiting in Gmail' : `Suggested: ${KINDS[kind]}`}>
    <Section title="Write it" action={<div className="flex flex-wrap">{tab('info', open ? 'Offer dates' : 'First reply')}{!open && tab('accept', 'We can play')}{tab('decline', "We can't")}{inquiry.gmail_thread_id && tab('answer', 'Answer them')}</div>}>
      {!open && ['accept', 'decline'].includes(kind) && ['new', 'polling', 'ready_to_reply'].includes(inquiry.status) && !['complete', 'reduced'].includes(lineup.verdict) && (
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
      {kind === 'answer' && edited === null && <p className="mb-3 text-sm text-bear-muted">"Write with AI" reads the whole conversation and answers their last email. Tell it what to say in the field above.</p>}
      {kind === 'info' && open && !inquiry.offered_dates?.length && <p className="mb-3 text-sm text-bear-gold">Tick the dates to offer above, and they appear in this email.</p>}
      {kind === 'info' && (
        <p className="mb-3 text-sm text-bear-muted">
          {!ownReply ? `Add your standard reply to ${wedding ? 'wedding' : 'other'} requests under Settings to use it here.`
            : detectLanguage(ownReply) !== language && edited === null ? 'This is your standard email, in its own language. "Write with AI" translates it.'
            : 'Based on your standard email. "Write with AI" adapts it to their message.'}
        </p>
      )}
      <TextArea label="Message" rows={14} value={text} onChange={setEdited} />
      {fileName && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-5 accent-bear-amber" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Attach {fileName} to the Gmail draft
        </label>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button className="btn-plain" disabled={busy || !isGoogleConfigured || !text.trim()} onClick={createDraft}>
          {inquiry.reply_draft_id ? 'Update Gmail draft' : 'Create Gmail draft'}
        </button>
        <p className="text-sm text-bear-muted">
          {isGoogleConfigured ? 'Nothing is sent: you check and send it in Gmail.' : 'Set up Google to create drafts (see the README). Until then, copy the text into your email.'}
        </p>
      </div>
    </Section>
    </Category>
  )
}
