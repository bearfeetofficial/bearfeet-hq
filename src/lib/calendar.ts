import { createContext, use } from 'react'

export interface CalendarLink {
  /** The Google account whose calendar follows the app, or null. */
  account: string | null
  busy: boolean
  syncedAt: Date | null
  /** Why the last try failed. */
  problem: string | null
  /** Connects when needed, so call it right after a click. */
  sync: () => Promise<void>
}

export const CalendarContext = createContext<CalendarLink | null>(null)
export const useCalendar = () => use(CalendarContext)!
