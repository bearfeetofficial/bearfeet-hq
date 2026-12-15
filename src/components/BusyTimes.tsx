import { Plus, X } from 'lucide-react'
import type { BusyTime } from '../utils/availability'
import { Field } from './ui'

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const

/** Times that come back every week, so they don't have to be in a calendar. */
export function BusyTimes({ value, onChange }: { value: BusyTime[]; onChange: (value: BusyTime[]) => void }) {
  const set = (index: number, changes: Partial<BusyTime>) => onChange(value.map((b, i) => (i === index ? { ...b, ...changes } : b)))
  return (
    <div>
      {value.map((b, i) => (
        <div key={i} className="mb-3 rounded-lg border border-bear-border p-3">
          <div className="mb-3 flex flex-wrap gap-x-3 gap-y-2 text-sm" role="group" aria-label="Days">
            {DAYS.map(([day, label]) => (
              <label key={day} className="flex items-center gap-1.5"><input type="checkbox" className="size-5 accent-bear-amber" checked={b.days.includes(day)}
                onChange={() => set(i, { days: b.days.includes(day) ? b.days.filter((d) => d !== day) : [...b.days, day] })} /> {label}</label>
            ))}
          </div>
          <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <Field label="From" type="time" required value={b.from} onChange={(v) => set(i, { from: v })} />
            <Field label="To" type="time" required value={b.to} onChange={(v) => set(i, { to: v })} />
            <button type="button" className="btn-plain" onClick={() => onChange(value.filter((_, x) => x !== i))}><X size={16} aria-hidden /> Remove</button>
          </div>
        </div>
      ))}
      <button type="button" className="btn-plain" onClick={() => onChange([...value, { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' }])}><Plus size={16} aria-hidden /> Add a weekly time</button>
    </div>
  )
}
