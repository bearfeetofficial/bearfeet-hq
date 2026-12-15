import { useState } from 'react'
import { format } from 'date-fns'
import { CalendarCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useCalendar } from '../lib/calendar'
import { mailbox } from '../lib/gmailApi'
import { connectCalendar } from '../lib/googleAuth'
import { useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { BandSettings } from '../lib/types'
import { Section } from './ui'

/** Puts the band's gigs and rehearsals in its Google Calendar, and takes over what is in there. */
export function BandCalendar() {
  const { account, busy: syncing, syncedAt, problem, sync } = useCalendar()
  const { run, busy } = useRun()
  const [asking, setAsking] = useState<string | null>(null)
  const prepare = () => run(async () => {
    await connectCalendar()
    setAsking(await mailbox())
  })
  const turn = (calendar_account: string | null, message: string) => run(() => db.update<BandSettings>('band_settings', 1, { calendar_account }), message)
  return (
    <Section title="Band calendar in Google">
      {account ? (
        <>
          <p className="mb-3 text-sm text-bear-muted">
            Confirmed gigs and rehearsals go to the calendar of <span className="text-bear-text">{account}</span>, and follow changes while you are connected with Google.
            {' '}Change those in the app, not in Google. Events you made in Google yourself are never changed.
          </p>
          <p className="mb-3 text-sm" aria-live="polite">{syncing ? 'Updating…' : problem ? <span className="text-bear-gold">{problem}</span> : syncedAt ? `Up to date since ${format(syncedAt, 'HH:mm')}` : 'Not updated since you opened the app.'}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={syncing} onClick={sync}><CalendarCheck size={16} aria-hidden /> Update now</button>
            <Link className="btn-plain" to="/calendar/import">Take over from Google</Link>
            <button className="btn-plain" disabled={busy} onClick={() => window.confirm('Stop updating Google Calendar? What is in there stays.') && turn(null, 'Stopped')}>Stop</button>
          </div>
        </>
      ) : asking ? (
        <>
          <p className="mb-3 text-sm">Put all confirmed gigs and rehearsals from today on in the main calendar of <span className="font-semibold">{asking}</span>? Everyone who can see that calendar will see them. Fees and contacts are left out.</p>
          <p className="mb-3 text-sm text-bear-muted">Already have gigs in there? Take them over first, so the app knows they are the same.</p>
          <div className="flex flex-wrap gap-2">
            <Link className="btn-plain" to="/calendar/import">First take over what is there</Link>
            <button className="btn-primary" disabled={busy} onClick={() => turn(asking, 'Band calendar linked')}>Yes, link this calendar</button>
            <button className="btn-plain" onClick={() => setAsking(null)}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm text-bear-muted">Put confirmed gigs and rehearsals in the band's Google Calendar by itself, and take over the gigs that are in there now. Choose the band's Gmail account in Google's window.</p>
          <button className="btn-primary" disabled={busy} onClick={prepare}><CalendarCheck size={16} aria-hidden /> Link the band calendar</button>
        </>
      )}
    </Section>
  )
}
