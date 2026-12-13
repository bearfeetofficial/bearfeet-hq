import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { useMe } from '../lib/auth'
import type { InquiryCandidate } from '../lib/gmailApi'
import { connectGoogle, isConnected, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { scanInbox, syncReplies } from '../lib/inquiries'
import { MailboxContext } from '../lib/mailbox'
import { db } from '../lib/supabase'
import type { BandSettings, Inquiry } from '../lib/types'

const EVERY = 5 * 60_000
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Checks the mailbox for new requests and replies: on a click, and then every few minutes while connected. */
export function MailboxProvider({ children }: { children: ReactNode }) {
  const enabled = useMe().is_admin && isGoogleConfigured
  const client = useQueryClient()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const [more, setMore] = useState(false)
  const [found, setFound] = useState<InquiryCandidate[]>([])
  const [skipped, setSkipped] = useState<InquiryCandidate[]>([])

  async function check(auto: boolean) {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await connectGoogle() // first, because browsers only allow the popup right after a click
      const [[settings], inquiries] = await Promise.all([db.list<BandSettings>('band_settings'), db.list<Inquiry>('gig_inquiries')])
      const replies = await syncReplies(inquiries)
      replies.forEach((i) => toast(`${i.sender_name} replied`, { icon: '💬', duration: 8000 }))

      // A backlog waits for a click, so the AI never works through it unasked
      if (!auto || !more) {
        const skip = [...inquiries, ...found, ...skipped].flatMap((i) => i.gmail_thread_id ?? [])
        const scan = await scanInbox(settings.gmail_query, skip, settings.band_name)
        setFound((f) => [...f, ...scan.requests])
        setSkipped((s) => [...s, ...scan.skipped])
        setMore(scan.more)
        if (scan.aiError) toast.error(`The AI could not read every email, so check these yourself. ${scan.aiError}`, { duration: 8000 })
        if (scan.requests.length || !auto) {
          toast([
            scan.requests.length ? `${count(scan.requests.length, 'new gig request')} to check` : 'No new gig requests',
            scan.skipped.length && `${count(scan.skipped.length, 'other email')} skipped`,
            scan.more && 'there are more to check',
          ].filter(Boolean).join(', '))
        }
      }
      setCheckedAt(new Date())
    } catch (e) {
      if (!auto) toast.error((e as Error).message)
    } finally {
      await client.invalidateQueries({ queryKey: ['gig_inquiries'] })
      running.current = false
      setBusy(false)
    }
  }

  const autoCheck = useEffectEvent(() => {
    if (isConnected()) check(true)
  })
  useEffect(() => {
    if (!enabled) return
    preloadGoogle().catch(() => {}) // reported when the button is used
    const timer = setInterval(() => autoCheck(), EVERY)
    return () => clearInterval(timer)
  }, [enabled])

  const move = (email: InquiryCandidate, toFound?: InquiryCandidate) => {
    setSkipped((s) => s.filter((c) => c !== email))
    setFound((f) => [...(toFound ? [toFound] : []), ...f.filter((c) => c !== email)])
  }
  return <MailboxContext value={{ enabled, busy, checkedAt, more, found, skipped, check: () => check(false), move }}>{children}</MailboxContext>
}
