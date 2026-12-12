import { useState } from 'react'
import type { Inquiry } from '../lib/types'
import { Field, NumberField } from './ui'

export type InquiryDraft = Pick<
  Inquiry,
  'sender_name' | 'sender_email' | 'subject' | 'start_time' | 'end_time' | 'venue_name' | 'venue_address' | 'offered_fee'
> & { proposed_date: string | null }

const EMPTY: InquiryDraft = {
  sender_name: '', sender_email: '', subject: null, proposed_date: null, start_time: null, end_time: null,
  venue_name: null, venue_address: null, offered_fee: null,
}

export function InquiryForm({ initial = EMPTY, submitLabel, busy, onSubmit, onCancel, cancelLabel = 'Cancel' }: {
  initial?: InquiryDraft
  submitLabel: string
  busy: boolean
  onSubmit: (draft: InquiryDraft & { proposed_date: string }) => void
  onCancel: () => void
  cancelLabel?: string
}) {
  const [d, setD] = useState<InquiryDraft>({
    sender_name: initial.sender_name, sender_email: initial.sender_email, subject: initial.subject,
    proposed_date: initial.proposed_date, start_time: initial.start_time, end_time: initial.end_time,
    venue_name: initial.venue_name, venue_address: initial.venue_address, offered_fee: initial.offered_fee,
  })
  const set = (key: keyof InquiryDraft) => (value: string) => setD({ ...d, [key]: value || null })
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
      e.preventDefault()
      onSubmit({ ...d, proposed_date: d.proposed_date! })
    }}>
      <Field label="Organizer" required value={d.sender_name} onChange={(v) => setD({ ...d, sender_name: v })} />
      <Field label="Organizer's email" type="email" required value={d.sender_email} onChange={(v) => setD({ ...d, sender_email: v })} />
      <Field label="Subject" className="sm:col-span-2" value={d.subject} onChange={set('subject')} />
      <Field label="Date" type="date" required value={d.proposed_date} onChange={set('proposed_date')} />
      <NumberField label="Offered fee (€)" value={d.offered_fee} empty={null} onNumber={(v) => setD({ ...d, offered_fee: v })} />
      <Field label="Starts" type="time" value={d.start_time} onChange={set('start_time')} />
      <Field label="Ends" type="time" value={d.end_time} onChange={set('end_time')} />
      <Field label="Venue" value={d.venue_name} onChange={set('venue_name')} />
      <Field label="Venue address" value={d.venue_address} onChange={set('venue_address')} />
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>{submitLabel}</button>
        <button type="button" className="btn-plain" onClick={onCancel}>{cancelLabel}</button>
      </div>
    </form>
  )
}
