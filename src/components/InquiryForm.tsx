import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import toast from 'react-hot-toast'
import { useMe } from '../lib/auth'
import { readMessage } from '../lib/extract'
import type { Inquiry } from '../lib/types'
import { GIG_TYPES, today } from '../utils/format'
import { Field, NumberField, Select, TextArea } from './ui'

export type InquiryDraft = Pick<
  Inquiry,
  | 'sender_name' | 'sender_email' | 'sender_phone' | 'organization' | 'subject' | 'start_time' | 'end_time' | 'venue_name'
  | 'venue_address' | 'offered_fee' | 'gig_type' | 'event_type' | 'occasion' | 'audience_size' | 'gig_size' | 'bring_pa' | 'notes' | 'raw_snippet'
> & { proposed_date: string | null }

const EMPTY: InquiryDraft = {
  sender_name: '', sender_email: '', sender_phone: null, organization: null, subject: null, proposed_date: null,
  start_time: null, end_time: null, venue_name: null, venue_address: null, offered_fee: null, gig_type: null, event_type: null, occasion: null,
  audience_size: null, gig_size: null, bring_pa: null, notes: null, raw_snippet: null,
}

export function InquiryForm({ initial = EMPTY, submitLabel, busy, onSubmit, onCancel, cancelLabel = 'Cancel', showEmail = true }: {
  initial?: InquiryDraft
  submitLabel: string
  busy: boolean
  onSubmit: (draft: InquiryDraft & { proposed_date: string }) => void
  onCancel: () => void
  cancelLabel?: string
  showEmail?: boolean
}) {
  const me = useMe()
  const [reading, setReading] = useState(false)
  // Only the form's own columns: `initial` can be a whole database row
  const [d, setD] = useState<InquiryDraft>(
    () => Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k as keyof InquiryDraft] ?? EMPTY[k as keyof InquiryDraft]])) as unknown as InquiryDraft,
  )
  const set = (key: keyof InquiryDraft) => (value: string) => setD({ ...d, [key]: value || null })

  async function fillIn() {
    setReading(true)
    try {
      const { isRequest, fields } = await readMessage({ text: d.raw_snippet!, sent_on: today(), subject: d.subject ?? '' })
      setD((now) => ({ ...now, ...fields }))
      if (isRequest) toast.success('Filled in. Check the details.')
      else toast("This doesn't look like a gig request. Check what was filled in.", { icon: '🤔' })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReading(false)
    }
  }

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
      e.preventDefault()
      onSubmit({ ...d, proposed_date: d.proposed_date! })
    }}>
      {showEmail && (
        <div className="sm:col-span-2">
          <TextArea label="Their message (optional)" rows={6} value={d.raw_snippet} onChange={(v) => setD({ ...d, raw_snippet: v })} placeholder="Paste the email or chat message here" />
          {me.is_admin && (
            <button type="button" className="btn-plain mt-2" disabled={reading || !d.raw_snippet?.trim()} onClick={fillIn}>
              <Sparkles size={16} aria-hidden /> {reading ? 'Reading…' : 'Fill in the form with AI'}
            </button>
          )}
        </div>
      )}
      <Field label="Organizer" required value={d.sender_name} onChange={(v) => setD({ ...d, sender_name: v })} />
      <Field label="Organizer's email" type="email" required value={d.sender_email} onChange={(v) => setD({ ...d, sender_email: v })} />
      <Field label="Phone" type="tel" value={d.sender_phone} onChange={set('sender_phone')} />
      <Field label="Organization" value={d.organization} onChange={set('organization')} />
      <Field label="Subject" className="sm:col-span-2" value={d.subject} onChange={set('subject')} />
      <Field label="Date" type="date" required value={d.proposed_date} onChange={set('proposed_date')} />
      <NumberField label="Offered fee (€)" value={d.offered_fee} empty={null} onNumber={(v) => setD({ ...d, offered_fee: v })} />
      <Field label="Starts" type="time" value={d.start_time} onChange={set('start_time')} />
      <Field label="Ends" type="time" value={d.end_time} onChange={set('end_time')} />
      <Field label="Venue" value={d.venue_name} onChange={set('venue_name')} />
      <Field label="Venue address" value={d.venue_address} onChange={set('venue_address')} />
      <Select label="Type of gig" value={d.gig_type ?? ''} onChange={set('gig_type')}>
        <option value="">Not sorted yet</option>
        {Object.entries(GIG_TYPES).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
      </Select>
      <Field label="Kind of event" placeholder="Wedding, festival, café…" value={d.event_type} onChange={set('event_type')} />
      <NumberField label="Audience (people)" step="1" value={d.audience_size} empty={null} onNumber={(v) => setD({ ...d, audience_size: v })} />
      <Select label="Size of the gig" value={d.gig_size ?? ''} onChange={set('gig_size')}>
        <option value="">Unknown</option>
        <option value="small">Small (up to 100)</option>
        <option value="medium">Medium (100 to 400)</option>
        <option value="large">Large (400+ or festival)</option>
      </Select>
      <Select label="Sound system (PA)" value={d.bring_pa == null ? '' : d.bring_pa ? 'band' : 'venue'} onChange={(v) => setD({ ...d, bring_pa: v === '' ? null : v === 'band' })}>
        <option value="">Unknown</option>
        <option value="band">We bring it</option>
        <option value="venue">It's there</option>
      </Select>
      <div className="sm:col-span-2">
        <TextArea label="Other details" value={d.notes} onChange={set('notes')} placeholder="Other dates, sets, arrival, power, parking, food…" />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary" disabled={busy || reading}>{submitLabel}</button>
        <button type="button" className="btn-plain" onClick={onCancel}>{cancelLabel}</button>
      </div>
    </form>
  )
}
