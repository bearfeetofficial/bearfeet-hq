import type { BookerKind, GigType } from '../lib/types'
import { format, parseISO } from 'date-fns'

export const longDate = (iso: string) => format(parseISO(iso), 'EEEE d MMMM yyyy')
export const shortDate = (iso: string) => format(parseISO(iso), 'EEE d MMM yyyy')
export const today = () => format(new Date(), 'yyyy-MM-dd')
export const time = (t: string | null) => t?.slice(0, 5) ?? ''
export const timeRange = (start: string | null, end: string | null) => [time(start), time(end)].filter(Boolean).join(' – ')
export const euro = (n: number) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(n)
export const mapUrl = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`

export function duration(seconds: number | null): string {
  if (!seconds) return ''
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** "3:45" or "4" (minutes) to seconds; null when empty or unreadable. */
export function parseDuration(text: string): number | null {
  const m = text.trim().match(/^(\d+)(?::([0-5]?\d))?$/)
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null
}

export const GIG_TYPES: Record<GigType, string> = { wedding: 'Wedding ceremony', event: 'Event' }
export const BOOKER_KINDS: Record<BookerKind, string> = { wedding: 'Wedding', private: 'Private party', company: 'Company', public: 'Public event or venue' }
export const MOVE_BACK = 'Move this back to the requests? The gig is removed, with its payouts, set list and notes. The request and everyone\'s answers stay.'
