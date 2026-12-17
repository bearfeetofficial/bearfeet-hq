import { useState } from 'react'
import { Plus, Sparkles, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { useMe } from '../lib/auth'
import { readMessage } from '../lib/extract'
import type { Inquiry } from '../lib/types'
import { datesBetween } from '../utils/availability'
import { MAX_OPEN_DATES } from '../utils/extraction'
import { GIG_TYPES, shortDate, today } from '../utils/format'
import { Field, NumberField, Select, TextArea } from './ui'

export type InquiryDraft = Pick<
  Inquiry,
  | 'sender_name' | 'sender_email' | 'sender_phone' | 'organization' | 'subject' | 'start_time' | 'end_time' | 'venue_name'
  | 'venue_address' | 'offered_fee' | 'gig_type' | 'event_type' | 'occasion' | 'audience_size' | 'gig_size' | 'bring_pa' | 'notes' | 'raw_snippet' | 'open_dates'
> & { proposed_date: string | null }

const EMPTY: InquiryDraft = {
  sender_name: '', sender_email: '', sender_phone: null, organization: null, subject: null, proposed_date: null,
  start_time: null, end_time: null, venue_name: null, venue_address: null, offered_fee: null, gig_type: null, event_type: null, occasion: null,
  audience_size: null, gig_size: null, bring_pa: null, notes: null, raw_snippet: null, open_dates: null,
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
      if (d.open_dates) {
        const dates = [...new Set(d.open_dates)].sort()
        if (!dates.length) return toast.error('Add the dates they could have you.')
        // One date is a normal request
        return onSubmit({ ...d, open_dates: dates.length > 1 ? dates : null, proposed_date: dates.at(-1)! })
      }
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
      <div className="sm:col-span-2">
        <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label="Date">
          <button type="button" className={`btn ${d.open_dates ? 'text-bear-muted' : 'bg-bear-bg4'}`} aria-pressed={!d.open_dates}
            onClick={() => setD({ ...d, open_dates: null, proposed_date: d.open_dates?.[0] ?? d.proposed_date })}>One date</button>
          <button type="button" className={`btn ${d.open_dates ? 'bg-bear-bg4' : 'text-bear-muted'}`} aria-pressed={Boolean(d.open_dates)}
            onClick={() => setD({ ...d, open_dates: d.open_dates ?? (d.proposed_date ? [d.proposed_date] : []) })}>Several possible dates</button>
        </div>
        {d.open_dates
          ? <OpenDates dates={d.open_dates} onChange={(open_dates) => setD({ ...d, open_dates })} />
          : <Field label="Date" type="date" required value={d.proposed_date} onChange={set('proposed_date')} />}
      </div>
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

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** The dates a venue could have us: one by one, or every Wednesday in a period. */
function OpenDates({ dates, onChange }: { dates: string[]; onChange: (dates: string[]) => void }) {
  const [one, setOne] = useState('')
  const [day, setDay] = useState('3')
  const [from, setFrom] = useState(today())
  const [until, setUntil] = useState('')
  const add = (more: string[]) => {
    const all = [...new Set([...dates, ...more])].sort()
    if (all.length > MAX_OPEN_DATES) toast(`Kept the first ${MAX_OPEN_DATES} dates.`)
    onChange(all.slice(0, MAX_OPEN_DATES))
  }
  const sorted = [...dates].sort()
  return (
    <div>
      <p className="mb-2 text-sm text-bear-muted">For a place that asks which dates suit you. You pick the ones to offer on the request.</p>
      {sorted.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2">
          {sorted.map((date) => (
            <li key={date} className="flex items-center gap-1 rounded-lg bg-bear-bg3 py-1 pr-1 pl-3 text-sm">
              {shortDate(date)}
              <button type="button" className="grid size-7 place-items-center rounded text-bear-muted hover:text-bear-text" aria-label={`Remove ${shortDate(date)}`} onClick={() => onChange(dates.filter((x) => x !== date))}><X size={14} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="Add a date" type="date" value={one} onChange={setOne} />
        <button type="button" className="btn-plain" disabled={!one} onClick={() => {
          add([one])
          setOne('')
        }}><Plus size={16} aria-hidden /> Add</button>
      </div>
      <div className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <Select label="Or every" value={day} onChange={setDay}>
          {WEEKDAYS.map((name, i) => <option key={name} value={(i + 1) % 7}>{name}</option>)}
        </Select>
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="Until" type="date" value={until} onChange={setUntil} />
        <button type="button" className="btn-plain" disabled={!from || !until || from > until} onClick={() => add(datesBetween(from, until).filter((d) => new Date(`${d}T12:00`).getDay() === Number(day)))}>
          <Plus size={16} aria-hidden /> Add
        </button>
      </div>
    </div>
  )
}
