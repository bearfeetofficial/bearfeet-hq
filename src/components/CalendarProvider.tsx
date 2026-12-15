import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useMe } from '../lib/auth'
import { syncCalendar } from '../lib/bandCalendar'
import { CalendarContext } from '../lib/calendar'
import { connectCalendar, hasCalendar, isGoogleConfigured, wantCalendar } from '../lib/googleAuth'
import { useRows, useSettings } from '../lib/hooks'
import { useMailbox } from '../lib/mailbox'
import type { Gig, Rehearsal } from '../lib/types'

/** Keeps the band's Google Calendar up to date: shortly after a gig or rehearsal changes, while Google is connected. */
export function CalendarProvider({ children }: { children: ReactNode }) {
  const me = useMe()
  const client = useQueryClient()
  const { checkedAt } = useMailbox()
  const settings = useSettings()
  const account = (me.is_admin && isGoogleConfigured && settings?.calendar_account) || null
  const gigs = useRows<Gig>('gigs', {}, 'gig_date').data
  const rehearsals = useRows<Rehearsal>('rehearsals', {}, 'rehearsal_date').data
  const running = useRef(false)
  const again = useRef(false)
  const [busy, setBusy] = useState(false)
  const [syncedAt, setSyncedAt] = useState<Date | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function run() {
    if (!account) return
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    setBusy(true)
    try {
      do {
        again.current = false
        const result = await syncCalendar(account)
        if (!result) throw new Error(`You are connected with another Google account. The band calendar is the one of ${account}.`)
      } while (again.current)
      setProblem(null)
      setSyncedAt(new Date())
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      running.current = false
      setBusy(false)
      await client.invalidateQueries({ queryKey: ['band-events'] })
      await client.invalidateQueries({ queryKey: ['gigs'] })
    }
  }

  const autoSync = useEffectEvent(() => {
    if (hasCalendar()) run()
  })
  useEffect(() => {
    wantCalendar(Boolean(account))
    if (!account || !gigs || !rehearsals) return
    const timer = setTimeout(() => autoSync(), 1500)
    return () => clearTimeout(timer)
  }, [account, gigs, rehearsals, checkedAt])

  const sync = async () => {
    try {
      await connectCalendar()
    } catch (e) {
      return setProblem((e as Error).message)
    }
    await run()
  }
  return <CalendarContext value={{ account, busy, syncedAt, problem, sync }}>{children}</CalendarContext>
}
