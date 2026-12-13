import { ExternalLink } from 'lucide-react'
import { gmailLink } from '../lib/gmailApi'
import type { GigType, InquiryStatus } from '../lib/types'
import { GIG_TYPES } from '../utils/format'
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

/** Only useful to whoever owns the mailbox. */
export function GmailLink({ threadId, account }: { threadId: string; account: string | null }) {
  return (
    <a className="link inline-flex items-center gap-1 text-sm" href={gmailLink(threadId, account)} target="_blank" rel="noreferrer">
      <ExternalLink size={14} aria-hidden /> Open in Gmail
    </a>
  )
}
