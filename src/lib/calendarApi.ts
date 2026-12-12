import { googleFetch } from './googleAuth'
import type { CalendarStatus } from './types'

/**
 * The part of the day that matters for a gig. With a start time: from 3 hours
 * before (travel, soundcheck) to the end, so an office job doesn't clash with an
 * evening show. Without one: the whole day.
 */
export function gigWindow(date: string, start: string | null, end: string | null): { from: Date; to: Date } {
  const at = (time: string) => new Date(`${date}T${time.slice(0, 5)}:00`)
  if (!start) {
    const from = at('00:00')
    const to = new Date(from)
    to.setDate(to.getDate() + 1)
    return { from, to }
  }
  const from = at(start)
  const to = end ? at(end) : new Date(from.getTime() + 4 * 3600_000)
  if (to <= from) to.setDate(to.getDate() + 1) // ends after midnight
  return { from: new Date(from.getTime() - 3 * 3600_000), to }
}

/** Free/busy per calendar. Calendars that aren't shared with you come back as 'unknown'. */
export async function checkCalendars(
  calendarIds: string[],
  window: { from: Date; to: Date },
): Promise<Map<string, CalendarStatus>> {
  const result = new Map<string, CalendarStatus>()
  if (!calendarIds.length) return result
  const res = await googleFetch<{
    calendars: Record<string, { busy?: unknown[]; errors?: unknown[] }>
  }>('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST',
    body: {
      timeMin: window.from.toISOString(),
      timeMax: window.to.toISOString(),
      items: calendarIds.map((id) => ({ id })),
    },
  })
  for (const id of calendarIds) {
    const c = res.calendars[id]
    result.set(id, !c || c.errors?.length ? 'unknown' : c.busy?.length ? 'busy' : 'free')
  }
  return result
}
