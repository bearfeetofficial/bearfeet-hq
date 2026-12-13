import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Centered, Loading, MapLink, TextArea } from '../components/ui'
import { db, supabase } from '../lib/supabase'
import { useRun } from '../lib/hooks'
import type { PublicRsvp, RsvpResponse } from '../lib/types'
import { euro, longDate, timeRange } from '../utils/format'

export default function RsvpPublic() {
  const { token } = useParams()
  const { data, isPending, isError } = useQuery({
    queryKey: ['rsvp', token],
    queryFn: () => db.rpc<PublicRsvp | null>('get_rsvp_by_token', { p_token: token }),
  })
  if (isPending) return <Loading />
  if (isError || !data) {
    return <Centered title="This link doesn't work"><p>Check that you copied the whole link, or ask for a new one.</p></Centered>
  }
  return <RsvpForm key={token} rsvp={data} token={token!} />
}

function RsvpForm({ rsvp, token }: { rsvp: PublicRsvp; token: string }) {
  const { run, busy } = useRun()
  const loggedIn = useQuery({ queryKey: ['loggedIn'], queryFn: async () => Boolean((await supabase.auth.getSession()).data.session) }).data
  const [comment, setComment] = useState(rsvp.comment ?? '')
  const answered = rsvp.response !== 'pending'
  const submit = (response: RsvpResponse) =>
    run(() => db.rpc('submit_rsvp_by_token', { p_token: token, p_response: response, p_comment: comment || null }), 'Thanks, saved!')

  const when = timeRange(rsvp.start_time, rsvp.end_time)
  const choice = (response: RsvpResponse, selected: string) =>
    `btn min-h-16 text-lg ${rsvp.response === response ? selected : 'bg-bear-bg4 hover:bg-bear-bg4/70'}`
  return (
    <main className="mx-auto max-w-md p-5 pt-8">
      <p className="text-sm text-bear-amber">{rsvp.band_name}</p>
      <h1 className="mt-1 mb-5 text-2xl font-semibold">Hi {rsvp.member_name}, can you play?</h1>
      <div className="card mb-5 grid gap-1">
        <p className="text-lg font-medium">{longDate(rsvp.proposed_date)}</p>
        {when && <p>{when}</p>}
        <p>{rsvp.venue_name ?? 'Venue to be confirmed'}</p>
        <MapLink address={rsvp.venue_address} />
        <p className="text-bear-muted">{rsvp.offered_fee != null ? `Fee: ${euro(rsvp.offered_fee)}` : 'Fee to be discussed'}</p>
      </div>
      {rsvp.is_open ? (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <button className={choice('available', 'bg-bear-green text-bear-bg')} aria-pressed={rsvp.response === 'available'} disabled={busy} onClick={() => submit('available')}>
              <Check aria-hidden /> Available
            </button>
            <button className={choice('unavailable', 'bg-bear-red text-bear-bg')} aria-pressed={rsvp.response === 'unavailable'} disabled={busy} onClick={() => submit('unavailable')}>
              <X aria-hidden /> Unavailable
            </button>
          </div>
          {answered && <p role="status" className="text-center text-sm text-bear-muted">Your answer is saved. You can still change it.</p>}
          <TextArea label="Comment (optional)" rows={2} value={comment} onChange={setComment} placeholder="e.g. I can be there from 18:00" />
          {answered && comment !== (rsvp.comment ?? '') && (
            <button className="btn-plain" disabled={busy} onClick={() => submit(rsvp.response)}>Save comment</button>
          )}
        </div>
      ) : (
        <p className="text-center text-bear-muted">This request is closed{answered && `. Your answer was: ${rsvp.response}`}.</p>
      )}
      {loggedIn && <p className="mt-6 text-center"><Link className="link" to="/">Back to the app</Link></p>}
    </main>
  )
}
