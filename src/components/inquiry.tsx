import type { InquiryStatus } from '../lib/types'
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
