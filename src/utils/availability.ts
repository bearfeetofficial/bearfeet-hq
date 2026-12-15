import { addDays, format, parseISO } from 'date-fns'

export interface Interval { from: Date; to: Date }

/** A time that comes back every week, such as work. Days: 0 is Sunday. */
export interface BusyTime { days: number[]; from: string; to: string }

const at = (date: string, time: string) => new Date(`${date}T${time.slice(0, 5)}:00`)

/** From and to on this date; a `to` that isn't later is on the next day. */
export function interval(date: string, from: string, to: string): Interval {
  const end = at(date, to)
  const start = at(date, from)
  return { from: start, to: end > start ? end : at(format(addDays(parseISO(date), 1), 'yyyy-MM-dd'), to) }
}

export const rulesOn = (date: string, rules: BusyTime[]) =>
  rules.filter((r) => r.days.includes(parseISO(date).getDay())).map((r) => interval(date, r.from, r.to))

export const overlaps = (a: Interval, b: Interval) => a.from < b.to && b.from < a.to

/** Every date from the first to the last, both included. */
export function datesBetween(first: string, last: string): string[] {
  const dates: string[] = []
  for (let d = first; d <= last && dates.length < 400; d = format(addDays(parseISO(d), 1), 'yyyy-MM-dd')) dates.push(d)
  return dates
}

/** The parts of a window in which nobody is busy, when they are long enough. */
export function freeSlots(window: Interval, busy: Interval[], minutes: number): Interval[] {
  const free: Interval[] = []
  let from = window.from
  const add = (to: Date) => {
    if (to.getTime() - from.getTime() >= minutes * 60_000) free.push({ from, to })
  }
  for (const b of busy.filter((x) => overlaps(x, window)).sort((a, c) => a.from.getTime() - c.from.getTime())) {
    add(b.from)
    if (b.to > from) from = b.to
  }
  add(window.to)
  return free
}
