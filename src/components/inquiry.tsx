import { ExternalLink, MailSearch } from 'lucide-react'
import { gmailLink } from '../lib/gmailApi'
import { useMailbox } from '../lib/mailbox'
import type { BookerKind, GigType, Inquiry, InquiryStatus } from '../lib/types'
import { conversation } from '../utils/conversation'
import { BOOKER_KINDS, GIG_TYPES, shortDate } from '../utils/format'
import { Badge, type Tone } from './ui'

const STATUS: Record<InquiryStatus, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'amber' },
  polling: { label: 'Asking the band', tone: 'blue' },
  ready_to_reply: { label: 'Ready to reply', tone: 'green' },
  accepted: { label: 'Accepted', tone: 'grey' },
  declined: { label: 'Declined', tone: 'grey' },
  archived: { label: 'Archived', tone: 'grey' },
}

export function InquiryBadge({ status }: { status: InquiryStatus }) {
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
}

export function GigTypeBadge({ type }: { type: GigType | null }) {
  return type && <Badge tone={type === 'wedding' ? 'amber' : 'blue'}>{GIG_TYPES[type]}</Badge>
}

export function KindBadge({ kind }: { kind: BookerKind | null | undefined }) {
  return kind && <Badge tone={kind === 'wedding' ? 'amber' : 'blue'}>{BOOKER_KINDS[kind]}</Badge>
}

/** Only useful to whoever owns the mailbox. */
export function GmailLink({ threadId, account }: { threadId: string; account: string | null }) {
  return (
    <a className="link inline-flex items-center gap-1 text-sm" href={gmailLink(threadId, account)} target="_blank" rel="noreferrer">
      <ExternalLink size={14} aria-hidden /> Open in Gmail
    </a>
  )
}

export function ConversationBadge({ inquiry }: { inquiry: Inquiry }) {
  const c = conversation(inquiry)
  if (!c) return null
  if (c.state === 'waiting') return <Badge tone="grey">You wrote {shortDate(c.since)}</Badge>
  return c.state === 'replied' ? <Badge tone="green">They replied</Badge> : <Badge tone="grey">Not answered yet</Badge>
}

/** Looks for new requests and for replies. */
export function CheckEmailButton() {
  const { enabled, busy, more, check } = useMailbox()
  return enabled && (
    <button className="btn-primary" disabled={busy} onClick={check}>
      <MailSearch size={18} aria-hidden /> {busy ? 'Checking…' : more ? 'Check more emails' : 'Check my email'}
    </button>
  )
}
