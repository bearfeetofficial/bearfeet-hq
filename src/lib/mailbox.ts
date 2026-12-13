import { createContext, use } from 'react'
import type { InquiryCandidate } from './gmailApi'

export interface Mailbox {
  /** Only for admins, once Google is set up. */
  enabled: boolean
  busy: boolean
  checkedAt: Date | null
  more: boolean
  found: InquiryCandidate[]
  skipped: InquiryCandidate[]
  check: () => void
  /** Takes an email off the list it is on, and optionally puts it on the list to check. */
  move: (email: InquiryCandidate, toFound?: InquiryCandidate) => void
}

export const MailboxContext = createContext<Mailbox | null>(null)
export const useMailbox = () => use(MailboxContext)!
