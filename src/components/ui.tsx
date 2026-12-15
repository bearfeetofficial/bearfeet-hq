import { createContext, useContext, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import { mapUrl } from '../utils/format'
import { tint } from '../utils/colors'

export function Centered({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-sm text-center">
        <h1 className="mb-3 text-2xl font-semibold">{title}</h1>
        <div className="text-bear-muted">{children}</div>
      </div>
    </div>
  )
}

export function Loading() {
  return <p role="status" className="p-8 text-center text-bear-muted">Loading…</p>
}

export function PageHeader({ title, back, children }: { title: string; back?: { to: string; label: string }; children?: ReactNode }) {
  return (
    <header className="mb-6">
      {back && (
        <Link to={back.to} className="mb-2 inline-flex items-center gap-1 text-sm text-bear-muted hover:text-bear-text">
          <ArrowLeft size={16} aria-hidden /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </header>
  )
}

const InCategory = createContext(false)

/** A card that stays closed until you tap it. Sections inside it lose their own card.
 *  It opens by itself when a required field inside it is empty on save, so the browser can point at it. */
export function Category({ title, hint, open, children }: { title: string; hint?: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details className="group card mb-3 p-0" open={open} onInvalidCapture={(e) => { e.currentTarget.open = true }}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          {hint && <span className="block truncate text-sm text-bear-muted">{hint}</span>}
        </span>
        <ChevronDown size={20} aria-hidden className="shrink-0 text-bear-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="divide-y divide-bear-border border-t border-bear-border px-4">
        <InCategory.Provider value>{children}</InCategory.Provider>
      </div>
    </details>
  )
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  if (useContext(InCategory)) return (
    <section className="py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-bear-muted">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
  return (
    <section className="card mb-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="card text-center text-sm text-bear-muted">{children}</p>
}

const TONES = {
  amber: 'bg-bear-amber/15 text-bear-gold',
  green: 'bg-bear-green/15 text-bear-green',
  red: 'bg-bear-red/15 text-bear-red',
  blue: 'bg-bear-blue/15 text-bear-blue',
  purple: 'bg-bear-purple/15 text-bear-purple',
  grey: 'bg-bear-bg4 text-bear-muted',
}
export type Tone = keyof typeof TONES

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>{children}</span>
}

export function MapLink({ address }: { address: string | null }) {
  if (!address) return null
  return (
    <a href={mapUrl(address)} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1 text-sm">
      <MapPin size={14} aria-hidden /> {address}
    </a>
  )
}

/** One tappable row in a list of gigs, rehearsals, requests… */
export function RowLink({ to, title, subtitle, color, children }: { color?: string; to: string; title: string; subtitle: ReactNode; children?: ReactNode }) {
  return (
    <Link to={to} style={tint(color)} className="card flex items-center justify-between gap-3 hover:border-bear-amber/50">
      <div className="min-w-0">
        <p className="truncate font-medium">{title}</p>
        <p className="mt-0.5 text-sm text-bear-muted">{subtitle}</p>
      </div>
      {children}
    </Link>
  )
}

interface FieldProps {
  label: string
  value: string | number | null
  onChange: (value: string) => void
  type?: string
  required?: boolean
  disabled?: boolean
  placeholder?: string
  step?: string
  min?: string
  max?: string
  autoComplete?: string
  className?: string
  hint?: string
}

export function Field({ label, value, onChange, className = '', hint, ...input }: FieldProps) {
  return (
    <label className={`block min-w-0 text-sm ${className}`}>
      <span className="mb-1 block text-bear-muted">{label}</span>
      <input className="input" value={input.type === 'time' && value ? String(value).slice(0, 5) : (value ?? '')} onChange={(e) => onChange(e.target.value)} {...input} />
      {hint && <span className="mt-1 block text-xs text-bear-muted">{hint}</span>}
    </label>
  )
}

/** A number input that can be emptied while typing; empty counts as `empty`. */
export function NumberField<T extends number | null>({ value, empty, onNumber, ...rest }: Omit<FieldProps, 'value' | 'onChange' | 'type'> & { value: T; empty: T; onNumber: (value: number | T) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value))
  const shown = (text === '' ? empty : Number(text)) === value ? text : String(value ?? '')
  return (
    <Field {...rest} type="number" step={rest.step ?? 'any'} min={rest.min ?? '0'} value={shown}
      onChange={(t) => {
        setText(t)
        onNumber(t === '' ? empty : Number(t))
      }} />
  )
}

export function TextArea({ label, value, onChange, rows = 4, placeholder }: { label: string; value: string | null; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-bear-muted">{label}</span>
      <textarea className="input" rows={rows} placeholder={placeholder} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

export function Select({ label, value, onChange, children, disabled, hideLabel }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode; disabled?: boolean; hideLabel?: boolean }) {
  return (
    <label className="block min-w-0 text-sm">
      <span className={hideLabel ? 'sr-only' : 'mb-1 block text-bear-muted'}>{label}</span>
      <select className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </label>
  )
}
