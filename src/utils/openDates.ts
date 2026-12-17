import { addDays, format, parseISO } from 'date-fns'
import type { Inquiry } from '../lib/types'
import { overlaps, rulesOn, type BusyTime, type Interval } from './availability'
import { shortDate, today } from './format'

/** A venue that asks which dates suit the band, instead of naming one. */
export const isOpen = (i: Pick<Inquiry, 'open_dates'>) => Boolean(i.open_dates?.length)

/** The possible dates still to come. */
export const comingDates = (i: Pick<Inquiry, 'open_dates'>, now = today()) => (i.open_dates ?? []).filter((d) => d >= now)

/** When a request is, in a few words: its date, or how many dates are possible. */
export function requestWhen(i: Pick<Inquiry, 'open_dates' | 'proposed_date'>): string {
  if (!isOpen(i)) return shortDate(i.proposed_date)
  const dates = i.open_dates!
  return `${dates.length} possible dates, ${format(parseISO(dates[0]), 'd MMM')} – ${format(parseISO(dates.at(-1)!), 'd MMM yyyy')}`
}

export interface Person {
  name: string
  /** Busy times from their Google Calendar. Undefined: not looked at. Null: not shared. */
  calendar?: Interval[] | null
  weekly: BusyTime[]
}

export interface DateCheck {
  date: string
  /** The title of a gig the band already has that day. */
  gig?: string
  /** Who can't. Never why: that is private. */
  cant: string[]
  /** Whose calendar wasn't looked at, and who has no weekly times either: they might be busy. */
  unsure: string[]
}

/** Who can play on each possible date, from calendars, weekly busy times and the gigs already planned. */
export function checkDates(
  dates: string[], window: (date: string) => Interval, people: Person[], gigs: { gig_date: string; title: string; status: string }[],
): DateCheck[] {
  const dayBefore = (date: string) => format(addDays(parseISO(date), -1), 'yyyy-MM-dd') // a night shift runs on
  return dates.map((date) => {
    const span = window(date)
    const gig = gigs.find((g) => g.gig_date === date && g.status !== 'cancelled')?.title
    const busy = (p: Person) => [...(p.calendar ?? []), ...rulesOn(dayBefore(date), p.weekly), ...rulesOn(date, p.weekly)].some((b) => overlaps(b, span))
    return {
      date,
      ...(gig && { gig }),
      cant: people.filter(busy).map((p) => p.name),
      unsure: people.filter((p) => !p.calendar && !p.weekly.length).map((p) => p.name),
    }
  })
}

/** In a few words, for the list of dates. */
export function checkText(c: DateCheck): { text: string; good: boolean } {
  if (c.gig) return { text: `Gig already: ${c.gig}`, good: false }
  if (c.cant.length) return { text: `${names(c.cant)} can't`, good: false }
  if (c.unsure.length) return { text: `Nobody busy as far as we know. Not known for ${names(c.unsure)}`, good: true }
  return { text: 'Everyone can', good: true }
}

export function names(list: string[]) {
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
}
