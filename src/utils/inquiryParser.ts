// Best-effort guesses from a booking email (English, Dutch, French).
// The result only pre-fills a form; the booking manager checks it before saving.

export interface ParsedInquiry {
  date: string | null // yyyy-mm-dd
  startTime: string | null // HH:mm
  endTime: string | null
  fee: number | null
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januari: 1, janvier: 1,
  feb: 2, february: 2, februari: 2, fevrier: 2, fevr: 2,
  mar: 3, march: 3, maart: 3, mrt: 3, mars: 3,
  apr: 4, april: 4, avril: 4, avr: 4,
  may: 5, mei: 5, mai: 5,
  jun: 6, june: 6, juni: 6, juin: 6,
  jul: 7, july: 7, juli: 7, juillet: 7,
  aug: 8, august: 8, augustus: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, okt: 10, october: 10, oktober: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, decembre: 12,
}
const MONTH = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')
const YEAR = '(?:,?\\s+(20\\d{2}))?'

export function parseInquiry(text: string, today = new Date()): ParsedInquiry {
  const t = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const [startTime, endTime] = findTimes(t)
  return { date: findDate(t, today), startTime, endTime, fee: findFee(t) }
}

function findDate(t: string, today: Date): string | null {
  const found: { index: number; date: string }[] = []
  const add = (m: RegExpMatchArray, d: string, mo: number, y?: string) => {
    const date = resolveDate(Number(d), mo, y, today)
    if (date) found.push({ index: m.index!, date })
  }
  for (const m of t.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) add(m, m[3], Number(m[2]), m[1])
  // Day first, as written in Europe
  for (const m of t.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b/g))
    add(m, m[1], Number(m[2]), m[3].length === 2 ? `20${m[3]}` : m[3])
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|er|e)?\\s+(?:of\\s+)?(${MONTH})\\b\\.?${YEAR}`, 'g')))
    add(m, m[1], MONTHS[m[2]], m[3])
  for (const m of t.matchAll(new RegExp(`\\b(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)${YEAR}`, 'g')))
    add(m, m[2], MONTHS[m[1]], m[3])
  found.sort((a, b) => a.index - b.index)
  const todayIso = iso(today.getFullYear(), today.getMonth() + 1, today.getDate())
  return found.find((f) => f.date >= todayIso)?.date ?? null
}

function resolveDate(d: number, m: number, y: string | undefined, today: Date): string | null {
  let year = y ? Number(y) : today.getFullYear()
  // No year given: they mean the next time that day comes around
  if (!y && new Date(year, m - 1, d + 1) <= today) year += 1
  const date = new Date(year, m - 1, d)
  return date.getMonth() === m - 1 && date.getDate() === d ? iso(year, m, d) : null
}

function findTimes(t: string): [string | null, string | null] {
  const times: string[] = []
  // 20:00, 20u30, 20h, 20 uur, 8pm, 8:30 pm
  for (const m of t.matchAll(/\b(\d{1,2})(?:(?:[:h]|u)([0-5]\d)\s*(am|pm)?|\s*(am|pm)|\s?(?:uur|h|u))(?![a-z\d])/g)) {
    let h = Number(m[1])
    const half = m[3] ?? m[4]
    if (half === 'pm' && h < 12) h += 12
    if (half === 'am' && h === 12) h = 0
    if (h < 24) times.push(`${pad(h)}:${m[2] ?? '00'}`)
  }
  return [times[0] ?? null, times[1] ?? null]
}

function findFee(t: string): number | null {
  const n = '(\\d{1,3}(?:[., ]\\d{3})+|\\d+)(?:[.,](\\d{2}))?(?!\\d)'
  const m = t.match(new RegExp(`(?:€|\\beur(?:o)?)\\s*${n}`)) ?? t.match(new RegExp(`\\b${n}\\s*(?:€|eur(?:os?)?\\b)`))
  return m ? Number(m[1].replace(/\D/g, '')) + Number(m[2] ?? 0) / 100 : null
}

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
