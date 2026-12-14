import { addDays, format, parseISO } from 'date-fns'
import { today } from '../utils/format'
import { isOneOff } from '../utils/bookers'
import type { Extracted } from '../utils/extraction'
import { readMessage } from './extract'
import { conversationsWith, findConversations } from './gmailApi'
import { markScanned, scannedThreads } from './inquiries'
import { db } from './supabase'
import type { BandSettings, Booker, Gig } from './types'

// Only conversations the band wrote in: that leaves out newsletters and unanswered mail
const WORDS = '{optreden optredens boeken boeking concert gig booking band gage soundcheck podium festival trouw huwelijk feest trouwfeest ceremonie receptie evenement muziek livemuziek wedding ceremony music mariage fête musique}'
/** Both dates count, and either can be left out. Gmail itself stops the day before `before`. */
export const pastQuery = (from: string, until: string) =>
  [`from:me ${WORDS}`, from && `after:${from.replaceAll('-', '/')}`, until && `before:${format(addDays(parseISO(until), 1), 'yyyy/MM/dd')}`].filter(Boolean).join(' ')

export interface PastGig {
  thread_id: string
  account: string
  text: string
  subject: string
  name: string
  email: string
  agreed: boolean
  fields: Extracted
}

export interface PastScan {
  found: PastGig[]
  other: number
  more: boolean
  aiError: string | null
}

/** Reads the next batch of old conversations and keeps the ones about a gig. */
export async function scanPastGigs(from: string, until: string, skip: string[]): Promise<PastScan> {
  const { conversations, skipped, more } = await findConversations(pastQuery(from, until), new Set([...skip, ...(await scannedThreads('past'))]))
  const unrelated = [...skipped]
  const queue = [...conversations]
  const found = new Map<string, PastGig>()
  let aiError: string | null = null

  const worker = async () => {
    for (let c = queue.shift(); c && !aiError; c = queue.shift()) {
      try {
        const { outcome, fields } = await readMessage({ kind: 'past_gig', text: c.text, sent_on: c.sent_on, from: `${c.sender.name} <${c.sender.email}>`, subject: c.subject })
        if (outcome === 'not_a_gig') unrelated.push(c.thread_id)
        else
          found.set(c.thread_id, {
            thread_id: c.thread_id, account: c.account, text: c.text, subject: c.subject, agreed: outcome === 'agreed', fields,
            name: fields.sender_name ?? c.sender.name, email: fields.sender_email ?? c.sender.email,
          })
      } catch (e) {
        aiError = (e as Error).message // the rest stays unread, for the next click
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  await markScanned(unrelated, 'past')
  return { found: conversations.flatMap((c) => found.get(c.thread_id) ?? []), other: unrelated.length, more: more || aiError !== null, aiError }
}

/** A gig needs a date; without one only the booker is added. */
export const becomesGig = (p: PastGig) => p.agreed && Boolean(p.fields.proposed_date)

/** Whether to suggest adding it: every gig that was agreed, and otherwise the people who may well ask again. */
export const worthAdding = (p: PastGig) => p.agreed || !isOneOff(p.fields.occasion)

export async function addPastGig(p: PastGig, settings: BandSettings) {
  const f = p.fields
  await db.rpc('import_bookers', { p_contacts: [{ name: p.name, email: p.email, phone: f.sender_phone, organization: f.organization, kind: f.occasion }] })
  if (becomesGig(p)) {
    const venue = f.venue_name ?? f.organization
    await db.insert<Gig>('gigs', {
      title: venue ?? f.event_type ?? p.subject ?? 'Gig',
      gig_date: f.proposed_date,
      set_start_time: f.start_time ?? null,
      set_end_time: f.end_time ?? null,
      venue_name: venue ?? 'Venue unknown',
      venue_address: f.venue_address ?? null,
      contact_name: p.name,
      contact_email: p.email,
      contact_phone: f.sender_phone ?? null,
      gross_fee: f.offered_fee ?? 0,
      km_rate: settings.default_km_rate,
      band_cut_pct: settings.default_band_cut_pct,
      logistics_notes: [f.event_type, f.audience_size && `Audience: ${f.audience_size}`, f.notes].filter(Boolean).join('\n') || null,
      status: f.proposed_date! < today() ? 'completed' : 'confirmed',
    })
  }
  await markScanned([p.thread_id], 'past')
}

/** How many bookers one click sorts out, as each is a question to the AI. */
export const KINDS_AT_ONCE = 20

/** Lets the AI read the latest emails with these bookers to see what kind of gig they asked for. */
export async function findKinds(bookers: Booker[]): Promise<{ sorted: number; aiError: string | null }> {
  const queue = [...bookers]
  let sorted = 0
  let aiError: string | null = null
  const worker = async () => {
    for (let b = queue.shift(); b && !aiError; b = queue.shift()) {
      try {
        const [c] = (await conversationsWith(b.email!, [], 1)).conversations
        if (!c) continue
        const { fields } = await readMessage({ kind: 'past_gig', text: c.text, sent_on: c.sent_on, from: `${c.sender.name} <${c.sender.email}>`, subject: c.subject })
        if (!fields.occasion) continue
        await db.update<Booker>('bookers', b.id, { kind: fields.occasion })
        sorted++
      } catch (e) {
        aiError = (e as Error).message
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  return { sorted, aiError }
}
